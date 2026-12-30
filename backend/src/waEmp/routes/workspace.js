import fs from 'node:fs';
import express from 'express';
import multer from 'multer';
import { requireAuth, requireMediaAuth } from '../auth.js';
import { config } from '../config.js';
import { AppError, asyncRoute } from '../errors.js';
import { wa } from '../whatsapp/manager.js';
import {
  getRecentMessages,
  listCalls,
  listChannelChats,
  listChats,
  listContacts,
  listGroupChats,
  listStatusUpdates,
} from '../store.js';

export const workspaceRouter = express.Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.maxUploadBytes, files: 1 },
});

function detectKind(file) {
  const mime = file?.mimetype || '';
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('audio/')) return 'audio';
  return 'document';
}

function visibleAccounts(req) {
  const statuses = wa.getStatuses();
  const list = req.user.role === 'admin'
    ? statuses
    : statuses.filter((s) => s.hasSession || s.status === 'connected');
  // Workspace never needs QR payloads (Admin console fetches those separately).
  return list.map(({ qrDataUrl: _qr, ...safe }) => safe);
}

function pickAccountId(req) {
  const fromRequest = String(req.headers['x-wa-account'] || req.query.accountId || '').trim();
  if (fromRequest) return fromRequest;
  const statuses = wa.getStatuses();
  const preferred = statuses.find((s) => s.status === 'connected')
    || statuses.find((s) => s.hasSession)
    || statuses[0];
  return preferred?.id || null;
}

/** Resolves the account selected by the request (X-WA-Account header or ?accountId=). */
function resolveAccount(req, _res, next) {
  const accountId = pickAccountId(req);
  const session = accountId ? wa.getSession(accountId) : null;
  if (!session) return next(new AppError(404, 'WhatsApp account not found.', 'account_not_found'));
  req.accountId = accountId;
  req.session = session;
  return next();
}

/* --------------------------- Accounts list -------------------------- */

workspaceRouter.get('/wa/accounts', requireAuth, (req, res) => {
  res.json({ accounts: visibleAccounts(req) });
});

/* ----------------------------- Chats ------------------------------ */

// Shared team inbox: every signed-in employee sees all chats and groups of the
// linked WhatsApp account(s), just like the admin.
workspaceRouter.get('/chats', requireAuth, resolveAccount, asyncRoute(async (req, res) => {
  res.json({ chats: await listChats(req.accountId), accountId: req.accountId });
}));

workspaceRouter.post('/chats/start', requireAuth, resolveAccount, asyncRoute(async (req, res) => {
  const chat = await req.session.startChat(req.body?.phone);
  res.status(201).json({ chat });
}));

workspaceRouter.patch('/chats/:jid', requireAuth, resolveAccount, asyncRoute(async (req, res) => {
  const { archived, pinned, muted } = req.body || {};
  const flags = {};
  if (typeof archived === 'boolean') flags.archived = archived;
  if (typeof pinned === 'boolean') flags.pinned = pinned;
  if (typeof muted === 'boolean') flags.muted = muted;
  if (!Object.keys(flags).length) throw new AppError(400, 'No chat settings were provided.');
  const chat = await req.session.updateLocalChatFlags(req.params.jid, flags);
  res.json({ chat });
}));

workspaceRouter.get('/chats/:jid/messages', requireAuth, resolveAccount, asyncRoute(async (req, res) => {
  const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 80));
  const before = req.query.before != null ? Number(req.query.before) : null;
  const beforeId = typeof req.query.beforeId === 'string' ? req.query.beforeId : null;
  const result = await getRecentMessages(req.accountId, req.params.jid, { limit, before, beforeId });
  res.json(result);
}));

workspaceRouter.post('/chats/:jid/read', requireAuth, resolveAccount, asyncRoute(async (req, res) => {
  const chat = await req.session.markRead(req.params.jid);
  res.json({ chat });
}));

workspaceRouter.delete('/chats/:jid/messages', requireAuth, resolveAccount, asyncRoute(async (req, res) => {
  const chat = await req.session.clearChatForMe(req.params.jid, req.user);
  res.json({ chat });
}));

workspaceRouter.post('/chats/:jid/messages', requireAuth, resolveAccount, asyncRoute(async (req, res) => {
  const text = typeof req.body?.text === 'string' ? req.body.text : '';
  const quotedId = req.body?.quotedId ? String(req.body.quotedId) : null;
  const message = await req.session.sendText(req.params.jid, text, quotedId);
  res.status(201).json({ message });
}));

workspaceRouter.post('/chats/:jid/media', requireAuth, resolveAccount, upload.single('file'), asyncRoute(async (req, res) => {
  if (!req.file) throw new AppError(400, 'Choose a file to send.');
  const kind = ['image', 'video', 'audio', 'document'].includes(req.body?.kind) ? req.body.kind : detectKind(req.file);
  const message = await req.session.sendMedia(req.params.jid, req.file, {
    kind,
    caption: req.body?.caption || '',
    quotedId: req.body?.quotedId || null,
    ptt: req.body?.ptt === 'true' || req.body?.ptt === '1',
    originalQuality: req.body?.originalQuality === 'true' || req.body?.originalQuality === '1',
  });
  res.status(201).json({ message });
}));

workspaceRouter.post('/chats/:jid/messages/:messageId/react', requireAuth, resolveAccount, asyncRoute(async (req, res) => {
  const emoji = typeof req.body?.emoji === 'string' ? req.body.emoji.trim() : '';
  const reactions = await req.session.sendReaction(req.params.jid, req.params.messageId, emoji, req.user.name);
  res.json({ reactions });
}));

workspaceRouter.patch('/chats/:jid/messages/:messageId/star', requireAuth, resolveAccount, asyncRoute(async (req, res) => {
  const message = await req.session.setStarred(req.params.jid, req.params.messageId, Boolean(req.body?.starred));
  res.json({ message });
}));

workspaceRouter.delete('/chats/:jid/messages/:messageId', requireAuth, resolveAccount, asyncRoute(async (req, res) => {
  const scope = req.query.scope === 'everyone' ? 'everyone' : 'me';
  const result = await req.session.deleteMessage(req.params.jid, req.params.messageId, scope, req.user);
  res.json(result);
}));

/* ----------------------------- Media ------------------------------ */

workspaceRouter.get('/media/:jid/:messageId', requireMediaAuth, resolveAccount, asyncRoute(async (req, res) => {
  const media = await req.session.resolveMedia(req.params.jid, req.params.messageId);
  if (!media?.absPath || !fs.existsSync(media.absPath)) throw new AppError(404, 'Media not found.');
  const mime = String(media.mime || 'application/octet-stream').split(';')[0].trim().toLowerCase();
  // Only render inherently passive media inline; everything else downloads as an opaque file.
  const inlineSafe = /^(image\/(jpeg|png|webp|gif|avif)|audio\/[a-z0-9.+-]+|video\/[a-z0-9.+-]+|application\/pdf)$/.test(mime);
  const download = req.query.download === '1' || !inlineSafe;
  const safeName = String(media.filename || 'file').replace(/["\r\n\\]/g, '_').slice(0, 180);
  res.setHeader('Content-Type', download && !inlineSafe ? 'application/octet-stream' : mime);
  res.setHeader('Content-Disposition', `${download ? 'attachment' : 'inline'}; filename="${safeName}"`);
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.sendFile(media.absPath);
}));

/* --------------------------- Directory ---------------------------- */

workspaceRouter.get('/contacts', requireAuth, resolveAccount, asyncRoute(async (req, res) => {
  const search = typeof req.query.search === 'string' ? req.query.search : '';
  res.json({ contacts: await listContacts(req.accountId, search) });
}));

workspaceRouter.get('/calls', requireAuth, resolveAccount, asyncRoute(async (req, res) => {
  res.json({ calls: await listCalls(req.accountId) });
}));

workspaceRouter.get('/status-updates', requireAuth, resolveAccount, asyncRoute(async (req, res) => {
  res.json({ updates: await listStatusUpdates(req.accountId) });
}));

workspaceRouter.get('/channels', requireAuth, resolveAccount, asyncRoute(async (req, res) => {
  res.json({ channels: await listChannelChats(req.accountId) });
}));

workspaceRouter.get('/groups', requireAuth, resolveAccount, asyncRoute(async (req, res) => {
  res.json({ groups: await listGroupChats(req.accountId) });
}));
