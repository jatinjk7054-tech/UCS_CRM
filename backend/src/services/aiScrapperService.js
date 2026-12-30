/**
 * AI Scrapper: uses Google Maps (headless Chrome) to discover matching local
 * businesses, reads their websites, extracts/validates contact details with
 * Gemini + deterministic parsing, and saves mobile-ready leads into the
 * selected Extractor folder.
 */
import db from '../config/db.js';
import { launchBrowser, preparePage } from '../maps-scraper/browser.js';
import { collect } from '../maps-scraper/maps.js';
import { toRow, placeKey, isSocialUrl } from '../maps-scraper/parse.js';
import { geocodeCity } from '../maps-scraper/geocode.js';
import { fetchHtml } from '../maps-scraper/enrich.js';
import { extractEmails, extractPhones } from '../maps-scraper/parse.js';
import { ingestCaptureBatch, newBatchId, normaliseBatch } from '../extractor/ingest.js';

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const MOBILE_RE = /(?:\+?91[\s-]?)?[6-9]\d{9}/;

function cleanText(value, max = 2000) {
  return String(value ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&#x27;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function cleanStr(value, max = 300) {
  return String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

function hostOf(url) {
  try { return new URL(url).hostname.replace(/^www\./i, '').toLowerCase(); } catch { return ''; }
}

function normalizePhoneNumber(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 10 && /^[6-9]/.test(digits)) return `+91${digits}`;
  if (digits.length === 11 && digits.startsWith('0') && /^[6-9]/.test(digits.slice(1))) return `+91${digits.slice(1)}`;
  if (digits.length === 12 && digits.startsWith('91')) return `+${digits}`;
  if (digits.length >= 10) {
    const last10 = digits.slice(-10);
    if (/^[6-9]/.test(last10)) return `+91${last10}`;
  }
  return digits ? `+${digits}` : '';
}

function pickMobilePhone(...lists) {
  for (const list of lists) {
    for (const raw of Array.isArray(list) ? list : [list]) {
      const value = String(raw || '');
      const match = value.match(MOBILE_RE);
      if (match) return normalizePhoneNumber(match[0]);
    }
  }
  return '';
}

function pickEmail(...lists) {
  for (const list of lists) {
    for (const raw of Array.isArray(list) ? list : [list]) {
      const match = String(raw || '').match(EMAIL_RE);
      if (match?.[0]) return match[0].toLowerCase();
    }
  }
  return '';
}

function stripJsonFences(text) {
  const raw = String(text || '').trim();
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(raw);
  const body = fenced?.[1] ?? raw;
  const startObj = body.indexOf('{');
  const startArr = body.indexOf('[');
  const start = startObj === -1 ? startArr : startArr === -1 ? startObj : Math.min(startObj, startArr);
  const end = Math.max(body.lastIndexOf('}'), body.lastIndexOf(']'));
  return start >= 0 && end >= start ? body.slice(start, end + 1) : body;
}

function geminiModel() {
  return String(process.env.GEMINI_AI_SCRAPER_MODEL || process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite').trim();
}

async function callGeminiJson(prompt, apiKey) {
  const key = String(apiKey || '').trim();
  if (!key) throw new Error('Gemini API key is not configured. Add your key in AI Scrapper settings.');
  const base = String(process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com').replace(/\/+$/, '');
  const model = encodeURIComponent(geminiModel());
  const url = `${base}/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`;
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.1, responseMimeType: 'application/json' },
    }),
    signal: AbortSignal.timeout(90_000),
  });
  const body = await response.text();
  if (!response.ok) {
    let message = body.slice(0, 300);
    try { message = JSON.parse(body)?.error?.message || message; } catch { /* keep */ }
    throw new Error(`Gemini returned ${response.status}: ${message}`);
  }
  let payload;
  try { payload = JSON.parse(body); } catch { throw new Error('Gemini returned an unreadable response.'); }
  if (payload?.promptFeedback?.blockReason) throw new Error(`Gemini blocked the request: ${payload.promptFeedback.blockReason}`);
  const parts = payload?.candidates?.[0]?.content?.parts || [];
  const text = parts.filter((part) => !part?.thought).map((part) => part?.text || '').join('').trim();
  if (!text) throw new Error('Gemini returned an empty response.');
  try {
    return JSON.parse(stripJsonFences(text));
  } catch {
    throw new Error('Gemini returned text that was not valid JSON.');
  }
}

function isRetryableGeminiError(message) {
  return /\b(429|500|502|503|504)\b|high demand|overloaded|temporarily|timeout|aborted/i.test(String(message || ''));
}

async function callGeminiJsonWithRetry(prompt, apiKey) {
  const maxAttempts = 3;
  let lastError;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await callGeminiJson(prompt, apiKey);
    } catch (error) {
      lastError = error;
      if (attempt >= maxAttempts || !isRetryableGeminiError(error?.message)) throw error;
      await new Promise((resolve) => setTimeout(resolve, 1500 * attempt));
    }
  }
  throw lastError;
}

function extractPageDetails(html, url) {
  const titleMatch = String(html || '').match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const descMatch = String(html || '').match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i)
    || String(html || '').match(/<meta[^>]+content=["']([^"']+)["'][^>]+name=["']description["']/i);
  return {
    title: cleanText(titleMatch?.[1] || '', 180),
    description: cleanText(descMatch?.[1] || '', 300),
    text: cleanText(html, 8000),
    emails: extractEmails(html, url),
    phones: extractPhones(html),
  };
}

function findContactUrl(html, baseUrl) {
  const matches = String(html || '').match(/href=["']([^"']+)["']/gi) || [];
  for (const raw of matches) {
    const href = raw.replace(/^href=["']|["']$/gi, '').trim();
    if (!/contact|reach-us|get-in-touch|about/i.test(href)) continue;
    try {
      const resolved = new URL(href, baseUrl).toString();
      if (/^https?:\/\//i.test(resolved) && hostOf(resolved) === hostOf(baseUrl)) return resolved;
    } catch { /* ignore */ }
  }
  return '';
}

async function discoverViaGoogleMaps(job, onProgress) {
  const place = cleanStr(job.city, 120) || cleanStr(job.district, 120) || cleanStr(job.state, 120) || 'India';
  const geo = await geocodeCity(place, { state: job.state || '', district: job.district || '' }).catch(() => null);
  const keyword = `${job.business_type} in ${place}`;
  const url = `https://www.google.com/maps/search/${encodeURIComponent(keyword)}${geo?.lat ? `/@${geo.lat},${geo.lon},13z` : ''}?hl=en&gl=in`;
  const browserHandle = await launchBrowser({ lang: 'en-IN', proxy: null });
  try {
    const page = await preparePage(browserHandle.browser, {
      userAgent: browserHandle.userAgent,
      proxy: browserHandle.proxy,
    });
    let seen = 0;
    const target = Math.max(1, Number(job.target_count) || 10);
    // Larger requests need more Maps listings before we start dropping
    // businesses that have no public phone/email.
    const depth = target > 60 ? 5 : target > 25 ? 4 : 3;
    const maxSeconds = target > 60 ? 90 : target > 25 ? 65 : 45;
    const result = await collect(page, url, {
      depth,
      maxSeconds,
      stop: () => false,
      log: () => {},
      onBatch: async (freshPlaces, batchCount) => {
        seen += Array.isArray(freshPlaces) ? freshPlaces.length : 0;
        onProgress?.({ places: seen, batches: batchCount });
      },
    });
    return { places: Array.isArray(result?.places) ? result.places : [], reason: result?.reason || '', geo };
  } finally {
    try { await browserHandle.close(); } catch { /* ignore */ }
  }
}

async function buildMapsSource(place, job, keyword) {
  const row = toRow(place, keyword);
  const name = cleanStr(row.title, 200);
  if (!name) return null;
  const rawWebsite = String(row.website || '').trim();
  const website = rawWebsite && !isSocialUrl(rawWebsite) && /^https?:\/\//i.test(rawWebsite) ? rawWebsite : '';
  let html = '';
  if (website) {
    html = await fetchHtml(website, { timeoutMs: 9_000, maxBytes: 350_000 }).catch(() => '');
  }
  let allHtml = html;
  if (html) {
    const contactUrl = findContactUrl(html, website);
    if (contactUrl) {
      const contactHtml = await fetchHtml(contactUrl, { timeoutMs: 7_000, maxBytes: 250_000 }).catch(() => '');
      if (contactHtml) allHtml += `\n${contactHtml}`;
    }
  }
  const details = allHtml ? extractPageDetails(allHtml, website || row.link || '') : null;
  const mapsPhone = String(row.phone || '').trim();
  const mapsCategory = String(row.category || '').trim();
  const mapsAddress = String(row.address || '').trim();
  const emails = [...new Set([...(details?.emails || []), pickEmail(details?.text || '')].filter(Boolean))].slice(0, 4);
  const phones = [...new Set([
    pickMobilePhone(mapsPhone),
    pickMobilePhone(details?.text || ''),
    ...(details?.phones || []),
  ].filter(Boolean))].slice(0, 4);
  const pageText = [mapsCategory, mapsAddress, details?.description, details?.text].filter(Boolean).join(' ').slice(0, 3500);
  const sourceUrl = /^https?:\/\//i.test(String(row.link || '')) ? row.link : (website || '');
  return {
    url: sourceUrl,
    website: website || rawWebsite,
    title: name,
    snippet: [mapsCategory, mapsAddress].filter(Boolean).join(' · '),
    emails,
    phones,
    mapsPhone,
    mapsAddress,
    mapsCategory,
    pageText,
    combinedText: `${name} ${mapsCategory} ${mapsAddress} ${mapsPhone} ${rawWebsite} ${details?.title || ''} ${details?.description || ''} ${details?.text || ''} ${emails.join(' ')} ${phones.join(' ')}`.toLowerCase(),
    city: job.city,
    state: job.state || '',
  };
}

function deterministicLead(source, keyword) {
  const title = cleanText(source.title || '', 160);
  if (!title) return null;
  const email = pickEmail(source.emails, source.pageText);
  const phone = pickMobilePhone(source.phones, source.mapsPhone, source.pageText) || normalizePhoneNumber(source.mapsPhone || '');
  return {
    name: title,
    category: cleanStr(source.mapsCategory || keyword, 120),
    phone,
    email,
    website: source.website || source.url,
    address: cleanStr(source.mapsAddress || `${source.city || ''}${source.state ? `, ${source.state}` : ''}`, 220),
    sourceUrl: source.url,
    confidence: email && phone ? 80 : email || phone ? 68 : 48,
    origin: 'maps',
  };
}

function normalizeLead(raw, source, keyword) {
  const sourceText = String(source?.combinedText || '').toLowerCase();
  const sourceDigits = sourceText.replace(/\D/g, '');
  const name = cleanStr(raw?.name || raw?.businessName || raw?.title || '', 200);
  if (!name) return null;
  let phone = normalizePhoneNumber(raw?.phone || raw?.phoneNumber || raw?.mobile || '');
  if (phone) {
    const digits = phone.replace(/\D/g, '').slice(-10);
    if (!digits || !sourceDigits.includes(digits)) phone = '';
  }
  if (!phone) phone = pickMobilePhone(source?.phones, source?.mapsPhone, source?.pageText) || normalizePhoneNumber(source?.mapsPhone || '');
  let email = String(raw?.email || '').toLowerCase().match(EMAIL_RE)?.[0] || '';
  if (email && !sourceText.includes(email)) email = '';
  if (!email) email = pickEmail(source?.emails, source?.pageText);
  const website = /^https?:\/\//i.test(String(raw?.website || '')) ? String(raw.website).trim() : (source?.website || source?.url || '');
  const sourceUrl = /^https?:\/\//i.test(String(raw?.sourceUrl || '')) ? String(raw.sourceUrl).trim() : (source?.url || website);
  const confidenceRaw = Number(raw?.confidence);
  const confidence = Number.isFinite(confidenceRaw) ? Math.max(0, Math.min(100, Math.round(confidenceRaw))) : 60;
  return {
    name,
    category: cleanStr(raw?.category || source?.mapsCategory || keyword, 120) || cleanStr(keyword, 120),
    phone,
    email,
    website,
    address: cleanStr(raw?.address || source?.mapsAddress || '', 260),
    sourceUrl,
    confidence,
    origin: 'ai',
  };
}

function buildGeminiPrompt(job, sources) {
  const compactSources = sources.map((source, index) => ({
    index,
    url: source.url,
    website: source.website,
    title: source.title,
    snippet: source.snippet,
    mapsPhone: source.mapsPhone,
    mapsAddress: source.mapsAddress,
    extractedEmails: source.emails,
    extractedPhones: source.phones,
    pageText: source.pageText.slice(0, 2200),
  }));
  return [
    'You are an expert B2B lead researcher for an Indian NGO outreach CRM.',
    `Find real business leads for "${job.business_type}" in ${[job.city, job.district, job.state, 'India'].filter(Boolean).join(', ')}.`,
    'The SOURCE DATA below comes from Google Maps listings and those businesses\' public websites.',
    'Extract ONLY from the SOURCE DATA. Never invent a business name, phone number, email address, website or address.',
    'A phone/email must appear in that source (including mapsPhone/extractedEmails/extractedPhones/pageText); if not found, leave it as an empty string.',
    'Prefer Indian mobile numbers (10-digit starting 6-9, optionally +91) and direct business websites.',
    'Skip generic directory/listicle pages and any business unrelated to the search keyword.',
    'Deduplicate businesses by name/website/phone.',
    `Return at most ${sources.length} leads, one per matching business. Return JSON only in this exact shape:`,
    '{"leads":[{"name":"","category":"","phone":"","email":"","website":"","address":"","sourceUrl":"","confidence":0}]}',
    'confidence is 0-100 based on how clearly the source supports the extracted details.',
    '',
    `SOURCE DATA: ${JSON.stringify(compactSources)}`,
  ].join('\n');
}

const GEMINI_BATCH_SIZE = 20;

async function extractWithGemini(job, sources, onProgress, apiKey) {
  const bySourceUrl = new Map(sources.map((source) => [source.url.toLowerCase(), source]));
  const byHost = new Map();
  for (const source of sources) {
    const host = hostOf(source.website || source.url);
    if (host && !byHost.has(host)) byHost.set(host, source);
  }
  const mapLeads = (payload, chunk) => {
    const list = Array.isArray(payload) ? payload : Array.isArray(payload?.leads) ? payload.leads : [];
    const leads = [];
    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      const rawUrl = String(item.sourceUrl || item.url || item.website || '').trim().toLowerCase();
      const source = bySourceUrl.get(rawUrl)
        || byHost.get(hostOf(rawUrl))
        || chunk.find((candidate) => candidate.title.toLowerCase() === String(item.name || '').toLowerCase());
      if (!source) continue;
      const lead = normalizeLead(item, source, job.business_type);
      if (lead) leads.push(lead);
    }
    return leads;
  };

  // Keep each Gemini prompt compact: large requests (up to 100 leads) are sent
  // as several smaller source batches so a single huge prompt cannot time out
  // or get truncated.
  const chunks = [];
  for (let i = 0; i < sources.length; i += GEMINI_BATCH_SIZE) {
    chunks.push(sources.slice(i, i + GEMINI_BATCH_SIZE));
  }
  const leads = [];
  let failedChunks = 0;
  let lastError = null;
  for (let i = 0; i < chunks.length; i += 1) {
    const chunk = chunks[i];
    try {
      const payload = await callGeminiJsonWithRetry(buildGeminiPrompt(job, chunk), apiKey);
      leads.push(...mapLeads(payload, chunk));
    } catch (error) {
      failedChunks += 1;
      lastError = error;
      if (failedChunks === chunks.length) throw error;
    }
    onProgress?.(i + 1, chunks.length, leads.length);
  }
  return { leads, failedChunks, totalChunks: chunks.length, lastError };
}

function leadKey(lead) {
  if (lead.email) return `e:${lead.email}`;
  if (lead.phone) return `p:${lead.phone.replace(/\D/g, '').slice(-10)}`;
  return `w:${hostOf(lead.website) || lead.name.toLowerCase()}`;
}

function mergeLeads(aiLeads, webLeads, target) {
  const byKey = new Map();
  const add = (lead, priority) => {
    if (!lead?.name) return;
    if (!lead.phone && !lead.email) return;
    const key = leadKey(lead);
    const existing = byKey.get(key);
    if (existing) {
      if (priority < existing.priority) byKey.set(key, { ...lead, priority });
      else {
        if (!existing.lead.phone && lead.phone) existing.lead.phone = lead.phone;
        if (!existing.lead.email && lead.email) existing.lead.email = lead.email;
        if (!existing.lead.address && lead.address) existing.lead.address = lead.address;
      }
      return;
    }
    byKey.set(key, { lead, priority });
  };
  aiLeads.forEach((lead, index) => add(lead, index));
  webLeads.forEach((lead, index) => add(lead, 1000 + index));
  const values = [...byKey.values()].map((entry) => entry.lead);
  values.sort((a, b) => {
    const score = (lead) => (lead.phone ? 40 : 0) + (lead.email ? 40 : 0) + (Number(lead.confidence) || 0);
    return score(b) - score(a);
  });
  return values.slice(0, Math.max(1, target));
}

export function maskGeminiKey(key) {
  const raw = String(key || '').trim();
  if (!raw) return '';
  if (raw.length <= 8) return '****';
  return `${raw.slice(0, 4)}****${raw.slice(-4)}`;
}

export async function listUserGeminiKeys(userId) {
  const id = String(userId || '').trim();
  if (!id) return [];
  const { rows } = await db._pool.query(
    `SELECT id, name, gemini_api_key, created_at, updated_at
       FROM ai_scrape_gemini_keys
      WHERE user_id = $1
      ORDER BY created_at ASC`,
    [id],
  );
  return rows;
}

export async function listAllGeminiKeys() {
  const { rows } = await db._pool.query(
    `SELECT k.id, k.user_id, k.name, k.gemini_api_key, k.created_at, k.updated_at,
            COALESCE(NULLIF(BTRIM(w.name), ''), k.user_id) AS owner_name
       FROM ai_scrape_gemini_keys k
       LEFT JOIN workers w ON w.id::text = k.user_id
      ORDER BY k.created_at ASC`,
  );
  return rows;
}

export async function getGeminiKeyById(keyId) {
  const kid = String(keyId || '').trim();
  if (!kid) return null;
  const { rows } = await db._pool.query(
    `SELECT k.id, k.user_id, k.name, k.gemini_api_key, k.created_at, k.updated_at,
            COALESCE(NULLIF(BTRIM(w.name), ''), k.user_id) AS owner_name
       FROM ai_scrape_gemini_keys k
       LEFT JOIN workers w ON w.id::text = k.user_id
      WHERE k.id = $1::uuid`,
    [kid],
  );
  return rows[0] || null;
}

export async function deleteGeminiKeyById(keyId) {
  const kid = String(keyId || '').trim();
  if (!kid) return false;
  const { rowCount } = await db._pool.query(
    'DELETE FROM ai_scrape_gemini_keys WHERE id = $1::uuid',
    [kid],
  );
  return (rowCount || 0) > 0;
}

export async function getUserGeminiKeyById(userId, keyId) {
  const id = String(userId || '').trim();
  const kid = String(keyId || '').trim();
  if (!id || !kid) return null;
  const { rows } = await db._pool.query(
    `SELECT id, name, gemini_api_key, created_at, updated_at
       FROM ai_scrape_gemini_keys
      WHERE user_id = $1 AND id = $2::uuid`,
    [id, kid],
  );
  return rows[0] || null;
}

export async function getUserGeminiKey(userId) {
  const [first] = await listUserGeminiKeys(userId);
  return String(first?.gemini_api_key || '').trim();
}

export async function saveUserGeminiKey(userId, { name, apiKey } = {}) {
  const id = String(userId || '').trim();
  const key = String(apiKey || '').trim();
  const keyName = String(name || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
  if (!id) throw new Error('User account is required to save a Gemini API key.');
  if (!keyName) throw new Error('Give this Gemini key a name.');
  if (!key) throw new Error('Paste your Gemini API key.');
  const duplicate = await db._pool.query(
    'SELECT id FROM ai_scrape_gemini_keys WHERE user_id = $1 AND lower(name) = lower($2) LIMIT 1',
    [id, keyName],
  );
  if (duplicate.rows[0]) {
    const error = new Error(`You already have a Gemini key named "${keyName}". Use a different name.`);
    error.status = 409;
    throw error;
  }
  const { rows } = await db._pool.query(
    `INSERT INTO ai_scrape_gemini_keys (user_id, name, gemini_api_key, created_at, updated_at)
     VALUES ($1, $2, $3, NOW(), NOW())
     RETURNING id, name, gemini_api_key, created_at, updated_at`,
    [id, keyName, key],
  );
  return rows[0];
}

export async function deleteUserGeminiKey(userId, keyId) {
  const id = String(userId || '').trim();
  const kid = String(keyId || '').trim();
  if (!id || !kid) return false;
  const { rowCount } = await db._pool.query(
    'DELETE FROM ai_scrape_gemini_keys WHERE user_id = $1 AND id = $2::uuid',
    [id, kid],
  );
  return (rowCount || 0) > 0;
}

export async function clearUserGeminiKey(userId) {
  const id = String(userId || '').trim();
  if (!id) return;
  await db._pool.query('DELETE FROM ai_scrape_gemini_keys WHERE user_id = $1', [id]);
}

/** Lightweight key check before saving so an obvious typo is rejected early. */
export async function verifyGeminiKey(apiKey) {
  const key = String(apiKey || '').trim();
  if (!key) return { ok: false, message: 'Paste your Gemini API key.' };
  if (key.length < 20 || /\s/.test(key)) {
    return { ok: false, message: 'That does not look like a valid Gemini API key.' };
  }
  const base = String(process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com').replace(/\/+$/, '');
  try {
    const response = await fetch(`${base}/v1beta/models?key=${encodeURIComponent(key)}&pageSize=1`, {
      signal: AbortSignal.timeout(12_000),
    });
    if (response.ok || response.status === 429) return { ok: true };
    let message = '';
    try { message = JSON.parse(await response.text())?.error?.message || ''; } catch { /* ignore */ }
    if (response.status === 400 || response.status === 401 || response.status === 403) {
      return { ok: false, message: message ? `Gemini rejected this key: ${String(message).slice(0, 180)}` : 'Gemini rejected this API key. Check it and try again.' };
    }
    return { ok: true };
  } catch {
    // Network hiccup while checking: keep the key so the user is not blocked;
    // the job will show Gemini's error if it is actually invalid.
    return { ok: true };
  }
}

async function setJobProgress(jobId, stage, progress) {
  await db._pool.query(
    `UPDATE ai_scrape_jobs SET stage = $2, progress = $3::jsonb WHERE id = $1::uuid`,
    [jobId, stage, JSON.stringify(progress)],
  );
}

export async function createAiScrapeJob({ userId, userName, businessType, state, district, city, targetCount, folderId, geminiKeyId = null, useSystemGemini = false }) {
  const place = cleanStr(city, 120) || cleanStr(district, 120) || cleanStr(state, 120) || 'India';
  const keyword = [businessType, place].filter(Boolean).join(' in ');
  const { rows } = await db._pool.query(
    `INSERT INTO ai_scrape_jobs
       (user_id, user_name, business_type, keyword, state, district, city, target_count, folder_id, status, stage, progress, gemini_key_id, use_system_gemini)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::uuid, 'pending', 'queued', $10::jsonb, $11::uuid, $12)
     RETURNING *`,
    [
      userId != null ? String(userId) : null,
      cleanStr(userName, 200),
      cleanStr(businessType, 160),
      keyword,
      cleanStr(state, 120),
      cleanStr(district, 120),
      cleanStr(city, 120),
      targetCount,
      folderId,
      JSON.stringify({ stage: 'queued', percent: 0, found: 0, fetched: 0, saved: 0, ai_used: false }),
      geminiKeyId || null,
      useSystemGemini === true,
    ],
  );
  return rows[0];
}

export async function getAiScrapeJob(jobId) {
  const { rows } = await db._pool.query('SELECT * FROM ai_scrape_jobs WHERE id = $1::uuid', [jobId]);
  return rows[0] || null;
}

export async function runAiScrapeJob(jobId) {
  try {
    const job = await getAiScrapeJob(jobId);
    if (!job) throw new Error('AI scrape job not found.');
    await db._pool.query(
      `UPDATE ai_scrape_jobs
          SET status = 'working', stage = 'searching', started_at = NOW(), finished_at = NULL, error = NULL
        WHERE id = $1::uuid`,
      [jobId],
    );
    const progress = { stage: 'searching', percent: 10, found: 0, fetched: 0, saved: 0, ai_used: false };

    const place = cleanStr(job.city, 120) || cleanStr(job.district, 120) || cleanStr(job.state, 120) || 'India';
    const keyword = `${job.business_type} in ${place}`;
    const mapsResult = await discoverViaGoogleMaps(job, ({ places }) => {
      progress.found = Math.max(progress.found, places || 0);
      progress.percent = Math.min(35, 10 + Math.min(25, Math.round((places || 0) / 2)));
      setJobProgress(jobId, 'searching', progress).catch(() => {});
    });
    const places = mapsResult.places || [];
    if (!places.length) {
      const reason = mapsResult.reason === 'blocked'
        ? 'Google Maps answered with an unusual-traffic page. Try again in a minute.'
        : 'Google Maps returned no businesses for this keyword and location.';
      throw new Error(reason);
    }
    progress.found = places.length;
    progress.percent = 35;
    await setJobProgress(jobId, 'reading', progress);

    const target = Math.max(1, Number(job.target_count) || 1);
    const limit = Math.min(places.length, Math.max(10, Math.min(120, Math.ceil(target * 1.25) + 10)));
    const seen = new Set();
    const picked = [];
    for (const place of places) {
      const key = placeKey(place);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      picked.push(place);
      if (picked.length >= limit) break;
    }

    const sources = [];
    for (let i = 0; i < picked.length; i += 6) {
      const chunk = picked.slice(i, i + 6);
      const built = await Promise.all(chunk.map(async (place) => {
        try { return await buildMapsSource(place, job, keyword); } catch { return null; }
      }));
      built.filter(Boolean).forEach((source) => sources.push(source));
      progress.fetched = sources.length;
      progress.percent = Math.min(65, 35 + Math.round((sources.length / picked.length) * 30));
      await setJobProgress(jobId, 'reading', progress);
    }
    if (!sources.length) throw new Error('Could not read details for the businesses found on Google Maps.');

    progress.stage = 'extracting';
    progress.percent = 70;
    await setJobProgress(jobId, 'extracting', progress);

    const webLeads = sources.map((source) => deterministicLead(source, job.business_type)).filter(Boolean);
    const userKeys = job.user_id ? await listUserGeminiKeys(job.user_id).catch(() => []) : [];
    const systemGeminiKey = String(process.env.GEMINI_API_KEY || '').trim();
    const useSystem = job.use_system_gemini === true && Boolean(systemGeminiKey);
    let selectedKey = null;
    if (!useSystem) {
      if (job.gemini_key_id) {
        // The chosen key may belong to another user when a Social Head starts
        // the run with someone else's saved key; load it directly by id.
        selectedKey = await getGeminiKeyById(job.gemini_key_id).catch(() => null);
      }
      if (!selectedKey) selectedKey = userKeys[0] || null;
    }
    const apiKey = selectedKey ? String(selectedKey.gemini_api_key || '').trim() : systemGeminiKey;
    progress.gemini_key_source = selectedKey ? 'user' : systemGeminiKey ? 'system' : 'missing';
    progress.gemini_key_name = selectedKey ? selectedKey.name : systemGeminiKey ? 'Shared system key' : '';
    let aiLeads = [];
    let warning = '';
    if (!apiKey) {
      warning = 'Gemini API key is not configured; used Google Maps + website extraction only.';
    } else {
      try {
        const extracted = await extractWithGemini(job, sources, (done, total, count) => {
          progress.ai_leads = count;
          progress.percent = Math.min(82, 70 + Math.round((done / total) * 10));
          setJobProgress(jobId, 'extracting', progress).catch(() => {});
        }, apiKey);
        aiLeads = extracted.leads;
        progress.ai_used = true;
        if (extracted.failedChunks) {
          warning = `Gemini was temporarily busy for ${extracted.failedChunks} of ${extracted.totalChunks} batches; those leads were filled from direct website extraction instead.`;
        }
      } catch (error) {
        warning = `Gemini could not run (${String(error?.message || error).slice(0, 160)}); leads were filled from direct website extraction instead.`;
      }
    }
    let leads = mergeLeads(aiLeads, webLeads, job.target_count);
    if (!leads.length) {
      leads = webLeads.filter((lead) => lead.phone || lead.email).slice(0, job.target_count);
    }
    if (!leads.length) {
      throw new Error(warning || 'No leads with a public phone or email were found. Try another keyword or city.');
    }

    progress.stage = 'saving';
    progress.percent = 85;
    await setJobProgress(jobId, 'saving', progress);

    let saved = 0;
    let ingestSummary = null;
    if (job.folder_id) {
      const rows = leads.map((lead) => ({
        name: lead.name,
        phone: lead.phone,
        email: lead.email,
        website: lead.website,
        address: lead.address,
        categoryLabel: lead.category,
        city: job.city || '',
        state: job.state || '',
      }));
      const batch = normaliseBatch({
        batchId: newBatchId('ai'),
        sessionId: `ai-${job.id}`,
        sourceName: 'AI Scrapper',
        sourceUrl: `https://www.google.com/maps/search/${encodeURIComponent(keyword)}`,
        folderId: job.folder_id,
        capturedAt: new Date().toISOString(),
        country: 'IN',
        rows,
      }, 'AI Scrapper');
      const result = await ingestCaptureBatch({ batch, userId: job.user_id });
      saved = Number(result?.accepted || 0) + Number(result?.updated || 0);
      ingestSummary = {
        accepted: Number(result?.accepted || 0),
        updated: Number(result?.updated || 0),
        skipped: Number(result?.skipped || 0),
        duplicatesIgnored: Number(result?.duplicatesIgnored || 0),
        rejected: Number(result?.rejected || 0),
      };
    }

    progress.stage = 'done';
    progress.percent = 100;
    progress.saved = saved;
    progress.ingest = ingestSummary;
    progress.warning = warning;
    await db._pool.query(
      `UPDATE ai_scrape_jobs
          SET status = 'ok', stage = 'done', finished_at = NOW(), progress = $2::jsonb,
              results = $3::jsonb, found_count = $4, saved_count = $5,
              saved_folder_id = $6::uuid, error = NULL
        WHERE id = $1::uuid`,
      [jobId, JSON.stringify(progress), JSON.stringify(leads), leads.length, saved, job.folder_id || null],
    );
    return { status: 'ok', leads: leads.length, saved };
  } catch (error) {
    const message = String(error?.message || error).slice(0, 1000);
    await db._pool.query(
      `UPDATE ai_scrape_jobs
          SET status = 'failed', stage = 'done', finished_at = NOW(), error = $2
        WHERE id = $1::uuid`,
      [jobId, message],
    ).catch(() => {});
    return { status: 'failed', error: message };
  }
}
