import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import QRCode from 'qrcode';
import makeWASocket, {
  Browsers,
  DisconnectReason,
  downloadMediaMessage,
  fetchLatestBaileysVersion,
  getContentType,
  jidNormalizedUser,
  normalizeMessageContent,
  useMultiFileAuthState,
} from '@whiskeysockets/baileys';
import { config, accountAuthDir } from '../config.js';
import { AppError } from '../errors.js';
import { emitAccountRemoved, emitAccountStatus, emitAdmins, emitWorkspace } from '../realtime.js';
import { logError, logInfo, waLogger } from '../logger.js';
import {
  deleteAccountRow,
  insertAccountRow,
  listAccountRows,
  renameAccountRow,
} from '../db.js';
import {
  applyChatUpdate,
  applyGroupParticipantsUpdate,
  applyReaction,
  clearWorkspaceData,
  countChatMessages,
  deleteMessagesForMe,
  findMessageChatJid,
  getChatRow,
  getContactForJid,
  getMessage,
  getMessageRow,
  getReactions,
  getStoredRawForQuote,
  getUnreadInboundKeys,
  insertDeletionLog,
  markChatRead,
  markMessageDeleted,
  mediaAbsolutePath,
  persistUploadBuffer,
  recordCall,
  removeMediaFile,
  saveGroupMetadata,
  saveHistoryBatch,
  saveMessage,
  serializeChat,
  serializeMessage,
  setMessageMedia,
  setMessageStarred,
  updateChatFlags,
  updateMessageStatus,
  upsertChat,
  upsertChatFromHistory,
  upsertContacts,
} from '../store.js';
import {
  chatTypeForJid,
  jidToPhone,
  normalizeMessage,
  previewOf,
  rehydrateRaw,
  statusToLabel,
  timestampToMs,
} from './normalize.js';

const ALLOWED_SEND_SUFFIXES = ['@s.whatsapp.net', '@lid', '@g.us'];
const SENDABLE_TYPES = new Set(['text', 'image', 'video', 'audio', 'ptt', 'document']);
const MAX_RECONNECT_ATTEMPTS = 5;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isSendableJid(jid) {
  return typeof jid === 'string' && ALLOWED_SEND_SUFFIXES.some((suffix) => jid.endsWith(suffix));
}

function normalizeChatJid(jid) {
  if (typeof jid !== 'string') return '';
  const trimmed = jid.trim();
  if (trimmed === 'status@broadcast') return trimmed;
  if (trimmed.endsWith('@g.us') || trimmed.endsWith('@newsletter') || trimmed.endsWith('@broadcast')) return trimmed;
  if (trimmed.endsWith('@s.whatsapp.net') || trimmed.endsWith('@lid')) {
    const [user, server] = trimmed.split('@');
    return `${user.split(':')[0]}@${server}`;
  }
  return trimmed;
}

function guessMimeFromType(type) {
  switch (type) {
    case 'image': return 'image/jpeg';
    case 'video': return 'video/mp4';
    case 'audio': return 'audio/mpeg';
    case 'ptt': return 'audio/ogg';
    case 'sticker': return 'image/webp';
    default: return 'application/octet-stream';
  }
}

const EXTENSION_MIME = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  zip: 'application/zip',
  rar: 'application/vnd.rar',
  '7z': 'application/x-7z-compressed',
  txt: 'text/plain',
  csv: 'text/csv',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
  mp3: 'audio/mpeg',
  ogg: 'audio/ogg',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
};

function extensionOf(name) {
  const base = String(name || '').split(/[?#]/)[0];
  const idx = base.lastIndexOf('.');
  return idx > 0 ? base.slice(idx + 1).toLowerCase() : '';
}

/** Real MIME for an uploaded file: browser value, else guessed from extension. */
function mimeForUpload(file) {
  const declared = String(file?.mimetype || '').split(';')[0].trim().toLowerCase();
  if (declared && declared !== 'application/octet-stream') return declared;
  return EXTENSION_MIME[extensionOf(file?.originalname)] || declared || 'application/octet-stream';
}

/**
 * Multer decodes multipart filenames as latin1; repair UTF-8 names (e.g. Hindi
 * or accented file names) and always return a usable document filename.
 */
function uploadFileName(rawName, mime) {
  let name = path.basename(String(rawName || '').trim()) || '';
  if (name) {
    try {
      const decoded = Buffer.from(name, 'latin1').toString('utf8');
      if (decoded && !decoded.includes('\uFFFD')) name = decoded;
    } catch { /* keep original */ }
  }
  name = name.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  if (!name) {
    const ext = { 'application/pdf': '.pdf', 'image/jpeg': '.jpg', 'image/png': '.png', 'video/mp4': '.mp4' }[mime] || '';
    name = `document${ext}`;
  }
  return name.slice(0, 180);
}

/** Coerce the requested kind to what the MIME type can actually be sent as. */
function normalizeUploadKind(kind, mime) {
  const requested = ['image', 'video', 'audio', 'ptt', 'document'].includes(kind) ? kind : 'document';
  const safeImage = /^image\/(jpeg|png|webp|gif|avif|bmp)$/.test(mime);
  const safeVideo = /^video\/(mp4|3gpp|quicktime|webm|x-matroska)$/.test(mime);
  const safeAudio = mime.startsWith('audio/') || mime === 'video/webm';
  if (requested === 'image') return safeImage ? 'image' : 'document';
  if (requested === 'video') return safeVideo ? 'video' : 'document';
  if (requested === 'audio' || requested === 'ptt') return safeAudio ? 'audio' : 'document';
  return 'document';
}

/* ================================================================== */
/* One linked WhatsApp number = one AccountSession                    */
/* ================================================================== */

export class AccountSession {
  constructor(accountId, label = 'WhatsApp account') {
    this.accountId = accountId;
    this.label = label;
    this.authDir = accountAuthDir(accountId);
    this.sock = null;
    this.generation = 0;
    this.status = 'disconnected';
    this.qrDataUrl = null;
    this.me = null;
    this.error = null;
    this.connectedAt = null;
    this.manualLogout = false;
    this.reconnectTimer = null;
    this.reconnectAttempts = 0;
    this.syncing = false;
    this.syncStats = { chats: 0, messages: 0, contacts: 0, progress: null, lastSyncAt: null };
    this.syncIdleTimer = null;
    this.started = false;
  }

  /** True only for a paired device (creds.json exists with me/registered). */
  hasSession() {
    try {
      const raw = fs.readFileSync(path.join(this.authDir, 'creds.json'), 'utf8').trim();
      if (!raw) return false;
      const creds = JSON.parse(raw);
      return Boolean(creds && (creds.registered || creds.me?.id));
    } catch {
      return false;
    }
  }

  /** Remove empty/corrupt pairing files left by a killed process. */
  sanitizeAuthFolder() {
    const credsPath = path.join(this.authDir, 'creds.json');
    if (!fs.existsSync(credsPath)) return;
    try {
      const raw = fs.readFileSync(credsPath, 'utf8').trim();
      const parsed = raw ? JSON.parse(raw) : null;
      if (!parsed || typeof parsed !== 'object') fs.rmSync(this.authDir, { recursive: true, force: true });
    } catch {
      fs.rmSync(this.authDir, { recursive: true, force: true });
    }
  }

  getStatus() {
    return {
      id: this.accountId,
      label: this.label,
      status: this.status,
      qrDataUrl: this.qrDataUrl,
      me: this.me,
      error: this.error,
      connectedAt: this.connectedAt,
      hasSession: this.hasSession(),
      syncing: this.syncing,
      sync: this.syncStats,
      updatedAt: Date.now(),
    };
  }

  memberSafeStatus() {
    const { qrDataUrl: _qr, ...safe } = this.getStatus();
    return safe;
  }

  emitStatus() {
    emitAccountStatus(this.getStatus(), this.memberSafeStatus());
  }

  setStatus(status, extra = {}) {
    this.status = status;
    Object.assign(this, extra);
    this.emitStatus();
  }

  async init() {
    if (this.started) return;
    this.started = true;
    if (this.hasSession()) {
      this.connect(false).catch((err) => logError(`[${this.accountId}] auto-connect failed:`, err?.message || err));
    } else {
      this.emitStatus();
    }
  }

  clearTimers() {
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    if (this.syncIdleTimer) clearTimeout(this.syncIdleTimer);
    this.syncIdleTimer = null;
  }

  closeSocket() {
    const old = this.sock;
    this.sock = null;
    if (old) {
      try { old.ev.removeAllListeners(); } catch { /* noop */ }
      try { old.end(undefined); } catch { /* noop */ }
    }
  }

  async connect(force = false) {
    if (this.status === 'connected') return this.getStatus();
    if (!force && this.sock && ['connecting', 'qr', 'reconnecting'].includes(this.status)) return this.getStatus();
    this.manualLogout = false;
    this.reconnectAttempts = 0;
    this.clearTimers();
    await this.openSocket();
    return this.getStatus();
  }

  async openSocket() {
    const generation = ++this.generation;
    this.closeSocket();
    this.qrDataUrl = null;
    this.error = null;
    this.syncing = false;
    this.syncStats = { chats: 0, messages: 0, contacts: 0, progress: null, lastSyncAt: null };
    this.setStatus('connecting', { connectedAt: null, me: null });

    try {
      fs.mkdirSync(this.authDir, { recursive: true });
      this.sanitizeAuthFolder();
      const { state, saveCreds } = await useMultiFileAuthState(this.authDir);
      if (generation !== this.generation) return;

      let version;
      try {
        const latest = await Promise.race([fetchLatestBaileysVersion(), sleep(5000).then(() => null)]);
        if (latest?.version?.length === 3) version = latest.version;
      } catch { /* fall back to bundled version */ }
      if (generation !== this.generation) return;

      const sock = makeWASocket({
        ...(version ? { version } : {}),
        auth: state,
        logger: waLogger,
        printQRInTerminal: false,
        browser: Browsers.ubuntu('Chrome'),
        syncFullHistory: true,
        markOnlineOnConnect: false,
        shouldSyncHistoryMessage: () => true,
        defaultQueryTimeoutMs: 60_000,
        connectTimeoutMs: 60_000,
        keepAliveIntervalMs: 30_000,
        retryRequestDelayMs: 500,
        enableRecentMessageCache: true,
        getMessage: async (key) => {
          try {
            if (!key?.id || !key?.remoteJid) return undefined;
            const raw = await getStoredRawForQuote(this.accountId, key.remoteJid, key.id);
            return raw?.message || undefined;
          } catch {
            return undefined;
          }
        },
      });
      if (generation !== this.generation) {
        try { sock.end(undefined); } catch { /* noop */ }
        return;
      }
      this.sock = sock;

      sock.ev.on('creds.update', () => {
        Promise.resolve(saveCreds()).catch((err) => logError(`[${this.accountId}] save creds failed:`, err?.message || err));
      });
      sock.ev.on('connection.update', (update) => {
        if (this.sock !== sock) return;
        this.handleConnectionUpdate(sock, update).catch((err) => logError(`[${this.accountId}] connection.update error:`, err?.message || err));
      });
      sock.ev.on('messages.upsert', (payload) => {
        if (this.sock !== sock) return;
        this.handleMessagesUpsert(payload).catch((err) => logError(`[${this.accountId}] messages.upsert error:`, err?.message || err));
      });
      sock.ev.on('messages.update', (updates) => {
        if (this.sock !== sock) return;
        this.handleMessagesUpdate(updates).catch((err) => logError(`[${this.accountId}] messages.update error:`, err?.message || err));
      });
      sock.ev.on('messages.delete', (payload) => {
        if (this.sock !== sock) return;
        this.handleMessagesDelete(payload).catch((err) => logError(`[${this.accountId}] messages.delete error:`, err?.message || err));
      });
      sock.ev.on('messages.reaction', (reactions) => {
        if (this.sock !== sock) return;
        this.handleReactions(reactions).catch((err) => logError(`[${this.accountId}] messages.reaction error:`, err?.message || err));
      });
      sock.ev.on('message-receipt.update', (receipts) => {
        if (this.sock !== sock) return;
        this.handleReceipts(receipts).catch((err) => logError(`[${this.accountId}] receipts error:`, err?.message || err));
      });
      sock.ev.on('chats.upsert', (chats) => {
        if (this.sock !== sock) return;
        (async () => {
          for (const chat of chats || []) {
            const row = await upsertChatFromHistory(this.accountId, chat);
            if (row) await this.emitChatFromRow(row);
          }
        })().catch((err) => logError(`[${this.accountId}] chats.upsert error:`, err?.message || err));
      });
      sock.ev.on('chats.update', (updates) => {
        if (this.sock !== sock) return;
        (async () => {
          for (const update of updates || []) {
            const chat = await applyChatUpdate(this.accountId, update);
            if (chat && (chat.lastMessageAt || chat.name || chat.unreadCount > 0)) emitWorkspace('chat:update', chat);
          }
        })().catch((err) => logError(`[${this.accountId}] chats.update error:`, err?.message || err));
      });
      sock.ev.on('contacts.upsert', (contacts) => {
        if (this.sock !== sock) return;
        (async () => {
          await upsertContacts(this.accountId, contacts || []);
          emitWorkspace('contacts:update', { accountId: this.accountId, count: contacts?.length || 0 });
        })().catch((err) => logError(`[${this.accountId}] contacts.upsert error:`, err?.message || err));
      });
      sock.ev.on('contacts.update', (contacts) => {
        if (this.sock !== sock) return;
        (async () => {
          await upsertContacts(this.accountId, contacts || []);
          emitWorkspace('contacts:update', { accountId: this.accountId, count: contacts?.length || 0 });
        })().catch((err) => logError(`[${this.accountId}] contacts.update error:`, err?.message || err));
      });
      sock.ev.on('groups.upsert', (groups) => {
        if (this.sock !== sock) return;
        (async () => {
          for (const meta of groups || []) {
            const chat = await saveGroupMetadata(this.accountId, meta);
            if (chat) emitWorkspace('chat:update', chat);
          }
        })().catch((err) => logError(`[${this.accountId}] groups.upsert error:`, err?.message || err));
      });
      sock.ev.on('groups.update', (updates) => {
        if (this.sock !== sock) return;
        (async () => {
          for (const update of updates || []) {
            if (!update?.id) continue;
            if (Array.isArray(update.participants)) {
              const existing = await getChatRow(update.id, this.accountId);
              const chat = await saveGroupMetadata(this.accountId, { ...update, subject: update.subject || existing?.name || 'Group chat' });
              if (chat) emitWorkspace('chat:update', chat);
            } else {
              const fields = {};
              if (update.subject) fields.name = update.subject;
              if (update.desc) fields.about = update.desc;
              const row = await upsertChat(this.accountId, update.id, { type: 'group', ...fields });
              if (row) emitWorkspace('chat:update', await serializeChat(row));
            }
          }
        })().catch((err) => logError(`[${this.accountId}] groups.update error:`, err?.message || err));
      });
      sock.ev.on('group-participants.update', (event) => {
        if (this.sock !== sock) return;
        (async () => {
          const chat = await applyGroupParticipantsUpdate(this.accountId, event);
          if (chat) emitWorkspace('chat:update', chat);
        })().catch((err) => logError(`[${this.accountId}] group-participants error:`, err?.message || err));
      });
      sock.ev.on('presence.update', (presence) => {
        if (this.sock !== sock) return;
        for (const [participant, data] of Object.entries(presence?.presences || {})) {
          emitWorkspace('presence:update', {
            accountId: this.accountId,
            jid: presence.id,
            participant,
            state: data.lastKnownPresence || 'unavailable',
            lastSeen: data.lastSeen ? timestampToMs(data.lastSeen) : null,
          });
        }
      });
      sock.ev.on('call', (calls) => {
        if (this.sock !== sock) return;
        (async () => {
          for (const call of calls || []) await this.handleCallEvent(call);
        })().catch((err) => logError(`[${this.accountId}] call handler error:`, err?.message || err));
      });
      sock.ev.on('messaging-history.set', (payload) => {
        if (this.sock !== sock) return;
        this.handleHistorySet(payload).catch((err) => logError(`[${this.accountId}] history sync error:`, err?.message || err));
      });
      sock.ev.on('messaging-history.status', (payload) => {
        if (this.sock !== sock) return;
        if (payload?.status === 'complete') this.finishHistorySync();
      });
    } catch (err) {
      if (generation !== this.generation) return;
      this.closeSocket();
      this.syncing = false;
      this.setStatus('error', { error: err?.message || 'Could not start the WhatsApp connection.' });
    }
  }

  async handleConnectionUpdate(sock, update) {
    const { connection, lastDisconnect, qr } = update || {};
    if (this.sock !== sock) return;
    if (qr) {
      const dataUrl = await QRCode.toDataURL(qr, {
        errorCorrectionLevel: 'M', margin: 1, width: 340, color: { dark: '#10231b', light: '#ffffff' },
      });
      if (this.sock !== sock) return;
      this.setStatus('qr', { qrDataUrl: dataUrl, error: null });
      return;
    }
    if (connection === 'open') {
      this.reconnectAttempts = 0;
      this.clearTimers();
      const user = sock.user || {};
      const meId = jidNormalizedUser(user.id || '');
      this.syncStats = { chats: 0, messages: 0, contacts: 0, progress: null, lastSyncAt: null };
      this.setStatus('connected', {
        qrDataUrl: null, error: null, connectedAt: new Date().toISOString(),
        me: { id: meId, name: user.name || 'WhatsApp Business', phone: jidToPhone(meId) },
      });
      logInfo(`[${this.accountId}] WhatsApp connected as ${this.me?.name} (${this.me?.phone})`);
      return;
    }
    if (connection === 'close') {
      if (this.sock !== sock) return;
      const statusCode = lastDisconnect?.error?.output?.statusCode;
      const reason = lastDisconnect?.error?.message || '';
      this.sock = null;
      this.qrDataUrl = null;
      if (this.manualLogout) return;
      if (statusCode === DisconnectReason.loggedOut || statusCode === 403) {
        await this.resetAfterLogout('This WhatsApp session was logged out from the phone. Ask the admin to scan the QR code again.');
        return;
      }
      if (this.reconnectAttempts >= MAX_RECONNECT_ATTEMPTS) {
        this.setStatus('error', {
          error: 'Could not reach WhatsApp after several attempts. Check the server connection and reconnect.',
          connectedAt: null, me: null,
        });
        return;
      }
      this.reconnectAttempts += 1;
      const delay = statusCode === DisconnectReason.restartRequired ? 1200 : Math.min(8000, 2000 + this.reconnectAttempts * 1000);
      this.setStatus('reconnecting', {
        error: statusCode === DisconnectReason.restartRequired ? null : (reason || 'Connection lost. Reconnecting…'),
        connectedAt: null, me: null,
      });
      this.reconnectTimer = setTimeout(() => {
        if (this.manualLogout) return;
        this.openSocket().catch((err) => logError(`[${this.accountId}] reconnect failed:`, err?.message || err));
      }, delay);
    }
  }

  async clearAuthFolder() {
    try { fs.rmSync(this.authDir, { recursive: true, force: true }); } catch { /* noop */ }
    try { fs.rmSync(path.dirname(this.authDir), { recursive: true, force: true }); } catch { /* noop */ }
  }

  clearSyncTimer() {
    if (this.syncIdleTimer) clearTimeout(this.syncIdleTimer);
    this.syncIdleTimer = null;
  }

  finishHistorySync() {
    this.clearSyncTimer();
    if (!this.syncing) return;
    this.syncing = false;
    this.syncStats = { ...this.syncStats, progress: 100, lastSyncAt: Date.now() };
    this.emitStatus();
    emitWorkspace('wa:sync', { accountId: this.accountId, done: true });
  }

  scheduleSyncIdle() {
    this.clearSyncTimer();
    this.syncIdleTimer = setTimeout(() => { if (this.syncing) this.finishHistorySync(); }, 25_000);
  }

  async handleHistorySet(payload) {
    const chats = payload?.chats || [];
    const contacts = payload?.contacts || [];
    const messages = payload?.messages || [];
    if (!chats.length && !contacts.length && !messages.length) return;
    if (!this.syncing) this.syncing = true;
    const meJid = this.me?.id || jidNormalizedUser(this.sock?.user?.id || '');
    await saveHistoryBatch(this.accountId, { chats, contacts, messages, meJid });
    this.syncStats = {
      chats: this.syncStats.chats + chats.length,
      messages: this.syncStats.messages + messages.length,
      contacts: this.syncStats.contacts + contacts.length,
      progress: typeof payload?.progress === 'number' ? payload.progress : this.syncStats.progress,
      lastSyncAt: Date.now(),
    };
    this.scheduleSyncIdle();
    this.emitStatus();
    emitWorkspace('wa:sync', {
      accountId: this.accountId, done: false, isLatest: Boolean(payload?.isLatest),
      counts: { chats: chats.length, messages: messages.length, contacts: contacts.length },
    });
  }

  async resetAfterLogout(message) {
    this.clearTimers();
    this.generation += 1;
    this.closeSocket();
    await this.clearAuthFolder();
    try { await clearWorkspaceData(this.accountId); } catch (err) { logError(`[${this.accountId}] clear data failed:`, err?.message || err); }
    this.syncing = false;
    this.connectedAt = null;
    this.me = null;
    this.qrDataUrl = null;
    this.syncStats = { chats: 0, messages: 0, contacts: 0, progress: null, lastSyncAt: null };
    this.setStatus('logged_out', { error: message || null });
    emitWorkspace('workspace:reset', { accountId: this.accountId });
  }

  async logout() {
    this.manualLogout = true;
    this.clearTimers();
    const sock = this.sock;
    if (sock && this.status === 'connected') {
      try { await Promise.race([sock.logout(), sleep(4000)]); } catch { /* remove locally regardless */ }
    }
    this.generation += 1;
    this.closeSocket();
    await this.clearAuthFolder();
    try { await clearWorkspaceData(this.accountId); } catch (err) { logError(`[${this.accountId}] clear data failed:`, err?.message || err); }
    this.syncing = false;
    this.manualLogout = false;
    this.syncStats = { chats: 0, messages: 0, contacts: 0, progress: null, lastSyncAt: null };
    this.setStatus('logged_out', { qrDataUrl: null, me: null, connectedAt: null, error: null });
    emitWorkspace('workspace:reset', { accountId: this.accountId });
    return this.getStatus();
  }

  async destroy() {
    this.manualLogout = true;
    this.clearTimers();
    this.generation += 1;
    this.closeSocket();
    await this.clearAuthFolder();
  }

  requireSocket() {
    if (!this.sock || this.status !== 'connected') {
      throw new AppError(503, 'This WhatsApp account is not connected right now. Ask your admin to check the connection.', 'wa_not_connected');
    }
    return this.sock;
  }

  async emitChatFromRow(row) {
    if (!row) return null;
    const chat = row.participantsCount !== undefined && row.jid ? row : await serializeChat(row);
    if (chat && chat.jid !== 'status@broadcast') emitWorkspace('chat:update', chat);
    return chat;
  }

  async emitNewMessage(msg, chatRow) {
    const message = await getMessage(this.accountId, msg.id, msg.chatJid);
    await this.emitChatFromRow(chatRow);
    if (msg.chatJid === 'status@broadcast') emitWorkspace('status:update', { accountId: this.accountId, message });
    else emitWorkspace('message:new', message);
    return message;
  }

  async handleMessagesUpsert(payload) {
    const sockUser = this.sock?.user;
    const meJid = this.me?.id || jidNormalizedUser(sockUser?.id || '');
    const isNotify = payload?.type === 'notify';
    for (const raw of payload?.messages || []) {
      try {
        const key = raw?.key || {};
        const chatJid = key.remoteJid;
        if (!chatJid || !key.id) continue;
        const content = raw.message ? normalizeMessageContent(raw.message) : null;
        const protocol = content?.protocolMessage;
        if (protocol) {
          if (Number(protocol.type) === 0 && protocol.key?.id) {
            const targetJid = protocol.key.remoteJid || chatJid;
            const updated = await markMessageDeleted(this.accountId, protocol.key.id, targetJid);
            if (updated) {
              emitWorkspace('message:update', { accountId: this.accountId, id: updated.id, chatJid: targetJid, status: updated.status, deleted: true, message: updated });
              await this.emitChatFromRow(await getChatRow(targetJid, this.accountId));
            }
          }
          continue;
        }
        if (content?.reactionMessage) {
          await this.handleSingleReaction(content.reactionMessage, raw.key);
          continue;
        }
        const msg = normalizeMessage(raw, { meJid });
        if (!msg) continue;
        if (!SENDABLE_TYPES.has(msg.type) && !['system', 'sticker', 'location', 'contact', 'poll', 'unknown'].includes(msg.type)) continue;
        const shouldCountUnread = chatJid !== 'status@broadcast' && (isNotify || !this.syncing);
        const saved = await saveMessage(this.accountId, msg, { countUnread: shouldCountUnread });
        if (!saved) continue;
        if (chatJid === 'status@broadcast') {
          emitWorkspace('status:update', { accountId: this.accountId, message: await getMessage(this.accountId, msg.id, msg.chatJid) });
          continue;
        }
        if (saved.inserted || isNotify) await this.emitNewMessage(msg, saved.chat);
      } catch (err) {
        logError(`[${this.accountId}] store inbound failed:`, err?.message || err);
      }
    }
  }

  async handleSingleReaction(reaction, authorMessageKey) {
    const targetKey = reaction?.key || authorMessageKey;
    const chatJid = targetKey?.remoteJid;
    const messageId = targetKey?.id;
    if (!chatJid || !messageId) return;
    const authorKey = authorMessageKey || {};
    const fromMe = Boolean(authorKey.fromMe);
    const meJid = this.me?.id || '';
    const senderJid = fromMe ? (meJid || authorKey.remoteJid || 'me') : (authorKey.participant || authorKey.remoteJid || chatJid);
    const contact = await getContactForJid(senderJid, this.accountId);
    const reactions = await applyReaction({ accountId: this.accountId, chatJid, messageId, senderJid, senderName: contact?.displayName || '', emoji: reaction?.text || '', fromMe });
    if (reactions) emitWorkspace('message:reaction', { accountId: this.accountId, chatJid, messageId, reactions });
  }

  async handleReactions(reactions = []) {
    for (const entry of reactions || []) {
      const key = entry?.key || {};
      const reaction = entry?.reaction || {};
      const chatJid = key.remoteJid;
      const messageId = key.id;
      if (!chatJid || !messageId) continue;
      const authorKey = reaction.key || {};
      const fromMe = Boolean(authorKey.fromMe);
      const meJid = this.me?.id || '';
      const senderJid = fromMe ? (meJid || authorKey.remoteJid || 'me') : (authorKey.participant || authorKey.remoteJid || chatJid);
      const contact = await getContactForJid(senderJid, this.accountId);
      const list = await applyReaction({ accountId: this.accountId, chatJid, messageId, senderJid, senderName: contact?.displayName || '', emoji: reaction.text || '', fromMe });
      if (list) emitWorkspace('message:reaction', { accountId: this.accountId, chatJid, messageId, reactions: list });
    }
  }

  async emitStatusUpdate(row) {
    if (!row) return;
    const message = await serializeMessage(row, null);
    emitWorkspace('message:update', { accountId: this.accountId, id: row.id, chatJid: row.chat_jid, status: message.status, deleted: message.deleted, message });
  }

  async handleMessagesUpdate(updates = []) {
    for (const item of updates || []) {
      const key = item?.key || {};
      const update = item?.update || {};
      if (!key.id) continue;
      let chatJid = key.remoteJid;
      if (!chatJid) chatJid = await findMessageChatJid(this.accountId, key.id);
      if (!chatJid) continue;
      const label = update.status !== undefined ? statusToLabel(update.status) : null;
      if (label) {
        const row = await updateMessageStatus(this.accountId, key.id, chatJid, label === 'error' ? 'failed' : label);
        if (row) await this.emitStatusUpdate(row);
      } else if (update.messageStubType || update.messageStubParameters) {
        // ignore non-status updates
      }
    }
  }

  async handleMessagesDelete(payload) {
    if (!payload) return;
    if (payload.all && payload.jid) {
      const chat = await deleteMessagesForMe(this.accountId, payload.jid, null);
      emitWorkspace('messages:cleared', { accountId: this.accountId, chatJid: payload.jid });
      if (chat) emitWorkspace('chat:update', chat);
      return;
    }
    for (const key of payload.keys || []) {
      if (!key?.id || !key?.remoteJid) continue;
      const row = await getMessageRow(this.accountId, key.id, key.remoteJid);
      if (!row) continue;
      removeMediaFile(row.media_path);
      await deleteMessagesForMe(this.accountId, key.remoteJid, [key.id]);
      emitWorkspace('message:delete', { accountId: this.accountId, id: key.id, chatJid: key.remoteJid });
      await this.emitChatFromRow(await getChatRow(key.remoteJid, this.accountId));
    }
  }

  async handleReceipts(receipts = []) {
    for (const item of receipts || []) {
      const key = item?.key || {};
      const receipt = item?.receipt || {};
      if (!key.id) continue;
      const chatJid = key.remoteJid || await findMessageChatJid(this.accountId, key.id);
      if (!chatJid) continue;
      let label = 'delivered';
      if (receipt.playedTimestamp) label = 'played';
      else if (receipt.readTimestamp) label = 'read';
      else if (receipt.receiptTimestamp) label = 'delivered';
      else continue;
      const row = await updateMessageStatus(this.accountId, key.id, chatJid, label);
      if (row) await this.emitStatusUpdate(row);
    }
  }

  async handleCallEvent(call) {
    if (!call?.id) return;
    const meUser = this.me ? jidToPhone(this.me.id) : '';
    const fromUser = jidToPhone(call.from || '');
    const chatJid = call.groupJid || call.chatId || call.from || '';
    const statusMap = { offer: 'ringing', ringing: 'ringing', accept: 'answered', reject: 'declined', timeout: 'missed', terminate: 'ended', preaccept: 'ringing' };
    const contact = await getContactForJid(chatJid, this.accountId);
    const record = await recordCall(this.accountId, {
      id: call.id, chatJid, name: contact?.displayName || '',
      direction: meUser && fromUser === meUser ? 'outgoing' : 'incoming',
      status: statusMap[call.status] || 'ended',
      video: Boolean(call.isVideo),
      timestamp: call.date ? new Date(call.date).getTime() : Date.now(),
    });
    if (record) emitWorkspace('call:update', record);
  }

  /* -------------------------- Sending -------------------------- */

  async buildQuoted(chatJid, quotedId) {
    if (!quotedId) return null;
    const row = await getMessageRow(this.accountId, quotedId, chatJid);
    if (!row) return null;
    const raw = await getStoredRawForQuote(this.accountId, chatJid, quotedId);
    if (raw?.key && raw?.message) return raw;
    return {
      key: {
        remoteJid: chatJid, fromMe: Boolean(row.from_me), id: quotedId,
        ...(chatTypeForJid(chatJid) === 'group' ? { participant: row.sender_jid } : {}),
      },
      message: { conversation: previewOf({ type: row.type, body: row.body, mediaFilename: row.media_filename, deleted: Boolean(row.deleted) }) },
    };
  }

  async sendText(chatJid, text, quotedId = null) {
    const sock = this.requireSocket();
    const jid = normalizeChatJid(chatJid);
    if (!isSendableJid(jid)) throw new AppError(400, 'This chat cannot receive messages from the workspace.', 'bad_chat');
    const body = String(text ?? '').trim();
    if (!body) throw new AppError(400, 'Message cannot be empty.');
    if (body.length > 65_536) throw new AppError(400, 'Message is too long.');
    const options = {};
    if (quotedId) {
      const quoted = await this.buildQuoted(jid, quotedId);
      if (!quoted) throw new AppError(404, 'The message you are replying to is no longer available.');
      options.quoted = quoted;
    }
    const result = await sock.sendMessage(jid, { text: body }, options);
    return this.persistSentResult(result, jid);
  }

  async sendMedia(chatJid, file, { kind, caption = '', quotedId = null, ptt = false, originalQuality = false } = {}) {
    const sock = this.requireSocket();
    const jid = normalizeChatJid(chatJid);
    if (!isSendableJid(jid)) throw new AppError(400, 'This chat cannot receive messages from the workspace.', 'bad_chat');
    if (!file?.buffer?.length) throw new AppError(400, 'No file was uploaded.');
    const mime = mimeForUpload(file);
    const originalName = uploadFileName(file.originalname, mime);
    const cap = String(caption || '').trim().slice(0, 4096);
    // Never let a client-side kind mismatch block a file: classify by the real
    // file type so PDFs/office docs chosen from any picker go out as documents.
    let finalKind = normalizeUploadKind(kind, mime);
    // WhatsApp recompresses normal image/video messages. Sending them as a
    // document is the only way to keep the exact original bytes/quality.
    if (originalQuality && (finalKind === 'image' || finalKind === 'video')) finalKind = 'document';
    let content;
    if (finalKind === 'image') {
      content = { image: file.buffer, mimetype: mime, ...(cap ? { caption: cap } : {}) };
    } else if (finalKind === 'video') {
      content = { video: file.buffer, mimetype: mime, ...(cap ? { caption: cap } : {}) };
    } else if (finalKind === 'audio') {
      const isVoice = Boolean(ptt) && /ogg/i.test(mime);
      finalKind = isVoice ? 'ptt' : 'audio';
      content = { audio: file.buffer, mimetype: mime, ptt: isVoice };
    } else if (finalKind === 'document') {
      content = { document: file.buffer, mimetype: mime, fileName: originalName, ...(cap ? { caption: cap } : {}) };
    } else {
      throw new AppError(400, 'Unsupported attachment type.');
    }
    const options = {};
    if (quotedId) {
      const quoted = await this.buildQuoted(jid, quotedId);
      if (!quoted) throw new AppError(404, 'The message you are replying to is no longer available.');
      options.quoted = quoted;
    }
    const result = await sock.sendMessage(jid, content, options);
    return this.persistSentResult(result, jid, { localFile: { buffer: file.buffer, mime, name: originalName }, fallbackKind: finalKind });
  }

  async persistSentResult(result, chatJid, { localFile = null, fallbackKind = null } = {}) {
    const meJid = this.me?.id || jidNormalizedUser(this.sock?.user?.id || '');
    let msg = normalizeMessage(result, { meJid });
    if (!msg) {
      const key = result?.key || {};
      msg = {
        id: key.id || `local-${Date.now()}`, chatJid: key.remoteJid || chatJid, chatType: chatTypeForJid(key.remoteJid || chatJid),
        senderJid: meJid, senderName: this.me?.name || '', fromMe: true,
        timestamp: timestampToMs(result?.messageTimestamp, Date.now()), type: fallbackKind || 'text', body: '', meta: {}, status: 'sent',
      };
    }
    // Baileys builds the outgoing message stub with status PENDING (clock icon).
    // Once sendMessage() resolves the server accepted it, so it is at least
    // "sent" (single tick); delivery/read receipts upgrade it from there.
    if (!msg.status || msg.status === 'pending' || msg.status === 'failed' || msg.status === 'error') msg.status = 'sent';
    if (localFile) {
      const filename = persistUploadBuffer(localFile.buffer, localFile.mime, localFile.name);
      msg.mediaPath = filename;
      msg.mediaMime = localFile.mime;
      msg.mediaFilename = localFile.name;
      msg.mediaSize = localFile.buffer.length;
      if (fallbackKind) msg.type = msg.type === 'unknown' ? fallbackKind : msg.type;
    }
    const saved = await saveMessage(this.accountId, msg, { countUnread: false });
    if (!saved) throw new AppError(500, 'Message was sent, but could not be saved locally.');
    if (localFile) {
      const row = await getMessageRow(this.accountId, msg.id, msg.chatJid);
      if (row && !row.media_path) await setMessageMedia(this.accountId, msg.chatJid, msg.id, msg.mediaPath, localFile.mime, localFile.name, localFile.buffer.length);
    }
    return this.emitNewMessage(msg, saved.chat);
  }

  async sendReaction(chatJid, messageId, emoji, actorName = '') {
    const sock = this.requireSocket();
    const jid = normalizeChatJid(chatJid);
    const row = await getMessageRow(this.accountId, messageId, jid);
    if (!row) throw new AppError(404, 'Message not found.');
    const isGroup = chatTypeForJid(jid) === 'group';
    const meJid = this.me?.id || jidNormalizedUser(sock.user?.id || '');
    const key = { remoteJid: jid, fromMe: Boolean(row.from_me), id: messageId, ...(isGroup ? { participant: row.from_me ? meJid : row.sender_jid } : {}) };
    const text = String(emoji || '').slice(0, 16);
    await sock.sendMessage(jid, { react: { text, key } });
    const reactions = await applyReaction({ accountId: this.accountId, chatJid: jid, messageId, senderJid: meJid, senderName: actorName || this.me?.name || '', emoji: text, fromMe: true });
    emitWorkspace('message:reaction', { accountId: this.accountId, chatJid: jid, messageId, reactions: reactions || [] });
    return reactions || [];
  }

  async recordDeletion(entry, actor) {
    try {
      const inserted = await insertDeletionLog({
        accountId: this.accountId,
        accountLabel: this.label,
        chatJid: entry.chatJid,
        chatName: entry.chatName || '',
        messageId: entry.messageId || null,
        messageType: entry.messageType || 'text',
        messageBody: entry.messageBody || '',
        messageCaption: entry.messageCaption || '',
        messageSender: entry.messageSender || '',
        messageFromMe: Boolean(entry.messageFromMe),
        messageTimestamp: entry.messageTimestamp ?? null,
        scope: entry.scope || 'me',
        deletedById: actor?.id ?? null,
        deletedByName: actor?.name || 'Unknown user',
        deletedByEmail: actor?.email || '',
        deletedByRole: actor?.role || '',
      });
      emitAdmins('deletion:logged', { accountId: this.accountId, id: inserted?.id });
    } catch (err) {
      // Logging failures must never block a message deletion the user asked for.
      logError(`[${this.accountId}] deletion log failed:`, err?.message || err);
    }
  }

  async deleteMessage(chatJid, messageId, scope, actor = null) {
    const jid = normalizeChatJid(chatJid);
    const row = await getMessageRow(this.accountId, messageId, jid);
    if (!row) throw new AppError(404, 'Message not found.');
    const chatRow = await getChatRow(jid, this.accountId);
    const contact = chatRow?.type === 'dm' ? await getContactForJid(jid, this.accountId) : null;
    const snapshot = {
      chatJid: jid,
      chatName: chatRow?.name || contact?.displayName || '',
      messageId: row.id,
      messageType: row.type || 'text',
      messageBody: row.body || '',
      messageCaption: row.caption || '',
      messageSender: row.sender_name || (row.from_me ? 'You' : ''),
      messageFromMe: Boolean(row.from_me),
      messageTimestamp: row.timestamp,
    };
    if (scope === 'everyone') {
      if (!row.from_me) throw new AppError(403, 'Only messages sent from this workspace can be deleted for everyone.');
      const sock = this.requireSocket();
      const isGroup = chatTypeForJid(jid) === 'group';
      const meJid = this.me?.id || jidNormalizedUser(sock.user?.id || '');
      await sock.sendMessage(jid, { delete: { remoteJid: jid, fromMe: true, id: messageId, ...(isGroup ? { participant: meJid } : {}) } });
      removeMediaFile(row.media_path);
      const updated = await markMessageDeleted(this.accountId, messageId, jid);
      if (updated) emitWorkspace('message:update', { accountId: this.accountId, id: messageId, chatJid: jid, deleted: true, message: updated, status: updated.status });
      await this.emitChatFromRow(await getChatRow(jid, this.accountId));
      await this.recordDeletion({ ...snapshot, scope: 'everyone' }, actor);
      return { scope, message: updated };
    }
    removeMediaFile(row.media_path);
    await deleteMessagesForMe(this.accountId, jid, [messageId]);
    emitWorkspace('message:delete', { accountId: this.accountId, id: messageId, chatJid: jid });
    await this.emitChatFromRow(await getChatRow(jid, this.accountId));
    await this.recordDeletion({ ...snapshot, scope: 'me' }, actor);
    return { scope: 'me', message: null };
  }

  async markRead(chatJid) {
    const jid = normalizeChatJid(chatJid);
    if (!jid) throw new AppError(400, 'Chat is required.');
    const chat = await markChatRead(this.accountId, jid);
    if (chat) emitWorkspace('chat:update', chat);
    try {
      const sock = this.sock;
      if (sock && this.status === 'connected' && jid !== 'status@broadcast') {
        const isGroup = chatTypeForJid(jid) === 'group';
        const rows = await getUnreadInboundKeys(this.accountId, jid);
        const keys = rows.map((row) => ({ remoteJid: jid, fromMe: false, id: row.id, ...(isGroup ? { participant: row.sender_jid } : {}) }));
        if (keys.length) await sock.readMessages(keys);
      }
    } catch (err) {
      logError(`[${this.accountId}] readMessages failed:`, err?.message || err);
    }
    return chat;
  }

  async sendPresence(state, chatJid) {
    const sock = this.sock;
    if (!sock || this.status !== 'connected') return;
    const jid = normalizeChatJid(chatJid);
    if (!isSendableJid(jid)) return;
    if (!['composing', 'paused', 'recording', 'available', 'unavailable'].includes(state)) return;
    try { await sock.sendPresenceUpdate(state, jid); } catch { /* best effort */ }
  }

  async presenceSubscribe(chatJid) {
    const sock = this.sock;
    if (!sock || this.status !== 'connected') return;
    const jid = normalizeChatJid(chatJid);
    if (!jid.endsWith('@s.whatsapp.net') && !jid.endsWith('@lid')) return;
    try { await sock.presenceSubscribe(jid); } catch { /* best effort */ }
  }

  async startChat(phoneInput) {
    const sock = this.requireSocket();
    const digits = String(phoneInput || '').replace(/[^\d]/g, '');
    if (digits.length < 7 || digits.length > 15) throw new AppError(400, 'Enter a valid phone number including the country code (e.g. 919876543210).');
    const jid = `${digits}@s.whatsapp.net`;
    let results = [];
    try { results = (await sock.onWhatsApp(jid)) || []; } catch (err) { throw new AppError(502, err?.message || 'Could not check that phone number on WhatsApp.'); }
    const hit = results.find((r) => r?.exists) || results[0];
    if (!hit?.exists) throw new AppError(404, 'That phone number is not on WhatsApp.');
    const chatJid = normalizeChatJid(hit.jid || jid);
    const contact = await getContactForJid(chatJid, this.accountId);
    const row = await upsertChat(this.accountId, chatJid, { type: 'dm', name: contact?.displayName || `+${digits}` });
    const chat = await serializeChat(row);
    emitWorkspace('chat:update', chat);
    return chat;
  }

  async updateLocalChatFlags(chatJid, flags) {
    const jid = normalizeChatJid(chatJid);
    const existing = await getChatRow(jid, this.accountId);
    if (!existing) throw new AppError(404, 'Chat not found.');
    const chat = await updateChatFlags(this.accountId, jid, flags);
    if (chat) emitWorkspace('chat:update', chat);
    return chat;
  }

  async clearChatForMe(chatJid, actor = null) {
    const jid = normalizeChatJid(chatJid);
    const existing = await getChatRow(jid, this.accountId);
    if (!existing) throw new AppError(404, 'Chat not found.');
    const count = await countChatMessages(this.accountId, jid);
    const chat = await deleteMessagesForMe(this.accountId, jid, null);
    emitWorkspace('messages:cleared', { accountId: this.accountId, chatJid: jid });
    if (chat) emitWorkspace('chat:update', chat);
    await this.recordDeletion({
      chatJid: jid,
      chatName: existing.name || '',
      messageId: null,
      messageType: 'chat',
      messageBody: `Cleared chat (${count} message${count === 1 ? '' : 's'} deleted)`,
      scope: 'chat_clear',
    }, actor);
    return chat;
  }

  async setStarred(chatJid, messageId, starred) {
    const row = await setMessageStarred(this.accountId, messageId, normalizeChatJid(chatJid), starred);
    if (!row) throw new AppError(404, 'Message not found.');
    emitWorkspace('message:update', { accountId: this.accountId, id: row.id, chatJid: row.chatJid, status: row.status, deleted: row.deleted, message: row, starredOnly: true });
    return row;
  }

  async resolveMedia(chatJid, messageId) {
    const row = await getMessageRow(this.accountId, messageId, chatJid);
    if (!row) throw new AppError(404, 'Message not found.');
    let absPath = mediaAbsolutePath(row);
    if (absPath && fs.existsSync(absPath)) return { absPath, mime: row.media_mime || 'application/octet-stream', filename: row.media_filename || `${row.id}` };
    if (!row.raw) throw new AppError(404, 'Media is not available for this message.');
    const sock = this.requireSocket();
    const raw = rehydrateRaw(row.raw);
    if (!raw?.message) throw new AppError(404, 'Media is not available for this message.');
    const normalized = normalizeMessageContent(raw.message);
    const contentType = getContentType(normalized || {});
    if (!contentType || (!/Message$/.test(contentType) && contentType !== 'conversation')) throw new AppError(404, 'Media is not available for this message.');
    let buffer;
    try {
      buffer = await downloadMediaMessage(raw, 'buffer', {}, { logger: waLogger, reuploadRequest: sock.updateMediaMessage });
    } catch {
      throw new AppError(502, 'WhatsApp could not download this media. It may have expired.', 'media_expired');
    }
    if (!buffer?.length) throw new AppError(404, 'Media is empty or no longer available.');
    if (buffer.length > 80 * 1024 * 1024) throw new AppError(413, 'Media file is too large to download.');
    const mime = row.media_mime || guessMimeFromType(row.type);
    const filename = persistUploadBuffer(buffer, mime, row.media_filename || '');
    await setMessageMedia(this.accountId, chatJid, messageId, filename, mime, row.media_filename || '', buffer.length);
    absPath = path.join(config.mediaDir, filename);
    return { absPath, mime, filename: row.media_filename || filename };
  }
}

/* ================================================================== */
/* Registry: every linked number is an independent session            */
/* ================================================================== */

class WhatsAppRegistry {
  constructor() {
    this.sessions = new Map();
    this.started = false;
  }

  getSession(accountId) {
    return this.sessions.get(accountId) || null;
  }

  requireSession(accountId) {
    const session = this.sessions.get(accountId);
    if (!session) throw new AppError(404, 'WhatsApp account not found.', 'account_not_found');
    return session;
  }

  getStatus(accountId) {
    return this.getSession(accountId)?.getStatus() || null;
  }

  getStatuses() {
    return [...this.sessions.values()].map((s) => s.getStatus());
  }

  async startAll() {
    const rows = await listAccountRows();
    for (const row of rows) {
      if (!this.sessions.has(row.id)) this.sessions.set(row.id, new AccountSession(row.id, row.label));
    }
    for (const session of this.sessions.values()) {
      session.init().catch((err) => logError(`[${session.accountId}] init failed:`, err?.message || err));
    }
  }

  async init() {
    if (this.started) return;
    this.started = true;
    try {
      await this.startAll();
    } catch (err) {
      this.started = false;
      throw err;
    }
  }

  async createAccount(rawLabel) {
    const count = this.sessions.size;
    const label = String(rawLabel || '').trim().slice(0, 60) || `WhatsApp account ${count + 1}`;
    const id = crypto.randomUUID();
    const row = await insertAccountRow(id, label);
    const session = new AccountSession(row.id, row.label);
    this.sessions.set(session.accountId, session);
    session.connect(false).catch((err) => logError(`[${session.accountId}] connect failed:`, err?.message || err));
    return session.getStatus();
  }

  async renameAccount(accountId, rawLabel) {
    const session = this.requireSession(accountId);
    const label = String(rawLabel || '').trim().slice(0, 60);
    if (!label) throw new AppError(400, 'Enter a name for this WhatsApp account.');
    await renameAccountRow(accountId, label);
    session.label = label;
    session.emitStatus();
    return session.getStatus();
  }

  async removeAccount(accountId) {
    const session = this.requireSession(accountId);
    // If the number is still paired, unlink the device on WhatsApp first.
    if (session.status === 'connected') {
      try { await session.logout(); } catch (err) { logError(`[${accountId}] logout during removal failed:`, err?.message || err); }
    }
    await session.destroy();
    await clearWorkspaceData(accountId);
    await deleteAccountRow(accountId);
    this.sessions.delete(accountId);
    emitAccountRemoved(accountId);
    return true;
  }
}

export const wa = new WhatsAppRegistry();
