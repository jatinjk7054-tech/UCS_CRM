import db from '../config/db.js';
import { loadSocialRoster, normalizeName } from './socialWhatsAppEmployeeReportService.js';

// Social Panel → Email Bulk Employee Report.
// Aggregates bulk_email_logs (grouped by creating employee + IST day + subject)
// within the selected range, alongside opens (bulk_email_opens) and replies
// (bulk_email_replies). Attribution uses bulk_email_logs.created_by, which the
// bulk-email controller stores as the logged-in user's name / email / login id.

const emptyEmailMetrics = () => ({ campaigns: 0, sent: 0, failed: 0, pending: 0, opened: 0, replied: 0, total: 0 });

const EMAIL_METRIC_KEYS = ['campaigns', 'sent', 'failed', 'pending', 'opened', 'replied', 'total'];
const addEmailMetrics = (target, source) => {
  for (const key of EMAIL_METRIC_KEYS) target[key] += Number(source?.[key]) || 0;
  return target;
};

function resolveEmailAttribution(createdBy, roster, contactMaps) {
  const raw = String(createdBy || '').trim();
  if (!raw) return { kind: 'unattributed', reason: 'missing_sender' };
  const low = raw.toLowerCase();
  const byContact = contactMaps.byEmail.get(low) || contactMaps.byLogin.get(low) || roster.byId.get(low);
  if (byContact) return { kind: 'employee', employee: byContact };
  const matches = roster.nameMatches.get(normalizeName(raw)) || [];
  if (matches.length === 1) {
    const employee = roster.byId.get(matches[0]);
    if (employee) return { kind: 'employee', employee };
  }
  if (matches.length > 1) return { kind: 'unattributed', reason: 'ambiguous_name' };
  return { kind: 'excluded', reason: 'non_social_name' };
}

export function aggregateEmailEmployeeReport({ roster, rows = [], range, generatedAt = new Date() }) {
  const contactMaps = { byEmail: new Map(), byLogin: new Map() };
  for (const member of roster.members) {
    if (member.email) contactMaps.byEmail.set(String(member.email).trim().toLowerCase(), member);
    if (member.login_id) contactMaps.byLogin.set(String(member.login_id).trim().toLowerCase(), member);
  }

  const emptyBucket = () => ({ ...emptyEmailMetrics(), templates: new Map(), daily: new Map() });
  const employeeAcc = new Map();
  const summary = emptyEmailMetrics();
  const unattributed = emptyEmailMetrics();
  const excluded = emptyEmailMetrics();
  const dailySummary = new Map();

  const ensureEmployee = (employee) => {
    let entry = employeeAcc.get(employee.id);
    if (!entry) {
      entry = { employee, ...emptyBucket() };
      employeeAcc.set(employee.id, entry);
    }
    return entry;
  };

  for (const row of Array.isArray(rows) ? rows : []) {
    const sent = Math.max(0, Number(row?.sent_count) || 0);
    const failed = Math.max(0, Number(row?.failed_count) || 0);
    const totalRecipients = Math.max(0, Number(row?.total_recipients) || 0);
    const pending = Math.max(0, totalRecipients - sent - failed);
    const opened = Math.max(0, Number(row?.opened) || 0);
    const replied = Math.max(0, Number(row?.replied) || 0);
    const day = String(row?.day || '').trim();
    const subject = String(row?.subject || '').trim() || 'Untitled campaign';
    const metrics = {
      campaigns: 1,
      sent,
      failed,
      pending,
      opened,
      replied,
      total: sent + failed + pending,
    };
    if (!day) continue;

    const resolved = resolveEmailAttribution(row?.created_by, roster, contactMaps);

    // Daily totals count every campaign regardless of attribution, like the
    // WhatsApp report, so the trend chart reflects all sent email volume.
    const addDailySummary = () => {
      let dayTotal = dailySummary.get(day);
      if (!dayTotal) {
        dayTotal = emptyEmailMetrics();
        dailySummary.set(day, dayTotal);
      }
      addEmailMetrics(dayTotal, metrics);
    };

    if (resolved.kind === 'employee') {
      const entry = ensureEmployee(resolved.employee);
      addEmailMetrics(entry, metrics);
      addEmailMetrics(summary, metrics);
      addDailySummary();

      let tpl = entry.templates.get(subject);
      if (!tpl) { tpl = emptyEmailMetrics(); entry.templates.set(subject, tpl); }
      addEmailMetrics(tpl, metrics);

      const dailyKey = `${day}::${subject}`;
      let dayItem = entry.daily.get(dailyKey);
      if (!dayItem) {
        dayItem = { date: day, subject, ...emptyEmailMetrics() };
        entry.daily.set(dailyKey, dayItem);
      }
      addEmailMetrics(dayItem, metrics);
      continue;
    }

    const bucket = resolved.kind === 'unattributed' ? unattributed : excluded;
    addEmailMetrics(bucket, metrics);
    addDailySummary();
  }

  // Active social employees stay visible at zero, same as the WhatsApp report.
  for (const employee of roster.members) {
    if (employee.active) ensureEmployee(employee);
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
      campaigns: entry.campaigns,
      sent: entry.sent,
      failed: entry.failed,
      pending: entry.pending,
      opened: entry.opened,
      replied: entry.replied,
      total: entry.total,
      templates: [...entry.templates.entries()]
        .map(([name, m]) => ({ name, ...m }))
        .sort((a, b) => (b.sent - a.sent) || a.name.localeCompare(b.name)),
    }))
    .sort((a, b) => (b.sent - a.sent)
      || (Number(b.active) - Number(a.active))
      || a.name.localeCompare(b.name));

  const daily = [];
  for (const entry of employeeAcc.values()) {
    for (const item of entry.daily.values()) {
      if (!item.total && !item.campaigns) continue;
      daily.push({
        date: item.date,
        employee_id: entry.employee.id,
        employee_name: entry.employee.name,
        subject: item.subject,
        campaigns: item.campaigns,
        sent: item.sent,
        failed: item.failed,
        pending: item.pending,
        opened: item.opened,
        replied: item.replied,
        total: item.total,
      });
    }
  }
  daily.sort((a, b) => b.date.localeCompare(a.date)
    || a.employee_name.localeCompare(b.employee_name)
    || String(a.subject || '').localeCompare(String(b.subject || '')));

  const daily_summary = [...dailySummary.entries()]
    .map(([date, m]) => ({ date, ...m }))
    .sort((a, b) => a.date.localeCompare(b.date));

  const shaped = (bucket) => {
    const { templates, daily: _daily, ...metrics } = bucket;
    return { ...metrics };
  };
  const shapedPlain = (bucket) => ({ ...bucket });

  return {
    channel: 'email',
    range: {
      from: range.from,
      to: range.to,
      days: range.days,
      timezone: 'Asia/Kolkata',
    },
    generated_at: generatedAt.toISOString(),
    summary: shapedPlain(summary),
    employees,
    daily,
    daily_summary,
    unattributed: shapedPlain(unattributed),
    excluded: shapedPlain(excluded),
  };
}

async function loadEmailRows(range) {
  const { rows } = await db._pool.query(
    `SELECT l.id,
            l.created_by,
            l.subject,
            l.status,
            l.total_recipients,
            l.sent_count,
            l.failed_count,
            to_char((l.created_at AT TIME ZONE 'Asia/Kolkata')::date, 'YYYY-MM-DD') AS day,
            COALESCE((SELECT count(*)::int FROM bulk_email_opens o WHERE o.log_id = l.id), 0) AS opened,
            COALESCE((SELECT count(*)::int FROM bulk_email_replies r WHERE r.campaign_id = l.id), 0) AS replied
       FROM bulk_email_logs l
      WHERE l.created_at >= $1::timestamptz
        AND l.created_at < $2::timestamptz
      ORDER BY l.created_at ASC`,
    [range.startUtc, range.endUtc],
  );
  return rows || [];
}

export async function loadEmailEmployeeReport(range, { now = new Date() } = {}) {
  const roster = await loadSocialRoster();
  const rows = await loadEmailRows(range);
  return aggregateEmailEmployeeReport({ roster, rows, range, generatedAt: now });
}
