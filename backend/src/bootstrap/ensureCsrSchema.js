import db from '../config/db.js';

function csrLeadKey(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/\(merged\)/g, ' ')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\b(ltd|limited|private|pvt|company|co|corporation|corp|inc|llp|plc)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * One-time cleanup of CSR Finder folder leads saved before dedupe existed:
 * keep ONE lead per company per folder (prefers a row with email + phone,
 * then email, then phone), deleting the extra copies. Empty-contact leads are
 * kept as company leads now that every eligible/soon company is auto-saved.
 */
async function dedupeCsrFolderLeads() {
  const { rows } = await db._pool.query(
    `SELECT id, row_hash, display_name, email, phone_e164, folder_id, created_at
       FROM extractor_leads
      WHERE workspace_id = 'default'
        AND 'Screener CSR' = ANY(COALESCE(source_names, '{}'))
      ORDER BY created_at ASC, id ASC`,
  );
  if (!rows.length) return { removed: 0, kept: 0 };
  const keep = new Map(); // folder|company -> { row, score }
  const dropIds = [];
  const dropHashes = [];
  for (const row of rows) {
    const hasEmail = Boolean(String(row.email || '').trim());
    const hasPhone = Boolean(String(row.phone_e164 || '').trim());
    const key = `${row.folder_id || ''}|${csrLeadKey(row.display_name)}`;
    const score = (hasEmail ? 2 : 0) + (hasPhone ? 1 : 0);
    const prev = keep.get(key);
    if (!prev) {
      keep.set(key, { row, score });
    } else if (score > prev.score) {
      dropIds.push(prev.row.id);
      dropHashes.push(prev.row.row_hash);
      keep.set(key, { row, score });
    } else {
      dropIds.push(row.id);
      dropHashes.push(row.row_hash);
    }
  }
  if (dropIds.length) {
    const client = await db._pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `DELETE FROM extractor_capture_batch_items WHERE row_hash = ANY($1::text[])`,
        [dropHashes],
      ).catch(() => {});
      await client.query(`DELETE FROM extractor_leads WHERE id = ANY($1::uuid[])`, [dropIds]);
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }
  return { removed: dropIds.length, kept: keep.size };
}

/**
 * CSR Finder schema (UCS CRM).
 *
 * Tables:
 *   csr_profile  - single-row NGO profile (sectors/states) used for ranking
 *   csr_reports  - one row per extracted CSR report PDF (source_url unique)
 *   csr_outreach - generated email/proposal drafts for a report
 *
 * Idempotent; runs on every boot and is also safe to apply by hand.
 */
export async function ensureCsrSchema() {
  await db._pool.query(`CREATE TABLE IF NOT EXISTS csr_profile (
    id          INTEGER PRIMARY KEY DEFAULT 1,
    ngo_name    TEXT NOT NULL DEFAULT '',
    sectors     TEXT[] NOT NULL DEFAULT '{}',
    states      TEXT[] NOT NULL DEFAULT '{}',
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT csr_profile_single_row CHECK (id = 1)
  )`);

  await db._pool.query(`INSERT INTO csr_profile (id, ngo_name, sectors, states)
    VALUES (
      1,
      'Being Sevak Charitable Trust',
      ARRAY['education', 'skill development', 'healthcare', 'women empowerment'],
      ARRAY[]::TEXT[]
    )
    ON CONFLICT (id) DO NOTHING`);

  await db._pool.query(`CREATE TABLE IF NOT EXISTS csr_reports (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    company_name            TEXT NOT NULL,
    cin                     TEXT,
    website                 TEXT,
    financial_year          TEXT,
    csr_obligation_inr      NUMERIC,
    csr_spend_inr           NUMERIC,
    csr_spend_as_reported   TEXT,
    sectors                 TEXT[] NOT NULL DEFAULT '{}',
    states                  TEXT[] NOT NULL DEFAULT '{}',
    implementing_agencies   TEXT[] NOT NULL DEFAULT '{}',
    company_emails          TEXT[] NOT NULL DEFAULT '{}',
    email_source            TEXT,
    csr_focus_summary       TEXT,
    evidence_quotes         TEXT[] NOT NULL DEFAULT '{}',
    confidence              INTEGER,
    source_url              TEXT NOT NULL UNIQUE,
    discovered_from         TEXT,
    discovered_via          TEXT,
    result_title            TEXT,
    fetch_mode              TEXT,
    extracted               JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`);

  // Columns added after the first version (safe on existing tables).
  await db._pool.query(`ALTER TABLE csr_reports ADD COLUMN IF NOT EXISTS company_emails TEXT[] NOT NULL DEFAULT '{}'`);
  await db._pool.query(`ALTER TABLE csr_reports ADD COLUMN IF NOT EXISTS email_source TEXT`);

  await db._pool.query(`CREATE INDEX IF NOT EXISTS csr_reports_company_idx
    ON csr_reports (lower(company_name))`);
  await db._pool.query(`CREATE INDEX IF NOT EXISTS csr_reports_created_idx
    ON csr_reports (created_at DESC)`);

  await db._pool.query(`CREATE TABLE IF NOT EXISTS csr_outreach (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    report_id   UUID NOT NULL REFERENCES csr_reports(id) ON DELETE CASCADE,
    type        TEXT NOT NULL CHECK (type IN ('email', 'proposal')),
    subject     TEXT,
    body        TEXT NOT NULL,
    status      TEXT NOT NULL DEFAULT 'draft',
    meta        JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`);

  await db._pool.query(`CREATE INDEX IF NOT EXISTS csr_outreach_report_idx
    ON csr_outreach (report_id, created_at DESC)`);

  await db._pool.query(`CREATE TABLE IF NOT EXISTS csr_eligible_companies (
    id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    company_name         TEXT NOT NULL,
    symbol               TEXT,
    screener_url         TEXT NOT NULL UNIQUE,
    tickertape_url       TEXT,
    website              TEXT,
    company_emails       TEXT[] NOT NULL DEFAULT '{}',
    phones               TEXT[] NOT NULL DEFAULT '{}',
    email_source         TEXT,
    email_checked_at     TIMESTAMPTZ,
    financial_year       TEXT,
    turnover_cr          NUMERIC,
    net_profit_cr        NUMERIC,
    net_worth_cr         NUMERIC,
    eligible             BOOLEAN NOT NULL DEFAULT FALSE,
    eligibility_basis    TEXT[] NOT NULL DEFAULT '{}',
    near_eligible        BOOLEAN NOT NULL DEFAULT FALSE,
    near_eligibility_basis TEXT[] NOT NULL DEFAULT '{}',
    years_to_eligibility INTEGER,
    data_stale           BOOLEAN NOT NULL DEFAULT FALSE,
    exclusion_reason     TEXT,
    source               TEXT NOT NULL DEFAULT 'screener.in',
    fetched_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`);

  await db._pool.query(`ALTER TABLE csr_eligible_companies ADD COLUMN IF NOT EXISTS near_eligible BOOLEAN NOT NULL DEFAULT FALSE`);
  await db._pool.query(`ALTER TABLE csr_eligible_companies ADD COLUMN IF NOT EXISTS near_eligibility_basis TEXT[] NOT NULL DEFAULT '{}'`);
  await db._pool.query(`ALTER TABLE csr_eligible_companies ADD COLUMN IF NOT EXISTS years_to_eligibility INTEGER`);
  await db._pool.query(`ALTER TABLE csr_eligible_companies ADD COLUMN IF NOT EXISTS data_stale BOOLEAN NOT NULL DEFAULT FALSE`);
  await db._pool.query(`ALTER TABLE csr_eligible_companies ADD COLUMN IF NOT EXISTS exclusion_reason TEXT`);
  await db._pool.query(`ALTER TABLE csr_eligible_companies ADD COLUMN IF NOT EXISTS website TEXT`);
  await db._pool.query(`ALTER TABLE csr_eligible_companies ADD COLUMN IF NOT EXISTS company_emails TEXT[] NOT NULL DEFAULT '{}'`);
  await db._pool.query(`ALTER TABLE csr_eligible_companies ADD COLUMN IF NOT EXISTS email_source TEXT`);
  await db._pool.query(`ALTER TABLE csr_eligible_companies ADD COLUMN IF NOT EXISTS email_checked_at TIMESTAMPTZ`);
  await db._pool.query(`ALTER TABLE csr_eligible_companies ADD COLUMN IF NOT EXISTS phones TEXT[] NOT NULL DEFAULT '{}'`);
  await db._pool.query(`ALTER TABLE csr_eligible_companies ADD COLUMN IF NOT EXISTS tickertape_url TEXT`);
  await db._pool.query(`CREATE TABLE IF NOT EXISTS csr_scan_meta (
    key         TEXT PRIMARY KEY,
    value       TEXT,
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`);

  await db._pool.query(`CREATE INDEX IF NOT EXISTS csr_eligible_eligible_idx
    ON csr_eligible_companies (eligible, turnover_cr DESC)`);
  await db._pool.query(`CREATE INDEX IF NOT EXISTS csr_eligible_near_idx
    ON csr_eligible_companies (near_eligible, years_to_eligibility ASC)`);

  // Per-user scraper pools:
  //  - owner_user_id: which user scraped the company (each user only sees their own)
  //  - folder_id/folder_saved_at: set once the company is saved into a folder, so it
  //    leaves the scraped list and is not offered for saving again.
  await db._pool.query(`ALTER TABLE csr_eligible_companies ADD COLUMN IF NOT EXISTS owner_user_id TEXT`);
  await db._pool.query(`ALTER TABLE csr_eligible_companies ADD COLUMN IF NOT EXISTS folder_id UUID`);
  await db._pool.query(`ALTER TABLE csr_eligible_companies ADD COLUMN IF NOT EXISTS folder_saved_at TIMESTAMPTZ`);

  // screener_url used to be globally unique; with per-user pools the same company
  // may be scraped by more than one user, so uniqueness is per owner.
  await db._pool.query(
    `ALTER TABLE csr_eligible_companies DROP CONSTRAINT IF EXISTS csr_eligible_companies_screener_url_key`,
  );
  await db._pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS csr_eligible_owner_url_uidx
    ON csr_eligible_companies (owner_user_id, screener_url)`);
  await db._pool.query(`CREATE INDEX IF NOT EXISTS csr_eligible_owner_idx
    ON csr_eligible_companies (owner_user_id, folder_id, eligible, near_eligible)`);

  // One-time backfill for rows scraped before per-user pools existed.
  const migrated = await db._pool.query(
    `SELECT 1 FROM csr_scan_meta WHERE key = 'csr_owner_migration_v1' LIMIT 1`,
  );
  if (!migrated.rows.length) {
    try {
      // Legacy rows were scraped by the shared system crawler (run by the super admin login).
      await db._pool.query(
        `UPDATE csr_eligible_companies SET owner_user_id = '0' WHERE owner_user_id IS NULL`,
      );
      const hasLeads = await db._pool.query(`SELECT to_regclass('public.extractor_leads') AS t`);
      if (hasLeads.rows[0]?.t) {
        // Companies already saved into a folder before this migration must not
        // appear again in the scraped list.
        await db._pool.query(
          `UPDATE csr_eligible_companies c
              SET folder_id = x.folder_id,
                  folder_saved_at = x.first_at
             FROM (
               SELECT l.folder_id, l.source_url, MIN(l.created_at) AS first_at
                 FROM extractor_leads l
                WHERE 'Screener CSR' = ANY(COALESCE(l.source_names, '{}'))
                  AND l.folder_id IS NOT NULL
                GROUP BY l.folder_id, l.source_url
             ) x
            WHERE c.folder_id IS NULL
              AND (x.source_url = c.screener_url OR x.source_url = c.tickertape_url)`,
        );
      }
      await db._pool.query(
        `INSERT INTO csr_scan_meta (key, value, updated_at)
         VALUES ('csr_owner_migration_v1', 'done', NOW())
         ON CONFLICT (key) DO NOTHING`,
      );
    } catch (err) {
      console.error('CSR owner migration failed (will retry next boot):', err?.message || err);
    }
  }

  // The old shared Tickertape cursor belonged to the legacy pool, which now
  // lives under owner '0' (super admin) — carry the scan progress over once.
  await db._pool.query(`INSERT INTO csr_scan_meta (key, value, updated_at)
    SELECT 'tickertape_cursor:0', value, NOW()
      FROM csr_scan_meta
     WHERE key = 'tickertape_cursor'
    ON CONFLICT (key) DO NOTHING`);

  // One-time cleanup of duplicate CSR folder leads so each company appears
  // once per folder, like AI Scrapper.
  const deduped = await db._pool.query(
    `SELECT 1 FROM csr_scan_meta WHERE key = 'csr_lead_dedupe_v1' LIMIT 1`,
  );
  if (!deduped.rows.length) {
    try {
      const hasLeads = await db._pool.query(`SELECT to_regclass('public.extractor_leads') AS t`);
      if (hasLeads.rows[0]?.t) {
        const result = await dedupeCsrFolderLeads();
        console.log(
          `CSR lead dedupe: removed ${result.removed} duplicate lead(s), kept ${result.kept} company lead(s).`,
        );
        await db._pool.query(
          `INSERT INTO csr_scan_meta (key, value, updated_at)
           VALUES ('csr_lead_dedupe_v1', 'done', NOW())
           ON CONFLICT (key) DO NOTHING`,
        );
      }
    } catch (err) {
      console.error('CSR lead dedupe failed (will retry next boot):', err?.message || err);
    }
  }

  // One-time retry for earlier email lookups that were marked checked without
  // finding an email (old forced-ego website search failed for most companies).
  const emailRecheck = await db._pool.query(
    `SELECT 1 FROM csr_scan_meta WHERE key = 'csr_email_recheck_v2' LIMIT 1`,
  );
  if (!emailRecheck.rows.length) {
    try {
      const result = await db._pool.query(
        `UPDATE csr_eligible_companies
            SET email_checked_at = NULL, updated_at = NOW()
          WHERE (eligible = TRUE OR near_eligible = TRUE)
            AND cardinality(company_emails) = 0
            AND email_checked_at IS NOT NULL`,
      );
      console.log(`CSR email recheck: queued ${result.rowCount} company(ies) for email lookup.`);
      await db._pool.query(
        `INSERT INTO csr_scan_meta (key, value, updated_at)
         VALUES ('csr_email_recheck_v2', 'done', NOW())
         ON CONFLICT (key) DO NOTHING`,
      );
    } catch (err) {
      console.error('CSR email recheck migration failed (will retry next boot):', err?.message || err);
    }
  }
}
