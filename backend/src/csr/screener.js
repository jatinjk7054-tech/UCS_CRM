/**
 * Screener.in eligibility scraper (public company pages only).
 *
 * Finds companies that meet Section 135 CSR thresholds using the latest annual
 * figures on Screener company pages:
 *   - Turnover / Revenue >= Rs 1,000 Cr, OR
 *   - Net Profit >= Rs 5 Cr, OR
 *   - Net Worth (Equity Capital + Reserves) >= Rs 500 Cr
 *
 * Polite by design: sitemaps + company pages only (no disallowed query URLs),
 * one request at a time with a 4-6s gap, stops immediately on 403/429, stores
 * progress as it goes so the next run resumes where it left off.
 */

import crypto from 'node:crypto';
import db from '../config/db.js';
import {
  fetchPage,
  findEgoBrowser,
  findWebsiteContacts,
  findWebsiteContactsViaEgo,
} from '../../scripts/csr-proof/lib.mjs';
import { scheduleWhatsAppValidation } from '../extractor/phoneValidator.js';
import { extractorOwnerScope, ownerIdOf } from '../utils/socialAccess.js';

const SITEMAP_INDEX = 'https://www.screener.in/sitemap.xml';
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export const CSR_THRESHOLDS = {
  turnoverCr: 1000,
  netProfitCr: 5,
  netWorthCr: 500,
};

const MAX_LOG_LINES = 300;
const SITEMAP_CACHE_MS = 24 * 60 * 60 * 1000;

let sitemapCache = { at: 0, urls: [] };
let lastRequestAt = 0;

// Every scan / email lookup is private to the user who started it, so live jobs
// are kept per owner id instead of one global job.
const scanJobs = new Map(); // ownerUserId -> job
const emailJobs = new Map(); // ownerUserId -> job
const autoSaveChains = new Map(); // ownerUserId -> promise (serialises auto-saves)

const ownerKey = (value) => String(value ?? '').trim();

function envInt(name, fallback, min, max) {
  const n = Number(process.env[name]);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function clampInt(value, fallback, min, max) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function requestDelayMs() {
  const min = envInt('SCREENER_MIN_DELAY_MS', 4000, 0, 60000);
  const max = envInt('SCREENER_MAX_DELAY_MS', 6000, min, 120000);
  return min + Math.random() * (max - min);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function pushLog(job, line) {
  if (!line) return;
  for (const part of String(line).split(/\r?\n/)) {
    const trimmed = part.trimEnd();
    if (!trimmed) continue;
    job.log.push(trimmed);
    if (job.log.length > MAX_LOG_LINES) job.log.splice(0, job.log.length - MAX_LOG_LINES);
  }
}

// ---------------------------------------------------------------------------
// Parsing
// ---------------------------------------------------------------------------

function decodeHtml(value) {
  return String(value || '')
    .replace(/&nbsp;|\u00a0/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
}

export function parseIndianNumber(raw) {
  if (raw == null) return null;
  let s = decodeHtml(raw).replace(/[₹,\s]/g, '').replace(/%/g, '').trim();
  if (!s || /^(nan|null|na|-|—)$/i.test(s)) return null;
  let negative = false;
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1);
  }
  const value = Number(s);
  if (!Number.isFinite(value)) return null;
  return negative ? -value : value;
}

function sectionHtml(html, id) {
  const marker = `<section id="${id}"`;
  const start = html.indexOf(marker);
  if (start === -1) return '';
  const next = html.indexOf('<section', start + marker.length);
  return html.slice(start, next === -1 ? Math.min(html.length, start + 400000) : next);
}

function parseSectionTable(section) {
  const tableMatch = /<table[^>]*>([\s\S]*?)<\/table>/i.exec(section);
  if (!tableMatch) return [];
  const rows = [];
  const rowRe = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  let rm;
  while ((rm = rowRe.exec(tableMatch[1])) !== null) {
    const cells = [];
    const cellRe = /<(?:th|td)[^>]*>([\s\S]*?)<\/(?:th|td)>/gi;
    let cm;
    while ((cm = cellRe.exec(rm[1])) !== null) {
      cells.push(decodeHtml(cm[1].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim());
    }
    if (cells.length) rows.push(cells);
  }
  return rows;
}

const MONTH_YEAR_RE = /^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+(\d{4})$/i;

function normalizeLabel(label) {
  return String(label || '')
    .replace(/\s*\+\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function findRow(rows, predicate) {
  for (let i = 1; i < rows.length; i += 1) {
    const label = normalizeLabel(rows[i][0]);
    if (predicate(label)) return rows[i];
  }
  return null;
}

function latestAnnualHeaderIndex(headers) {
  for (let i = headers.length - 1; i >= 1; i -= 1) {
    const h = String(headers[i] || '').trim();
    if (MONTH_YEAR_RE.test(h)) return i;
  }
  return null;
}

function headerIndexForBalanceSheet(headers, latestHeader) {
  const exact = headers.findIndex((h) => String(h || '').trim() === latestHeader);
  if (exact > 0) return exact;
  const m = MONTH_YEAR_RE.exec(latestHeader || '');
  if (m) {
    const year = m[2];
    for (let i = headers.length - 1; i >= 1; i -= 1) {
      const h = String(headers[i] || '').trim();
      const hm = MONTH_YEAR_RE.exec(h);
      if (hm && hm[2] === year) return i;
    }
  }
  return null;
}

function latestAnnualHeaderAndIndex(headers) {
  // Profit & Loss table columns are annual, ending with TTM (skip TTM/other).
  for (let i = headers.length - 1; i >= 1; i -= 1) {
    const h = String(headers[i] || '').trim();
    if (MONTH_YEAR_RE.test(h)) return { index: i, header: h };
  }
  return null;
}

function financialYearLabel(header) {
  const m = MONTH_YEAR_RE.exec(String(header || '').trim());
  if (!m) return header || null;
  if (/^Mar$/i.test(m[1])) {
    const year = Number(m[2]);
    return `FY${year - 1}-${String(year).slice(-2)}`;
  }
  return header;
}

/** CAGR over the last up to 3 annual points; null when not meaningful/positive. */
export function growthRate(series) {
  const points = (series || []).filter((p) => p && p.value != null && Number.isFinite(Number(p.value)));
  if (points.length < 2) return null;
  const recent = points.slice(-3);
  const first = recent[0];
  const latest = recent[recent.length - 1];
  const firstValue = Number(first.value);
  const latestValue = Number(latest.value);
  if (firstValue <= 0 || latestValue <= 0 || latestValue <= firstValue) return null;
  const yearSpan = first.year && latest.year ? Math.max(1, latest.year - first.year) : recent.length - 1;
  const rate = Math.pow(latestValue / firstValue, 1 / yearSpan) - 1;
  return Number.isFinite(rate) && rate > 0 ? rate : null;
}

/** Years needed for `current` to reach `target` at `growth` (growth capped at 50%/yr). */
export function yearsToTarget(current, target, growth) {
  if (!(current > 0) || !(target > 0) || !(growth > 0) || current >= target) return null;
  const g = Math.min(growth, 0.5);
  const years = Math.log(target / current) / Math.log(1 + g);
  return Number.isFinite(years) && years > 0 ? years : null;
}

function fmtCr(value) {
  if (value == null || !Number.isFinite(Number(value))) return 'n/a';
  return `₹${Number(value).toLocaleString('en-IN', { maximumFractionDigits: 2 })} Cr`;
}

/**
 * Evaluate current + near-term CSR eligibility from latest values and history.
 */
export function evaluateEligibility({ turnoverCr, netProfitCr, netWorthCr, history = {} }) {
  const basis = [];
  if (turnoverCr != null && turnoverCr >= CSR_THRESHOLDS.turnoverCr) {
    basis.push(`Turnover >= Rs ${CSR_THRESHOLDS.turnoverCr} Cr`);
  }
  if (netProfitCr != null && netProfitCr >= CSR_THRESHOLDS.netProfitCr) {
    basis.push(`Net Profit >= Rs ${CSR_THRESHOLDS.netProfitCr} Cr`);
  }
  if (netWorthCr != null && netWorthCr >= CSR_THRESHOLDS.netWorthCr) {
    basis.push(`Net Worth >= Rs ${CSR_THRESHOLDS.netWorthCr} Cr`);
  }
  const eligible = basis.length > 0;
  const nearBasis = [];
  let yearsToEligibility = null;

  if (!eligible) {
    const metrics = [
      { label: 'Turnover', value: turnoverCr, threshold: CSR_THRESHOLDS.turnoverCr, series: history.turnover || [] },
      { label: 'Net Profit', value: netProfitCr, threshold: CSR_THRESHOLDS.netProfitCr, series: history.netProfit || [] },
      { label: 'Net Worth', value: netWorthCr, threshold: CSR_THRESHOLDS.netWorthCr, series: history.netWorth || [] },
    ];
    for (const m of metrics) {
      if (m.value == null || !Number.isFinite(Number(m.value))) continue;
      const value = Number(m.value);
      if (value >= m.threshold) continue;

      // 1) Halfway (or closer) to the threshold already.
      if (value >= m.threshold * 0.5) {
        nearBasis.push(`${m.label} ${fmtCr(value)} is within 50% of ₹${m.threshold.toLocaleString('en-IN')} Cr`);
      }
      // 2) Positive growth projects crossing the threshold within 3 years.
      const growth = growthRate(m.series);
      if (growth != null) {
        const years = yearsToTarget(value, m.threshold, growth);
        if (years != null && years <= 3) {
          const intYears = Math.max(1, Math.ceil(years));
          const pct = Math.round(Math.min(growth, 0.5) * 100);
          nearBasis.push(
            `${m.label} growing ~${pct}%/yr could cross ₹${m.threshold.toLocaleString('en-IN')} Cr in ~${intYears} yr (now ${fmtCr(value)})`,
          );
          yearsToEligibility = yearsToEligibility == null ? intYears : Math.min(yearsToEligibility, intYears);
        }
      }
    }
  }

  return {
    eligible,
    eligibility_basis: basis,
    near_eligible: !eligible && nearBasis.length > 0,
    near_eligibility_basis: nearBasis,
    years_to_eligibility: !eligible && nearBasis.length > 0 ? yearsToEligibility : null,
  };
}

/**
 * Parse a Screener company page HTML into financial fields + current and
 * near-term CSR eligibility.
 */
const NON_COMPANY_NAME_RE = /\b(trust|reit|invit|fund|etf)\b/i;
const INACTIVE_NAME_RE = /\(\s*(merged|amalgamated|delisted|liquidated)\s*\)/i;

function extractWebsiteFromScreenerPage(html) {
  const anchorRe = /<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = anchorRe.exec(html || '')) !== null) {
    const text = decodeHtml(m[2].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim().toLowerCase();
    if (text === 'website') {
      const href = decodeHtml(m[1]).trim();
      if (/^https?:\/\//i.test(href)) return href;
    }
  }
  return null;
}

export function parseScreenerCompanyPage(html, url, options = {}) {
  const now = options.now ? new Date(options.now) : new Date();
  const minAnnualYear = now.getFullYear() - 1; // accept latest annual FY and the one before
  const symbolMatch = /\/company\/([^/?#]+)/i.exec(url || '');
  const symbol = symbolMatch ? symbolMatch[1] : null;

  const h1Match = /<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(html || '');
  const companyName = h1Match ? decodeHtml(h1Match[1].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim() : '';

  const plRows = parseSectionTable(sectionHtml(html, 'profit-loss'));
  const bsRows = parseSectionTable(sectionHtml(html, 'balance-sheet'));

  let turnoverCr = null;
  let netProfitCr = null;
  let netWorthCr = null;
  let financialYear = null;
  const history = { turnover: [], netProfit: [], netWorth: [] };

  let annualColumns = [];
  if (plRows.length) {
    const headers = plRows[0];
    for (let i = 1; i < headers.length; i += 1) {
      const h = String(headers[i] || '').trim();
      const m = MONTH_YEAR_RE.exec(h);
      if (m) annualColumns.push({ index: i, header: h, year: Number(m[2]) });
    }
    const turnoverRow =
      findRow(plRows, (l) => l === 'sales') ||
      findRow(plRows, (l) => l === 'revenue' || l === 'operating revenue' || l === 'total revenue');
    const profitRow =
      findRow(plRows, (l) => l === 'net profit') || findRow(plRows, (l) => l.startsWith('net profit'));

    if (annualColumns.length) {
      const latest = annualColumns[annualColumns.length - 1];
      financialYear = financialYearLabel(latest.header);
      turnoverCr = turnoverRow ? parseIndianNumber(turnoverRow[latest.index]) : null;
      netProfitCr = profitRow ? parseIndianNumber(profitRow[latest.index]) : null;
      if (turnoverRow) {
        history.turnover = annualColumns.map((c) => ({
          year: c.year,
          header: c.header,
          value: parseIndianNumber(turnoverRow[c.index]),
        }));
      }
      if (profitRow) {
        history.netProfit = annualColumns.map((c) => ({
          year: c.year,
          header: c.header,
          value: parseIndianNumber(profitRow[c.index]),
        }));
      }
    }
  }

  if (bsRows.length && annualColumns.length) {
    const headers = bsRows[0];
    const equityRow = findRow(bsRows, (l) => l === 'equity capital');
    const reservesRow = findRow(bsRows, (l) => l === 'reserves' || l.startsWith('reserves'));
    history.netWorth = annualColumns.map((c) => {
      const col = headerIndexForBalanceSheet(headers, c.header);
      if (col == null) return { year: c.year, header: c.header, value: null };
      const equity = equityRow ? parseIndianNumber(equityRow[col]) : null;
      const reserves = reservesRow ? parseIndianNumber(reservesRow[col]) : null;
      return {
        year: c.year,
        header: c.header,
        value: equity != null || reserves != null ? (equity || 0) + (reserves || 0) : null,
      };
    });
    const latestNw = history.netWorth[history.netWorth.length - 1];
    netWorthCr = latestNw ? latestNw.value : null;
  }

  const latestAnnualYear = annualColumns.length ? annualColumns[annualColumns.length - 1].year : null;
  const dataStale = latestAnnualYear != null && latestAnnualYear < minAnnualYear;
  const resolvedName = companyName || symbol || 'Unknown company';

  let exclusionReason = null;
  if (INACTIVE_NAME_RE.test(resolvedName)) {
    exclusionReason = 'Merged / amalgamated / inactive entity';
  } else if (NON_COMPANY_NAME_RE.test(resolvedName)) {
    exclusionReason = 'Not a company under the Companies Act (Trust / REIT / InvIT / Fund)';
  } else if (dataStale) {
    exclusionReason = `Latest annual data is stale (${financialYear || 'unknown FY'})`;
  }

  let assessment = {
    eligible: false,
    eligibility_basis: [],
    near_eligible: false,
    near_eligibility_basis: [],
    years_to_eligibility: null,
  };
  if (!exclusionReason) {
    assessment = evaluateEligibility({ turnoverCr, netProfitCr, netWorthCr, history });
  }

  return {
    company_name: resolvedName,
    symbol,
    screener_url: url,
    website: extractWebsiteFromScreenerPage(html),
    financial_year: financialYear,
    turnover_cr: turnoverCr,
    net_profit_cr: netProfitCr,
    net_worth_cr: netWorthCr,
    data_stale: dataStale,
    exclusion_reason: exclusionReason,
    ...assessment,
  };
}

// ---------------------------------------------------------------------------
// Fetching (polite)
// ---------------------------------------------------------------------------

let lastRequestBlocked = false;

async function politeFetch(url) {
  const wait = Math.max(0, lastRequestAt + requestDelayMs() - Date.now());
  if (wait > 0) await sleep(wait);
  lastRequestAt = Date.now();
  const resp = await fetch(url, {
    redirect: 'follow',
    headers: {
      'User-Agent': USER_AGENT,
      Accept: 'text/html,application/xhtml+xml,application/xml',
      'Accept-Language': 'en-IN,en;q=0.9',
    },
    signal: AbortSignal.timeout(45_000),
  });
  if (resp.status === 403 || resp.status === 429) {
    const err = new Error(`Screener blocked request (HTTP ${resp.status})`);
    err.blocked = true;
    throw err;
  }
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  return resp.text();
}

function normalizeCompanyUrl(raw) {
  const m = /^https?:\/\/www\.screener\.in\/company\/([^/?#]+)/i.exec(String(raw || '').trim());
  if (!m) return null;
  return `https://www.screener.in/company/${m[1]}/`;
}

async function discoverCompanyUrls(job) {
  if (Date.now() - sitemapCache.at < SITEMAP_CACHE_MS && sitemapCache.urls.length) {
    pushLog(job, `Using cached sitemap list (${sitemapCache.urls.length} company pages).`);
    return sitemapCache.urls;
  }
  pushLog(job, 'Fetching Screener sitemap index...');
  const indexXml = await politeFetch(SITEMAP_INDEX);
  const children = [...indexXml.matchAll(/<loc>([^<]+)<\/loc>/g)]
    .map((m) => m[1].trim())
    .filter((u) => /sitemap-companies\.xml/i.test(u));
  pushLog(job, `Found ${children.length} company sitemap page(s).`);
  const urls = new Set();
  for (const child of children) {
    const xml = await politeFetch(child);
    for (const m of xml.matchAll(/<loc>([^<]+)<\/loc>/g)) {
      const normalized = normalizeCompanyUrl(m[1]);
      if (normalized) urls.add(normalized);
    }
    pushLog(job, `  ${child}: total ${urls.size} unique company pages`);
  }
  sitemapCache = { at: Date.now(), urls: [...urls] };
  return sitemapCache.urls;
}

// ---------------------------------------------------------------------------
// Combined source support: Screener.in pages + Tickertape bulk API (same table,
// one merged & deduped list)
// ---------------------------------------------------------------------------

const TICKERTAPE_API = 'https://api.tickertape.in/screener/query';
const TICKERTAPE_PROJECT = ['mrktCapf', 'incTrev', 'incNinc', 'balTeq', 'revenue', 'bookValue'];
let lastTickertapeRequestAt = 0;

async function getMetaValue(key) {
  const { rows } = await db._pool.query('SELECT value FROM csr_scan_meta WHERE key = $1', [key]);
  return rows[0]?.value || null;
}

async function setMetaValue(key, value) {
  await db._pool.query(
    `INSERT INTO csr_scan_meta (key, value, updated_at) VALUES ($1, $2, NOW())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
    [key, value],
  );
}

function normalizeCompanyName(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\b(ltd|limited|private|pvt|company|co|corporation|corp|inc|llp|plc)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function fyEndYear(label) {
  if (!label) return null;
  const fy = /^FY(\d{4})-(\d{2})$/i.exec(String(label).trim());
  if (fy) return 2000 + Number(fy[2]);
  const y = /(20\d{2})/.exec(String(label));
  return y ? Number(y[1]) : null;
}

function latestFyLabel(now = new Date()) {
  const endYear = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
  return `FY${endYear - 1}-${String(endYear).slice(-2)}`;
}

function mergeSourceLabels(existing, incoming) {
  const set = new Set(
    String(existing || '')
      .split('+')
      .map((s) => s.trim())
      .filter(Boolean),
  );
  set.add(incoming);
  return [...set].join('+');
}

/** One merged entry point for both sources: returns parsed Tickertape company + eligibility. */
export function parseTickertapeCompany(row) {
  const stock = row?.stock || {};
  const info = stock.info || {};
  const ratios = stock.advancedRatios || {};
  const name = String(info.name || '').trim();
  const symbol = String(info.ticker || '').trim();
  const slug = String(stock.slug || '').trim();
  const url = slug
    ? `https://www.tickertape.in${slug.startsWith('/') ? slug : `/${slug}`}`
    : symbol
      ? `https://www.tickertape.in/stocks/${encodeURIComponent(symbol.toLowerCase())}`
      : null;
  if (!name || !symbol || !url) return null;

  const numOrNull = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
  const turnoverCr = numOrNull(ratios.incTrev ?? ratios.revenue);
  const netProfitCr = numOrNull(ratios.incNinc);
  const netWorthCr = numOrNull(ratios.balTeq ?? ratios.bookValue);
  if (turnoverCr == null && netProfitCr == null && netWorthCr == null) return null;

  let exclusionReason = null;
  if (INACTIVE_NAME_RE.test(name)) exclusionReason = 'Merged / amalgamated / inactive entity';
  else if (NON_COMPANY_NAME_RE.test(name)) exclusionReason = 'Not a company under the Companies Act (Trust / REIT / InvIT / Fund)';

  const assessment = exclusionReason
    ? { eligible: false, eligibility_basis: [], near_eligible: false, near_eligibility_basis: [], years_to_eligibility: null }
    : evaluateEligibility({ turnoverCr, netProfitCr, netWorthCr, history: {} });

  return {
    company_name: name,
    symbol,
    tickertape_url: url,
    financial_year: latestFyLabel(),
    turnover_cr: turnoverCr,
    net_profit_cr: netProfitCr,
    net_worth_cr: netWorthCr,
    data_stale: false,
    exclusion_reason: exclusionReason,
    ...assessment,
  };
}

async function politeTickertapeQuery(offset, count) {
  const min = envInt('TICKERTAPE_MIN_DELAY_MS', 2000, 0, 30000);
  const max = envInt('TICKERTAPE_MAX_DELAY_MS', 3000, min, 60000);
  const delay = min + Math.random() * (max - min);
  const wait = Math.max(0, lastTickertapeRequestAt + delay - Date.now());
  if (wait > 0) await sleep(wait);
  lastTickertapeRequestAt = Date.now();

  const resp = await fetch(TICKERTAPE_API, {
    method: 'POST',
    headers: {
      'User-Agent': USER_AGENT,
      Referer: 'https://www.tickertape.in/',
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'Accept-Language': 'en-IN,en;q=0.9',
    },
    body: JSON.stringify({
      match: {},
      sortBy: 'mrktCapf',
      sortOrder: -1,
      project: TICKERTAPE_PROJECT,
      offset,
      count,
      sids: [],
    }),
    signal: AbortSignal.timeout(30_000),
  });
  if (resp.status === 403 || resp.status === 429) {
    const err = new Error(`Tickertape blocked request (HTTP ${resp.status})`);
    err.blocked = true;
    throw err;
  }
  if (!resp.ok) throw new Error(`Tickertape HTTP ${resp.status}`);
  const json = await resp.json();
  return json?.data || { results: [], stats: {} };
}

async function loadCompanyIndex(ownerUserId) {
  // Only the owner's own pool is indexed, so a scan never picks up (or
  // overwrites) companies scraped by another user.
  const { rows } = await db._pool.query(
    `SELECT id, company_name, symbol, source, financial_year, screener_url, tickertape_url, website
       FROM csr_eligible_companies
      WHERE owner_user_id = $1`,
    [ownerUserId],
  );
  const index = { byId: new Map(), bySymbol: new Map(), byName: new Map() };
  for (const row of rows) addCompanyToIndex(index, row);
  return index;
}

function addCompanyToIndex(index, row) {
  if (!row?.id) return;
  index.byId.set(row.id, { ...(index.byId.get(row.id) || {}), ...row });
  if (row.symbol) index.bySymbol.set(String(row.symbol).trim().toUpperCase(), row.id);
  const n = normalizeCompanyName(row.company_name);
  if (n) index.byName.set(n, row.id);
}

function findIndexedCompany(index, parsed) {
  const sym = String(parsed.symbol || '').trim().toUpperCase();
  if (sym && index.bySymbol.has(sym)) return index.byId.get(index.bySymbol.get(sym));
  const n = normalizeCompanyName(parsed.company_name);
  if (n && index.byName.has(n)) return index.byId.get(index.byName.get(n));
  return null;
}

/**
 * Upsert a company from either source, deduping by symbol / normalized name.
 * A company present in both Screener and Tickertape stays one row with
 * source like "screener.in+tickertape" and source links kept separately.
 */
async function upsertCompanyUnified(index, parsed, sourceName, ownerUserId) {
  const existing = findIndexedCompany(index, parsed);
  const incomingUrl = sourceName === 'tickertape' ? parsed.tickertape_url : parsed.screener_url;
  if (!incomingUrl) throw new Error(`Missing source URL for ${parsed.company_name}`);

  if (!existing) {
    const insertUrl = sourceName === 'tickertape' ? parsed.tickertape_url : parsed.screener_url;
    const inserted = await db._pool.query(
      `INSERT INTO csr_eligible_companies (
         company_name, symbol, screener_url, tickertape_url, website, financial_year, turnover_cr, net_profit_cr,
         net_worth_cr, eligible, eligibility_basis, near_eligible, near_eligibility_basis,
         years_to_eligibility, data_stale, exclusion_reason, source, owner_user_id, fetched_at, updated_at
       ) VALUES (
         $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,NOW(),NOW()
       )
       RETURNING id`,
      [
        parsed.company_name,
        parsed.symbol || null,
        insertUrl,
        sourceName === 'tickertape' ? parsed.tickertape_url : null,
        parsed.website || null,
        parsed.financial_year || null,
        parsed.turnover_cr ?? null,
        parsed.net_profit_cr ?? null,
        parsed.net_worth_cr ?? null,
        Boolean(parsed.eligible),
        parsed.eligibility_basis || [],
        Boolean(parsed.near_eligible),
        parsed.near_eligibility_basis || [],
        parsed.years_to_eligibility ?? null,
        Boolean(parsed.data_stale),
        parsed.exclusion_reason || null,
        sourceName,
        ownerUserId,
      ],
    );
    const newId = inserted.rows[0].id;
    addCompanyToIndex(index, {
      id: newId,
      company_name: parsed.company_name,
      symbol: parsed.symbol || null,
      source: sourceName,
      financial_year: parsed.financial_year || null,
      screener_url: insertUrl,
      tickertape_url: sourceName === 'tickertape' ? parsed.tickertape_url : null,
      website: parsed.website || null,
    });
    return { id: newId, created: true, financialUpdated: true };
  }

  // Existing company: merge source/URLs and only replace financials when incoming data is valid and not older.
  const incomingYear = fyEndYear(parsed.financial_year);
  const existingYear = fyEndYear(existing.financial_year);
  const hasIncomingFinancials =
    parsed.turnover_cr != null || parsed.net_profit_cr != null || parsed.net_worth_cr != null;
  const shouldUpdateFinancials =
    hasIncomingFinancials &&
    !parsed.data_stale &&
    (existingYear == null || incomingYear == null || incomingYear >= existingYear);

  let newScreenerUrl = existing.screener_url;
  let newTickertapeUrl = existing.tickertape_url || null;
  if (sourceName === 'screener.in') {
    if (/tickertape\./i.test(existing.screener_url || '') && !newTickertapeUrl) {
      newTickertapeUrl = existing.screener_url;
    }
    newScreenerUrl = parsed.screener_url;
  } else {
    newTickertapeUrl = parsed.tickertape_url;
  }
  const mergedSource = mergeSourceLabels(existing.source, sourceName);
  const mergedWebsite = existing.website || parsed.website || null;

  const params = [existing.id, parsed.website || null, mergedSource, newScreenerUrl, newTickertapeUrl];
  const sets = [
    'website = COALESCE(website, $2)',
    'source = $3',
    'screener_url = $4',
    'tickertape_url = COALESCE($5, tickertape_url)',
    'fetched_at = NOW()',
    'updated_at = NOW()',
  ];
  if (shouldUpdateFinancials) {
    const add = (value) => {
      params.push(value);
      return `$${params.length}`;
    };
    sets.push(`financial_year = ${add(parsed.financial_year || null)}`);
    sets.push(`turnover_cr = ${add(parsed.turnover_cr ?? null)}`);
    sets.push(`net_profit_cr = ${add(parsed.net_profit_cr ?? null)}`);
    sets.push(`net_worth_cr = ${add(parsed.net_worth_cr ?? null)}`);
    sets.push(`eligible = ${add(Boolean(parsed.eligible))}`);
    sets.push(`eligibility_basis = ${add(parsed.eligibility_basis || [])}`);
    sets.push(`near_eligible = ${add(Boolean(parsed.near_eligible))}`);
    sets.push(`near_eligibility_basis = ${add(parsed.near_eligibility_basis || [])}`);
    sets.push(`years_to_eligibility = ${add(parsed.years_to_eligibility ?? null)}`);
    sets.push(`data_stale = ${add(Boolean(parsed.data_stale))}`);
    sets.push(`exclusion_reason = ${add(parsed.exclusion_reason || null)}`);
  }
  await db._pool.query(`UPDATE csr_eligible_companies SET ${sets.join(', ')} WHERE id = $1`, params);

  addCompanyToIndex(index, {
    id: existing.id,
    source: mergedSource,
    screener_url: newScreenerUrl,
    tickertape_url: newTickertapeUrl,
    website: mergedWebsite,
    financial_year: shouldUpdateFinancials ? parsed.financial_year || existing.financial_year : existing.financial_year,
  });
  return { id: existing.id, created: false, financialUpdated: shouldUpdateFinancials };
}

/** Tickertape phase: bulk API (100 companies/request), top market-cap first, cursor advances per run (per user). */
async function runTickertapePhase(job, index, refreshDays, limit, ownerUserId) {
  const cursorKey = `tickertape_cursor:${ownerUserId}`;
  let cursor = { offset: 0, total: null, completedAt: null };
  try {
    const raw = await getMetaValue(cursorKey);
    if (raw) cursor = { ...cursor, ...JSON.parse(raw) };
  } catch {
    // start fresh
  }

  const completedMs = cursor.completedAt ? Date.parse(cursor.completedAt) : 0;
  const fresh =
    completedMs && refreshDays > 0 && Date.now() - completedMs < refreshDays * 86400000;
  if (fresh) {
    pushLog(job, 'Tickertape: list is fresh (checked within refresh window) — skipping.');
    return { processed: 0, eligible: 0, near: 0 };
  }
  if (refreshDays === 0 || (completedMs && !fresh)) {
    // Full refresh / old completed list: start from the top again.
    cursor = { offset: 0, total: cursor.total || null, completedAt: null };
  }
  if (cursor.total && cursor.offset >= cursor.total) {
    cursor = { offset: 0, total: cursor.total, completedAt: null };
  }

  let remaining = limit > 0 ? limit : Infinity;
  let offset = cursor.offset || 0;
  let processed = 0;
  let eligible = 0;
  let near = 0;

  pushLog(
    job,
    `Tickertape: loading listed companies from offset ${offset} (${limit > 0 ? `max ${limit}` : 'all'})...`,
  );

  while (remaining > 0) {
    const count = Math.min(100, remaining === Infinity ? 100 : remaining);
    const data = await politeTickertapeQuery(offset, count);
    const results = Array.isArray(data.results) ? data.results : [];
    const total = Number(data.stats?.count) || cursor.total || null;
    if (!results.length) break;

    for (const row of results) {
      const parsed = parseTickertapeCompany(row);
      if (!parsed) continue;
      await upsertCompanyUnified(index, parsed, 'tickertape', ownerUserId);
      processed += 1;
      if (parsed.eligible) eligible += 1;
      else if (parsed.near_eligible) near += 1;
      remaining -= 1;
    }
    offset += results.length;
    if (total) cursor.total = total;
    pushLog(
      job,
      `Tickertape: ${Math.min(offset, total || offset)}/${total || '?'} companies loaded (eligible +${eligible}, soon +${near})`,
    );
    if (results.length < count) break;
    if (total && offset >= total) break;
    if (remaining <= 0) break;
  }

  cursor.offset = offset;
  cursor.completedAt = cursor.total && offset >= cursor.total ? new Date().toISOString() : null;
  await setMetaValue(cursorKey, JSON.stringify(cursor));
  return { processed, eligible, near };
}

/** Fetch one company page (server-rendered HTML, plain polite HTTP). */
async function fetchCompanyHtml(url) {
  return politeFetch(url);
}

// ---------------------------------------------------------------------------
// Job control
// ---------------------------------------------------------------------------

/** Live scan job for one user (ownerUserId). Other users never see it. */
export function getScreenerJob(ownerUserId) {
  const job = scanJobs.get(ownerKey(ownerUserId));
  if (!job) return { status: 'idle', log: [] };
  const { cancelRequested: _cancel, ownerUserId: _owner, user: _user, ...rest } = job;
  return { ...rest, log: [...job.log] };
}

export function stopScreenerSync(ownerUserId) {
  const job = scanJobs.get(ownerKey(ownerUserId));
  if (job && job.status === 'running') {
    job.cancelRequested = true;
    pushLog(job, 'Stop requested; finishing current request...');
    return true;
  }
  return false;
}

export async function startScreenerSync({ limit, refreshDays, ownerUserId, folderId, user } = {}) {
  const owner = ownerKey(ownerUserId);
  if (!owner) throw Object.assign(new Error('A signed-in user is required to run a scan.'), { status: 400 });
  const existing = scanJobs.get(owner);
  if (existing && existing.status === 'running') {
    return { started: false, job: getScreenerJob(owner) };
  }

  // Destination folder: scanned eligible/soon-eligible companies are auto-saved
  // here (deduped like AI Scrapper) after the scan and after email lookup.
  let autoFolderId = null;
  if (folderId !== undefined && folderId !== null && String(folderId).trim() !== '') {
    const id = String(folderId).trim();
    if (!UUID_RE.test(id)) throw Object.assign(new Error('Invalid folder id.'), { status: 400 });
    const folderRes = await db._pool.query(
      "SELECT id, name, owner_user_id FROM extractor_folders WHERE id = $1 AND workspace_id = 'default'",
      [id],
    );
    const folder = folderRes.rows[0] || null;
    if (!folder) throw Object.assign(new Error('Folder not found.'), { status: 404 });
    const restrictedOwner = await extractorOwnerScope(user);
    if (restrictedOwner && String(folder.owner_user_id || '') !== String(restrictedOwner)) {
      throw Object.assign(new Error('Folder not found.'), { status: 404 });
    }
    autoFolderId = folder.id;
  }

  // limit 0 = all companies in the sitemap; default 25 for a quick run.
  const rawLimit = limit === undefined || limit === null || limit === '' ? 25 : Number(limit);
  const maxCompanies = Number.isFinite(rawLimit) ? Math.max(0, Math.min(20000, Math.round(rawLimit))) : 25;
  const refresh = clampInt(refreshDays, 7, 0, 365);

  const job = {
    ownerUserId: owner,
    folderId: autoFolderId,
    user: user
      ? { id: owner, role: user.role, email: user.email, name: user.name, department: user.department }
      : { id: owner },
    status: 'running',
    startedAt: new Date().toISOString(),
    finishedAt: null,
    limit: maxCompanies || null,
    refreshDays: refresh,
    total: 0,
    processed: 0,
    eligible: 0,
    near: 0,
    failed: 0,
    skipped: 0,
    log: [],
    error: null,
    cancelRequested: false,
    autoSave: null,
  };
  scanJobs.set(owner, job);
  const minDelay = envInt('SCREENER_MIN_DELAY_MS', 4000, 0, 60000);
  const maxDelay = envInt('SCREENER_MAX_DELAY_MS', 6000, minDelay, 120000);
  pushLog(
    job,
    `Starting your private Screener scan (limit=${maxCompanies || 'all'}, refreshDays=${refresh}, delay ${(minDelay / 1000).toFixed(1)}-${(maxDelay / 1000).toFixed(1)}s)...`,
  );
  if (autoFolderId) pushLog(job, 'Results will auto-save into your selected folder (one deduped lead per company).');

  void runScreenerJob(job, maxCompanies, refresh, owner);
  return { started: true, job: getScreenerJob(owner) };
}

async function runScreenerJob(job, maxCompanies, refreshDays, ownerUserId) {
  try {
    const index = await loadCompanyIndex(ownerUserId);

    // Phase 1: Tickertape bulk list (same scan/run; top market-cap first, cursor advances).
    let tt = { processed: 0, eligible: 0, near: 0 };
    try {
      tt = await runTickertapePhase(job, index, refreshDays, maxCompanies, ownerUserId);
    } catch (err) {
      if (err.blocked) {
        job.status = 'failed';
        job.error = `${err.message}. Stopped so the site can cool down; progress is saved — try again later.`;
        job.finishedAt = new Date().toISOString();
        pushLog(job, job.error);
        return;
      }
      job.failed += 1;
      pushLog(job, `Tickertape skipped: ${err.message}`);
    }
    job.processed = tt.processed;
    job.eligible = tt.eligible;
    job.near = tt.near;

    // Phase 2: Screener company pages (same merged list, deduped by symbol/name).
    const allUrls = await discoverCompanyUrls(job);
    let targets = allUrls;

    if (refreshDays > 0) {
      const cutoff = new Date(Date.now() - refreshDays * 86400000).toISOString();
      const { rows } = await db._pool.query(
        'SELECT screener_url FROM csr_eligible_companies WHERE owner_user_id = $1 AND fetched_at >= $2',
        [ownerUserId, cutoff],
      );
      const fresh = new Set(rows.map((r) => r.screener_url));
      targets = targets.filter((u) => !fresh.has(u));
      job.skipped = allUrls.length - targets.length;
      if (job.skipped) pushLog(job, `Skipping ${job.skipped} Screener pages refreshed within ${refreshDays} day(s).`);
    }

    if (maxCompanies > 0) targets = targets.slice(0, maxCompanies);
    job.total = job.processed + targets.length;
    pushLog(job, `Screener: checking ${targets.length} company page(s)...`);
    if (!targets.length) {
      await queueAutoEmailLookup(job, ownerUserId);
      job.status = 'done';
      job.finishedAt = new Date().toISOString();
      pushLog(job, `Done. Checked ${job.processed}, eligible ${job.eligible}, soon-eligible ${job.near}, failed ${job.failed}, skipped ${job.skipped}.`);
      return;
    }

    for (let i = 0; i < targets.length; i += 1) {
      if (job.cancelRequested) {
        job.status = 'stopped';
        job.finishedAt = new Date().toISOString();
        pushLog(job, `Stopped by user after ${job.processed} companies. Progress saved.`);
        return;
      }
      const url = targets[i];
      try {
        const html = await fetchCompanyHtml(url);
        const parsed = parseScreenerCompanyPage(html, url);
        if (!parsed.company_name || parsed.turnover_cr == null && parsed.net_profit_cr == null && parsed.net_worth_cr == null) {
          throw new Error('financial tables not found on page');
        }
        await upsertCompanyUnified(index, parsed, 'screener.in', ownerUserId);
        job.processed += 1;
        if (parsed.eligible) job.eligible += 1;
        if (parsed.near_eligible) job.near += 1;
        const fmt = (n) => (n == null ? 'n/a' : `${Math.round(n).toLocaleString('en-IN')} Cr`);
        const statusLabel = parsed.exclusion_reason
          ? `EXCLUDED (${parsed.exclusion_reason})`
          : parsed.eligible
            ? `ELIGIBLE (${parsed.eligibility_basis.join(' + ')})`
            : parsed.near_eligible
              ? `SOON (${parsed.near_eligibility_basis.join(' ; ')})`
              : 'not eligible';
        pushLog(
          job,
          `[${i + 1}/${targets.length}] ${parsed.company_name} (${parsed.symbol || '?'}) ` +
            `Turnover ${fmt(parsed.turnover_cr)} | Net Profit ${fmt(parsed.net_profit_cr)} | Net Worth ${fmt(parsed.net_worth_cr)} — ${statusLabel}`,
        );
      } catch (err) {
        if (err.blocked) {
          job.status = 'failed';
          job.error = `${err.message}. Stopped so the site can cool down; progress is saved — try again later.`;
          job.finishedAt = new Date().toISOString();
          pushLog(job, job.error);
          return;
        }
        job.failed += 1;
        pushLog(job, `[${i + 1}/${targets.length}] FAILED ${url}: ${err.message}`);
      }
    }

    // Automatically find emails + mobiles for companies that became newly eligible in this scan.
    await queueAutoEmailLookup(job, ownerUserId);

    job.status = 'done';
    job.finishedAt = new Date().toISOString();
    pushLog(job, `Done. Checked ${job.processed}, eligible ${job.eligible}, soon-eligible ${job.near}, failed ${job.failed}, skipped ${job.skipped}.`);
  } catch (err) {
    job.status = 'failed';
    job.error = err?.message || 'Screener scan failed';
    job.finishedAt = new Date().toISOString();
    pushLog(job, `Failed: ${job.error}`);
  } finally {
    // Every scan (done / stopped / failed) auto-saves its results into the
    // folder chosen for the run — deduped on every run, like AI Scrapper.
    // Keep the job in 'running' until the save finishes so the UI's next poll
    // already sees the filed companies.
    const finalStatus = job.status;
    job.status = 'running';
    try {
      await autoSaveJobFolder(job, finalStatus === 'done' ? 'scan finished' : `scan ${finalStatus || 'ended'}`);
    } finally {
      job.status = finalStatus;
    }
  }
}

/**
 * Auto-save the owner's eligible + soon-eligible companies that are not yet in a
 * folder into the job's chosen folder. Runs on every scan and again after the
 * automatic email lookup; saveScreenerCompaniesToFolder dedupes every time (one
 * lead per company — duplicates / already-saved companies are skipped).
 * Auto-saves for the same owner are chained so scans and email lookup never
 * race each other.
 */
async function autoSaveJobFolder(job, trigger) {
  if (!job?.folderId || !job?.ownerUserId) return null;
  const key = ownerKey(job.ownerUserId);
  const previous = autoSaveChains.get(key) || Promise.resolve();
  const run = previous.catch(() => {}).then(async () => {
    try {
      const result = await saveScreenerCompaniesToFolder({
        folderId: job.folderId,
        scope: 'all',
        user: job.user || { id: job.ownerUserId },
      });
      const parts = [];
      if (result.companiesSaved) parts.push(`${result.companiesSaved} saved to "${result.folder.name}"`);
      if (result.duplicates) parts.push(`${result.duplicates} duplicate skipped`);
      if (result.skipped) parts.push(`${result.skipped} skipped without contact`);
      if (parts.length) pushLog(job, `Auto-save (${trigger}): ${parts.join(', ')}.`);
      job.autoSave = {
        saved: result.companiesSaved,
        duplicates: result.duplicates,
        skipped: result.skipped,
        folder: result.folder,
        at: new Date().toISOString(),
      };
    } catch (err) {
      pushLog(job, `Auto-save failed: ${err?.message || err}`);
    }
  });
  autoSaveChains.set(key, run);
  try {
    await run;
  } finally {
    if (autoSaveChains.get(key) === run) autoSaveChains.delete(key);
  }
  return job.autoSave || null;
}

/** After an automatic email lookup finishes, push the newly enriched companies to the scan's folder. */
async function autoSaveAfterEmailLookup(ownerUserId) {
  const scanJob = scanJobs.get(ownerKey(ownerUserId));
  if (!scanJob?.folderId) return null;
  return autoSaveJobFolder(scanJob, 'email lookup finished');
}

// ---------------------------------------------------------------------------
// Query helpers
// ---------------------------------------------------------------------------

function formatPhone(digits) {
  const d = String(digits || '').replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('91')) return `+91 ${d.slice(2, 7)} ${d.slice(7)}`;
  return d ? `+${d}` : '';
}

// Every count is for ONE user's own scraped companies (saved in a folder or
// not). Top-level fields = all time; summary.today = scraped today (IST day).
const TODAY_IST_SQL = `(date_trunc('day', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata')`;

const SCREENER_SUMMARY_SQL = `SELECT COUNT(*)::int AS total,
       COUNT(*) FILTER (WHERE eligible)::int AS eligible,
       COUNT(*) FILTER (WHERE eligible = FALSE AND near_eligible = TRUE)::int AS near_eligible,
       COUNT(*) FILTER (WHERE eligible OR near_eligible)::int AS target_total,
       COUNT(*) FILTER (WHERE (eligible OR near_eligible) AND cardinality(company_emails) > 0)::int AS with_email,
       COALESCE(SUM(cardinality(company_emails)) FILTER (WHERE eligible OR near_eligible), 0)::int AS emails_total,
       COUNT(*) FILTER (WHERE (eligible OR near_eligible) AND cardinality(phones) > 0)::int AS with_phone,
       COUNT(*) FILTER (WHERE (eligible OR near_eligible) AND EXISTS (
         SELECT 1
           FROM unnest(phones) AS p(digits)
           JOIN extractor_leads l
             ON l.workspace_id = 'default'
            AND l.whatsapp_valid IS TRUE
            AND l.phone_e164 IS NOT NULL
            AND regexp_replace(l.phone_e164, '[^0-9]', '', 'g') = regexp_replace(p.digits, '[^0-9]', '', 'g')
       ))::int AS whatsapp_valid,
       COUNT(*) FILTER (WHERE created_at >= ${TODAY_IST_SQL})::int AS today_total,
       COUNT(*) FILTER (WHERE created_at >= ${TODAY_IST_SQL} AND eligible)::int AS today_eligible,
       COUNT(*) FILTER (WHERE created_at >= ${TODAY_IST_SQL} AND eligible = FALSE AND near_eligible = TRUE)::int AS today_near_eligible,
       COUNT(*) FILTER (WHERE created_at >= ${TODAY_IST_SQL} AND (eligible OR near_eligible))::int AS today_target_total,
       COUNT(*) FILTER (WHERE created_at >= ${TODAY_IST_SQL} AND (eligible OR near_eligible) AND cardinality(company_emails) > 0)::int AS today_with_email,
       COALESCE(SUM(cardinality(company_emails)) FILTER (WHERE created_at >= ${TODAY_IST_SQL} AND (eligible OR near_eligible)), 0)::int AS today_emails_total,
       COUNT(*) FILTER (WHERE created_at >= ${TODAY_IST_SQL} AND (eligible OR near_eligible) AND cardinality(phones) > 0)::int AS today_with_phone,
       COUNT(*) FILTER (WHERE created_at >= ${TODAY_IST_SQL} AND (eligible OR near_eligible) AND EXISTS (
         SELECT 1
           FROM unnest(phones) AS p(digits)
           JOIN extractor_leads l
             ON l.workspace_id = 'default'
            AND l.whatsapp_valid IS TRUE
            AND l.phone_e164 IS NOT NULL
            AND regexp_replace(l.phone_e164, '[^0-9]', '', 'g') = regexp_replace(p.digits, '[^0-9]', '', 'g')
       ))::int AS today_whatsapp_valid,
       MAX(fetched_at) AS last_fetched
  FROM csr_eligible_companies
 WHERE owner_user_id = $1`;

const ZERO_SUMMARY = {
  total: 0,
  eligible: 0,
  near_eligible: 0,
  target_total: 0,
  with_email: 0,
  emails_total: 0,
  with_phone: 0,
  whatsapp_valid: 0,
  last_fetched: null,
};

export async function getScreenerSummary(ownerUserId) {
  const owner = ownerKey(ownerUserId);
  const { rows } = await db._pool.query(SCREENER_SUMMARY_SQL, [owner]);
  const row = rows[0];
  if (!row) {
    return { ...ZERO_SUMMARY, today: { ...ZERO_SUMMARY, last_fetched: undefined } };
  }
  return {
    total: row.total || 0,
    eligible: row.eligible || 0,
    near_eligible: row.near_eligible || 0,
    target_total: row.target_total || 0,
    with_email: row.with_email || 0,
    emails_total: row.emails_total || 0,
    with_phone: row.with_phone || 0,
    whatsapp_valid: row.whatsapp_valid || 0,
    last_fetched: row.last_fetched || null,
    today: {
      total: row.today_total || 0,
      eligible: row.today_eligible || 0,
      near_eligible: row.today_near_eligible || 0,
      target_total: row.today_target_total || 0,
      with_email: row.today_with_email || 0,
      emails_total: row.today_emails_total || 0,
      with_phone: row.today_with_phone || 0,
      whatsapp_valid: row.today_whatsapp_valid || 0,
    },
  };
}

export async function getScreenerOverview({ ownerUserId } = {}) {
  const owner = ownerKey(ownerUserId);
  const selectColumns = `id, company_name, symbol, screener_url, tickertape_url, source, website, company_emails, phones, email_source,
            email_checked_at, financial_year, turnover_cr, net_profit_cr,
            net_worth_cr, eligible, eligibility_basis, near_eligible, near_eligibility_basis,
            years_to_eligibility, fetched_at, created_at, folder_id, folder_saved_at`;
  const { rows: companies } = await db._pool.query(
    `SELECT ${selectColumns}
       FROM csr_eligible_companies
      WHERE owner_user_id = $1 AND eligible = TRUE
      ORDER BY turnover_cr DESC NULLS LAST, net_profit_cr DESC NULLS LAST, company_name ASC`,
    [owner],
  );
  const { rows: nearCompanies } = await db._pool.query(
    `SELECT ${selectColumns}
       FROM csr_eligible_companies
      WHERE owner_user_id = $1 AND eligible = FALSE AND near_eligible = TRUE
      ORDER BY years_to_eligibility ASC NULLS LAST,
               turnover_cr DESC NULLS LAST, net_profit_cr DESC NULLS LAST, company_name ASC`,
    [owner],
  );
  return {
    companies,
    near_companies: nearCompanies,
    summary: await getScreenerSummary(owner),
    thresholds: CSR_THRESHOLDS,
    job: getScreenerJob(owner),
    email_job: getScreenerEmailJob(owner),
  };
}

// ---------------------------------------------------------------------------
// Email discovery for eligible / soon-eligible companies
// ---------------------------------------------------------------------------

const SEARCH_SKIP_HOST_RE =
  /(duckduckgo|wikipedia|linkedin|facebook|twitter|x\.com|instagram|youtube|bseindia|nseindia|screener|moneycontrol|economictimes|indiatimes|zaubacorp|tofler|glassdoor|ambitionbox|crunchbase|bloomberg|reuters|google|amazon|flipkart|justdial|indiamart|tradeindia|thecompanycheck|falconebiz)/i;

export function getScreenerEmailJob(ownerUserId) {
  const job = emailJobs.get(ownerKey(ownerUserId));
  if (!job) return { status: 'idle', log: [] };
  const { cancelRequested: _cancel, ownerUserId: _owner, ...rest } = job;
  return { ...rest, log: [...job.log] };
}

export function stopScreenerEmailJob(ownerUserId) {
  const job = emailJobs.get(ownerKey(ownerUserId));
  if (job && job.status === 'running') {
    job.cancelRequested = true;
    pushLog(job, 'Stop requested; finishing current company...');
    return true;
  }
  return false;
}

/** Called when a scan finishes: automatically look up emails/mobiles for that user's newly eligible companies. */
async function queueAutoEmailLookup(afterJob, ownerUserId) {
  const owner = ownerKey(ownerUserId);
  const running = emailJobs.get(owner);
  if (running && running.status === 'running') return;
  try {
    const { rows } = await db._pool.query(
      `SELECT COUNT(*)::int AS pending
         FROM csr_eligible_companies
        WHERE owner_user_id = $1
          AND (eligible = TRUE OR near_eligible = TRUE)
          AND email_checked_at IS NULL`,
      [owner],
    );
    const pending = rows[0]?.pending || 0;
    if (!pending) return;
    pushLog(
      afterJob,
      `Finding emails + mobiles automatically for ${pending} newly eligible/soon-eligible compan${pending === 1 ? 'y' : 'ies'}...`,
    );
    startScreenerEmailEnrichment({ limit: 0, recheck: false, ownerUserId: owner });
  } catch (err) {
    pushLog(afterJob, `Automatic email lookup could not start: ${err.message}`);
  }
}

export function startScreenerEmailEnrichment({ limit, recheck, ownerUserId } = {}) {
  const owner = ownerKey(ownerUserId);
  if (!owner) throw Object.assign(new Error('A signed-in user is required to look up emails.'), { status: 400 });
  const existing = emailJobs.get(owner);
  if (existing && existing.status === 'running') {
    return { started: false, job: getScreenerEmailJob(owner) };
  }
  const raw = limit === undefined || limit === null || limit === '' ? 25 : Number(limit);
  const maxCompanies = Number.isFinite(raw) ? Math.max(0, Math.min(5000, Math.round(raw))) : 25;
  const recheckAll = Boolean(recheck);

  const job = {
    ownerUserId: owner,
    status: 'running',
    startedAt: new Date().toISOString(),
    finishedAt: null,
    limit: maxCompanies || null,
    recheck: recheckAll,
    total: 0,
    processed: 0,
    found: 0,
    failed: 0,
    log: [],
    error: null,
    cancelRequested: false,
  };
  emailJobs.set(owner, job);
  pushLog(job, `Starting email lookup for eligible/soon-eligible companies (limit=${maxCompanies || 'all'}, recheck=${recheckAll})...`);
  void runScreenerEmailJob(job, maxCompanies, recheckAll, owner);
  return { started: true, job: getScreenerEmailJob(owner) };
}

function ddgDecodeHref(href) {
  try {
    const u = new URL(href);
    if (/duckduckgo\.com$/i.test(u.hostname) && u.pathname.startsWith('/l/')) {
      const target = u.searchParams.get('uddg');
      if (target) return decodeURIComponent(target);
    }
    return href;
  } catch {
    return null;
  }
}

function pickSearchWebsite(page) {
  for (const link of page?.links || []) {
    const href = ddgDecodeHref(link.href || '');
    if (!href || !/^https?:\/\//i.test(href)) continue;
    try {
      const u = new URL(href);
      if (SEARCH_SKIP_HOST_RE.test(u.hostname)) continue;
      return u.origin;
    } catch {
      // ignore
    }
  }
  return null;
}

/** Fallback website lookup through DuckDuckGo when Screener has no website link. */
async function findWebsiteBySearch(companyName) {
  const searchUrl = 'https://html.duckduckgo.com/html/?q=' + encodeURIComponent(`${companyName} official website`);
  // Plain HTTP first: fast and reliable. Ego browser is only a fallback.
  try {
    const page = await fetchPage(searchUrl, { mode: 'http' });
    const site = pickSearchWebsite(page);
    if (site) return site;
  } catch {
    // fall through to ego fallback
  }
  const egoPath = findEgoBrowser();
  if (!egoPath) return null;
  try {
    const page = await fetchPage(searchUrl, { mode: 'ego', egoPath });
    return pickSearchWebsite(page);
  } catch {
    return null;
  }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const UPSERT_FOLDER_LEAD_SQL = `INSERT INTO extractor_leads (
    workspace_id, entity_type, display_name, category_label, website, email,
    phone_e164, phone_raw, phone_line_type, source_names, source_url,
    captured_at, verification_status, lead_status, last_fetched_at,
    email_status, email_checked_at, email_valid, email_validated_at, email_validation_reason,
    row_hash, folder_id, owner_user_id, first_batch_id, last_batch_id
  ) VALUES (
    'default', 'company', $1, $2, $3, $4,
    $5, $6, $7, $8, $9,
    NOW(), 'format_valid', 'new', NOW(),
    $10, NOW(), $11, NOW(), $12,
    $13, $14, $15, 'screener', 'screener'
  )
  ON CONFLICT (row_hash) DO UPDATE SET
    display_name = EXCLUDED.display_name,
    category_label = EXCLUDED.category_label,
    website = COALESCE(EXCLUDED.website, extractor_leads.website),
    email = COALESCE(EXCLUDED.email, extractor_leads.email),
    phone_e164 = COALESCE(EXCLUDED.phone_e164, extractor_leads.phone_e164),
    phone_raw = COALESCE(EXCLUDED.phone_raw, extractor_leads.phone_raw),
    phone_line_type = COALESCE(EXCLUDED.phone_line_type, extractor_leads.phone_line_type),
    source_names = (
      SELECT array_agg(DISTINCT n)
        FROM unnest(COALESCE(extractor_leads.source_names, '{}') || COALESCE(EXCLUDED.source_names, '{}')) AS n
    ),
    source_url = EXCLUDED.source_url,
    last_fetched_at = NOW(),
    email_status = COALESCE(EXCLUDED.email_status, extractor_leads.email_status),
    email_checked_at = COALESCE(EXCLUDED.email_checked_at, extractor_leads.email_checked_at),
    email_valid = COALESCE(EXCLUDED.email_valid, extractor_leads.email_valid),
    email_validated_at = COALESCE(EXCLUDED.email_validated_at, extractor_leads.email_validated_at),
    email_validation_reason = COALESCE(EXCLUDED.email_validation_reason, extractor_leads.email_validation_reason),
    folder_id = EXCLUDED.folder_id,
    owner_user_id = COALESCE(EXCLUDED.owner_user_id, extractor_leads.owner_user_id),
    last_batch_id = EXCLUDED.last_batch_id,
    updated_at = NOW()
  RETURNING id`;

async function upsertFolderLead(row) {
  const params = [
    row.displayName,
    row.categoryLabel,
    row.website || null,
    row.email || null,
    row.phoneE164 || null,
    row.phoneRaw || null,
    row.phoneE164 ? 'mobile' : null,
    ['Screener CSR'],
    row.sourceUrl || null,
    row.email ? 'found' : 'pending',
    row.email ? true : null,
    row.email ? 'Public company email (Screener CSR)' : null,
    row.rowHash,
    row.folderId,
    row.ownerUserId || null,
  ];
  try {
    const res = await db._pool.query(UPSERT_FOLDER_LEAD_SQL, params);
    return { id: res.rows[0]?.id, withPhone: Boolean(row.phoneE164) };
  } catch (err) {
    // Phone already belongs to another lead under the unique phone index:
    // keep the company lead (email + name) but drop the conflicting phone.
    if (err?.code === '23505' && row.phoneE164) {
      params[4] = null;
      params[5] = null;
      params[6] = null;
      const res = await db._pool.query(UPSERT_FOLDER_LEAD_SQL, params);
      return { id: res.rows[0]?.id, withPhone: false };
    }
    throw err;
  }
}

/** Stable company identity used to dedupe CSR leads across scans and user pools. */
function csrCompanyKey(name) {
  return normalizeCompanyName(name) || String(name || '').trim().toLowerCase();
}

/** Fill missing website/email/phone on an already-saved CSR folder lead. */
async function enrichSavedCsrLead(existing, { email, phoneDigits, website } = {}) {
  if (!existing?.id) return;
  const nextWebsite = website && !String(existing.website || '').trim() ? website : null;
  if (nextWebsite) {
    await db._pool.query(
      `UPDATE extractor_leads
          SET website = COALESCE(NULLIF(website, ''), $2), updated_at = NOW()
        WHERE id = $1`,
      [existing.id, nextWebsite],
    );
    existing.website = nextWebsite;
  }
  if (email && !String(existing.email || '').trim()) {
    const res = await db._pool.query(
      `UPDATE extractor_leads
          SET email = $2, email_status = 'found', email_checked_at = NOW(),
              email_valid = TRUE, email_validated_at = NOW(),
              email_validation_reason = 'Public company email (Screener CSR)', updated_at = NOW()
        WHERE id = $1 AND (email IS NULL OR btrim(email) = '')`,
      [existing.id, email],
    );
    if (res.rowCount) existing.email = email;
  }
  if (phoneDigits && !existing.phone_digits) {
    try {
      const res = await db._pool.query(
        `UPDATE extractor_leads
            SET phone_e164 = $2, phone_raw = $3, phone_line_type = 'mobile', updated_at = NOW()
          WHERE id = $1 AND COALESCE(phone_e164, '') = ''`,
        [existing.id, `+91${phoneDigits.slice(2)}`, `+91 ${phoneDigits.slice(2, 7)} ${phoneDigits.slice(7)}`],
      );
      if (res.rowCount) existing.phone_digits = phoneDigits;
    } catch (err) {
      if (err?.code !== '23505') throw err;
    }
  }
}

/** After email lookup finds contacts, push them onto the company's saved folder lead. */
async function updateSavedCsrLeadContacts(companyName, emails, phones, website = null) {
  const key = csrCompanyKey(companyName);
  if (!key) return;
  const email = (emails || []).map((e) => String(e).trim().toLowerCase()).find(Boolean) || null;
  const phoneDigits = (phones || [])
    .map((p) => String(p).replace(/\D/g, ''))
    .find((p) => /^91[6-9]\d{9}$/.test(p)) || '';
  if (!email && !phoneDigits && !website) return;
  const rowHash = crypto.createHash('sha1').update(`screener-csr:${key}`).digest('hex').slice(0, 16);
  const { rows } = await db._pool.query(
    `SELECT id, email, phone_e164, website,
            regexp_replace(COALESCE(phone_e164, ''), '[^0-9]', '', 'g') AS phone_digits
       FROM extractor_leads
      WHERE row_hash = $1
        AND 'Screener CSR' = ANY(COALESCE(source_names, '{}'))
      LIMIT 1`,
    [rowHash],
  );
  if (rows[0]) await enrichSavedCsrLead(rows[0], { email, phoneDigits, website });
}

/**
 * Copy eligible / soon-eligible Screener companies into an extractor folder
 * (the same folder system Bulk Email "Saved Leads" and Bulk WhatsApp read).
 *
 * One lead per company (like AI Scrapper): the primary email and first free
 * mobile number are attached. A company already saved to ANY folder (or with a
 * mobile number already on another lead) is skipped as a duplicate — never
 * added again. Saved and duplicate companies leave the scraped list.
 */
export async function saveScreenerCompaniesToFolder({ folderId, folderName, ids, scope = 'eligible', user } = {}) {
  const creator = user?.email || user?.name || user?.id || null;
  const ownerUserId = ownerIdOf(user);
  if (!ownerUserId) throw Object.assign(new Error('A signed-in user is required to save companies.'), { status: 400 });
  const restrictedOwner = await extractorOwnerScope(user);

  let folder = null;
  if (folderId) {
    const id = String(folderId).trim();
    if (!UUID_RE.test(id)) throw Object.assign(new Error('Invalid folder id.'), { status: 400 });
    const res = await db._pool.query(
      "SELECT id, name, owner_user_id FROM extractor_folders WHERE id = $1 AND workspace_id = 'default'",
      [id],
    );
    folder = res.rows[0] || null;
    if (!folder) throw Object.assign(new Error('Folder not found.'), { status: 404 });
    if (restrictedOwner && String(folder.owner_user_id || '') !== String(restrictedOwner)) {
      throw Object.assign(new Error('Folder not found.'), { status: 404 });
    }
  } else {
    const name = String(folderName || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    if (!name) throw Object.assign(new Error('Choose a folder or enter a new folder name.'), { status: 400 });
    try {
      const created = await db._pool.query(
        `INSERT INTO extractor_folders (workspace_id, name, created_by, owner_user_id)
         VALUES ('default', $1, $2, $3) RETURNING id, name, owner_user_id`,
        [name, creator, ownerUserId],
      );
      folder = created.rows[0];
    } catch (err) {
      if (err?.code !== '23505') throw err;
      const existing = await db._pool.query(
        `SELECT id, name, owner_user_id FROM extractor_folders
          WHERE workspace_id = 'default' AND lower(name) = lower($1)
            AND ($2::text IS NULL OR owner_user_id = $2)
          LIMIT 1`,
        [name, ownerUserId],
      );
      folder = existing.rows[0];
      if (!folder) throw Object.assign(new Error(`A folder named "${name}" already exists.`), { status: 409 });
    }
  }

  // Only the caller's own scraped companies that are not already filed in a
  // folder can be saved here — once saved, they leave the scraped list.
  let companies;
  if (Array.isArray(ids) && ids.length) {
    const cleanIds = ids.filter((id) => typeof id === 'string' && UUID_RE.test(id));
    if (!cleanIds.length) throw Object.assign(new Error('No valid company ids selected.'), { status: 400 });
    const res = await db._pool.query(
      `SELECT id, company_name, website, company_emails, phones, screener_url, eligible
         FROM csr_eligible_companies
        WHERE id = ANY($1::uuid[]) AND owner_user_id = $2 AND folder_id IS NULL`,
      [cleanIds, ownerUserId],
    );
    companies = res.rows;
  } else {
    const where =
      scope === 'near'
        ? 'eligible = FALSE AND near_eligible = TRUE'
        : scope === 'all'
          ? '(eligible = TRUE OR near_eligible = TRUE)'
          : 'eligible = TRUE';
    const res = await db._pool.query(
      `SELECT id, company_name, website, company_emails, phones, screener_url, eligible
         FROM csr_eligible_companies
        WHERE ${where} AND owner_user_id = $1 AND folder_id IS NULL
        ORDER BY eligible DESC, turnover_cr DESC NULLS LAST`,
      [ownerUserId],
    );
    companies = res.rows;
  }

  let companiesSaved = 0;
  let savedRows = 0;
  let phoneLeads = 0;
  let skipped = 0;
  let duplicates = 0;
  const savedCompanyIds = [];
  const duplicateCompanyIds = [];
  const folderOwner = folder.owner_user_id || ownerUserId;

  // Dedupe like AI Scrapper: a company already saved to any folder (from any
  // user pool) is skipped, and a mobile number already on another saved lead is
  // never attached twice. Every eligible/soon-eligible company still gets one
  // lead (even before email/mobile lookup finds contacts) so the folder count
  // matches the scraped list; contacts are filled in on later enrichment.
  const existingLeads = await db._pool.query(
    `SELECT id, display_name, folder_id, email, phone_e164,
            regexp_replace(COALESCE(phone_e164, ''), '[^0-9]', '', 'g') AS phone_digits
       FROM extractor_leads
      WHERE workspace_id = 'default'
        AND 'Screener CSR' = ANY(COALESCE(source_names, '{}'))`,
  );
  const existingByName = new Map();
  const existingPhones = new Set();
  for (const row of existingLeads.rows) {
    const key = csrCompanyKey(row.display_name);
    if (key && !existingByName.has(key)) existingByName.set(key, row);
    if (row.phone_digits) existingPhones.add(row.phone_digits);
  }
  const seenKeys = new Set();

  for (const company of companies) {
    const key = csrCompanyKey(company.company_name);
    const email = (company.company_emails || [])
      .map((e) => String(e).trim().toLowerCase())
      .find(Boolean) || null;
    const phones = [...new Set(
      (company.phones || [])
        .map((p) => String(p).replace(/\D/g, ''))
        .filter((p) => /^91[6-9]\d{9}$/.test(p)),
    )];
    const phoneDigits = phones.find((p) => !existingPhones.has(p)) || '';
    const existing = existingByName.get(key);
    if (!key || existing || seenKeys.has(key)) {
      duplicates += 1;
      duplicateCompanyIds.push(company.id);
      if (existing?.id) {
        await enrichSavedCsrLead(existing, { email, phoneDigits });
        existingPhones.add(phoneDigits);
      }
      continue;
    }

    // Identity-based key: the same company never gets a second lead row.
    const rowHash = crypto.createHash('sha1').update(`screener-csr:${key}`).digest('hex').slice(0, 16);
    const phoneE164 = phoneDigits ? `+91${phoneDigits.slice(2)}` : null;
    const phoneRaw = phoneDigits ? `+91 ${phoneDigits.slice(2, 7)} ${phoneDigits.slice(7)}` : null;
    const res = await upsertFolderLead({
      displayName: company.company_name,
      categoryLabel: company.eligible ? 'CSR Eligible' : 'CSR Soon Eligible',
      website: company.website,
      email,
      phoneE164,
      phoneRaw,
      sourceUrl: company.screener_url,
      rowHash,
      folderId: folder.id,
      ownerUserId: folderOwner,
    });
    if (res?.skipped) {
      duplicates += 1;
      duplicateCompanyIds.push(company.id);
      continue;
    }
    savedRows += 1;
    if (res.withPhone) phoneLeads += 1;
    companiesSaved += 1;
    savedCompanyIds.push(company.id);
    seenKeys.add(key);
    existingByName.set(key, {
      id: res.id,
      display_name: company.company_name,
      folder_id: folder.id,
      email,
      phone_digits: phoneDigits,
    });
    if (phoneDigits) existingPhones.add(phoneDigits);
  }

  // Mark filed companies so they disappear from the scraped list / counts and
  // are not offered for folder saving again. Duplicates already saved in a
  // folder are hidden from the list too, so they do not keep coming back.
  const filedIds = [...savedCompanyIds, ...duplicateCompanyIds];
  if (filedIds.length) {
    await db._pool.query(
      `UPDATE csr_eligible_companies
          SET folder_id = $2, folder_saved_at = NOW(), updated_at = NOW()
        WHERE id = ANY($1::uuid[]) AND owner_user_id = $3 AND folder_id IS NULL`,
      [filedIds, folder.id, ownerUserId],
    );
  }

  if (phoneLeads > 0) {
    try {
      scheduleWhatsAppValidation({ delayMs: 1500 });
    } catch {
      // validation is best-effort (needs a connected WhatsApp session)
    }
  }

  return {
    folder: { id: folder.id, name: folder.name },
    companies: companies.length,
    companiesSaved,
    saved: savedRows,
    skipped,
    duplicates,
    phoneLeads,
  };
}

async function runScreenerEmailJob(job, maxCompanies, recheckAll, ownerUserId) {
  try {
    const where = ['owner_user_id = $1', '(eligible = TRUE OR near_eligible = TRUE)'];
    if (!recheckAll) where.push('email_checked_at IS NULL');
    const limitSql = maxCompanies > 0 ? `LIMIT ${maxCompanies}` : '';
    const { rows } = await db._pool.query(
      `SELECT id, company_name, website, eligible
         FROM csr_eligible_companies
        WHERE ${where.join(' AND ')}
        ORDER BY eligible DESC, turnover_cr DESC NULLS LAST, company_name ASC
        ${limitSql}`,
      [ownerUserId],
    );
    job.total = rows.length;
    pushLog(job, `Found ${rows.length} company page(s) needing email lookup.`);
    if (!rows.length) {
      job.status = 'done';
      job.finishedAt = new Date().toISOString();
      pushLog(job, 'Nothing to do — all eligible companies were already checked (tick "Re-check" to look again).');
      return;
    }

    const concurrency = Math.min(
      Math.max(1, envInt('SCREENER_EMAIL_CONCURRENCY', 4, 1, 8)),
      rows.length,
    );
    let nextIndex = 0;

    const processRow = async (i) => {
      const row = rows[i];
      try {
        let website = row.website;
        if (!website) {
          website = await findWebsiteBySearch(row.company_name);
          if (website) {
            await db._pool.query('UPDATE csr_eligible_companies SET website = $2, updated_at = NOW() WHERE id = $1', [
              row.id,
              website,
            ]);
          }
        }

        let emails = [];
        let phones = [];
        let source = null;
        if (website) {
          try {
            const contacts = await findWebsiteContacts(website, { companyName: row.company_name });
            emails = contacts.emails || [];
            phones = contacts.phones || [];
            if (emails.length) source = 'website';
          } catch {
            // fall through to ego
          }
          if (!emails.length) {
            try {
              const contacts = await findWebsiteContactsViaEgo(website, { companyName: row.company_name });
              if (contacts.emails?.length) {
                if (!emails.length) source = 'website-ego';
                emails = [...new Set([...emails, ...contacts.emails])];
              }
              if (contacts.phones?.length) {
                phones = [...new Set([...phones, ...contacts.phones])];
              }
            } catch {
              // browser unavailable or blocked
            }
          }
        }
        emails = [...new Set(emails)].slice(0, 8);
        phones = [...new Set(phones)].slice(0, 5);

        await db._pool.query(
          `UPDATE csr_eligible_companies
              SET company_emails = $2, phones = $3, email_source = $4, email_checked_at = NOW(), updated_at = NOW()
            WHERE id = $1`,
          [row.id, emails, phones, source],
        );
        if (emails.length || phones.length || website) {
          try {
            await updateSavedCsrLeadContacts(row.company_name, emails, phones, website);
          } catch {
            // best effort — contacts stay on csr_eligible_companies
          }
        }
        job.processed += 1;
        if (emails.length) job.found += 1;
        pushLog(
          job,
          `[${i + 1}/${rows.length}] ${row.company_name} — ${
            emails.length ? emails.join(', ') : website ? 'no public email found' : 'no website found'
          }${phones.length ? ` | phone: ${phones.map(formatPhone).join(', ')}` : ''}`,
        );
      } catch (err) {
        job.failed += 1;
        await db._pool
          .query('UPDATE csr_eligible_companies SET email_checked_at = NOW() WHERE id = $1', [row.id])
          .catch(() => {});
        pushLog(job, `[${i + 1}/${rows.length}] FAILED ${row.company_name}: ${err.message}`);
      }
    };

    const worker = async () => {
      for (;;) {
        if (job.cancelRequested) return;
        const i = nextIndex;
        nextIndex += 1;
        if (i >= rows.length) return;
        await processRow(i);
      }
    };
    await Promise.all(Array.from({ length: concurrency }, () => worker()));

    if (job.cancelRequested) {
      job.status = 'stopped';
      job.finishedAt = new Date().toISOString();
      pushLog(job, `Stopped by user after ${job.processed} companies. Progress saved.`);
      return;
    }

    job.status = 'done';
    job.finishedAt = new Date().toISOString();
    pushLog(job, `Done. Checked ${job.processed}, found ${job.found} company email(s), failed ${job.failed}.`);
  } catch (err) {
    job.status = 'failed';
    job.error = err?.message || 'Email lookup failed';
    job.finishedAt = new Date().toISOString();
    pushLog(job, `Failed: ${job.error}`);
  } finally {
    // Newly found emails/mobiles make more companies saveable — auto-save again
    // (deduped, so companies already saved earlier are skipped). Stay 'running'
    // until the save finishes so the UI polling sees the filed companies.
    const finalStatus = job.status;
    job.status = 'running';
    try {
      await autoSaveAfterEmailLookup(ownerUserId);
    } finally {
      job.status = finalStatus;
    }
  }
}
