import {
  extractMessageContent,
  getContentType,
  normalizeMessageContent,
  WAMessageStubType,
  WAMessageStatus,
} from '@whiskeysockets/baileys';

export const MEDIA_TYPES = new Set(['image', 'video', 'audio', 'ptt', 'document', 'sticker']);

const TYPE_LABELS = {
  image: 'Photo',
  video: 'Video',
  audio: 'Audio',
  ptt: 'Voice message',
  document: 'Document',
  sticker: 'Sticker',
  location: 'Location',
  contact: 'Contact',
  poll: 'Poll',
  system: 'System message',
  revoked: 'This message was deleted',
  unknown: 'Unsupported message',
};

const STUB_LABELS = {
  [WAMessageStubType.GROUP_CREATE]: 'Group created',
  [WAMessageStubType.GROUP_CHANGE_SUBJECT]: 'Group subject changed',
  [WAMessageStubType.GROUP_CHANGE_ICON]: 'Group icon changed',
  [WAMessageStubType.GROUP_CHANGE_INVITE_LINK]: 'Group invite link changed',
  [WAMessageStubType.GROUP_CHANGE_DESCRIPTION]: 'Group description changed',
  [WAMessageStubType.GROUP_CHANGE_RESTRICT]: 'Group settings changed',
  [WAMessageStubType.GROUP_CHANGE_ANNOUNCE]: 'Group settings changed',
  [WAMessageStubType.GROUP_PARTICIPANT_ADD]: 'Someone was added to the group',
  [WAMessageStubType.GROUP_PARTICIPANT_REMOVE]: 'Someone was removed from the group',
  [WAMessageStubType.GROUP_PARTICIPANT_PROMOTE]: 'Someone was promoted to admin',
  [WAMessageStubType.GROUP_PARTICIPANT_DEMOTE]: 'Someone was demoted from admin',
  [WAMessageStubType.GROUP_PARTICIPANT_INVITE]: 'Someone was invited to the group',
  [WAMessageStubType.GROUP_PARTICIPANT_LEAVE]: 'Someone left the group',
  [WAMessageStubType.GROUP_PARTICIPANT_CHANGE_NUMBER]: 'A participant changed their phone number',
  [WAMessageStubType.E2E_ENCRYPTED]: 'Messages and calls are end-to-end encrypted.',
  [WAMessageStubType.E2E_ENCRYPTED_NOW]: 'Messages and calls are end-to-end encrypted.',
  [WAMessageStubType.E2E_IDENTITY_CHANGED]: 'Security code changed',
  [WAMessageStubType.E2E_DEVICE_CHANGED]: 'Security code changed',
  [WAMessageStubType.CALL_MISSED_VOICE]: 'Missed voice call',
  [WAMessageStubType.CALL_MISSED_VIDEO]: 'Missed video call',
  [WAMessageStubType.CALL_MISSED_GROUP_VOICE]: 'Missed group voice call',
  [WAMessageStubType.CALL_MISSED_GROUP_VIDEO]: 'Missed group video call',
  [WAMessageStubType.INDIVIDUAL_CHANGE_NUMBER]: 'This contact changed their phone number',
};

/** Converts Baileys' Long / number / numeric-string timestamps into milliseconds. */
export function timestampToMs(value, fallback = Date.now()) {
  if (value == null) return fallback;
  let num;
  if (typeof value === 'number') num = value;
  else if (typeof value === 'bigint') num = Number(value);
  else if (typeof value === 'string' && value.trim() !== '') num = Number(value);
  else if (typeof value === 'object') {
    if (typeof value.toNumber === 'function') num = value.toNumber();
    else if (typeof value.low === 'number') num = (value.high || 0) * 4294967296 + (value.low >>> 0);
    else if (typeof value.toString === 'function') num = Number(value.toString());
  }
  if (!Number.isFinite(num) || num <= 0) return fallback;
  // WhatsApp timestamps are seconds; anything smaller than 10^11 is seconds.
  return num < 100_000_000_000 ? Math.round(num * 1000) : Math.round(num);
}

const STATUS_NAME_MAP = {
  ERROR: 'error',
  FAILED: 'error',
  PENDING: 'pending',
  SERVER_ACK: 'sent',
  SENT: 'sent',
  DELIVERY_ACK: 'delivered',
  DELIVERED: 'delivered',
  READ: 'read',
  PLAYED: 'played',
};

export function statusToLabel(value) {
  if (value == null || value === '') return null;
  if (typeof value === 'string') {
    const named = STATUS_NAME_MAP[value.trim().toUpperCase()];
    if (named) return named;
  }
  const num = Number(value);
  if (!Number.isFinite(num)) return null;
  switch (num) {
    case WAMessageStatus.ERROR:
      return 'error';
    case WAMessageStatus.PENDING:
      return 'pending';
    case WAMessageStatus.SERVER_ACK:
      return 'sent';
    case WAMessageStatus.DELIVERY_ACK:
      return 'delivered';
    case WAMessageStatus.READ:
      return 'read';
    case WAMessageStatus.PLAYED:
      return 'played';
    default:
      return null;
  }
}

export function jidToPhone(jid) {
  if (!jid) return '';
  return String(jid).split('@')[0].split(':')[0];
}

export function chatTypeForJid(jid) {
  if (!jid) return 'dm';
  if (jid === 'status@broadcast') return 'status';
  if (jid.endsWith('@g.us')) return 'group';
  if (jid.endsWith('@newsletter')) return 'channel';
  if (jid.endsWith('@broadcast')) return 'broadcast';
  return 'dm';
}

export function contactPhoneFromVcard(vcard = '') {
  const waid = /waid=(\d+)/i.exec(vcard);
  if (waid) return waid[1];
  const tel = /TEL[^:]*:([+\d\s()-]{5,})/i.exec(vcard);
  return tel ? tel[1].replace(/[^\d+]/g, '') : '';
}

function cleanName(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function parseContactsMessage(content) {
  if (content.contactMessage) {
    return [{
      name: cleanName(content.contactMessage.displayName) || 'Contact',
      phone: contactPhoneFromVcard(content.contactMessage.vcard || ''),
    }];
  }
  if (Array.isArray(content.contactsArrayMessage?.contacts)) {
    return content.contactsArrayMessage.contacts.map((c) => ({
      name: cleanName(c.displayName) || 'Contact',
      phone: contactPhoneFromVcard(c.vcard || ''),
    }));
  }
  return [];
}

function contextOf(content, type) {
  return content?.[type]?.contextInfo || content?.messageContextInfo || null;
}

function quotePreview(quotedContent) {
  if (!quotedContent) return { type: 'text', body: '' };
  try {
    const normalized = normalizeMessageContent(extractMessageContent(quotedContent) || quotedContent);
    const type = getContentType(normalized);
    if (!type) return { type: 'text', body: '' };
    if (type === 'conversation') return { type: 'text', body: String(normalized.conversation || '') };
    if (type === 'extendedTextMessage') return { type: 'text', body: String(normalized.extendedTextMessage?.text || '') };
    if (type === 'imageMessage') return { type: 'image', body: cleanName(normalized.imageMessage?.caption) || 'Photo' };
    if (type === 'videoMessage' || type === 'ptvMessage') return { type: 'video', body: cleanName(normalized.videoMessage?.caption || normalized.ptvMessage?.caption) || 'Video' };
    if (type === 'audioMessage') return { type: normalized.audioMessage?.ptt ? 'ptt' : 'audio', body: normalized.audioMessage?.ptt ? 'Voice message' : 'Audio' };
    if (type === 'documentMessage') return { type: 'document', body: cleanName(normalized.documentMessage?.title || normalized.documentMessage?.fileName) || 'Document' };
    if (type === 'stickerMessage') return { type: 'sticker', body: 'Sticker' };
    if (type === 'locationMessage') return { type: 'location', body: cleanName(normalized.locationMessage?.name) || 'Location' };
    if (type === 'contactMessage' || type === 'contactsArrayMessage') return { type: 'contact', body: 'Contact' };
    return { type: 'text', body: previewOf({ type: 'unknown', body: '', meta: {} }) };
  } catch {
    return { type: 'text', body: '' };
  }
}

function sameUser(a, b) {
  if (!a || !b) return false;
  return jidToPhone(a) === jidToPhone(b) && jidToPhone(a) !== '';
}

function extractQuoted(content, type, chatJid, meJid = '') {
  if (type === 'conversation') return null;
  const ctx = contextOf(content, type);
  if (!ctx?.quotedMessage) return null;
  const preview = quotePreview(ctx.quotedMessage);
  let sender = ctx.participant || (ctx.remoteJid && ctx.remoteJid !== chatJid ? ctx.remoteJid : null) || chatJid;
  if (meJid && (sameUser(sender, meJid) || sameUser(ctx.remoteJid, meJid))) sender = 'me';
  return {
    id: ctx.stanzaId || null,
    sender,
    body: preview.body,
    type: preview.type,
  };
}

/**
 * Normalises any Baileys WAMessage into the flat shape persisted in Postgres.
 * Returns null for protocol-only messages (handled separately) or unusable rows.
 */
export function normalizeMessage(wsMessage, { meJid = '' } = {}) {
  const key = wsMessage?.key || {};
  const chatJid = key.remoteJid;
  const id = key.id;
  if (!chatJid || !id) return null;
  if (key.remoteJid === 'status@broadcast' && !wsMessage.message) {
    // Stub status rows without content are noise.
    return null;
  }

  let content = wsMessage.message || null;
  if (content) {
    content = normalizeMessageContent(content);
    content = extractMessageContent(content) || content;
  }

  const rawType = content ? getContentType(content) : undefined;
  const fromMe = Boolean(key.fromMe);
  const senderJid = fromMe ? (meJid || 'me') : (key.participant || key.remoteJidAlt || chatJid);
  const senderName = cleanName(wsMessage.pushName) || '';
  const timestamp = timestampToMs(wsMessage.messageTimestamp, Date.now());

  const base = {
    id,
    chatJid,
    chatType: chatTypeForJid(chatJid),
    senderJid,
    senderName,
    fromMe,
    timestamp,
    type: 'unknown',
    body: '',
    meta: {},
    mediaMime: null,
    mediaFilename: null,
    mediaSize: null,
    duration: null,
    latitude: null,
    longitude: null,
    quoted: null,
    status: statusToLabel(wsMessage.status) || (fromMe ? 'sent' : 'read'),
    deleted: false,
    raw: null,
  };

  if (!content || !rawType) {
    // Deleted / system rows produced by history sync.
    if (wsMessage.messageStubType) {
      const body = STUB_LABELS[wsMessage.messageStubType] || 'System message';
      return { ...base, type: 'system', body };
    }
    if (wsMessage.messageStubParameters?.length) {
      return { ...base, type: 'system', body: 'System message' };
    }
    return null;
  }

  if (rawType === 'protocolMessage' || rawType === 'reactionMessage' || rawType === 'pollUpdateMessage' || rawType === 'keepInChatMessage') {
    return null;
  }

  base.quoted = extractQuoted(content, rawType, chatJid, meJid);

  switch (rawType) {
    case 'conversation': {
      base.type = 'text';
      base.body = String(content.conversation || '');
      break;
    }
    case 'extendedTextMessage': {
      const m = content.extendedTextMessage || {};
      base.type = 'text';
      base.body = String(m.text || '');
      base.meta = {
        ...(m.matchedText ? { matchedText: m.matchedText } : {}),
        ...(m.title ? { title: m.title, description: m.description || '', url: m.canonicalUrl || m.matchedText || '' } : {}),
      };
      break;
    }
    case 'imageMessage': {
      const m = content.imageMessage || {};
      base.type = 'image';
      base.body = cleanName(m.caption);
      base.mediaMime = m.mimetype || 'image/jpeg';
      base.mediaSize = Number(m.fileLength) || null;
      break;
    }
    case 'videoMessage':
    case 'ptvMessage': {
      const m = content.videoMessage || content.ptvMessage || {};
      base.type = 'video';
      base.body = cleanName(m.caption);
      base.mediaMime = m.mimetype || 'video/mp4';
      base.mediaSize = Number(m.fileLength) || null;
      base.duration = Number(m.seconds) || null;
      if (rawType === 'ptvMessage') base.meta = { round: true };
      break;
    }
    case 'audioMessage': {
      const m = content.audioMessage || {};
      base.type = m.ptt ? 'ptt' : 'audio';
      base.mediaMime = m.mimetype || 'audio/ogg';
      base.mediaSize = Number(m.fileLength) || null;
      base.duration = Number(m.seconds) || null;
      break;
    }
    case 'documentMessage': {
      const m = content.documentMessage || {};
      base.type = 'document';
      base.body = cleanName(m.caption || m.title);
      base.mediaMime = m.mimetype || 'application/octet-stream';
      base.mediaFilename = cleanName(m.fileName || m.title) || 'Document';
      base.mediaSize = Number(m.fileLength) || null;
      break;
    }
    case 'stickerMessage': {
      const m = content.stickerMessage || {};
      base.type = 'sticker';
      base.mediaMime = m.mimetype || 'image/webp';
      base.mediaSize = Number(m.fileLength) || null;
      break;
    }
    case 'locationMessage':
    case 'liveLocationMessage': {
      const m = content.locationMessage || content.liveLocationMessage || {};
      base.type = 'location';
      base.body = cleanName(m.name || m.address);
      base.latitude = Number(m.degreesLatitude);
      base.longitude = Number(m.degreesLongitude);
      base.meta = {
        ...(m.address ? { address: m.address } : {}),
        ...(rawType === 'liveLocationMessage' ? { live: true } : {}),
      };
      break;
    }
    case 'contactMessage':
    case 'contactsArrayMessage': {
      const contacts = parseContactsMessage(content);
      base.type = 'contact';
      base.body = contacts.map((c) => c.name).join(', ') || 'Contact';
      base.meta = { contacts };
      break;
    }
    case 'pollCreationMessage':
    case 'pollCreationMessageV2':
    case 'pollCreationMessageV3': {
      const m = content[rawType] || {};
      const options = (m.options || []).map((o) => String(o.optionName || ''));
      base.type = 'poll';
      base.body = cleanName(m.name) || 'Poll';
      base.meta = { options, selectableCount: Number(m.selectableOptionsCount) || 1 };
      break;
    }
    case 'buttonsResponseMessage': {
      base.type = 'text';
      base.body = String(content.buttonsResponseMessage?.selectedDisplayText || content.buttonsResponseMessage?.selectedButtonId || '');
      break;
    }
    case 'listResponseMessage': {
      base.type = 'text';
      base.body = String(content.listResponseMessage?.title || content.listResponseMessage?.singleSelectReply?.selectedRowId || '');
      break;
    }
    case 'templateButtonReplyMessage': {
      base.type = 'text';
      base.body = String(content.templateButtonReplyMessage?.selectedDisplayText || content.templateButtonReplyMessage?.selectedId || '');
      break;
    }
    case 'buttonsMessage': {
      const m = content.buttonsMessage || {};
      base.type = 'text';
      base.body = [cleanName(m.contentText || m.text), ...(m.buttons || []).map((b) => b.buttonText?.displayText).filter(Boolean)].join('\n');
      break;
    }
    case 'listMessage': {
      const m = content.listMessage || {};
      base.type = 'text';
      base.body = [cleanName(m.title), cleanName(m.description), cleanName(m.footerText)].filter(Boolean).join('\n') || 'List message';
      break;
    }
    case 'templateMessage': {
      const m = content.templateMessage || {};
      base.type = 'text';
      base.body = cleanName(m.hydratedTemplate?.hydratedContentText || m.hydratedFourRowTemplate?.hydratedContentText) || 'Template message';
      break;
    }
    case 'eventMessage': {
      const m = content.eventMessage || {};
      base.type = 'system';
      base.body = `Event: ${cleanName(m.name) || 'Untitled'}`;
      break;
    }
    case 'groupInviteMessage': {
      const m = content.groupInviteMessage || {};
      base.type = 'text';
      base.body = `Group invite: ${cleanName(m.groupName) || 'WhatsApp group'}`;
      break;
    }
    case 'locationMessageV2': {
      base.type = 'system';
      base.body = 'Location shared';
      break;
    }
    default: {
      if (rawType === 'senderKeyDistributionMessage' || rawType === 'messageContextInfo') return null;
      base.type = 'unknown';
      base.body = '';
      break;
    }
  }

  base.raw = safeStringify(wsMessage);
  return base;
}

/** Text shown in chat-list previews and notifications. */
export function previewOf(message) {
  if (!message) return '';
  if (message.deleted || message.type === 'revoked') return TYPE_LABELS.revoked;
  const body = cleanName(message.body);
  switch (message.type) {
    case 'text':
      return body || 'Message';
    case 'image':
      return body ? `Photo: ${body}` : 'Photo';
    case 'video':
      return body ? `Video: ${body}` : 'Video';
    case 'audio':
      return body ? `Audio: ${body}` : 'Audio';
    case 'ptt':
      return 'Voice message';
    case 'document':
      return body || message.mediaFilename || 'Document';
    case 'sticker':
      return 'Sticker';
    case 'location':
      return body ? `Location: ${body}` : 'Location';
    case 'contact':
      return body || 'Contact';
    case 'poll':
      return `Poll: ${body}`;
    case 'system':
      return body || TYPE_LABELS.system;
    default:
      return body || TYPE_LABELS.unknown;
  }
}

/**
 * WhatsApp stores JSON with Buffer objects ({ type: 'Buffer', data: [...] }) and
 * protobuf Longs. Rehydrate them before handing a stored message back to Baileys
 * (e.g. downloadMediaMessage, quoted replies, revokes).
 */
export function rehydrateRaw(raw) {
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  return revive(raw);
}

function revive(value) {
  if (Array.isArray(value)) return value.map(revive);
  if (value && typeof value === 'object') {
    if (value.type === 'Buffer' && Array.isArray(value.data)) return Buffer.from(value.data);
    if (Object.keys(value).length === 0) return {};
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = revive(v);
    return out;
  }
  return value;
}

export function safeStringify(value) {
  try {
    return JSON.stringify(value, (_key, v) => {
      if (typeof v === 'bigint') return v.toString();
      return v;
    });
  } catch {
    return null;
  }
}
