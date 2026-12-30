import db from '../config/db.js';
import { extractorOwnerScope, leadVisibilitySql, resolveSocialAccess } from '../utils/socialAccess.js';
import { WORKSPACE } from '../extractor/ingest.js';
import {
  clearUserGeminiKey,
  createAiScrapeJob,
  deleteGeminiKeyById,
  deleteUserGeminiKey,
  getAiScrapeJob,
  getGeminiKeyById,
  getUserGeminiKeyById,
  listAllGeminiKeys,
  listUserGeminiKeys,
  maskGeminiKey,
  runAiScrapeJob,
  saveUserGeminiKey,
  verifyGeminiKey,
} from '../services/aiScrapperService.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function cleanStr(value, max = 200) {
  return String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

function mapJob(row, { includeResults = false } = {}) {
  if (!row) return null;
  return {
    id: row.id,
    keyword: row.keyword || '',
    businessType: row.business_type || '',
    state: row.state || '',
    district: row.district || '',
    city: row.city || '',
    targetCount: Number(row.target_count) || 0,
    folderId: row.folder_id || null,
    savedFolderId: row.saved_folder_id || null,
    geminiKeyId: row.gemini_key_id || null,
    useSystemGemini: row.use_system_gemini === true,
    status: row.status || 'pending',
    stage: row.stage || 'queued',
    progress: row.progress || {},
    foundCount: Number(row.found_count) || 0,
    savedCount: Number(row.saved_count) || 0,
    error: row.error || null,
    createdBy: row.user_name || '',
    createdAt: row.created_at,
    startedAt: row.started_at || null,
    finishedAt: row.finished_at || null,
    ...(includeResults ? { results: Array.isArray(row.results) ? row.results : [] } : {}),
  };
}

function userIdOf(req) {
  return req.user?.id ?? req.user?.userId ?? req.user?.email ?? null;
}

function aiScrapperModel() {
  return String(process.env.GEMINI_AI_SCRAPER_MODEL || process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite').trim();
}

async function configView(req) {
  const userId = userIdOf(req);
  const access = await resolveSocialAccess(req.user);
  const canViewAllKeys = access.canManage === true;
  const keys = canViewAllKeys
    ? await listAllGeminiKeys().catch(() => [])
    : (userId ? await listUserGeminiKeys(userId).catch(() => []) : []);
  const systemKey = String(process.env.GEMINI_API_KEY || '').trim();
  return {
    configured: Boolean(systemKey || keys.length),
    source: keys.length ? 'user' : systemKey ? 'system' : 'missing',
    systemConfigured: Boolean(systemKey),
    canViewAllKeys,
    keys: keys.map((row) => {
      const isMine = String(row.user_id || '') === String(userId || '');
      return {
        id: row.id,
        name: row.name,
        maskedKey: maskGeminiKey(row.gemini_api_key),
        ownerUserId: row.user_id || null,
        ownerName: row.owner_name || (isMine ? 'You' : row.user_id) || '',
        isMine,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      };
    }),
    model: aiScrapperModel(),
  };
}

export const getAiScrapperConfig = async (req, res) => {
  return res.json(await configView(req));
};

export const saveAiScrapperConfig = async (req, res) => {
  try {
    const userId = userIdOf(req);
    if (!userId) return res.status(401).json({ message: 'Login is required to save a Gemini API key.' });
    const name = String(req.body?.name ?? req.body?.keyName ?? '').trim();
    const raw = String(req.body?.apiKey ?? req.body?.geminiApiKey ?? '').trim();
    if (!name) return res.status(400).json({ message: 'Give this Gemini key a name.' });
    const check = await verifyGeminiKey(raw);
    if (!check.ok) return res.status(400).json({ message: check.message || 'That Gemini API key could not be verified.' });
    const saved = await saveUserGeminiKey(userId, { name, apiKey: raw });
    return res.json({ ...(await configView(req)), saved: true, savedKeyId: saved.id });
  } catch (error) {
    return res.status(error?.status || 500).json({ message: error?.message || 'Could not save the Gemini API key.' });
  }
};

export const deleteAiScrapperConfig = async (req, res) => {
  try {
    const userId = userIdOf(req);
    if (!userId) return res.status(401).json({ message: 'Login is required to remove a Gemini API key.' });
    const keyId = String(req.params.keyId || '').trim();
    if (keyId) {
      if (!UUID_RE.test(keyId)) return res.status(400).json({ message: 'Invalid Gemini key id.' });
      const access = await resolveSocialAccess(req.user);
      if (access.canManage) {
        const keyRow = await getGeminiKeyById(keyId);
        if (!keyRow) return res.status(404).json({ message: 'Gemini API key not found.' });
        await deleteGeminiKeyById(keyId);
      } else {
        await deleteUserGeminiKey(userId, keyId);
      }
    } else {
      await clearUserGeminiKey(userId);
    }
    return res.json(await configView(req));
  } catch (error) {
    return res.status(500).json({ message: error?.message || 'Could not remove the Gemini API key.' });
  }
};

export const getAiScrapperSummary = async (req, res) => {
  const ownerScope = await extractorOwnerScope(req.user);
  const todaySql = "(date_trunc('day', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata')";
  const [jobsRes, leadsRes] = await Promise.all([
    db._pool.query(
      `SELECT COUNT(*)::int AS jobs,
              COUNT(*) FILTER (WHERE status IN ('pending','working'))::int AS active,
              COUNT(*) FILTER (WHERE status = 'ok')::int AS completed,
              COALESCE(SUM(found_count), 0)::int AS found,
              COALESCE(SUM(saved_count), 0)::int AS saved,
              COUNT(*) FILTER (WHERE created_at >= ${todaySql})::int AS today_jobs,
              COUNT(*) FILTER (WHERE created_at >= ${todaySql} AND status IN ('pending','working'))::int AS today_active,
              COALESCE(SUM(found_count) FILTER (WHERE created_at >= ${todaySql}), 0)::int AS today_found,
              COALESCE(SUM(saved_count) FILTER (WHERE created_at >= ${todaySql}), 0)::int AS today_saved
         FROM ai_scrape_jobs
        WHERE ($1::text IS NULL OR user_id = $1)`,
      [ownerScope],
    ),
    db._pool.query(
      `WITH ai_leads AS (
         SELECT DISTINCT l.id, l.phone_e164, l.email, l.email_valid, l.whatsapp_valid, l.website, l.captured_at
           FROM extractor_capture_batches b
           JOIN extractor_capture_batch_items bi
             ON bi.batch_id = b.batch_id AND bi.workspace_id = b.workspace_id
           JOIN extractor_leads l
             ON l.row_hash = bi.row_hash AND l.workspace_id = bi.workspace_id
          WHERE b.workspace_id = $1
            AND b.session_id LIKE 'ai-%'
            AND ($2::text IS NULL OR ${leadVisibilitySql('l', '$2')})
       )
       SELECT COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE phone_e164 IS NOT NULL AND phone_e164 <> '')::int AS with_phone,
              COUNT(*) FILTER (WHERE phone_e164 IS NOT NULL AND phone_e164 <> '' AND whatsapp_valid IS TRUE)::int AS wa_valid,
              COUNT(*) FILTER (WHERE phone_e164 IS NOT NULL AND phone_e164 <> '' AND whatsapp_valid IS FALSE)::int AS wa_invalid,
              COUNT(*) FILTER (WHERE phone_e164 IS NOT NULL AND phone_e164 <> '' AND whatsapp_valid IS NULL)::int AS wa_unchecked,
              COUNT(DISTINCT lower(email)) FILTER (WHERE email IS NOT NULL AND email <> '')::int AS with_email,
              COUNT(DISTINCT lower(email)) FILTER (WHERE email IS NOT NULL AND email <> '' AND email_valid IS TRUE)::int AS email_valid,
              COUNT(DISTINCT lower(email)) FILTER (WHERE email IS NOT NULL AND email <> '' AND email_valid IS FALSE)::int AS email_invalid,
              COUNT(DISTINCT lower(email)) FILTER (WHERE email IS NOT NULL AND email <> '' AND email_valid IS NULL)::int AS email_unchecked,
              COUNT(*) FILTER (WHERE website ~* '(instagram\\.com|facebook\\.com|fb\\.com|linkedin\\.com|tiktok\\.com|youtube\\.com|youtu\\.be|twitter\\.com|//x\\.com)')::int AS with_social,
              COUNT(*) FILTER (WHERE captured_at >= ${todaySql})::int AS today_total,
              COUNT(*) FILTER (WHERE captured_at >= ${todaySql} AND phone_e164 IS NOT NULL AND phone_e164 <> '')::int AS today_with_phone,
              COUNT(*) FILTER (WHERE captured_at >= ${todaySql} AND phone_e164 IS NOT NULL AND phone_e164 <> '' AND whatsapp_valid IS TRUE)::int AS today_wa_valid,
              COUNT(*) FILTER (WHERE captured_at >= ${todaySql} AND phone_e164 IS NOT NULL AND phone_e164 <> '' AND whatsapp_valid IS FALSE)::int AS today_wa_invalid,
              COUNT(*) FILTER (WHERE captured_at >= ${todaySql} AND phone_e164 IS NOT NULL AND phone_e164 <> '' AND whatsapp_valid IS NULL)::int AS today_wa_unchecked,
              COUNT(DISTINCT lower(email)) FILTER (WHERE captured_at >= ${todaySql} AND email IS NOT NULL AND email <> '')::int AS today_with_email,
              COUNT(DISTINCT lower(email)) FILTER (WHERE captured_at >= ${todaySql} AND email IS NOT NULL AND email <> '' AND email_valid IS TRUE)::int AS today_email_valid,
              COUNT(DISTINCT lower(email)) FILTER (WHERE captured_at >= ${todaySql} AND email IS NOT NULL AND email <> '' AND email_valid IS FALSE)::int AS today_email_invalid,
              COUNT(DISTINCT lower(email)) FILTER (WHERE captured_at >= ${todaySql} AND email IS NOT NULL AND email <> '' AND email_valid IS NULL)::int AS today_email_unchecked,
              COUNT(*) FILTER (WHERE captured_at >= ${todaySql} AND website ~* '(instagram\\.com|facebook\\.com|fb\\.com|linkedin\\.com|tiktok\\.com|youtube\\.com|youtu\\.be|twitter\\.com|//x\\.com)')::int AS today_with_social
         FROM ai_leads`,
      [WORKSPACE, ownerScope],
    ),
  ]);
  const j = jobsRes.rows[0] || {};
  const l = leadsRes.rows[0] || {};
  return res.json({
    jobs: j.jobs || 0,
    activeJobs: j.active || 0,
    completedJobs: j.completed || 0,
    totalLeads: j.found || 0,
    savedLeads: j.saved || 0,
    withEmail: l.with_email || 0,
    savedWithEmail: l.with_email || 0,
    withPhone: l.with_phone || 0,
    savedWithPhone: l.with_phone || 0,
    whatsappValid: l.wa_valid || 0,
    whatsappInvalid: l.wa_invalid || 0,
    whatsappUnchecked: l.wa_unchecked || 0,
    validEmails: l.email_valid || 0,
    invalidEmails: l.email_invalid || 0,
    uncheckedEmails: l.email_unchecked || 0,
    withSocial: l.with_social || 0,
    today: {
      jobs: j.today_jobs || 0,
      activeJobs: j.today_active || 0,
      totalLeads: j.today_found || 0,
      savedLeads: j.today_saved || 0,
      withEmail: l.today_with_email || 0,
      savedWithEmail: l.today_with_email || 0,
      withPhone: l.today_with_phone || 0,
      savedWithPhone: l.today_with_phone || 0,
      whatsappValid: l.today_wa_valid || 0,
      whatsappInvalid: l.today_wa_invalid || 0,
      whatsappUnchecked: l.today_wa_unchecked || 0,
      validEmails: l.today_email_valid || 0,
      invalidEmails: l.today_email_invalid || 0,
      uncheckedEmails: l.today_email_unchecked || 0,
      withSocial: l.today_with_social || 0,
    },
  });
};

export const listAiScrapeJobs = async (req, res) => {
  const ownerScope = await extractorOwnerScope(req.user);
  const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 25));
  const params = [limit];
  let clause = '';
  if (ownerScope) {
    params.push(ownerScope);
    clause = ` WHERE user_id = $${params.length}`;
  }
  const { rows } = await db._pool.query(
    `SELECT * FROM ai_scrape_jobs${clause} ORDER BY created_at DESC LIMIT $1`,
    params,
  );
  return res.json({ jobs: rows.map((row) => mapJob(row)) });
};

export const getAiScrapperJob = async (req, res) => {
  const id = String(req.params.id || '').trim();
  if (!UUID_RE.test(id)) return res.status(400).json({ message: 'Invalid job id.' });
  const job = await getAiScrapeJob(id);
  if (!job) return res.status(404).json({ message: 'AI scrape job not found.' });
  const ownerScope = await extractorOwnerScope(req.user);
  if (ownerScope && String(job.user_id || '') !== ownerScope) {
    return res.status(404).json({ message: 'AI scrape job not found.' });
  }
  return res.json({ job: mapJob(job, { includeResults: true }) });
};

export const createAiScrapperJob = async (req, res) => {
  try {
    const body = req.body || {};
    const businessType = cleanStr(body.businessType, 160);
    const state = cleanStr(body.state, 120);
    const district = cleanStr(body.district, 120);
    const city = cleanStr(body.city, 120);
    const targetCount = Math.min(100, Math.max(1, Math.trunc(Number(body.targetCount) || 10)));
    const folderId = cleanStr(body.folderId, 64);
    if (!businessType) return res.status(400).json({ message: 'Enter a business type to search for.' });
    if (!UUID_RE.test(folderId)) return res.status(400).json({ message: 'Select a folder to save the leads.' });

    const ownerScope = await extractorOwnerScope(req.user);
    const folderParams = [folderId];
    let folderClause = '';
    if (ownerScope) {
      folderParams.push(ownerScope);
      folderClause = ` AND owner_user_id = $${folderParams.length}`;
    }
    const folder = await db._pool.query(
      `SELECT id FROM extractor_folders WHERE id = $1::uuid AND workspace_id = 'default'${folderClause}`,
      folderParams,
    );
    if (!folder.rows[0]) return res.status(400).json({ message: 'The selected folder was not found.' });

    const geminiKeyId = cleanStr(body.geminiKeyId, 64);
    const useSystemGemini = body.useSystemGemini === true;
    if (geminiKeyId) {
      if (!UUID_RE.test(geminiKeyId)) return res.status(400).json({ message: 'Invalid Gemini key selection.' });
      const access = await resolveSocialAccess(req.user);
      const keyRow = access.canManage
        ? await getGeminiKeyById(geminiKeyId)
        : await getUserGeminiKeyById(userIdOf(req), geminiKeyId);
      if (!keyRow) return res.status(400).json({ message: 'The selected Gemini API key was not found. Choose another saved key.' });
    }

    const job = await createAiScrapeJob({
      userId: userIdOf(req),
      userName: req.user?.name || req.user?.email || '',
      businessType,
      state,
      district,
      city,
      targetCount,
      folderId,
      geminiKeyId: geminiKeyId || null,
      useSystemGemini,
    });
    runAiScrapeJob(job.id).catch((error) => {
      console.error(`[ai-scrapper ${String(job.id).slice(0, 8)}]`, error?.message || error);
    });
    return res.status(201).json({ job: mapJob(job, { includeResults: true }) });
  } catch (error) {
    return res.status(500).json({ message: error?.message || 'Could not start the AI scrape.' });
  }
};

export const deleteAiScrapperJob = async (req, res) => {
  const id = String(req.params.id || '').trim();
  if (!UUID_RE.test(id)) return res.status(400).json({ message: 'Invalid job id.' });
  const job = await getAiScrapeJob(id);
  if (!job) return res.status(404).json({ message: 'AI scrape job not found.' });
  const ownerScope = await extractorOwnerScope(req.user);
  if (ownerScope && String(job.user_id || '') !== ownerScope) {
    return res.status(404).json({ message: 'AI scrape job not found.' });
  }
  await db._pool.query('DELETE FROM ai_scrape_jobs WHERE id = $1::uuid', [id]);
  return res.json({ deleted: true, id });
};
