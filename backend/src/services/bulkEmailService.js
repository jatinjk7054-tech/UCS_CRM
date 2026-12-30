import crypto from 'crypto';
import db from '../config/db.js';
import { leadVisibilitySql } from '../utils/socialAccess.js';
import { applyPersonalization } from './emailTemplateRenderer.js';
import {
  appendUnsubscribeHtml,
  appendUnsubscribeText,
  buildMailtoUnsubscribeUrl,
  buildUnsubscribeUrl,
  getUnsubscribedSet,
  normalizePublicBaseUrl,
} from './bulkEmailUnsubscribe.js';
import { buildInlineImageAttachments } from './emailImageAssets.js';
import { validateEmailForDelivery } from '../extractor/emailValidator.js';
import {
  buildSenderFromHeader,
  friendlySmtpError,
  getTransportForSender,
  isSmtpAuthError,
  verifySenderLogin,
} from './bulkEmailSenderService.js';
import {
  getSenderByEmail,
  getSenderById,
  listActiveSenders,
} from '../models/bulkEmailSenderModel.js';

// Bulk-email campaigns send from a row in bulk_email_senders (email + app
// password stored in the database), picked in the Bulk Email UI. The library
// module keeps its own separate account
// (sevakLibrary/services/email.service.js) and is not involved here.

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// Per-sender cap for one day (Asia/Kolkata) across all campaigns. Defaults to
// Gmail's safe 180/day working cap; override with BULK_EMAIL_DAILY_LIMIT
// (clamped to 500, Gmail's free-account daily limit).
export const PER_SENDER_LIMIT = (() => {
  const value = Number(process.env.BULK_EMAIL_DAILY_LIMIT);
  return Number.isFinite(value) && value > 0 ? Math.min(500, Math.floor(value)) : 180;
})();

const EMAIL_VALIDATION_REASON = {
  invalid_syntax: 'invalid email format',
  disposable_domain: 'disposable email domain',
  no_mail_server: 'domain has no mail server',
  mailbox_rejected: 'mailbox does not exist',
  mailbox_temp_rejected: 'mailbox temporarily rejected',
  mail_server_unreachable: 'mail server unreachable',
  validation_error: 'validation check failed',
};

/**
 * Pre-send recipient check (syntax + MX only). A port-25 RCPT probe is not
 * used because corporate mail gateways reject probes from unknown hosts even
 * for real mailboxes, which previously failed valid addresses (HDFC, ICICI,
 * Kotak, etc.) before they were ever handed to the authenticated sender. If a
 * mailbox truly does not exist, the sender's SMTP response reports it.
 */
async function validateCampaignRecipient(email) {
  try {
    const result = await validateEmailForDelivery(email);
    if (result.valid) return { valid: true };
    const reason = result.reason || 'invalid';
    return {
      valid: false,
      reason,
      message: `Invalid email: ${EMAIL_VALIDATION_REASON[reason] || reason}`,
    };
  } catch (error) {
    return {
      valid: false,
      reason: 'validation_error',
      message: `Invalid email: validation check failed (${String(error?.message || 'unknown error').slice(0, 120)})`,
    };
  }
}

/**
 * How many emails each sender has sent (plus pending reservations from
 * queued/processing campaigns) today. Returns Map<lowercase email, usage>.
 */
export async function getBulkEmailSenderUsage(emails = null, { excludeCampaignId = null } = {}) {
  const todaySql = "(date_trunc('day', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata')";
  const senderExpr = "lower(COALESCE(CASE WHEN r ? 'sender_email' THEN r->>'sender_email' ELSE c.sender_email END, ''))";
  const params = [];
  let emailClause = '';
  if (Array.isArray(emails) && emails.length) {
    params.push(emails.map((value) => String(value || '').toLowerCase().trim()).filter(Boolean));
    emailClause = ` AND ${senderExpr} = ANY($1::text[])`;
  }
  let excludeClause = '';
  const excludedId = Number(excludeCampaignId);
  if (Number.isInteger(excludedId) && excludedId > 0) {
    params.push(excludedId);
    excludeClause = ` AND c.id <> $${params.length}::bigint`;
  }
  const { rows } = await db._pool.query(
    `SELECT ${senderExpr} AS email,
            COUNT(*) FILTER (WHERE r->>'ok' = 'true')::int AS sent,
            COUNT(*) FILTER (
              WHERE r->>'ok' IS NULL
                AND c.status IN ('queued', 'processing')
                AND ${senderExpr} <> ''
                ${excludeClause}
            )::int AS reserved
       FROM bulk_email_logs c
       CROSS JOIN LATERAL jsonb_array_elements(
         CASE WHEN jsonb_typeof(c.recipients) = 'array' THEN c.recipients ELSE '[]'::jsonb END
       ) AS r
      WHERE c.created_at >= ${todaySql}${emailClause}
      GROUP BY 1`,
    params,
  );
  const usage = new Map();
  for (const row of rows) {
    if (!row.email) continue;
    usage.set(String(row.email).toLowerCase(), {
      sent: Number(row.sent) || 0,
      reserved: Number(row.reserved) || 0,
      used: (Number(row.sent) || 0) + (Number(row.reserved) || 0),
      limit: PER_SENDER_LIMIT,
      remaining: Math.max(0, PER_SENDER_LIMIT - (Number(row.sent) || 0) - (Number(row.reserved) || 0)),
    });
  }
  return usage;
}

// A bulk campaign sends like a person typing one-to-one mail: one message at
// a time, then a short pause. Defaults are 1 email every 1.5 seconds; override
// with BULK_EMAIL_BATCH_SIZE / BULK_EMAIL_BATCH_DELAY_MS.
function campaignBatchSize() {
  const value = Number(process.env.BULK_EMAIL_BATCH_SIZE);
  return Number.isFinite(value) && value > 0 ? Math.min(50, Math.floor(value)) : 1;
}

function campaignBatchDelayMs() {
  const value = Number(process.env.BULK_EMAIL_BATCH_DELAY_MS);
  return Number.isFinite(value) && value >= 0 ? Math.floor(value) : 1500;
}

// The deliverability test that landed in Inbox used plain text only: no HTML
// design, tracking pixel or unsubscribe headers. Make that the default for
// every bulk send; BULK_EMAIL_PLAIN_ONLY=false restores the old HTML mode.
function campaignPlainTextOnly() {
  const value = String(process.env.BULK_EMAIL_PLAIN_ONLY ?? '').trim().toLowerCase();
  return !(value === '0' || value === 'false' || value === 'no');
}

// Gmail rejects a message when the base64-encoded size crosses ~25 MB, which
// means raw attachments over ~18 MB trip "552 message size exceeded". Keep a
// conservative 15 MB raw cap (override with BULK_EMAIL_MAX_ATTACHMENT_BYTES)
// so oversized files fail immediately with an actionable error instead of an
// SMTP failure partway through a campaign.
function maxAttachmentBytes() {
  const value = Number(process.env.BULK_EMAIL_MAX_ATTACHMENT_BYTES);
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : 15 * 1024 * 1024;
}

function attachmentLimitError(totalBytes) {
  const maxBytes = maxAttachmentBytes();
  const mb = (bytes) => (bytes / (1024 * 1024)).toFixed(1);
  return new Error(
    `Attachments total ${mb(totalBytes)} MB, which exceeds the safe ${mb(maxBytes)} MB limit for Gmail (25 MB encoded message limit). Compress the files or share them as a link instead.`
  );
}

// Older campaigns saved the design's decorative image alt text as a leading
// line in body ("Header image", "NGO logo"). Strip those placeholder lines in
// plain mode so the plain-text email starts with the actual message.
function stripLeadingDesignPlaceholders(value) {
  const lines = String(value || '').split(/\r?\n/);
  const placeholder = /^(?:header image|header video|header document|logo|ngo logo|banner image|banner|image)$/i;
  let index = 0;
  while (index < lines.length) {
    const current = lines[index].trim();
    if (!current || placeholder.test(current)) {
      index += 1;
      continue;
    }
    break;
  }
  return lines.slice(index).join('\n');
}

const cancelRequests = new Set();
const runningCampaigns = new Set();

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function cleanSearch(value) {
  return String(value || '').trim().replace(/[,()%]/g, ' ').replace(/\s+/g, ' ').trim();
}

function normalizeEmail(value) {
  return String(value || '').trim().toLowerCase();
}

export function normalizeRecipients(list) {
  const seen = new Set();
  const out = [];
  for (const item of Array.isArray(list) ? list : []) {
    const email = normalizeEmail(item?.email);
    if (!email || !EMAIL_RE.test(email) || seen.has(email)) continue;
    seen.add(email);
    out.push({
      email,
      name: String(item?.name || '').trim() || null,
    });
  }
  return out;
}

function assertUsableSender(sender) {
  if (!sender) throw new Error('Select a sender email before sending');
  if (sender.is_active === false) {
    throw new Error(`Sender ${sender.email} is inactive. Activate it or choose another sender.`);
  }
  if (!sender.app_password) {
    throw new Error(`App password is missing for ${sender.email}`);
  }
  return sender;
}

/** Senders picked in the UI when a campaign is queued. */
async function resolveSendersForSend(senderIds) {
  const list = Array.isArray(senderIds) ? senderIds : [senderIds];
  const ids = [...new Set(
    list
      .map((value) => Number(value))
      .filter((value) => Number.isInteger(value) && value > 0),
  )];
  if (!ids.length) throw new Error('Select at least one sender email before sending');
  const senders = [];
  for (const id of ids) {
    const sender = await getSenderById(id);
    if (!sender) throw new Error(`Sender #${id} was not found`);
    senders.push(assertUsableSender(sender));
  }
  return senders;
}

/**
 * Senders used when a campaign actually runs. Resume reads the sender plan
 * stored on the campaign. A campaign whose sender was deleted fails loudly
 * instead of quietly switching accounts; only campaigns queued before sender
 * selection existed fall back to the first active sender.
 */
async function resolveSendersForCampaign(campaign) {
  const plan = Array.isArray(campaign.sender_plan) ? campaign.sender_plan : [];
  if (plan.length) {
    const senders = [];
    for (const item of plan) {
      let sender = null;
      if (item?.id) sender = await getSenderById(item.id);
      if (!sender && item?.email) sender = await getSenderByEmail(item.email);
      if (!sender) {
        throw new Error(`Sender ${item?.email || item?.id || ''} is no longer available. Add it again or start a new campaign.`);
      }
      senders.push(assertUsableSender(sender));
    }
    return senders;
  }
  if (campaign.sender_id) {
    const byId = await getSenderById(campaign.sender_id);
    if (byId) return [assertUsableSender(byId)];
  }
  if (campaign.sender_email) {
    const byEmail = await getSenderByEmail(campaign.sender_email);
    if (byEmail) return [assertUsableSender(byEmail)];
    throw new Error(`Sender ${campaign.sender_email} is no longer available. Add it again or start a new campaign.`);
  }
  const [first] = await listActiveSenders();
  return [assertUsableSender(first || null)];
}

/**
 * Leads captured by Accounts > Extractor. Only rows with a real email are
 * useful here; the extractor stores email when the page exposed one.
 */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function fetchExtractorSource(search, limit, folderId, subcategory = '', ownerUserId = null) {
  const q = cleanSearch(search);
  const params = [];
  let where = `email IS NOT NULL AND email <> ''
    AND email ~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+\\.[A-Z]{2,}$'
    AND email_valid IS TRUE
    AND COALESCE(lead_status, 'new') <> 'invalid'`;
  if (ownerUserId) {
    params.push(String(ownerUserId));
    where += ` AND ${leadVisibilitySql('', `$${params.length}`)}`;
  }
  const folder = String(folderId || '').trim();
  if (folder === 'none') {
    where += ' AND folder_id IS NULL';
  } else if (folder && UUID_RE.test(folder)) {
    params.push(folder);
    where += ` AND folder_id = $${params.length}`;
  }
  const sub = String(subcategory || '').trim();
  if (sub) {
    params.push(sub);
    where += ` AND category_label = $${params.length}`;
  }
  if (q) {
    params.push(`%${q}%`);
    where += ` AND (
      display_name ILIKE $${params.length}
      OR email ILIKE $${params.length}
      OR COALESCE(phone_e164, '') ILIKE $${params.length}
      OR COALESCE(category_label, '') ILIKE $${params.length}
    )`;
  }
  params.push(limit);
  const { rows } = await db._pool.query(
    `SELECT display_name AS name, email
       FROM extractor_leads
      WHERE ${where}
      ORDER BY captured_at DESC NULLS LAST
      LIMIT $${params.length}`,
    params,
  );
  return rows.map((r) => ({ email: r.email, name: r.name }));
}

async function fetchSource(source, search, limit) {
  const q = cleanSearch(search);
  const table = source === 'donors' ? 'donor_profiles' : 'beneficiaries';
  const nameCol = source === 'donors' ? 'name' : 'full_name';
  const mobileCol = source === 'donors' ? 'mobile_number' : 'mobile';
  const params = [];
  let where = `email IS NOT NULL AND email <> '' AND email ~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+\\.[A-Z]{2,}$'`;
  if (q) {
    params.push(`%${q}%`);
    where += ` AND (${nameCol} ILIKE $${params.length} OR email ILIKE $${params.length} OR ${mobileCol} ILIKE $${params.length})`;
  }
  params.push(limit);
  const { rows } = await db._pool.query(
    `SELECT ${nameCol} AS name, email FROM ${table} WHERE ${where} LIMIT $${params.length}`,
    params,
  );
  return rows.map((r) => ({ email: r.email, name: r.name }));
}

export async function listBulkEmailRecipients({ source, search = '', limit = 1000, folderId = '', subcategory = '', ownerUserId = null } = {}) {
  const max = Math.min(5000, Math.max(1, Number(limit) || 1000));
  const rows = [];
  if (source === 'extractor') {
    rows.push(...(await fetchExtractorSource(search, max, folderId, subcategory, ownerUserId)));
  } else if (source === 'all') {
    const [donors, beneficiaries] = await Promise.all([
      fetchSource('donors', search, max),
      fetchSource('beneficiaries', search, max),
    ]);
    rows.push(...donors, ...beneficiaries);
  } else {
    rows.push(...(await fetchSource(source, search, max)));
  }
  const recipients = normalizeRecipients(rows);
  const unsubscribed = await getUnsubscribedSet();
  const allowed = recipients.filter((recipient) => !unsubscribed.has(recipient.email));
  let sentSet = new Set();
  try {
    const { rows: sentRows } = await db._pool.query(
      `SELECT DISTINCT lower(r->>'email') AS email
         FROM bulk_email_logs c
         CROSS JOIN LATERAL jsonb_array_elements(c.recipients) r
        WHERE lower(COALESCE(r->>'ok', '')) = 'true'`,
    );
    sentSet = new Set(sentRows.map((row) => row.email));
  } catch {
    sentSet = new Set();
  }
  const withStatus = allowed.map((recipient) => ({
    ...recipient,
    sent: sentSet.has(recipient.email),
  }));
  const sentCount = withStatus.filter((recipient) => recipient.sent).length;
  return {
    recipients: withStatus,
    total: withStatus.length,
    sent: sentCount,
    unsent: withStatus.length - sentCount,
    skipped: recipients.length - allowed.length,
  };
}

function buildEmailOpenPixel(baseUrl, logId, email) {
  const root = String(baseUrl || '').trim().replace(/\/+$/, '');
  if (!root || !logId || !email) return '';
  const url = `${root}/api/track/email-open/${encodeURIComponent(logId)}?email=${encodeURIComponent(email)}`;
  return `<img src="${url}" width="1" height="1" alt="" style="display:block;width:1px;height:1px;border:0;opacity:0;" />`;
}

// Nodemailer otherwise derives Message-ID from the server hostname (often
// "localhost"), which is another spam signal. Anchor it to the sender domain.
function buildOutboundMessageId(senderEmail) {
  const domain = String(senderEmail || '').split('@')[1]?.trim().toLowerCase() || 'localhost';
  return `<${Date.now()}.${crypto.randomUUID()}@${domain}>`;
}

export async function recordBulkEmailOpen({ logId, email }) {
  const id = Number(logId);
  const normalized = normalizeEmail(email);
  if (!Number.isInteger(id) || id <= 0 || !normalized) return false;
  await db._pool.query(
    `INSERT INTO bulk_email_opens (log_id, email, opened_at, open_count)
     VALUES ($1::bigint, $2, NOW(), 1)
     ON CONFLICT (log_id, email)
     DO UPDATE SET open_count = bulk_email_opens.open_count + 1`,
    [id, normalized],
  );
  return true;
}

export async function getBulkEmailInsights({ senderId, senderIds } = {}) {
  const senderNum = Number(senderId);
  const hasSenderList = Array.isArray(senderIds);
  const hasSender = !hasSenderList && Number.isInteger(senderNum) && senderNum > 0;
  const where = hasSenderList
    ? 'WHERE c.sender_id = ANY($1::bigint[])'
    : hasSender ? 'WHERE c.sender_id = $1::bigint' : '';
  const params = hasSenderList ? [senderIds] : hasSender ? [senderNum] : [];
  const { rows } = await db._pool.query(
    `SELECT c.id, c.status, c.recipients FROM bulk_email_logs c ${where}`,
    params,
  );
  let accepted = 0;
  let sent = 0;
  let delivered = 0;
  let failed = 0;
  let total = 0;
  for (const row of rows) {
    const recipients = Array.isArray(row.recipients) ? row.recipients : [];
    for (const recipient of recipients) {
      total += 1;
      if (recipient?.ok === true) {
        sent += 1;
        delivered += 1;
      } else if (recipient?.ok === false) {
        failed += 1;
      } else {
        accepted += 1;
      }
    }
  }
  let read = 0;
  try {
    const { rows: openRows } = await db._pool.query(
      `SELECT COUNT(*)::int AS count
         FROM bulk_email_opens o
         JOIN bulk_email_logs c ON c.id = o.log_id
         ${where}`,
      params,
    );
    read = Number(openRows[0]?.count || 0);
  } catch {
    read = 0;
  }
  return { accepted, sent, delivered, read, failed, total };
}

function textToHtml(text) {
  const escaped = String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.6;color:#111827">${escaped.replace(/\n/g, '<br />')}</div>`;
}

function personalize(value, recipient, { html = false } = {}) {
  return applyPersonalization(value, {
    name: recipient.name || recipient.email.split('@')[0],
    email: recipient.email,
  }, { html });
}

async function getCampaignRow(id) {
  const { rows } = await db._pool.query('SELECT * FROM bulk_email_logs WHERE id = $1::bigint', [id]);
  return rows[0] || null;
}

function countResults(recipients) {
  let sent = 0;
  let failed = 0;
  let processed = 0;
  for (const recipient of recipients) {
    if (recipient.ok === true) {
      sent += 1;
      processed += 1;
    } else if (recipient.ok === false) {
      failed += 1;
      processed += 1;
    }
  }
  return { sent, failed, processed };
}

async function persistCampaignProgress(id, recipients, status) {
  const { sent, failed, processed } = countResults(recipients);
  await db._pool.query(
    `UPDATE bulk_email_logs
        SET recipients = $2::jsonb,
            sent_count = $3,
            failed_count = $4,
            processed_count = $5,
            status = $6
      WHERE id = $1::bigint`,
    [id, JSON.stringify(recipients), sent, failed, processed, status],
  );
  return { sent, failed, processed };
}

async function finishCampaign(id, recipients, status, lastError = null) {
  const { sent, failed } = await persistCampaignProgress(id, recipients, status);
  await db._pool.query(
    `UPDATE bulk_email_logs
        SET status = $2,
            sent_count = $3,
            failed_count = $4,
            finished_at = COALESCE(finished_at, NOW()),
            last_error = $5
      WHERE id = $1::bigint`,
    [id, status, sent, failed, lastError],
  );
}

/**
 * Validate and queue a campaign. The row is created *before* any email is sent
 * so a crash or restart cannot lose the record of the campaign. Sending itself
 * happens in the background via runBulkEmailCampaign().
 */
export async function createBulkEmailCampaign({ subject, text, html, source, recipients, attachments, createdBy, senderId, senderIds, ownerUserId = null } = {}) {
  let requested = normalizeRecipients(recipients);
  if (!requested.length) throw new Error('No valid recipients selected');
  if (!String(subject || '').trim()) throw new Error('Subject is required');
  const files = Array.isArray(attachments) ? attachments : [];
  const attachmentBytes = files.reduce((sum, file) => sum + (file?.content?.length || 0), 0);
  if (attachmentBytes > maxAttachmentBytes()) throw attachmentLimitError(attachmentBytes);

  // Extractor campaigns only send to emails that passed SMTP verification, even
  // if an older client or stale list handed over an unverified address.
  if (source === 'extractor') {
    const emails = requested.map((recipient) => recipient.email);
    const extractorParams = [emails];
    let extractorOwnerClause = '';
    if (ownerUserId) {
      extractorParams.push(String(ownerUserId));
      extractorOwnerClause = ` AND ${leadVisibilitySql('', '$2')}`;
    }
    const { rows: validRows } = await db._pool.query(
      `SELECT DISTINCT lower(email) AS email
         FROM extractor_leads
        WHERE workspace_id = 'default'
          AND email IS NOT NULL AND email <> ''
          AND email_valid IS TRUE
          AND COALESCE(lead_status, 'new') <> 'invalid'${extractorOwnerClause}
          AND lower(email) = ANY($1::text[])`,
      extractorParams,
    );
    const validSet = new Set(validRows.map((row) => row.email));
    requested = requested.filter((recipient) => validSet.has(recipient.email));
    if (!requested.length) throw new Error('No SMTP-valid extractor emails selected');
  }

  // Fail before creating the campaign row: a queued campaign must always have
  // usable sender(s), otherwise Resume would keep failing.
  const senders = await resolveSendersForSend(
    Array.isArray(senderIds) && senderIds.length ? senderIds : senderId,
  );
  // Preflight every selected sender before creating the campaign row so a
  // revoked app password fails once with an actionable message instead of
  // producing dozens of per-recipient auth failures mid-campaign.
  for (const sender of senders) {
    const verification = await verifySenderLogin(sender);
    if (!verification.ok) {
      throw new Error(`Sender ${sender.email} could not be verified: ${verification.message}`);
    }
  }
  const primarySender = senders[0];

  const unsubscribed = await getUnsubscribedSet();
  const sendable = requested.filter((recipient) => !unsubscribed.has(recipient.email));
  const skipped = requested.length - sendable.length;
  if (!sendable.length) throw new Error('All selected recipients have unsubscribed');

  // Fill each selected sender only up to its remaining 180/day quota before
  // moving to the next. Recipients beyond total remaining capacity stay unsent.
  const senderUsage = await getBulkEmailSenderUsage(senders.map((sender) => sender.email));
  const senderRemaining = senders.map((sender) => (
    senderUsage.get(String(sender.email || '').toLowerCase())?.remaining ?? PER_SENDER_LIMIT
  ));
  const capacity = senderRemaining.reduce((sum, value) => sum + value, 0);
  if (capacity <= 0) {
    throw new Error(`All selected sender emails have already reached the ${PER_SENDER_LIMIT}/day limit. Select another sender or try again tomorrow.`);
  }
  const senderPlan = senders.map((sender, index) => ({
    id: String(sender.id),
    email: sender.email,
    display_name: sender.display_name || null,
    limit: PER_SENDER_LIMIT,
    remaining_at_queue: senderRemaining[index],
    assigned: 0,
  }));
  const rows = [];
  let senderCursor = 0;
  for (const recipient of sendable) {
    while (senderCursor < senders.length && (senderRemaining[senderCursor] || 0) <= 0) senderCursor += 1;
    const sender = senderCursor < senders.length ? senders[senderCursor] : null;
    if (sender) {
      senderRemaining[senderCursor] -= 1;
      senderPlan[senderCursor].assigned += 1;
    }
    rows.push({
      email: recipient.email,
      name: recipient.name,
      ok: null,
      error: null,
      sender_id: sender ? String(sender.id) : null,
      sender_email: sender ? sender.email : null,
    });
  }
  const unsent = Math.max(0, rows.length - capacity);

  const { rows: inserted } = await db._pool.query(
    `INSERT INTO bulk_email_logs
       (subject, body, html, source, total_recipients, sent_count, failed_count,
        processed_count, recipients, created_by, status, sender_id, sender_email, sender_plan)
     VALUES ($1, $2, $3, $4, $5, 0, 0, 0, $6::jsonb, $7, 'queued', $8, $9, $10::jsonb)
     RETURNING id, status, total_recipients, created_at`,
    [
      String(subject).trim(),
      text || '',
      html || null,
      source || null,
      rows.length,
      JSON.stringify(rows),
      createdBy || null,
      primarySender.id,
      primarySender.email,
      JSON.stringify(senderPlan),
    ],
  );

  const campaignId = inserted[0].id;
  const attachmentMeta = [];
  for (let i = 0; i < files.length; i += 1) {
    const file = files[i];
    if (!file?.content) continue;
    const { rows: savedFile } = await db._pool.query(
      `INSERT INTO bulk_email_attachments (owner_type, owner_id, filename, content_type, data, sort_order)
       VALUES ('campaign', $1, $2, $3, $4, $5)
       RETURNING id`,
      [campaignId, file.filename || 'attachment', file.contentType || 'application/octet-stream', file.content, i],
    );
    attachmentMeta.push({
      index: attachmentMeta.length,
      filename: file.filename || 'attachment',
      contentType: file.contentType || 'application/octet-stream',
      size: file.content?.length || 0,
      campaignAttachmentId: savedFile[0]?.id || null,
    });
  }

  // Mirror the campaign into each assigned sender's mailbox "Sent" folder so
  // the Mailbox tab shows exactly what went out and from which account. One
  // row PER RECIPIENT, like Gmail. Bodies are not duplicated: the reading pane
  // falls back to the campaign copy on bulk_email_logs when the Sent row has
  // none. Recipients left unsent (beyond sender capacity) get no Sent row.
  try {
    const snippet = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 240);
    const senderByEmail = new Map(senders.map((sender) => [String(sender.email || '').toLowerCase(), sender]));
    const grouped = new Map();
    rows.forEach((recipient, index) => {
      if (!recipient.sender_email) return;
      const key = String(recipient.sender_email).toLowerCase();
      if (!grouped.has(key)) grouped.set(key, []);
      grouped.get(key).push({ idx: index, email: recipient.email, name: recipient.name || null });
    });
    for (const [key, recipientRows] of grouped) {
      const sender = senderByEmail.get(key);
      if (!sender || !recipientRows.length) continue;
      const domain = String(sender.email).split('@')[1] || 'ucs-crm';
      await db._pool.query(
        `INSERT INTO email_messages
           (account_email, folder, message_id, from_email, from_name, to_email, to_name, subject, snippet,
            body_text, body_html, has_attachments, attachments, received_at, is_read, campaign_id)
         SELECT $1::text, 'Sent',
                'sent-campaign-' || $2::bigint || '-' || r.idx || '@' || $3::text,
                $1::text, $4::text, r.email, r.name, $5::text, $6::text,
                NULL, NULL, $7::boolean, $8::jsonb, NOW(), TRUE, $2::bigint
           FROM jsonb_to_recordset($9::jsonb) AS r(idx int, email text, name text)
         ON CONFLICT (account_email, message_id) DO NOTHING`,
        [
          sender.email,
          campaignId,
          domain,
          sender.display_name || null,
          String(subject).trim(),
          snippet,
          attachmentMeta.length > 0,
          JSON.stringify(attachmentMeta),
          JSON.stringify(recipientRows),
        ],
      );
    }
  } catch (error) {
    console.error('Bulk email sent-mail mirror failed:', error?.message || error);
  }

  // Mirror each recipient as a CRM lead so bulk-email audiences show up in the
  // Leads list (Accounts + UFS Admin). Dedup by (email, source) so re-sends do
  // not create duplicate lead rows.
  try {
    const { data: existing } = await db
      .from('leads')
      .select('email')
      .eq('source', 'Bulk Email');
    const existingEmails = new Set((existing || []).map((r) => String(r.email || '').toLowerCase().trim()).filter(Boolean));
    const newLeads = sendable
      .filter((r) => !existingEmails.has(String(r.email || '').toLowerCase().trim()))
      .map((r) => ({
        name: r.name ? String(r.name).trim() : String(r.email).split('@')[0],
        email: r.email,
        phone: null,
        source: 'Bulk Email',
        status: 'new',
        notes: `Bulk email campaign #${campaignId}: ${String(subject).trim()}`,
        created_by: null,
        created_by_name: createdBy || null,
      }));
    if (newLeads.length) {
      await db.from('leads').insert(newLeads);
    }
  } catch (e) {
    console.error('Bulk email lead creation failed:', e?.message || e);
  }

  return {
    id: campaignId,
    status: inserted[0].status,
    total: inserted[0].total_recipients,
    skipped,
    capacity,
    unsent,
    senders: senderPlan.map((plan) => ({
      id: plan.id,
      email: plan.email,
      limit: plan.limit,
      assigned: plan.assigned,
    })),
  };
}

/** Background sender. Safe to call again to resume a partially sent campaign. */
export async function runBulkEmailCampaign(id, { unsubscribeBaseUrl } = {}) {
  const key = String(id);
  if (runningCampaigns.has(key)) return { status: 'processing', alreadyRunning: true };
  runningCampaigns.add(key);

  try {
    const campaign = await getCampaignRow(id);
    if (!campaign) throw new Error('Campaign not found');

    const recipients = (Array.isArray(campaign.recipients) ? campaign.recipients : []).map((recipient) => ({
      email: recipient.email,
      name: recipient.name || null,
      ok: recipient.ok === true ? true : recipient.ok === false ? false : null,
      error: recipient.error || null,
      sender_id: recipient.sender_id || null,
      sender_email: recipient.sender_email || null,
    }));
    const hasSenderPlan = Array.isArray(campaign.sender_plan) && campaign.sender_plan.length > 0;

    cancelRequests.delete(key);
    await db._pool.query(
      `UPDATE bulk_email_logs
          SET status = 'processing',
              started_at = COALESCE(started_at, NOW()),
              finished_at = NULL,
              last_error = NULL
        WHERE id = $1::bigint`,
      [id],
    );

    const pendingIndexes = recipients
      .map((recipient, index) => (recipient.ok === true ? -1 : index))
      .filter((index) => index >= 0);

    if (!pendingIndexes.length) {
      const { failed } = countResults(recipients);
      const finalStatus = failed > 0 ? (failed < recipients.length ? 'partial' : 'failed') : 'completed';
      await finishCampaign(id, recipients, finalStatus);
      return { status: finalStatus };
    }

    const senders = await resolveSendersForCampaign(campaign);
    const primarySender = senders[0];
    // Keep legacy single-sender campaigns pointing at the sender actually used.
    if (!hasSenderPlan && (String(campaign.sender_id || '') !== String(primarySender.id) || campaign.sender_email !== primarySender.email)) {
      await db._pool.query(
        `UPDATE bulk_email_logs SET sender_id = $2, sender_email = $3 WHERE id = $1::bigint`,
        [id, primarySender.id, primarySender.email],
      );
    }
    // Default send mode is the plain-text one-to-one shape that reached Inbox
    // in the sender test: no HTML design, inline images, tracking pixel or
    // unsubscribe footer/headers. Small regular attachments (PDFs, images)
    // still go out as normal file attachments under the size guard below.
    // HTML mode only runs when explicitly enabled with BULK_EMAIL_PLAIN_ONLY=false.
    const plainTextOnly = campaignPlainTextOnly();
    let htmlTemplate = null;
    const attachments = [];
    if (!plainTextOnly) {
      const inline = campaign.html
        ? await buildInlineImageAttachments(campaign.html)
        : { html: campaign.html, attachments: [] };
      htmlTemplate = inline.html;
      attachments.push(...(inline.attachments || []));

      // Campaign attachments (one row per file). Images are embedded inline at the
      // top of the body (one <img> each); everything else is a plain file attachment.
      const { rows: attachmentRows } = await db._pool.query(
        `SELECT filename, content_type, data
           FROM bulk_email_attachments
          WHERE owner_type = 'campaign' AND owner_id = $1::bigint
          ORDER BY sort_order ASC, id ASC`,
        [id],
      );
      for (const row of attachmentRows) {
        const attachment = {
          filename: row.filename || 'attachment',
          contentType: row.content_type || 'application/octet-stream',
          content: row.data,
        };
        if (htmlTemplate && String(attachment.contentType).startsWith('image/')) {
          const cid = `campaignattachment.${crypto.randomBytes(6).toString('hex')}@ucs-crm`;
          htmlTemplate = `${htmlTemplate}<div style="text-align:center;margin:16px 0 0;"><img src="cid:${cid}" alt="${String(attachment.filename).replace(/"/g, '')}" style="max-width:100%;height:auto;border:0;" /></div>`;
          attachments.push({
            filename: attachment.filename,
            content: attachment.content,
            contentType: attachment.contentType,
            cid,
            contentDisposition: 'inline',
          });
        } else {
          attachments.push({
            filename: attachment.filename,
            content: attachment.content,
            contentType: attachment.contentType,
          });
        }
      }
    } else {
      // Plain mode: keep campaign files as normal attachments (no inline CIDs
      // and no HTML wrapper) so documents still reach the recipient.
      const { rows: attachmentRows } = await db._pool.query(
        `SELECT filename, content_type, data
           FROM bulk_email_attachments
          WHERE owner_type = 'campaign' AND owner_id = $1::bigint
          ORDER BY sort_order ASC, id ASC`,
        [id],
      );
      for (const row of attachmentRows) {
        if (!row?.data) continue;
        attachments.push({
          filename: row.filename || 'attachment',
          content: row.data,
          contentType: row.content_type || 'application/octet-stream',
        });
      }
    }
    const attachmentBytes = attachments.reduce((sum, file) => sum + (file?.content?.length || 0), 0);
    if (attachmentBytes > maxAttachmentBytes()) throw attachmentLimitError(attachmentBytes);

    const batchSize = campaignBatchSize();
    const delayMs = campaignBatchDelayMs();
    const publicBase = normalizePublicBaseUrl(unsubscribeBaseUrl);
    const plainBody = plainTextOnly ? stripLeadingDesignPlaceholders(campaign.body) : campaign.body;

    // Assign pending recipients to a sender with current-day capacity. This is
    // also what makes Resume/Retry work for older campaigns whose sender plan
    // left recipients unassigned after hitting an earlier daily limit, or whose
    // daily limit has since been increased. Failed recipients are retried first
    // (original order), then unassigned pending recipients fill any remaining
    // slot. Recipients beyond capacity get an explicit pending reason instead of
    // silently sitting with no sender forever.
    const senderById = new Map(senders.map((item) => [String(item.id), item]));
    const senderByEmail = new Map(senders.map((item) => [String(item.email || '').toLowerCase(), item]));
    const senderUsage = await getBulkEmailSenderUsage(
      senders.map((item) => item.email),
      { excludeCampaignId: id },
    );
    const senderRemaining = new Map(senders.map((sender) => {
      const usage = senderUsage.get(String(sender.email || '').toLowerCase());
      return [String(sender.id), usage?.remaining ?? PER_SENDER_LIMIT];
    }));
    const pendingBySender = new Map();
    let deferredByLimit = 0;
    for (const recipientIndex of pendingIndexes) {
      const recipient = recipients[recipientIndex];
      let preferred = null;
      if (hasSenderPlan) {
        if (recipient.sender_email) preferred = senderByEmail.get(String(recipient.sender_email).toLowerCase()) || null;
        if (!preferred && recipient.sender_id) preferred = senderById.get(String(recipient.sender_id)) || null;
      } else {
        preferred = primarySender;
      }
      let sender = preferred && (senderRemaining.get(String(preferred.id)) || 0) > 0 ? preferred : null;
      if (!sender) {
        sender = senders.find((item) => (senderRemaining.get(String(item.id)) || 0) > 0) || null;
      }
      if (!sender) {
        deferredByLimit += 1;
        if (recipient.ok == null) {
          recipient.error = `Daily sending limit reached (${PER_SENDER_LIMIT} per sender). This recipient will stay pending until sender capacity is available.`;
        }
        continue;
      }
      recipient.sender_id = String(sender.id);
      recipient.sender_email = sender.email;
      if (recipient.ok == null) recipient.error = null;
      senderRemaining.set(String(sender.id), (senderRemaining.get(String(sender.id)) || 0) - 1);
      const senderKey = String(sender.id);
      if (!pendingBySender.has(senderKey)) pendingBySender.set(senderKey, []);
      pendingBySender.get(senderKey).push(recipientIndex);
    }
    const totalAssignedPending = [...pendingBySender.values()].reduce((sum, list) => sum + list.length, 0);

    const assignedBySender = new Map();
    for (const recipient of recipients) {
      if (!recipient.sender_email) continue;
      const key = String(recipient.sender_email).toLowerCase();
      assignedBySender.set(key, (assignedBySender.get(key) || 0) + 1);
    }
    const updatedSenderPlan = senders.map((sender) => ({
      id: String(sender.id),
      email: sender.email,
      display_name: sender.display_name || null,
      limit: PER_SENDER_LIMIT,
      remaining_at_queue: senderUsage.get(String(sender.email || '').toLowerCase())?.remaining ?? PER_SENDER_LIMIT,
      assigned: assignedBySender.get(String(sender.email || '').toLowerCase()) || 0,
    }));
    await db._pool.query(
      `UPDATE bulk_email_logs
          SET recipients = $2::jsonb,
              sender_plan = $3::jsonb
        WHERE id = $1::bigint`,
      [id, JSON.stringify(recipients), JSON.stringify(updatedSenderPlan)],
    );

    if (!totalAssignedPending) {
      const { failed } = countResults(recipients);
      const finalStatus = failed > 0 ? (failed < recipients.length ? 'partial' : 'failed') : 'partial';
      await finishCampaign(id, recipients, finalStatus);
      return {
        status: finalStatus,
        unsent: recipients.length - countResults(recipients).processed,
        deferredByLimit,
      };
    }

    let doneCount = 0;
    for (const sender of senders) {
      const senderIndexes = pendingBySender.get(String(sender.id)) || [];
      if (!senderIndexes.length) continue;
      const transporter = getTransportForSender(sender);
      const fromHeader = buildSenderFromHeader(sender);
      let authFailureMessage = null;

      for (let i = 0; i < senderIndexes.length; i += batchSize) {
        if (cancelRequests.has(key)) {
          cancelRequests.delete(key);
          await finishCampaign(id, recipients, 'cancelled');
          return { status: 'cancelled' };
        }

        const batchIndexes = senderIndexes.slice(i, i + batchSize);
        const settled = await Promise.allSettled(batchIndexes.map(async (recipientIndex) => {
          const recipient = recipients[recipientIndex];
          const check = await validateCampaignRecipient(recipient.email);
          if (!check.valid) throw new Error(check.message);
          const personalizedText = personalize(plainBody, recipient);
          const personalizedSubject = personalize(campaign.subject, recipient);

          // Plain mode sends the exact one-to-one message shape that landed in
          // Inbox: only text plus from/replyTo/messageId, with any campaign
          // documents attached as normal files. No html part means no
          // tracking pixel and no unsubscribe footer/headers.
          if (plainTextOnly) {
            await transporter.sendMail({
              from: fromHeader,
              to: recipient.email,
              replyTo: sender.email,
              messageId: buildOutboundMessageId(sender.email),
              subject: personalizedSubject,
              text: personalizedText,
              attachments,
            });
            return;
          }

          // HTML mode (BULK_EMAIL_PLAIN_ONLY=false).
          // Manual sends (source === 'manual') are one-off messages, not
          // marketing campaigns, so they must not carry the unsubscribe footer
          // or List-Unsubscribe headers.
          const includeUnsubscribe = String(campaign.source || '').toLowerCase() !== 'manual';
          const oneClickUnsubscribeUrl = includeUnsubscribe && publicBase
            ? buildUnsubscribeUrl(publicBase, recipient.email)
            : '';
          const unsubscribeLink = includeUnsubscribe
            ? (oneClickUnsubscribeUrl || buildMailtoUnsubscribeUrl(sender.email))
            : '';
          const personalizedHtml = htmlTemplate
            ? personalize(htmlTemplate, recipient, { html: true })
            : textToHtml(personalizedText);

          const htmlWithUnsubscribe = includeUnsubscribe && unsubscribeLink
            ? appendUnsubscribeHtml(personalizedHtml, unsubscribeLink)
            : personalizedHtml;
          // No public origin -> omit the open pixel instead of emitting a
          // localhost/LAN URL that spam filters flag.
          const trackingPixel = publicBase ? buildEmailOpenPixel(publicBase, id, recipient.email) : '';
          const unsubscribeHeaders = includeUnsubscribe && unsubscribeLink
            ? (oneClickUnsubscribeUrl
              ? {
                'List-Unsubscribe': `<${oneClickUnsubscribeUrl}>`,
                'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
              }
              : { 'List-Unsubscribe': `<${unsubscribeLink}>` })
            : undefined;

          await transporter.sendMail({
            from: fromHeader,
            to: recipient.email,
            replyTo: sender.email,
            messageId: buildOutboundMessageId(sender.email),
            subject: personalizedSubject,
            text: includeUnsubscribe && unsubscribeLink
              ? appendUnsubscribeText(personalizedText, unsubscribeLink)
              : personalizedText,
            html: `${htmlWithUnsubscribe}${trackingPixel}`,
            headers: unsubscribeHeaders,
            attachments,
          });
        }));

        settled.forEach((item, index) => {
          const recipient = recipients[batchIndexes[index]];
          recipient.ok = item.status === 'fulfilled';
          if (item.status === 'fulfilled') {
            recipient.error = null;
            return;
          }
          recipient.error = friendlySmtpError(item.reason, sender) || 'Send failed';
          if (isSmtpAuthError(item.reason)) authFailureMessage = recipient.error;
        });

        if (cancelRequests.has(key)) {
          cancelRequests.delete(key);
          await finishCampaign(id, recipients, 'cancelled');
          return { status: 'cancelled' };
        }

        if (authFailureMessage) {
          // This sender's credentials are rejected; every later attempt on it
          // would fail the same way. Record the remaining assigned recipients
          // with the actionable message and let the next sender continue.
          for (const restIndex of senderIndexes.slice(i + batchSize)) {
            const recipient = recipients[restIndex];
            if (recipient.ok === true) continue;
            recipient.ok = false;
            recipient.error = authFailureMessage;
          }
          doneCount += senderIndexes.length - i;
          await persistCampaignProgress(id, recipients, 'processing');
          break;
        }

        doneCount += batchIndexes.length;
        await persistCampaignProgress(id, recipients, 'processing');

        if (doneCount < totalAssignedPending) await sleep(delayMs);
      }
    }

    const { failed, processed, sent } = countResults(recipients);
    const unsent = Math.max(0, recipients.length - processed);
    let finalStatus = 'completed';
    if (unsent > 0) finalStatus = 'partial';
    else if (failed > 0) finalStatus = failed < recipients.length ? 'partial' : 'failed';
    await finishCampaign(id, recipients, finalStatus);
    return { status: finalStatus, sent, failed, unsent };
  } catch (error) {
    try {
      await db._pool.query(
        `UPDATE bulk_email_logs
            SET status = 'failed',
                last_error = $2,
                finished_at = COALESCE(finished_at, NOW())
          WHERE id = $1::bigint`,
        [id, error?.message || 'Campaign failed'],
      );
    } catch { /* best effort */ }
    throw error;
  } finally {
    runningCampaigns.delete(key);
  }
}

/** Ask a running campaign to stop after the current batch. */
export async function cancelBulkEmailCampaign(id) {
  const key = String(id);
  // Only queue an in-memory cancel when a sender loop is actually running.
  // Otherwise the flag would sit in the set forever for a queued campaign.
  if (runningCampaigns.has(key)) cancelRequests.add(key);
  const { rowCount } = await db._pool.query(
    `UPDATE bulk_email_logs
        SET status = 'cancelled', finished_at = COALESCE(finished_at, NOW())
      WHERE id = $1::bigint AND status IN ('queued', 'processing')`,
    [id],
  );
  return rowCount > 0;
}

/**
 * On startup nothing can legitimately be mid-send, so any campaign still marked
 * queued/processing was cut off by a restart. Flag it as interrupted so the UI
 * can offer Resume instead of leaving it stuck forever.
 */
export async function recoverInterruptedBulkEmails() {
  const { rowCount } = await db._pool.query(
    `UPDATE bulk_email_logs
        SET status = 'interrupted',
            finished_at = COALESCE(finished_at, NOW()),
            last_error = COALESCE(last_error, 'Server restarted before the campaign finished')
      WHERE status IN ('queued', 'processing')`,
  );
  if (rowCount > 0) console.log(`Marked ${rowCount} interrupted bulk email campaign(s) for resume.`);
  return rowCount;
}

export async function listBulkEmailLogs({ page = 1, limit = 20, senderIds = null, senderEmails = null } = {}) {
  const pageNum = Math.max(1, Number(page) || 1);
  const limitNum = Math.min(100, Math.max(1, Number(limit) || 20));
  const offset = (pageNum - 1) * limitNum;
  const ids = Array.isArray(senderIds)
    ? senderIds.map((v) => Number(v)).filter((v) => Number.isInteger(v) && v > 0)
    : null;
  const emails = Array.isArray(senderEmails)
    ? senderEmails.map((e) => String(e || '').toLowerCase().trim()).filter(Boolean)
    : [];
  let where = '';
  const params = [];
  if (ids) {
    if (ids.length && emails.length) {
      params.push(ids, emails);
      where = `WHERE sender_id = ANY($1::bigint[]) OR lower(COALESCE(sender_email, '')) = ANY($2::text[])`;
    } else if (ids.length) {
      params.push(ids);
      where = `WHERE sender_id = ANY($1::bigint[])`;
    } else if (emails.length) {
      params.push(emails);
      where = `WHERE lower(COALESCE(sender_email, '')) = ANY($1::text[])`;
    } else {
      return { logs: [], total: 0, page: pageNum, limit: limitNum };
    }
  }
  const limitParam = params.length + 1;
  const offsetParam = params.length + 2;

  const [{ rows }, { rows: countRows }] = await Promise.all([
    db._pool.query(
      `SELECT id, subject, source, status, total_recipients, sent_count, failed_count,
              processed_count, created_by, created_at, started_at, finished_at,
              sender_id, sender_email, sender_plan
         FROM bulk_email_logs
         ${where}
        ORDER BY created_at DESC
        LIMIT $${limitParam} OFFSET $${offsetParam}`,
      [...params, limitNum, offset],
    ),
    db._pool.query(`SELECT COUNT(*)::int AS total FROM bulk_email_logs ${where}`, params),
  ]);

  return {
    logs: rows,
    total: countRows[0]?.total || 0,
    page: pageNum,
    limit: limitNum,
  };
}

export async function getBulkEmailLog(id) {
  const { rows } = await db._pool.query(
    `SELECT id, subject, body, source, status, total_recipients, sent_count, failed_count,
            processed_count, recipients, created_by, created_at, started_at, finished_at, last_error,
            sender_id, sender_email, sender_plan
       FROM bulk_email_logs
      WHERE id = $1::bigint`,
    [id],
  );
  return rows[0] || null;
}

// Reply text saved before the body column existed only lives in the lead's
// notes; pull the last "--- Reply received ... ---" block out of it.
function replyBodyFromNotes(notes) {
  const text = String(notes || '');
  const marker = '--- Reply received ';
  const at = text.lastIndexOf(marker);
  if (at === -1) return '';
  const block = text.slice(at);
  const lineEnd = block.indexOf('---\n');
  const body = lineEnd === -1 ? block.replace(/^---[^\n]*---\n?/, '') : block.slice(lineEnd + 4);
  return body.trim();
}

/**
 * Replies captured from the bulk-email inbox, one row per lead (the latest
 * reply) so the Email Leads view stays a lead list rather than a message log.
 */
export async function listBulkEmailReplies({ search = '', limit = 500, senderIds = null } = {}) {
  const term = String(search || '').trim();
  const limitNum = Math.min(500, Math.max(1, Number(limit) || 500));
  const params = [];
  const clauses = [];
  if (term) {
    params.push(`%${term}%`);
    clauses.push(`(
      r.from_email ILIKE $${params.length} OR r.from_name ILIKE $${params.length}
      OR l.name ILIKE $${params.length} OR l.email ILIKE $${params.length}
      OR c.subject ILIKE $${params.length} OR r.subject ILIKE $${params.length}
    )`);
  }
  if (Array.isArray(senderIds)) {
    const ids = senderIds.map((v) => Number(v)).filter((v) => Number.isInteger(v) && v > 0);
    if (!ids.length) return [];
    params.push(ids);
    clauses.push(`c.sender_id = ANY($${params.length}::bigint[])`);
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  params.push(limitNum);

  const { rows } = await db._pool.query(
    `SELECT * FROM (
       SELECT DISTINCT ON (COALESCE(r.lead_id::text, r.message_id))
              r.message_id, r.campaign_id, r.lead_id, r.from_email, r.from_name,
              r.subject, r.received_at, r.body,
              l.name AS lead_name, l.email, l.phone, l.status AS lead_status,
              l.notes AS lead_notes,
              c.subject AS campaign_subject,
              (SELECT COUNT(*)::int FROM bulk_email_replies r2
                WHERE COALESCE(r2.lead_id::text, r2.message_id) = COALESCE(r.lead_id::text, r.message_id)) AS reply_count
         FROM bulk_email_replies r
         LEFT JOIN leads l ON l.id = r.lead_id
         LEFT JOIN bulk_email_logs c ON c.id = r.campaign_id
         ${where}
        ORDER BY COALESCE(r.lead_id::text, r.message_id), r.received_at DESC NULLS LAST
     ) t
     ORDER BY t.received_at DESC NULLS LAST
     LIMIT $${params.length}`,
    params,
  );

  return rows.map((row) => {
    const { lead_notes, ...rest } = row;
    return { ...rest, body: row.body || replyBodyFromNotes(lead_notes) };
  });
}

export async function listBulkEmailTemplates() {
  const { rows } = await db._pool.query(
    `SELECT t.id, t.name, t.subject, t.body, t.created_by, t.created_at, t.updated_at, t.company_id,
            t.attachment_name, t.attachment_type,
            (t.attachment_data IS NOT NULL) AS has_attachment,
            (SELECT COUNT(*)::int FROM bulk_email_attachments a WHERE a.owner_type = 'template' AND a.owner_id = t.id) AS attachment_count,
            (SELECT COALESCE(array_agg(a.filename ORDER BY a.sort_order, a.id), ARRAY[]::text[]) FROM bulk_email_attachments a WHERE a.owner_type = 'template' AND a.owner_id = t.id) AS attachment_names,
            (design IS NOT NULL) AS has_design,
            (html IS NOT NULL) AS has_html
       FROM bulk_email_templates t
       ORDER BY t.name ASC`,
  );
  return rows.map((r) => ({
    ...r,
    has_attachment: (r.attachment_count || 0) > 0 || r.has_attachment,
    attachment_name: (Array.isArray(r.attachment_names) && r.attachment_names.length) ? r.attachment_names[0] : r.attachment_name,
  }));
}

export async function getBulkEmailTemplate(id) {
  const { rows } = await db._pool.query(
    `SELECT t.id, t.name, t.subject, t.body, t.design, t.html, t.created_by, t.created_at, t.updated_at, t.company_id,
            t.attachment_name, t.attachment_type,
            (t.attachment_data IS NOT NULL) AS has_attachment,
            (SELECT COUNT(*)::int FROM bulk_email_attachments a WHERE a.owner_type = 'template' AND a.owner_id = t.id) AS attachment_count,
            (SELECT COALESCE(array_agg(a.filename ORDER BY a.sort_order, a.id), ARRAY[]::text[]) FROM bulk_email_attachments a WHERE a.owner_type = 'template' AND a.owner_id = t.id) AS attachment_names,
            (design IS NOT NULL) AS has_design,
            (html IS NOT NULL) AS has_html
       FROM bulk_email_templates t
      WHERE t.id = $1::bigint`,
    [id],
  );
  const row = rows[0];
  if (!row) return null;
  return {
    ...row,
    has_attachment: (row.attachment_count || 0) > 0 || row.has_attachment,
    attachment_name: (Array.isArray(row.attachment_names) && row.attachment_names.length) ? row.attachment_names[0] : row.attachment_name,
  };
}

export async function getBulkEmailTemplateAttachments(id) {
  const { rows } = await db._pool.query(
    `SELECT id, filename, content_type, octet_length(data)::int AS size
       FROM bulk_email_attachments
      WHERE owner_type = 'template' AND owner_id = $1::bigint
      ORDER BY sort_order ASC, id ASC`,
    [id],
  );
  return rows.map((r) => ({
    id: r.id,
    filename: r.filename,
    contentType: r.content_type || 'application/octet-stream',
    size: Number(r.size) || 0,
  }));
}

export async function addBulkEmailTemplateAttachments(id, attachments = []) {
  const exists = await db._pool.query('SELECT 1 FROM bulk_email_templates WHERE id = $1::bigint', [id]);
  if (!exists.rows.length) return null;
  const next = await db._pool.query(
    `SELECT COALESCE(MAX(sort_order) + 1, 0)::int AS next
       FROM bulk_email_attachments
      WHERE owner_type = 'template' AND owner_id = $1::bigint`,
    [id],
  );
  let order = Number(next.rows[0]?.next) || 0;
  for (const file of Array.isArray(attachments) ? attachments : []) {
    if (!file?.content) continue;
    await db._pool.query(
      `INSERT INTO bulk_email_attachments (owner_type, owner_id, filename, content_type, data, sort_order)
       VALUES ('template', $1, $2, $3, $4, $5)`,
      [id, file.filename || 'attachment', file.contentType || 'application/octet-stream', file.content, order],
    );
    order += 1;
  }
  return getBulkEmailTemplateAttachments(id);
}

export async function deleteBulkEmailTemplateAttachment(id, attachmentId) {
  const { rowCount } = await db._pool.query(
    `DELETE FROM bulk_email_attachments
      WHERE owner_type = 'template' AND owner_id = $1::bigint AND id = $2::bigint`,
    [id, attachmentId],
  );
  return rowCount > 0;
}

export async function getBulkEmailTemplateAttachment(id, attachmentId = null) {
  let row;
  if (attachmentId) {
    const { rows } = await db._pool.query(
      `SELECT filename, content_type, data
         FROM bulk_email_attachments
        WHERE owner_type = 'template' AND owner_id = $1::bigint AND id = $2::bigint`,
      [id, attachmentId],
    );
    row = rows[0];
  } else {
    const { rows } = await db._pool.query(
      `SELECT filename, content_type, data
         FROM bulk_email_attachments
        WHERE owner_type = 'template' AND owner_id = $1::bigint
        ORDER BY sort_order ASC, id ASC
        LIMIT 1`,
      [id],
    );
    row = rows[0];
    // Fallback to legacy single column for unmigrated rows.
    if (!row) {
      const { rows: legacy } = await db._pool.query(
        `SELECT attachment_name, attachment_type, attachment_data
           FROM bulk_email_templates
          WHERE id = $1::bigint`,
        [id],
      );
      const l = legacy[0];
      if (l?.attachment_data) {
        return { filename: l.attachment_name || 'attachment', contentType: l.attachment_type || 'application/octet-stream', content: l.attachment_data };
      }
      return null;
    }
  }
  if (!row?.data) return null;
  return { filename: row.filename || 'attachment', contentType: row.content_type || 'application/octet-stream', content: row.data };
}

function normalizeCompanyId(value) {
  const s = String(value || '').trim();
  return s && UUID_RE.test(s) ? s : null;
}

export async function createBulkEmailTemplate({ name, subject, body, createdBy, attachments, design, html, company_id } = {}) {
  const { rows } = await db._pool.query(
    `INSERT INTO bulk_email_templates
       (name, subject, body, created_by, design, html, company_id)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7::uuid)
     RETURNING id, name, subject, body, created_by, created_at, updated_at, company_id,
               (design IS NOT NULL) AS has_design,
               (html IS NOT NULL) AS has_html`,
    [
      name,
      subject,
      body,
      createdBy || null,
      design ? JSON.stringify(design) : null,
      html || null,
      normalizeCompanyId(company_id),
    ],
  );
  const templateId = rows[0].id;
  const files = Array.isArray(attachments) ? attachments : [];
  for (let i = 0; i < files.length; i += 1) {
    const file = files[i];
    if (!file?.content) continue;
    await db._pool.query(
      `INSERT INTO bulk_email_attachments (owner_type, owner_id, filename, content_type, data, sort_order)
       VALUES ('template', $1, $2, $3, $4, $5)`,
      [templateId, file.filename || 'attachment', file.contentType || 'application/octet-stream', file.content, i],
    );
  }
  // Return with attachment metadata consistent with list/get.
  const full = await getBulkEmailTemplate(templateId);
  return full || rows[0];
}

export async function updateBulkEmailTemplate(id, { name, subject, body, attachments, removeAttachments, design, html, company_id } = {}) {
  const sets = ['name = $2', 'subject = $3', 'body = $4', 'updated_at = NOW()'];
  const params = [id, name, subject, body];
  if (company_id !== undefined) {
    sets.push(`company_id = $${params.push(normalizeCompanyId(company_id))}::uuid`);
  }
  if (design !== undefined) {
    const value = design ? JSON.stringify(design) : null;
    sets.push(`design = $${params.push(value)}::jsonb`);
  }
  if (html !== undefined) {
    sets.push(`html = $${params.push(html || null)}`);
  }

  const { rows } = await db._pool.query(
    `UPDATE bulk_email_templates
        SET ${sets.join(', ')}
      WHERE id = $1::bigint
      RETURNING id`,
    params,
  );
  if (!rows[0]) return null;

  if (removeAttachments) {
    await db._pool.query(
      `DELETE FROM bulk_email_attachments WHERE owner_type = 'template' AND owner_id = $1::bigint`,
      [id],
    );
  } else if (Array.isArray(attachments)) {
    await db._pool.query(
      `DELETE FROM bulk_email_attachments WHERE owner_type = 'template' AND owner_id = $1::bigint`,
      [id],
    );
    for (let i = 0; i < attachments.length; i += 1) {
      const file = attachments[i];
      if (!file?.content) continue;
      await db._pool.query(
        `INSERT INTO bulk_email_attachments (owner_type, owner_id, filename, content_type, data, sort_order)
         VALUES ('template', $1, $2, $3, $4, $5)`,
        [id, file.filename || 'attachment', file.contentType || 'application/octet-stream', file.content, i],
      );
    }
  }

  return getBulkEmailTemplate(id);
}

export async function duplicateBulkEmailTemplate(id, createdBy = null) {
  const { rows } = await db._pool.query('SELECT * FROM bulk_email_templates WHERE id = $1::bigint', [id]);
  const original = rows[0];
  if (!original) return null;
  const root = `${String(original.name || 'Template').trim()} (Copy)`.slice(0, 180);
  let name = root;
  for (let index = 2; index < 1000; index += 1) {
    const exists = await db._pool.query('SELECT 1 FROM bulk_email_templates WHERE name = $1 LIMIT 1', [name]);
    if (!exists.rows.length) break;
    name = `${root} ${index}`;
  }
  const inserted = await db._pool.query(
    `INSERT INTO bulk_email_templates
       (name, subject, body, created_by, attachment_name, attachment_type, attachment_data,
        design, html, company_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10)
     RETURNING id`,
    [
      name,
      original.subject,
      original.body,
      createdBy || original.created_by || null,
      original.attachment_name || null,
      original.attachment_type || null,
      original.attachment_data || null,
      original.design ? JSON.stringify(original.design) : null,
      original.html || null,
      original.company_id || null,
    ],
  );
  const newId = inserted.rows[0].id;
  await db._pool.query(
    `INSERT INTO bulk_email_attachments (owner_type, owner_id, filename, content_type, data, sort_order)
     SELECT 'template', $1::bigint, filename, content_type, data, sort_order
       FROM bulk_email_attachments
      WHERE owner_type = 'template' AND owner_id = $2::bigint
      ORDER BY sort_order ASC, id ASC`,
    [newId, id],
  );
  return getBulkEmailTemplate(newId);
}

export async function deleteBulkEmailTemplate(id) {
  await db._pool.query(`DELETE FROM bulk_email_attachments WHERE owner_type = 'template' AND owner_id = $1::bigint`, [id]);
  const { rowCount } = await db._pool.query(
    'DELETE FROM bulk_email_templates WHERE id = $1::bigint',
    [id],
  );
  return rowCount > 0;
}
