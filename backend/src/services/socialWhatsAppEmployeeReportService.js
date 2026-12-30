import db from '../config/db.js';
import { istDateString } from '../utils/ist.js';

// Social Panel → WhatsApp Employee Report.
//
// Two mutually exclusive sources are folded into one employee/day/status
// aggregate:
//   1. template — every row in whatsapp_bulk_recipients (bulk campaigns and
//      single template sends, including chat template sends without a campaign)
//   2. direct   — outbound service messages in `messages` (free-text / media
//      replies from the chat composer), minus any message already recorded as a
//      template recipient so a template send can never be counted twice.
//
// Only employees on the Social/Media/Digital roster are credited. The Digital
// Head can see the report; non-social/test/developer senders are excluded and
// rows without a trustworthy sender are surfaced as "unattributed" instead of
// being guessed.

const IST_OFFSET_MS = 330 * 60 * 1000;
const MAX_RANGE_DAYS = 366;

export const REPORT_SOURCE_TEMPLATE = 'template';
export const REPORT_SOURCE_DIRECT = 'direct';
const SOURCE_ORDER = { [REPORT_SOURCE_TEMPLATE]: 0, [REPORT_SOURCE_DIRECT]: 1 };

function badRequest(message) {
  const error = new Error(message);
  error.statusCode = 400;
  return error;
}

const isIsoDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(String(value || ''));

function isValidIsoDate(value) {
  if (!isIsoDate(value)) return false;
  const [year, month, day] = String(value).split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year
    && date.getUTCMonth() === month - 1
    && date.getUTCDate() === day;
}

export function addDaysYmd(ymd, amount) {
  const [year, month, day] = String(ymd).split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + amount));
  return date.toISOString().slice(0, 10);
}

/** 00:00 IST on the given calendar date, as a UTC instant. */
function istDayStartUtc(ymd) {
  const [year, month, day] = String(ymd).split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day) - IST_OFFSET_MS);
}

/**
 * Resolve the inclusive IST date range from query params. Defaults to the last
 * seven days (including today). Both boundaries must be supplied together, the
 * range is capped at 366 days, and an inverted pair is swapped.
 */
export function resolveReportRange(query = {}, now = new Date()) {
  const today = istDateString(now);
  let from = String(query.from || '').trim();
  let to = String(query.to || '').trim();

  if (!from && !to) {
    to = today;
    from = addDaysYmd(today, -6);
  } else if (!from || !to) {
    throw badRequest('Both from and to dates are required.');
  }

  if (!isValidIsoDate(from) || !isValidIsoDate(to)) {
    throw badRequest('Dates must be valid calendar dates in YYYY-MM-DD format.');
  }
  if (from > to) [from, to] = [to, from];

  const days = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000) + 1;
  if (days > MAX_RANGE_DAYS) {
    throw badRequest(`Date range cannot exceed ${MAX_RANGE_DAYS} days.`);
  }

  return {
    from,
    to,
    days,
    timezone: 'Asia/Kolkata',
    startUtc: istDayStartUtc(from).toISOString(),
    endUtc: istDayStartUtc(addDaysYmd(to, 1)).toISOString(),
  };
}

export function emptyMetrics() {
  return { sent: 0, delivered: 0, read: 0, failed: 0, pending: 0, total: 0 };
}

export function addMetrics(target, source) {
  for (const key of Object.keys(target)) {
    target[key] += Number(source?.[key]) || 0;
  }
  return target;
}

/**
 * Map Meta/CRM statuses onto the report definitions:
 *   Sent      — accepted + sent + delivered + read (Meta accepted, not failed)
 *   Delivered — delivered + read (read is included in delivered)
 *   Read      — read
 *   Failed    — failed
 *   Pending   — accepted + sent + queued/pending/unknown (waiting for delivery)
 * `total` is every recorded row, including failed and pending-only rows.
 */
export function metricsFromStatusCounts(statusCounts = {}) {
  const result = emptyMetrics();
  for (const [rawStatus, rawCount] of Object.entries(statusCounts)) {
    const count = Number(rawCount) || 0;
    if (!count) continue;
    result.total += count;
    const status = String(rawStatus || '').trim().toLowerCase();
    if (status === 'failed') {
      result.failed += count;
    } else if (status === 'read') {
      result.read += count;
      result.delivered += count;
      result.sent += count;
    } else if (status === 'delivered') {
      result.delivered += count;
      result.sent += count;
    } else if (status === 'accepted' || status === 'sent') {
      result.sent += count;
      result.pending += count;
    } else {
      // queued / pending / unknown / status not yet set
      result.pending += count;
    }
  }
  return result;
}

export function normalizeName(value) {
  return String(value || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

function normalizeId(value) {
  return String(value || '').trim().toLowerCase();
}

function isRosterActive(row) {
  if (row?.is_active === false) return false;
  const status = String(row?.employment_status || '').trim().toLowerCase();
  return !['terminated', 'absconded', 'inactive'].includes(status);
}

/**
 * Build the eligible employee roster. Test accounts and Developers are never
 * part of the report even if a caller passes them in. Workers win over a users
 * row with the same id; both tables are supported because auth tokens can come
 * from either login path.
 */
export function buildRoster(workerRows = [], userRows = []) {
  const byId = new Map();
  const members = [];

  const add = (row, source) => {
    const id = normalizeId(row?.id);
    if (!id || byId.has(id)) return;
    const isHead = source === 'worker' && row?.is_digital_head === true;
    // Test accounts are excluded, except the explicitly flagged Social Media
    // Head — that account is part of the report even when marked as a test user.
    if (source === 'worker' && row?.is_test === true && !isHead) return;
    const department = String(row?.department || row?.role || '').trim();
    if (department.toLowerCase().includes('develop')) return;
    const entry = {
      id,
      name: String(row?.name || row?.email || row?.login_id || 'Team member').trim() || 'Team member',
      email: row?.email ? String(row.email) : null,
      login_id: row?.login_id ? String(row.login_id) : null,
      department: department || null,
      source,
      active: isRosterActive(row),
      is_head: isHead,
    };
    byId.set(id, entry);
    members.push(entry);
  };

  for (const row of Array.isArray(workerRows) ? workerRows : []) add(row, 'worker');
  for (const row of Array.isArray(userRows) ? userRows : []) add(row, 'user');

  const nameMatches = new Map();
  for (const member of members) {
    const key = normalizeName(member.name);
    if (!key) continue;
    const list = nameMatches.get(key) || [];
    list.push(member.id);
    nameMatches.set(key, list);
  }

  return { byId, members, nameMatches };
}

function resolveAttribution(row, roster) {
  const senderId = normalizeId(row?.sender_user_id);
  if (senderId) {
    const employee = roster.byId.get(senderId);
    if (employee) return { kind: 'employee', employee };
    return { kind: 'excluded', reason: 'not_social' };
  }

  const name = normalizeName(row?.sender_name);
  if (name) {
    const matches = roster.nameMatches.get(name) || [];
    if (matches.length === 1) {
      const employee = roster.byId.get(matches[0]);
      if (employee) return { kind: 'employee', employee };
    }
    if (matches.length > 1) return { kind: 'unattributed', reason: 'ambiguous_name' };
    return { kind: 'excluded', reason: 'non_social_name' };
  }

  return { kind: 'unattributed', reason: 'missing_sender' };
}

function makeBucket() {
  return {
    totals: emptyMetrics(),
    sources: {
      [REPORT_SOURCE_TEMPLATE]: emptyMetrics(),
      [REPORT_SOURCE_DIRECT]: emptyMetrics(),
    },
  };
}

/**
 * Pure aggregation over grouped status rows. Exported so the report's inclusion,
 * status and date logic can be unit-tested without a database.
 */
export function aggregateWhatsAppEmployeeReport({ roster, templateRows = [], directRows = [], range, generatedAt = new Date() }) {
  const employeeAcc = new Map();
  const summary = makeBucket();
  const unattributed = makeBucket();
  const excluded = makeBucket();
  const dailySummary = new Map();

  const ensureEmployee = (employee) => {
    let entry = employeeAcc.get(employee.id);
    if (!entry) {
      entry = { employee, ...makeBucket(), daily: new Map(), templates: new Map() };
      employeeAcc.set(employee.id, entry);
    }
    return entry;
  };

  const processRows = (rows, source) => {
    for (const row of Array.isArray(rows) ? rows : []) {
      const count = Number(row?.n) || 0;
      if (!count) continue;
      const day = String(row?.day || '').trim();
      if (!day) continue;
      const metrics = metricsFromStatusCounts({ [row?.status || '']: count });
      const resolved = resolveAttribution(row, roster);
      const templateName = source === REPORT_SOURCE_TEMPLATE
        ? (String(row?.template_name || '').trim() || 'Unknown template')
        : null;

      if (resolved.kind === 'employee') {
        const entry = ensureEmployee(resolved.employee);
        addMetrics(entry.totals, metrics);
        addMetrics(entry.sources[source], metrics);

        if (source === REPORT_SOURCE_TEMPLATE) {
          let templateMetrics = entry.templates.get(templateName);
          if (!templateMetrics) {
            templateMetrics = emptyMetrics();
            entry.templates.set(templateName, templateMetrics);
          }
          addMetrics(templateMetrics, metrics);
        }

        let dayBucket = entry.daily.get(day);
        if (!dayBucket) {
          dayBucket = new Map();
          entry.daily.set(day, dayBucket);
        }
        const dailyKey = `${source}::${templateName || ''}`;
        let dayItem = dayBucket.get(dailyKey);
        if (!dayItem) {
          dayItem = {
            source,
            template_name: templateName,
            metrics: emptyMetrics(),
          };
          dayBucket.set(dailyKey, dayItem);
        }
        addMetrics(dayItem.metrics, metrics);

        addMetrics(summary.totals, metrics);
        addMetrics(summary.sources[source], metrics);

        let dayTotal = dailySummary.get(day);
        if (!dayTotal) {
          dayTotal = emptyMetrics();
          dailySummary.set(day, dayTotal);
        }
        addMetrics(dayTotal, metrics);
        continue;
      }

      const bucket = resolved.kind === 'unattributed' ? unattributed : excluded;
      addMetrics(bucket.totals, metrics);
      addMetrics(bucket.sources[source], metrics);
    }
  };

  processRows(templateRows, REPORT_SOURCE_TEMPLATE);
  processRows(directRows, REPORT_SOURCE_DIRECT);

  // Active social employees appear even when they sent nothing in this range.
  for (const employee of roster.members) {
    if (!employee.active) continue;
    ensureEmployee(employee);
  }

  const employees = [...employeeAcc.values()]
    .map((entry) => ({
      id: entry.employee.id,
      name: entry.employee.name,
      email: entry.employee.email,
      login_id: entry.employee.login_id,
      department: entry.employee.department,
      active: entry.employee.active,
      is_head: entry.employee.is_head === true,
      source: entry.employee.source,
      ...entry.totals,
      by_source: {
        [REPORT_SOURCE_TEMPLATE]: { ...entry.sources[REPORT_SOURCE_TEMPLATE] },
        [REPORT_SOURCE_DIRECT]: { ...entry.sources[REPORT_SOURCE_DIRECT] },
      },
      templates: [...entry.templates.entries()]
        .map(([name, metrics]) => ({ name, ...metrics }))
        .sort((a, b) => (b.total - a.total) || a.name.localeCompare(b.name)),
    }))
    .sort((a, b) => (b.sent - a.sent)
      || (Number(b.active) - Number(a.active))
      || a.name.localeCompare(b.name));

  const daily = [];
  for (const entry of employeeAcc.values()) {
    for (const [date, dayItems] of entry.daily.entries()) {
      for (const item of dayItems.values()) {
        const metrics = item.metrics;
        if (!metrics.total) continue;
        daily.push({
          date,
          employee_id: entry.employee.id,
          employee_name: entry.employee.name,
          source: item.source,
          template_name: item.template_name,
          ...metrics,
        });
      }
    }
  }
  daily.sort((a, b) => b.date.localeCompare(a.date)
    || a.employee_name.localeCompare(b.employee_name)
    || (SOURCE_ORDER[a.source] ?? 9) - (SOURCE_ORDER[b.source] ?? 9)
    || String(a.template_name || '').localeCompare(String(b.template_name || '')));

  const daily_summary = [...dailySummary.entries()]
    .map(([date, metrics]) => ({ date, ...metrics }))
    .sort((a, b) => a.date.localeCompare(b.date));

  const shaped = (bucket) => ({
    ...bucket.totals,
    by_source: {
      [REPORT_SOURCE_TEMPLATE]: { ...bucket.sources[REPORT_SOURCE_TEMPLATE] },
      [REPORT_SOURCE_DIRECT]: { ...bucket.sources[REPORT_SOURCE_DIRECT] },
    },
  });

  return {
    range: {
      from: range.from,
      to: range.to,
      days: range.days,
      timezone: 'Asia/Kolkata',
    },
    generated_at: generatedAt.toISOString(),
    summary: shaped(summary),
    employees,
    daily,
    daily_summary,
    unattributed: shaped(unattributed),
    excluded: shaped(excluded),
  };
}

async function loadRosterRows() {
  const workersPromise = db._pool.query(`
    SELECT id::text AS id, name, email, login_id, department,
           is_active, employment_status, is_digital_head, is_test
      FROM workers
     WHERE lower(COALESCE(department, '')) ~ '(social|media|digital)'
       AND lower(COALESCE(department, '')) NOT LIKE '%develop%'
       AND (COALESCE(is_test, FALSE) = FALSE OR COALESCE(is_digital_head, FALSE) = TRUE)
     ORDER BY name ASC
  `);

  const usersPromise = db._pool.query(`
    SELECT id::text AS id, name, email, NULL::text AS login_id,
           role, department, is_active
      FROM users
     WHERE lower(COALESCE(role, '')) IN ('social', 'digital')
       AND lower(COALESCE(department, '')) NOT LIKE '%develop%'
     ORDER BY name ASC
  `).catch(() => ({ rows: [] }));

  const [workers, users] = await Promise.all([workersPromise, usersPromise]);
  return { workerRows: workers.rows || [], userRows: users.rows || [] };
}

async function loadGroupedRows(range) {
  const templatePromise = db._pool.query(
    `SELECT COALESCE(NULLIF(btrim(r.sent_by_user_id), ''), NULLIF(btrim(c.created_by_user_id), '')) AS sender_user_id,
            COALESCE(NULLIF(btrim(r.sent_by_name), ''), NULLIF(btrim(c.created_by), '')) AS sender_name,
            COALESCE(NULLIF(btrim(r.template_name), ''), 'Unknown template') AS template_name,
            lower(COALESCE(r.status, '')) AS status,
            to_char((r.created_at AT TIME ZONE 'Asia/Kolkata')::date, 'YYYY-MM-DD') AS day,
            count(*)::int AS n
       FROM whatsapp_bulk_recipients r
       LEFT JOIN campaigns c ON c.id = r.campaign_id
      WHERE r.created_at >= $1::timestamptz
        AND r.created_at < $2::timestamptz
      GROUP BY 1, 2, 3, 4, 5`,
    [range.startUtc, range.endUtc],
  );

  const directPromise = db._pool.query(
    `SELECT NULLIF(btrim(m.user_id), '') AS sender_user_id,
            ''::text AS sender_name,
            NULL::text AS template_name,
            lower(COALESCE(m.status, '')) AS status,
            to_char((m.created_at AT TIME ZONE 'Asia/Kolkata')::date, 'YYYY-MM-DD') AS day,
            count(*)::int AS n
       FROM messages m
      WHERE m.direction = 'outbound'
        AND m.message_category = 'service'
        AND m.created_at >= $1::timestamptz
        AND m.created_at < $2::timestamptz
        AND NOT EXISTS (
          SELECT 1
            FROM whatsapp_bulk_recipients r
           WHERE NULLIF(btrim(m.wa_message_id), '') IS NOT NULL
             AND r.wa_message_id = m.wa_message_id
        )
      GROUP BY 1, 2, 3, 4, 5`,
    [range.startUtc, range.endUtc],
  );

  const [templateResult, directResult] = await Promise.all([templatePromise, directPromise]);
  return { templateRows: templateResult.rows || [], directRows: directResult.rows || [] };
}

export async function loadSocialRoster() {
  const rows = await loadRosterRows();
  return buildRoster(rows.workerRows, rows.userRows);
}

export async function loadWhatsAppEmployeeReport(range, { now = new Date() } = {}) {
  const [rosterRows, groupedRows] = await Promise.all([loadRosterRows(), loadGroupedRows(range)]);
  const roster = buildRoster(rosterRows.workerRows, rosterRows.userRows);
  return aggregateWhatsAppEmployeeReport({
    roster,
    templateRows: groupedRows.templateRows,
    directRows: groupedRows.directRows,
    range,
    generatedAt: now,
  });
}

export const REPORT_RANGE_MAX_DAYS = MAX_RANGE_DAYS;
