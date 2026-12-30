import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from './config.js';
import { q, withTransaction } from './db.js';
import {
  chatTypeForJid,
  jidToPhone,
  normalizeMessage,
  previewOf,
  rehydrateRaw,
  timestampToMs,
} from './whatsapp/normalize.js';

const STATUS_RANK = { error: 0, pending: 0, sent: 1, delivered: 2, read: 3, played: 4 };
const CHAT_COLUMNS = new Set([
  'name', 'type', 'avatar_url', 'about', 'participants', 'archived', 'pinned', 'muted',
  'unread_count', 'last_message_at', 'last_message_text', 'last_message_from_me',
  'last_message_sender', 'last_read_at',
]);
const BOOL_CHAT_COLUMNS = new Set(['archived', 'pinned', 'muted', 'last_message_from_me']);

function parseJson(value, fallback) {
  if (value == null) return fallback;
  if (typeof value === 'object') return value;
  try { return JSON.parse(value); } catch { return fallback; }
}

function nowMs() {
  return Date.now();
}

function cleanStr(value) {
  if (typeof value !== 'string') return value;
  let out = value.replace(/\u0000/g, '');
  if (typeof out.toWellFormed === 'function') out = out.toWellFormed();
  return out;
}

function cleanJson(value) {
  return JSON.stringify(value ?? {}, (_key, v) => (typeof v === 'string' ? cleanStr(v) : v));
}

export function formatPhoneJid(jid) {
  if (String(jid || '').endsWith('@lid')) return 'WhatsApp contact';
  const user = jidToPhone(jid);
  if (!user) return 'Unknown';
  return user.length > 10 ? `+${user}` : user;
}

/* ------------------------------------------------------------------ */
/* Contacts                                                            */
/* ------------------------------------------------------------------ */

function contactFields(contact) {
  const id = contact.id || contact.jid;
  if (!id) return null;
  return {
    jid: id,
    name: cleanStr(String(contact.name || contact.verifiedName || '').trim()),
    notify: cleanStr(String(contact.notify || '').trim()),
    phone: jidToPhone(contact.phoneNumber || contact.lid || id),
    about: cleanStr(String(contact.status || contact.about || '').trim()),
    updatedAt: nowMs(),
  };
}

async function upsertContactInternal(accountId, contact, client) {
  const fields = contactFields(contact);
  if (!fields) return;
  await q(`
    INSERT INTO wa_emp_contacts (account_id, jid, name, notify, phone, about, updated_at)
    VALUES ($1, $2, $3, $4, $5, $6, $7)
    ON CONFLICT (account_id, jid) DO UPDATE SET
      name = COALESCE(NULLIF(EXCLUDED.name, ''), wa_emp_contacts.name),
      notify = COALESCE(NULLIF(EXCLUDED.notify, ''), wa_emp_contacts.notify),
      phone = COALESCE(NULLIF(EXCLUDED.phone, ''), wa_emp_contacts.phone),
      about = COALESCE(NULLIF(EXCLUDED.about, ''), wa_emp_contacts.about),
      updated_at = EXCLUDED.updated_at
  `, [accountId, fields.jid, fields.name, fields.notify, fields.phone, fields.about, fields.updatedAt], client);
  if (fields.name) {
    await q(
      "UPDATE wa_emp_chats SET name = $3 WHERE account_id = $1 AND jid = $2 AND type = 'dm' AND (name IS NULL OR name = '')",
      [accountId, fields.jid, fields.name],
      client,
    );
  }
}

export async function upsertContacts(accountId, contacts = []) {
  await withTransaction(async (client) => {
    for (const contact of contacts) await upsertContactInternal(accountId, contact, client);
  });
}

export async function getContactForJid(jid, accountId = 'default', client = null) {
  if (!jid) return null;
  const phone = jidToPhone(jid);
  const { rows } = await q(`
    SELECT *, (jid = $2) AS is_exact
    FROM wa_emp_contacts
    WHERE account_id = $1 AND (jid = $2 OR (phone = $3 AND $3 <> ''))
    ORDER BY is_exact DESC
    LIMIT 1
  `, [accountId, jid, phone.length >= 6 ? phone : ''], client);
  if (!rows[0]) return null;
  const row = rows[0];
  return { ...row, displayName: (row.name || row.notify || '').trim() };
}

async function loadContactDirectory(accountId, client = null) {
  const { rows } = await q('SELECT jid, name, notify, phone, about FROM wa_emp_contacts WHERE account_id = $1', [accountId], client);
  const byJid = new Map();
  const byPhone = new Map();
  for (const row of rows) {
    const entry = { ...row, displayName: (row.name || row.notify || '').trim() };
    byJid.set(row.jid, entry);
    if (row.phone) {
      const existing = byPhone.get(row.phone);
      if (!existing || (!existing.displayName && entry.displayName)) byPhone.set(row.phone, entry);
    }
  }
  return {
    resolve(jid) {
      if (!jid) return null;
      const direct = byJid.get(jid);
      if (direct) return direct;
      const phone = jidToPhone(jid);
      return phone.length >= 6 ? (byPhone.get(phone) || null) : null;
    },
  };
}

async function resolveContact(jid, accountId, directory = null, client = null) {
  if (!jid) return null;
  if (directory) return directory.resolve(jid);
  return getContactForJid(jid, accountId, client);
}

export async function listContacts(accountId, search = '') {
  const s = String(search || '').trim();
  let rows;
  if (s) {
    const phone = s.replace(/[^\d]/g, '');
    const { rows: found } = await q(`
      SELECT * FROM wa_emp_contacts
      WHERE account_id = $1
        AND ((name IS NOT NULL AND name <> '' AND name ILIKE $2)
          OR (notify IS NOT NULL AND notify <> '' AND notify ILIKE $2)
          OR (phone IS NOT NULL AND phone LIKE $3))
      ORDER BY COALESCE(NULLIF(name, ''), NULLIF(notify, ''), phone) ASC
      LIMIT 40
    `, [accountId, `%${s}%`, `%${phone}%`]);
    rows = found;
  } else {
    const { rows: found } = await q(`
      SELECT * FROM wa_emp_contacts WHERE account_id = $1
      ORDER BY COALESCE(NULLIF(name, ''), NULLIF(notify, ''), phone) ASC
      LIMIT 300
    `, [accountId]);
    rows = found;
  }
  const seen = new Set();
  const out = [];
  for (const row of rows) {
    if (seen.has(row.jid)) continue;
    seen.add(row.jid);
    out.push({
      jid: row.jid,
      name: (row.name || row.notify || '').trim() || formatPhoneJid(row.jid),
      notify: row.notify || '',
      phone: row.phone || '',
      about: row.about || '',
    });
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Chats                                                               */
/* ------------------------------------------------------------------ */

export async function getChatRow(jid, accountId = 'default', client = null) {
  if (!jid) return null;
  const { rows } = await q('SELECT * FROM wa_emp_chats WHERE account_id = $1 AND jid = $2', [accountId, jid], client);
  return rows[0] || null;
}

function cleanChatFields(fields) {
  const clean = {};
  for (const [key, value] of Object.entries(fields || {})) {
    if (!CHAT_COLUMNS.has(key) || value === undefined) continue;
    if (BOOL_CHAT_COLUMNS.has(key)) clean[key] = Boolean(value);
    else if (key === 'participants') clean[key] = typeof value === 'string' ? cleanStr(value) : cleanJson(value ?? []);
    else clean[key] = cleanStr(value);
  }
  return clean;
}

async function rawChatUpsert(accountId, jid, fields = {}, insertOnly = false, client = null) {
  if (!jid) return null;
  const existing = await getChatRow(jid, accountId, client);
  const now = nowMs();
  const clean = cleanChatFields(fields);

  if (!existing) {
    const row = {
      account_id: accountId,
      jid,
      name: clean.name ?? null,
      type: clean.type || chatTypeForJid(jid),
      avatar_url: clean.avatar_url ?? null,
      about: clean.about ?? '',
      participants: clean.participants ?? '[]',
      archived: clean.archived ?? false,
      pinned: clean.pinned ?? false,
      muted: clean.muted ?? false,
      unread_count: clean.unread_count ?? 0,
      last_message_at: clean.last_message_at ?? null,
      last_message_text: clean.last_message_text ?? null,
      last_message_from_me: clean.last_message_from_me ?? false,
      last_message_sender: clean.last_message_sender ?? null,
      last_read_at: clean.last_read_at ?? null,
      created_at: now,
      updated_at: now,
    };
    await q(`
      INSERT INTO wa_emp_chats (account_id, jid, name, type, avatar_url, about, participants, archived, pinned, muted,
        unread_count, last_message_at, last_message_text, last_message_from_me, last_message_sender,
        last_read_at, created_at, updated_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
      ON CONFLICT (account_id, jid) DO NOTHING
    `, [row.account_id, row.jid, row.name, row.type, row.avatar_url, row.about, row.participants, row.archived, row.pinned, row.muted,
      row.unread_count, row.last_message_at, row.last_message_text, row.last_message_from_me, row.last_message_sender,
      row.last_read_at, row.created_at, row.updated_at], client);
    return getChatRow(jid, accountId, client);
  }

  if (insertOnly) return existing;
  if ('name' in clean && !clean.name) delete clean.name;
  if ('about' in clean && !clean.about && existing.about) delete clean.about;
  const keys = Object.keys(clean);
  if (!keys.length) return existing;
  const params = [accountId, jid];
  const sets = keys.map((key) => {
    params.push(clean[key]);
    return `${key} = $${params.length}${key === 'participants' ? '::jsonb' : ''}`;
  });
  params.push(now);
  sets.push(`updated_at = $${params.length}`);
  await q(`UPDATE wa_emp_chats SET ${sets.join(', ')} WHERE account_id = $1 AND jid = $2`, params, client);
  return getChatRow(jid, accountId, client);
}

export async function upsertChat(accountId, jid, fields = {}, client = null) {
  return rawChatUpsert(accountId, jid, fields, false, client);
}

export async function serializeChat(row, directory = null) {
  if (!row) return null;
  const accountId = row.account_id || 'default';
  const contact = row.type === 'dm' ? await resolveContact(row.jid, accountId, directory) : null;
  const participants = Array.isArray(row.participants) ? row.participants : parseJson(row.participants, []);
  let name = (row.name || '').trim();
  if (!name && contact) name = contact.displayName;
  if (!name) {
    if (row.type === 'group') name = 'Group chat';
    else if (row.type === 'status') name = 'Status updates';
    else if (row.type === 'channel') name = 'Channel';
    else name = formatPhoneJid(row.jid);
  }
  return {
    id: `${accountId}:${row.jid}`,
    accountId,
    jid: row.jid,
    name,
    type: row.type,
    about: row.about || contact?.about || '',
    contactName: contact?.displayName || '',
    participants: Array.isArray(participants) ? participants : [],
    participantsCount: Array.isArray(participants) ? participants.length : 0,
    archived: Boolean(row.archived),
    pinned: Boolean(row.pinned),
    muted: Boolean(row.muted),
    unreadCount: row.unread_count || 0,
    lastMessageAt: row.last_message_at != null ? Number(row.last_message_at) : null,
    lastMessageText: row.last_message_text || '',
    lastMessageFromMe: Boolean(row.last_message_from_me),
    lastMessageSender: row.last_message_sender || '',
  };
}

export async function getChat(accountId, jid) {
  return serializeChat(await getChatRow(jid, accountId));
}

export async function listChats(accountId) {
  const { rows } = await q(`
    SELECT * FROM wa_emp_chats
    WHERE account_id = $1 AND type IN ('dm', 'group', 'broadcast')
      AND (last_message_at IS NOT NULL OR (name IS NOT NULL AND name <> ''))
    ORDER BY pinned DESC, COALESCE(last_message_at, 0) DESC, COALESCE(name, '') ASC
    LIMIT 500
  `, [accountId]);
  const directory = await loadContactDirectory(accountId);
  return Promise.all(rows.map((row) => serializeChat(row, directory)));
}

export async function clearWorkspaceData(accountId) {
  const { rows: mediaRows } = await q(
    'SELECT DISTINCT media_path FROM wa_emp_messages WHERE account_id = $1 AND media_path IS NOT NULL',
    [accountId],
  );
  await withTransaction(async (client) => {
    await q('DELETE FROM wa_emp_reactions WHERE account_id = $1', [accountId], client);
    await q('DELETE FROM wa_emp_messages WHERE account_id = $1', [accountId], client);
    await q('DELETE FROM wa_emp_chats WHERE account_id = $1', [accountId], client);
    await q('DELETE FROM wa_emp_contacts WHERE account_id = $1', [accountId], client);
    await q('DELETE FROM wa_emp_calls WHERE account_id = $1', [accountId], client);
  });
  for (const row of mediaRows) removeMediaFile(row.media_path);
}

export async function countChatMessages(accountId, chatJid) {
  const { rows } = await q(
    'SELECT COUNT(*)::int AS count FROM wa_emp_messages WHERE account_id = $1 AND chat_jid = $2',
    [accountId, chatJid],
  );
  return rows[0]?.count || 0;
}

/* ------------------------------------------------------------------ */
/* Deletion audit log                                                  */
/* ------------------------------------------------------------------ */

const DELETION_LOG_COLUMNS = `
  id, account_id, account_label, message_id, chat_jid, chat_name, message_type,
  message_body, message_caption, message_sender, message_from_me, message_timestamp,
  scope, deleted_by_id, deleted_by_name, deleted_by_email, deleted_by_role, deleted_at
`;

function serializeDeletionLog(row) {
  if (!row) return null;
  const deletedAt = row.deleted_at instanceof Date ? row.deleted_at.toISOString() : row.deleted_at;
  return {
    id: Number(row.id),
    accountId: row.account_id,
    accountLabel: row.account_label || '',
    messageId: row.message_id || null,
    chatJid: row.chat_jid || '',
    chatName: row.chat_name || '',
    messageType: row.message_type || 'text',
    messageBody: row.message_body || '',
    messageCaption: row.message_caption || '',
    messageSender: row.message_sender || '',
    messageFromMe: Boolean(row.message_from_me),
    messageTimestamp: row.message_timestamp != null ? Number(row.message_timestamp) : null,
    scope: row.scope || 'me',
    deletedById: row.deleted_by_id != null ? Number(row.deleted_by_id) : null,
    deletedByName: row.deleted_by_name || '',
    deletedByEmail: row.deleted_by_email || '',
    deletedByRole: row.deleted_by_role || '',
    deletedAt,
  };
}

export async function insertDeletionLog(entry) {
  const { rows } = await q(`
    INSERT INTO wa_emp_deletion_logs (
      account_id, account_label, message_id, chat_jid, chat_name, message_type,
      message_body, message_caption, message_sender, message_from_me, message_timestamp,
      scope, deleted_by_id, deleted_by_name, deleted_by_email, deleted_by_role
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
    RETURNING ${DELETION_LOG_COLUMNS}
  `, [
    entry.accountId || 'default',
    entry.accountLabel || '',
    entry.messageId || null,
    entry.chatJid || '',
    entry.chatName || '',
    entry.messageType || 'text',
    String(entry.messageBody || '').slice(0, 2000),
    String(entry.messageCaption || '').slice(0, 2000),
    entry.messageSender || '',
    Boolean(entry.messageFromMe),
    entry.messageTimestamp ?? null,
    entry.scope || 'me',
    entry.deletedById ?? null,
    entry.deletedByName || '',
    entry.deletedByEmail || '',
    entry.deletedByRole || '',
  ]);
  return serializeDeletionLog(rows[0]);
}

export async function listDeletionLogs({ limit = 300, accountId = '', search = '' } = {}) {
  const params = [];
  const where = [];
  if (accountId) {
    params.push(accountId);
    where.push(`account_id = $${params.length}`);
  }
  const term = String(search || '').trim().toLowerCase();
  if (term) {
    params.push(`%${term}%`);
    const p = `$${params.length}`;
    where.push(`(
      LOWER(chat_name) LIKE ${p} OR LOWER(message_body) LIKE ${p} OR LOWER(message_caption) LIKE ${p}
      OR LOWER(deleted_by_name) LIKE ${p} OR LOWER(deleted_by_email) LIKE ${p}
      OR LOWER(COALESCE(message_id, '')) LIKE ${p} OR LOWER(chat_jid) LIKE ${p}
      OR LOWER(message_sender) LIKE ${p} OR LOWER(account_label) LIKE ${p}
    )`);
  }
  params.push(Math.min(500, Math.max(1, Number(limit) || 300)));
  const { rows } = await q(`
    SELECT ${DELETION_LOG_COLUMNS}
    FROM wa_emp_deletion_logs
    ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
    ORDER BY deleted_at DESC, id DESC
    LIMIT $${params.length}
  `, params);
  return rows.map(serializeDeletionLog);
}

export async function getChatCounts() {
  const { rows } = await q(`
    SELECT COUNT(*)::int AS chats, COALESCE(SUM(unread_count), 0)::int AS unread
    FROM wa_emp_chats
    WHERE type IN ('dm', 'group', 'broadcast')
  `);
  return { chats: rows[0]?.chats || 0, unread: rows[0]?.unread || 0 };
}

export async function listChannelChats(accountId) {
  const { rows } = await q("SELECT * FROM wa_emp_chats WHERE account_id = $1 AND type = 'channel' ORDER BY COALESCE(last_message_at, 0) DESC LIMIT 100", [accountId]);
  const directory = await loadContactDirectory(accountId);
  return Promise.all(rows.map((row) => serializeChat(row, directory)));
}

export async function listGroupChats(accountId) {
  const { rows } = await q("SELECT * FROM wa_emp_chats WHERE account_id = $1 AND type = 'group' ORDER BY pinned DESC, COALESCE(last_message_at, 0) DESC LIMIT 200", [accountId]);
  const directory = await loadContactDirectory(accountId);
  return Promise.all(rows.map((row) => serializeChat(row, directory)));
}

export async function listStatusUpdates(accountId) {
  const { rows } = await q(`
    SELECT * FROM wa_emp_messages WHERE account_id = $1 AND chat_jid = 'status@broadcast'
    ORDER BY timestamp DESC, id DESC LIMIT 80
  `, [accountId]);
  const directory = await loadContactDirectory(accountId);
  const reactions = await loadReactionsForChat(accountId, 'status@broadcast');
  return Promise.all(rows.map((row) => serializeMessage(row, reactions.get(row.id) || [], directory)));
}

export async function markChatRead(accountId, jid) {
  await q('UPDATE wa_emp_chats SET unread_count = 0, last_read_at = $3 WHERE account_id = $1 AND jid = $2', [accountId, jid, nowMs()]);
  return getChat(accountId, jid);
}

export async function updateChatFlags(accountId, jid, { archived, pinned, muted } = {}) {
  const fields = {};
  if (typeof archived === 'boolean') fields.archived = archived;
  if (typeof pinned === 'boolean') fields.pinned = pinned;
  if (typeof muted === 'boolean') fields.muted = muted;
  const row = await rawChatUpsert(accountId, jid, fields, false);
  return serializeChat(row);
}

export async function applyChatUpdate(accountId, update = {}) {
  const jid = update.id;
  if (!jid) return null;
  const fields = {};
  if (typeof update.name === 'string') fields.name = update.name;
  if (update.archived !== undefined) fields.archived = Boolean(update.archived);
  if (update.pinned !== undefined) fields.pinned = Boolean(update.pinned);
  if (update.muteEndTime !== undefined) fields.muted = Boolean(update.muteEndTime);
  if (update.unreadCount !== undefined) fields.unread_count = Number(update.unreadCount) || 0;
  const existing = await getChatRow(jid, accountId);
  if (!existing && !Object.keys(fields).length) return null;
  const row = await rawChatUpsert(accountId, jid, fields, false);
  return serializeChat(row);
}

export async function upsertChatFromHistory(accountId, chat, client = null) {
  if (!chat?.id) return null;
  const jid = chat.id;
  const fields = {
    type: chatTypeForJid(jid),
    unread_count: Number(chat.unreadCount) || 0,
    archived: Boolean(chat.archived),
    pinned: Boolean(chat.pinned),
    muted: Boolean(chat.muteEndTime),
  };
  if (chat.name) fields.name = chat.name;
  if (chat.subject) fields.name = chat.subject;
  if (chat.conversationTimestamp) fields.last_message_at = timestampToMs(chat.conversationTimestamp);
  return rawChatUpsert(accountId, jid, fields, false, client);
}

export async function saveGroupMetadata(accountId, meta) {
  if (!meta?.id) return null;
  const participants = (meta.participants || []).map((p) => ({
    jid: p.id || p.jid || '',
    name: (p.name || p.notify || '').trim(),
    admin: p.admin || null,
  })).filter((p) => p.jid);
  const row = await rawChatUpsert(accountId, meta.id, {
    type: 'group',
    name: meta.subject || 'Group chat',
    about: meta.desc || '',
    participants,
  }, false);
  return serializeChat(row);
}

export async function applyGroupParticipantsUpdate(accountId, { id, participants = [], action }) {
  const row = await getChatRow(id, accountId);
  if (!row) return null;
  let list = Array.isArray(row.participants) ? row.participants : parseJson(row.participants, []);
  const ids = new Set(participants.map((p) => p.id || p.jid || p).filter(Boolean));
  if (action === 'add') {
    for (const p of participants) {
      const pid = p.id || p.jid || p;
      if (pid && !list.some((x) => x.jid === pid)) {
        list.push({ jid: pid, name: (p.name || p.notify || '').trim(), admin: p.admin || null });
      }
    }
  } else if (action === 'remove' || action === 'leave') {
    list = list.filter((p) => !ids.has(p.jid));
  } else if (action === 'promote') {
    list = list.map((p) => (ids.has(p.jid) ? { ...p, admin: 'admin' } : p));
  } else if (action === 'demote') {
    list = list.map((p) => (ids.has(p.jid) ? { ...p, admin: null } : p));
  }
  const updated = await rawChatUpsert(accountId, id, { participants: list }, false);
  return serializeChat(updated);
}

/* ------------------------------------------------------------------ */
/* Messages                                                            */
/* ------------------------------------------------------------------ */

export async function getMessageRow(accountId, id, chatJid, client = null) {
  const { rows } = await q('SELECT * FROM wa_emp_messages WHERE account_id = $1 AND id = $2 AND chat_jid = $3', [accountId, id, chatJid], client);
  return rows[0] || null;
}

function messageParams(accountId, msg, existing) {
  const quoted = msg.quoted || {};
  let status = msg.status || 'sent';
  if (existing && (STATUS_RANK[existing.status] || 0) > (STATUS_RANK[status] || 0)) status = existing.status;
  return {
    account_id: accountId,
    id: cleanStr(msg.id),
    chat_jid: cleanStr(msg.chatJid),
    sender_jid: cleanStr(msg.senderJid || ''),
    sender_name: cleanStr(msg.senderName || existing?.sender_name || ''),
    from_me: Boolean(msg.fromMe),
    timestamp: msg.timestamp || nowMs(),
    type: msg.type || (msg.deleted ? 'revoked' : 'text'),
    body: cleanStr(msg.body || ''),
    caption: cleanStr(msg.caption || ''),
    meta: cleanJson(msg.meta || {}),
    media_path: msg.mediaPath || msg.media_path || null,
    media_mime: cleanStr(msg.mediaMime || msg.media_mime || null),
    media_filename: cleanStr(msg.mediaFilename || msg.media_filename || null),
    media_size: msg.mediaSize ?? msg.media_size ?? null,
    duration: msg.duration ?? null,
    latitude: msg.latitude ?? null,
    longitude: msg.longitude ?? null,
    quoted_id: cleanStr(quoted.id || null),
    quoted_sender: cleanStr(quoted.sender || null),
    quoted_body: cleanStr(quoted.body || null),
    quoted_type: quoted.type || null,
    status,
    deleted: Boolean(msg.deleted),
    raw: msg.raw ? cleanStr(typeof msg.raw === 'string' ? msg.raw : safeStringifyRaw(msg.raw)) : null,
  };
}

function safeStringifyRaw(value) {
  try {
    return JSON.stringify(value, (_key, v) => (typeof v === 'bigint' ? v.toString() : typeof v === 'string' ? cleanStr(v) : v));
  } catch {
    return null;
  }
}

async function saveMessageInternal(accountId, msg, { countUnread = false, history = false } = {}, client = null) {
  if (!msg?.id || !msg?.chatJid) return null;
  const chatJid = msg.chatJid;
  const existing = await getMessageRow(accountId, msg.id, chatJid, client);
  const p = messageParams(accountId, msg, existing);

  if (existing) {
    await q(`
      UPDATE wa_emp_messages SET
        sender_jid = $4, sender_name = $5, timestamp = $6, type = $7, body = $8, caption = $9, meta = $10::jsonb,
        media_path = COALESCE(media_path, $11), media_mime = COALESCE($12, media_mime),
        media_filename = COALESCE($13, media_filename), media_size = COALESCE($14, media_size),
        duration = COALESCE($15, duration), latitude = COALESCE($16, latitude), longitude = COALESCE($17, longitude),
        quoted_id = COALESCE($18, quoted_id), quoted_sender = COALESCE($19, quoted_sender),
        quoted_body = COALESCE($20, quoted_body), quoted_type = COALESCE($21, quoted_type),
        status = $22, deleted = $23, raw = COALESCE($24, raw)
      WHERE account_id = $1 AND id = $2 AND chat_jid = $3
    `, [p.account_id, p.id, p.chat_jid, p.sender_jid, p.sender_name, p.timestamp, p.type, p.body, p.caption, p.meta,
      p.media_path, p.media_mime, p.media_filename, p.media_size, p.duration, p.latitude, p.longitude,
      p.quoted_id, p.quoted_sender, p.quoted_body, p.quoted_type, p.status, p.deleted, p.raw], client);
  } else {
    await q(`
      INSERT INTO wa_emp_messages (account_id, id, chat_jid, sender_jid, sender_name, from_me, timestamp, type, body, caption, meta,
        media_path, media_mime, media_filename, media_size, duration, latitude, longitude,
        quoted_id, quoted_sender, quoted_body, quoted_type, status, starred, deleted, raw)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,FALSE,$24,$25)
    `, [p.account_id, p.id, p.chat_jid, p.sender_jid, p.sender_name, p.from_me, p.timestamp, p.type, p.body, p.caption, p.meta,
      p.media_path, p.media_mime, p.media_filename, p.media_size, p.duration, p.latitude, p.longitude,
      p.quoted_id, p.quoted_sender, p.quoted_body, p.quoted_type, p.status, p.deleted, p.raw], client);
  }

  const chat = await getChatRow(chatJid, accountId, client);
  const preview = previewOf(msg);
  const chatFields = {};
  if (!chat) {
    const contact = msg.fromMe ? null : await resolveContact(msg.senderJid, accountId, null, client);
    chatFields.type = msg.chatType || chatTypeForJid(chatJid);
    chatFields.unread_count = countUnread && !msg.fromMe ? 1 : 0;
    chatFields.last_message_at = p.timestamp;
    chatFields.last_message_text = msg.type === 'system' ? '' : preview;
    chatFields.last_message_from_me = Boolean(msg.fromMe);
    chatFields.last_message_sender = msg.senderName || contact?.displayName || '';
    if (chatFields.type === 'dm' && !msg.fromMe) {
      chatFields.name = msg.senderName || contact?.displayName || null;
    }
    await rawChatUpsert(accountId, chatJid, chatFields, false, client);
  } else {
    const isNewer = !existing || p.timestamp >= (Number(chat.last_message_at) || 0);
    if (isNewer && msg.type !== 'system' && chatJid !== 'status@broadcast') {
      const contact = msg.fromMe ? null : await resolveContact(msg.senderJid, accountId, null, client);
      chatFields.last_message_at = p.timestamp;
      chatFields.last_message_text = preview;
      chatFields.last_message_from_me = Boolean(msg.fromMe);
      chatFields.last_message_sender = msg.senderName || contact?.displayName || '';
    }
    if (!history) {
      if (countUnread && !existing && !msg.fromMe) {
        chatFields.unread_count = (chat.unread_count || 0) + 1;
      } else if (countUnread && !existing && msg.fromMe) {
        chatFields.unread_count = 0;
      }
    }
    if (chat.type === 'dm' && !chat.name && !msg.fromMe) {
      const contact = await resolveContact(msg.senderJid, accountId, null, client);
      const name = msg.senderName || contact?.displayName;
      if (name) chatFields.name = name;
    }
    await rawChatUpsert(accountId, chatJid, chatFields, false, client);
  }

  return {
    inserted: !existing,
    message: await getMessageRow(accountId, msg.id, chatJid, client),
    chat: await getChatRow(chatJid, accountId, client),
  };
}

export async function saveMessage(accountId, msg, opts = {}) {
  return withTransaction((client) => saveMessageInternal(accountId, msg, opts, client));
}

const HISTORY_INSERT_COLUMNS = [
  'account_id', 'id', 'chat_jid', 'sender_jid', 'sender_name', 'from_me', 'timestamp', 'type', 'body', 'caption', 'meta',
  'media_path', 'media_mime', 'media_filename', 'media_size', 'duration', 'latitude', 'longitude',
  'quoted_id', 'quoted_sender', 'quoted_body', 'quoted_type', 'status', 'starred', 'deleted', 'raw',
];

async function bulkInsertHistoryMessages(accountId, client, messages) {
  if (!messages.length) return 0;
  const params = [];
  const rowsSql = [];
  for (const msg of messages) {
    const p = messageParams(accountId, msg, null);
    const placeholders = HISTORY_INSERT_COLUMNS.map((col) => {
      if (col === 'starred') return 'FALSE';
      params.push(p[col]);
      return col === 'meta' ? `$${params.length}::jsonb` : `$${params.length}`;
    });
    rowsSql.push(`(${placeholders.join(', ')})`);
  }
  const sqlText = `INSERT INTO wa_emp_messages (${HISTORY_INSERT_COLUMNS.join(', ')})
    VALUES ${rowsSql.join(', ')}
    ON CONFLICT (account_id, id, chat_jid) DO NOTHING`;
  const result = await q(sqlText, params, client);
  return result.rowCount || 0;
}

async function withSavepoint(client, work) {
  await client.query('SAVEPOINT wa_emp_sp');
  try {
    const result = await work();
    await client.query('RELEASE SAVEPOINT wa_emp_sp');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK TO SAVEPOINT wa_emp_sp');
      await client.query('RELEASE SAVEPOINT wa_emp_sp');
    } catch { /* outer transaction will roll back */ }
    throw err;
  }
}

export async function saveHistoryBatch(accountId, { chats = [], contacts = [], messages = [], meJid = '' } = {}) {
  for (const chat of chats) {
    try { await upsertChatFromHistory(accountId, chat); } catch { /* skip malformed history chat */ }
  }
  for (const contact of contacts) {
    try { await upsertContactInternal(accountId, contact); } catch { /* skip malformed contact */ }
  }

  const normalized = [];
  let skipped = 0;
  for (const raw of messages) {
    try {
      const msg = normalizeMessage(raw, { meJid });
      if (msg) normalized.push(msg);
      else skipped += 1;
    } catch {
      skipped += 1;
    }
  }
  normalized.sort((a, b) => a.timestamp - b.timestamp);

  const latestByChat = new Map();
  for (const msg of normalized) {
    if (msg.type === 'system') continue;
    const current = latestByChat.get(msg.chatJid);
    if (!current || msg.timestamp >= current.timestamp) latestByChat.set(msg.chatJid, msg);
  }

  let inserted = 0;
  if (normalized.length) {
    const CHUNK = 100;
    await withTransaction(async (client) => {
      for (let i = 0; i < normalized.length; i += CHUNK) {
        const slice = normalized.slice(i, i + CHUNK);
        try {
          inserted += await withSavepoint(client, () => bulkInsertHistoryMessages(accountId, client, slice));
        } catch {
          for (const msg of slice) {
            try {
              await withSavepoint(client, async () => {
                await saveMessageInternal(accountId, msg, { countUnread: false, history: true }, client);
              });
              inserted += 1;
            } catch { skipped += 1; }
          }
        }
      }

      for (const [jid, msg] of latestByChat) {
        try {
          const chat = await getChatRow(jid, accountId, client);
          const sender = msg.fromMe ? null : await resolveContact(msg.senderJid, accountId, null, client);
          const senderName = msg.senderName || sender?.displayName || '';
          const jidType = msg.chatType || chatTypeForJid(jid);
          if (!chat) {
            await rawChatUpsert(accountId, jid, {
              type: jidType,
              name: !msg.fromMe && jidType === 'dm' ? (senderName || null) : null,
              last_message_at: msg.timestamp,
              last_message_text: previewOf(msg),
              last_message_from_me: Boolean(msg.fromMe),
              last_message_sender: senderName,
            }, false, client);
          } else {
            const existingTs = Number(chat.last_message_at) || 0;
            if (!chat.last_message_text || msg.timestamp >= existingTs) {
              const fields = {
                last_message_at: Math.max(existingTs, msg.timestamp),
                last_message_text: previewOf(msg),
                last_message_from_me: Boolean(msg.fromMe),
                last_message_sender: senderName,
              };
              if (chat.type === 'dm' && !chat.name && !msg.fromMe && senderName) fields.name = senderName;
              await rawChatUpsert(accountId, jid, fields, false, client);
            }
          }
        } catch { /* preview refresh is best-effort */ }
      }
    });
  }

  return {
    chats: chats.length,
    contacts: contacts.length,
    messages: messages.length,
    normalized: normalized.length,
    inserted,
    skipped,
  };
}

export async function updateMessageStatus(accountId, id, chatJid, status) {
  if (!id || !status) return null;
  let existing = await getMessageRow(accountId, id, chatJid);
  if (!existing) {
    // Receipts can arrive with the LID (or PN) form of the chat JID while the
    // message was stored under the other form — fall back to the message id.
    const { rows } = await q(
      'SELECT * FROM wa_emp_messages WHERE account_id = $1 AND id = $2 LIMIT 1',
      [accountId, id],
    );
    existing = rows[0] || null;
    if (!existing) return null;
    chatJid = existing.chat_jid;
  }
  if ((STATUS_RANK[status] || 0) < (STATUS_RANK[existing.status] || 0)) return existing;
  const { rows } = await q(
    'UPDATE wa_emp_messages SET status = $4 WHERE account_id = $1 AND id = $2 AND chat_jid = $3 RETURNING *',
    [accountId, id, chatJid, status],
  );
  return rows[0] || null;
}

export async function markMessageDeleted(accountId, id, chatJid) {
  const existing = await getMessageRow(accountId, id, chatJid);
  if (!existing) return null;
  const { rows } = await q(`
    UPDATE wa_emp_messages SET deleted = TRUE, type = 'revoked', body = '', caption = '', meta = '{}'::jsonb,
      media_path = NULL, quoted_id = NULL, quoted_body = NULL
    WHERE account_id = $1 AND id = $2 AND chat_jid = $3 RETURNING *
  `, [accountId, id, chatJid]);
  const chat = await getChatRow(chatJid, accountId);
  if (chat && (Number(chat.last_message_at) || 0) <= Number(existing.timestamp)) {
    await q("UPDATE wa_emp_chats SET last_message_text = 'This message was deleted' WHERE account_id = $1 AND jid = $2", [accountId, chatJid]);
  }
  const row = rows[0];
  if (!row) return null;
  return serializeMessage(row, await getReactions(accountId, id, chatJid));
}

export async function recomputeChatPreview(accountId, chatJid) {
  const { rows } = await q('SELECT * FROM wa_emp_messages WHERE account_id = $1 AND chat_jid = $2 ORDER BY timestamp DESC, id DESC LIMIT 1', [accountId, chatJid]);
  const latest = rows[0];
  if (!latest) {
    await q('UPDATE wa_emp_chats SET last_message_at = NULL, last_message_text = NULL, last_message_from_me = FALSE, last_message_sender = NULL WHERE account_id = $1 AND jid = $2', [accountId, chatJid]);
  } else {
    const preview = latest.deleted ? 'This message was deleted' : previewOf({
      type: latest.type,
      body: latest.body,
      mediaFilename: latest.media_filename,
      deleted: false,
    });
    await q(`
      UPDATE wa_emp_chats SET last_message_at = $3, last_message_text = $4, last_message_from_me = $5, last_message_sender = $6
      WHERE account_id = $1 AND jid = $2
    `, [accountId, chatJid, Number(latest.timestamp), preview, Boolean(latest.from_me), latest.sender_name || '']);
  }
  return getChat(accountId, chatJid);
}

export async function deleteMessagesForMe(accountId, chatJid, ids = null) {
  await withTransaction(async (client) => {
    if (Array.isArray(ids) && ids.length) {
      await q('DELETE FROM wa_emp_messages WHERE account_id = $1 AND chat_jid = $2 AND id = ANY($3::text[])', [accountId, chatJid, ids], client);
      await q('DELETE FROM wa_emp_reactions WHERE account_id = $1 AND chat_jid = $2 AND message_id = ANY($3::text[])', [accountId, chatJid, ids], client);
    } else {
      await q('DELETE FROM wa_emp_messages WHERE account_id = $1 AND chat_jid = $2', [accountId, chatJid], client);
      await q('DELETE FROM wa_emp_reactions WHERE account_id = $1 AND chat_jid = $2', [accountId, chatJid], client);
    }
  });
  return recomputeChatPreview(accountId, chatJid);
}

export async function setMessageStarred(accountId, id, chatJid, starred) {
  const { rows } = await q(
    'UPDATE wa_emp_messages SET starred = $4 WHERE account_id = $1 AND id = $2 AND chat_jid = $3 RETURNING *',
    [accountId, id, chatJid, Boolean(starred)],
  );
  if (!rows[0]) return null;
  return serializeMessage(rows[0], await getReactions(accountId, id, chatJid));
}

export async function setMessageMedia(accountId, chatJid, id, mediaPath, mediaMime, mediaFilename, mediaSize) {
  const { rows } = await q(`
    UPDATE wa_emp_messages SET media_path = $4, media_mime = COALESCE($5, media_mime),
      media_filename = COALESCE($6, media_filename), media_size = COALESCE($7, media_size)
    WHERE account_id = $1 AND id = $2 AND chat_jid = $3 RETURNING *
  `, [accountId, id, chatJid, mediaPath, mediaMime || null, mediaFilename || null, mediaSize || null]);
  return rows[0] || null;
}

async function loadReactionsForChat(accountId, chatJid) {
  const { rows } = await q(`
    SELECT message_id, emoji, sender_jid, sender_name, from_me
    FROM wa_emp_reactions WHERE account_id = $1 AND chat_jid = $2 ORDER BY sender_jid ASC
  `, [accountId, chatJid]);
  const map = new Map();
  for (const r of rows) {
    const list = map.get(r.message_id) || [];
    list.push({ emoji: r.emoji, senderJid: r.sender_jid, senderName: r.sender_name || '', fromMe: Boolean(r.from_me) });
    map.set(r.message_id, list);
  }
  return map;
}

export async function getReactions(accountId, messageId, chatJid) {
  const { rows } = await q(`
    SELECT emoji, sender_jid, sender_name, from_me
    FROM wa_emp_reactions WHERE account_id = $1 AND message_id = $2 AND chat_jid = $3 ORDER BY sender_jid ASC
  `, [accountId, messageId, chatJid]);
  return rows.map((r) => ({
    emoji: r.emoji,
    senderJid: r.sender_jid,
    senderName: r.sender_name || '',
    fromMe: Boolean(r.from_me),
  }));
}

export async function applyReaction({ accountId, chatJid, messageId, senderJid, senderName, emoji, fromMe }) {
  if (!chatJid || !messageId || !senderJid) return null;
  const acct = accountId || 'default';
  if (!emoji) {
    await q('DELETE FROM wa_emp_reactions WHERE account_id = $1 AND message_id = $2 AND chat_jid = $3 AND sender_jid = $4', [acct, messageId, chatJid, senderJid]);
  } else {
    await q(`
      INSERT INTO wa_emp_reactions (account_id, message_id, chat_jid, sender_jid, sender_name, emoji, from_me)
      VALUES ($1, $2, $3, $4, $5, $6, $7)
      ON CONFLICT (account_id, message_id, chat_jid, sender_jid) DO UPDATE SET
        emoji = EXCLUDED.emoji,
        sender_name = COALESCE(NULLIF(EXCLUDED.sender_name, ''), wa_emp_reactions.sender_name),
        from_me = EXCLUDED.from_me
    `, [acct, messageId, chatJid, senderJid, senderName || '', emoji, Boolean(fromMe)]);
  }
  return getReactions(acct, messageId, chatJid);
}

export async function serializeMessage(row, reactions = null, directory = null) {
  if (!row) return null;
  const accountId = row.account_id || 'default';
  const contact = !row.from_me ? await resolveContact(row.sender_jid, accountId, directory) : null;
  let quoted = null;
  if (row.quoted_id) {
    const qc = row.quoted_sender === 'me' ? null : await resolveContact(row.quoted_sender, accountId, directory);
    quoted = {
      id: row.quoted_id,
      sender: row.quoted_sender || '',
      body: row.quoted_body || '',
      type: row.quoted_type || 'text',
      senderName: row.quoted_sender === 'me' ? 'You' : (qc?.displayName || ''),
    };
  }
  const type = row.type || 'text';
  return {
    accountId,
    id: row.id,
    chatJid: row.chat_jid,
    senderJid: row.sender_jid || '',
    senderName: row.sender_name || contact?.displayName || '',
    fromMe: Boolean(row.from_me),
    timestamp: Number(row.timestamp),
    type,
    body: row.body || '',
    meta: parseJson(row.meta, {}) || {},
    mediaMime: row.media_mime || '',
    mediaFilename: row.media_filename || '',
    mediaSize: row.media_size != null ? Number(row.media_size) : null,
    duration: row.duration != null ? Number(row.duration) : null,
    hasMedia: Boolean(row.media_path) || ['image', 'video', 'audio', 'ptt', 'document', 'sticker'].includes(type),
    latitude: row.latitude != null ? Number(row.latitude) : null,
    longitude: row.longitude != null ? Number(row.longitude) : null,
    quoted,
    status: row.status,
    starred: Boolean(row.starred),
    deleted: Boolean(row.deleted),
    reactions: reactions ?? await getReactions(accountId, row.id, row.chat_jid),
  };
}

export async function getMessage(accountId, id, chatJid) {
  const row = await getMessageRow(accountId, id, chatJid);
  if (!row) return null;
  return serializeMessage(row, await getReactions(accountId, id, chatJid));
}

export async function getMessageCount() {
  const { rows } = await q('SELECT COUNT(*)::int AS count FROM wa_emp_messages');
  return rows[0]?.count || 0;
}

export async function getRecentMessages(accountId, chatJid, { limit = 80, before = null, beforeId = null } = {}) {
  const safeLimit = Math.max(1, Math.min(200, Number(limit) || 80));
  const beforeTs = before != null && before !== '' && Number.isFinite(Number(before)) ? Number(before) : null;
  let rows;
  if (beforeTs) {
    const { rows: found } = await q(`
      SELECT * FROM wa_emp_messages
      WHERE account_id = $1 AND chat_jid = $2 AND (timestamp < $3 OR (timestamp = $3 AND id < $4))
      ORDER BY timestamp DESC, id DESC
      LIMIT $5
    `, [accountId, chatJid, beforeTs, beforeId || '', safeLimit + 1]);
    rows = found;
  } else {
    const { rows: found } = await q(`
      SELECT * FROM wa_emp_messages WHERE account_id = $1 AND chat_jid = $2 ORDER BY timestamp DESC, id DESC LIMIT $3
    `, [accountId, chatJid, safeLimit + 1]);
    rows = found;
  }
  const hasMore = rows.length > safeLimit;
  const sliced = rows.slice(0, safeLimit).reverse();
  const directory = await loadContactDirectory(accountId);
  const reactionMap = await loadReactionsForChat(accountId, chatJid);
  const messages = await Promise.all(sliced.map((row) => serializeMessage(row, reactionMap.get(row.id) || [], directory)));
  return { messages, hasMore };
}

export async function getMediaMessageRow(accountId, chatJid, id) {
  return getMessageRow(accountId, id, chatJid);
}

export async function findMessageChatJid(accountId, messageId) {
  const { rows } = await q('SELECT chat_jid FROM wa_emp_messages WHERE account_id = $1 AND id = $2 LIMIT 1', [accountId, messageId]);
  return rows[0]?.chat_jid || null;
}

export async function getUnreadInboundKeys(accountId, chatJid) {
  const { rows } = await q(`
    SELECT id, chat_jid, sender_jid, from_me, raw FROM wa_emp_messages
    WHERE account_id = $1 AND chat_jid = $2 AND from_me = FALSE AND deleted = FALSE
    ORDER BY timestamp DESC LIMIT 40
  `, [accountId, chatJid]);
  return rows;
}

export async function getStoredRawForQuote(accountId, chatJid, id) {
  const row = await getMessageRow(accountId, id, chatJid);
  if (!row?.raw) return null;
  return rehydrateRaw(row.raw);
}

/* ------------------------------------------------------------------ */
/* Calls                                                               */
/* ------------------------------------------------------------------ */

export async function recordCall(accountId, { id, chatJid, name, direction, status, video, timestamp }) {
  if (!id) return null;
  const ts = timestampToMs(timestamp, nowMs());
  await q(`
    INSERT INTO wa_emp_calls (account_id, id, chat_jid, name, direction, status, video, timestamp)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
    ON CONFLICT (account_id, id) DO UPDATE SET
      status = EXCLUDED.status, direction = EXCLUDED.direction, video = EXCLUDED.video,
      name = COALESCE(NULLIF(EXCLUDED.name, ''), wa_emp_calls.name),
      timestamp = LEAST(wa_emp_calls.timestamp, EXCLUDED.timestamp)
  `, [accountId, id, chatJid || '', name || '', direction || 'incoming', status || 'ringing', Boolean(video), ts]);
  return getCall(accountId, id);
}

export async function getCall(accountId, id) {
  const { rows } = await q('SELECT * FROM wa_emp_calls WHERE account_id = $1 AND id = $2', [accountId, id]);
  const row = rows[0];
  if (!row) return null;
  const contact = await getContactForJid(row.chat_jid, accountId);
  return {
    accountId,
    id: row.id,
    chatJid: row.chat_jid,
    name: row.name || contact?.displayName || formatPhoneJid(row.chat_jid),
    direction: row.direction,
    status: row.status,
    video: Boolean(row.video),
    timestamp: Number(row.timestamp),
  };
}

export async function listCalls(accountId) {
  const { rows } = await q('SELECT id FROM wa_emp_calls WHERE account_id = $1 ORDER BY timestamp DESC LIMIT 100', [accountId]);
  const calls = await Promise.all(rows.map((r) => getCall(accountId, r.id)));
  return calls.filter(Boolean);
}

export async function getCallCount() {
  const { rows } = await q('SELECT COUNT(*)::int AS count FROM wa_emp_calls');
  return rows[0]?.count || 0;
}

/* ------------------------------------------------------------------ */
/* Media files                                                         */
/* ------------------------------------------------------------------ */

export function mediaAbsolutePath(row) {
  if (!row?.media_path) return null;
  const resolved = path.resolve(config.mediaDir, row.media_path);
  if (!resolved.startsWith(path.resolve(config.mediaDir) + path.sep)) return null;
  return resolved;
}

const MIME_EXT = {
  'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif',
  'video/mp4': '.mp4', 'video/3gpp': '.3gp', 'video/quicktime': '.mov', 'video/webm': '.webm',
  'audio/ogg': '.ogg', 'audio/mpeg': '.mp3', 'audio/mp4': '.m4a', 'audio/webm': '.webm', 'audio/wav': '.wav',
  'application/pdf': '.pdf', 'text/plain': '.txt',
  'application/msword': '.doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
  'application/vnd.ms-excel': '.xls',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx',
  'application/zip': '.zip',
};

export function persistUploadBuffer(buffer, mime = '', originalName = '') {
  fs.mkdirSync(config.mediaDir, { recursive: true });
  const extFromName = originalName && path.extname(originalName).length <= 10 ? path.extname(originalName).toLowerCase() : '';
  const extFromMime = MIME_EXT[String(mime).split(';')[0].trim().toLowerCase()] || '';
  const filename = `${crypto.randomUUID()}${extFromName || extFromMime || '.bin'}`;
  fs.writeFileSync(path.join(config.mediaDir, filename), buffer);
  return filename;
}

export function removeMediaFile(relPath) {
  if (!relPath) return;
  const resolved = path.resolve(config.mediaDir, relPath);
  if (!resolved.startsWith(path.resolve(config.mediaDir) + path.sep)) return;
  fs.rm(resolved, { force: true }, () => {});
}
