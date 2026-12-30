import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Bell,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FileText,
  Inbox,
  Loader2,
  Mail,
  MailOpen,
  MessageCircle,
  Paperclip,
  Pencil,
  RefreshCw,
  Reply,
  Search,
  Send,
  ShoppingBag,
  Star,
  Tag,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { apiDelete, apiGet, apiGetBlob, apiPost, apiPut } from '../api/auth';
import { useRealtime } from '../../../hooks/useRealtime';
import { isFailedMailRow } from '../utils/mailboxFolders';
import { MAILBOX_CATEGORIES, EMPTY_MAILBOX_CATEGORY_COUNTS, mailboxCategoryLabel } from '../utils/mailboxCategories';
import MailboxLabelsModal from './MailboxLabelsModal';
import MailboxSubscriptionsModal from './MailboxSubscriptionsModal';

// Inbound mailbox for the Bulk Email page, laid out like Gmail: search bar,
// folder rail, full-width message rows with attachment chips, pagination, a
// reading view that replaces the list, and an inline reply composer.
//
// Sent mail is mirrored from the campaign itself, so campaigns show up with
// their attachments without an IMAP round trip. Message HTML is untrusted, so
// it renders inside a sandboxed iframe.

const POLL_GRACE_MS = 30000;
const PAGE_SIZE = 50;
const FOLDERS = [
  { id: 'INBOX', label: 'Inbox', Icon: Inbox },
  { id: 'Starred', label: 'Starred', Icon: Star },
  { id: 'Important', label: 'Important', Icon: Bell },
  { id: 'Scheduled', label: 'Scheduled', Icon: Send },
  { id: 'Sent', label: 'Sent', Icon: Send },
  { id: 'Failed', label: 'Failed', Icon: AlertCircle },
  { id: 'All', label: 'All Mail', Icon: Mail },
  { id: 'Spam', label: 'Spam', Icon: AlertCircle },
  { id: 'Bin', label: 'Bin', Icon: Trash2 },
];
const CATEGORY_ICONS = {
  primary: Inbox,
  promotions: Tag,
  social: Users,
  updates: Bell,
  forums: MessageCircle,
  purchases: ShoppingBag,
};
const SELECT_OPTIONS = [
  { id: 'all', label: 'All' },
  { id: 'none', label: 'None' },
  { id: 'read', label: 'Read' },
  { id: 'unread', label: 'Unread' },
  { id: 'starred', label: 'Starred' },
  { id: 'unstarred', label: 'Unstarred' },
];

function formatWhen(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const sameDay = date.toDateString() === new Date().toDateString();
  if (sameDay) {
    return date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  }
  const diff = Date.now() - date.getTime();
  if (diff < 7 * 24 * 60 * 60 * 1000) {
    return date.toLocaleDateString(undefined, { weekday: 'short' });
  }
  return date.toLocaleDateString(undefined, { day: '2-digit', month: 'short' });
}

function formatFullDate(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString(undefined, {
    day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });
}

function formatBytes(value) {
  const size = Number(value) || 0;
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${Math.round(size / 1024)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

function shortFile(name) {
  const text = String(name || 'file');
  return text.length > 28 ? `${text.slice(0, 16)}…${text.slice(-9)}` : text;
}

function initialsFor(value) {
  const text = String(value || '').trim();
  if (!text) return '?';
  const parts = text.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return text.slice(0, 2).toUpperCase();
}

function senderLabel(message) {
  return message?.from_name || message?.from_email || 'Unknown sender';
}

function attachmentsOf(message) {
  return Array.isArray(message?.attachments) ? message.attachments : [];
}

function replySubjectFor(subject) {
  const text = String(subject || '').trim();
  if (!text) return 'Re: (no subject)';
  return /^re\s*:/i.test(text) ? text : `Re: ${text}`;
}

/**
 * Strip what a sandboxed iframe does not already neutralise, and block remote
 * images until the reader asks for them (tracking pixels).
 */
export function buildEmailDocument(html, { allowImages = false } = {}) {
  let body = String(html || '');
  body = body
    .replace(/<\s*(script|iframe|object|embed|link|meta|base|form)\b[^>]*>/gi, '')
    .replace(/<\s*\/\s*(script|iframe|object|embed|link|meta|base|form)\s*>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript:/gi, '');

  if (!allowImages) {
    body = body.replace(/<img\b([^>]*)>/gi, (_match, attrs) => {
      const cleaned = String(attrs).replace(/\ssrc(set)?\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '');
      return `<img${cleaned} alt="Image blocked" style="border:1px dashed #cbd5e1;padding:6px;color:#64748b;font-size:11px;">`;
    });
  }

  return `<!DOCTYPE html><html><head><meta charset="utf-8"><base target="_blank"><style>
    html,body{margin:0;padding:0;background:#fff;}
    body{font-family:'Segoe UI',Arial,Helvetica,sans-serif;font-size:14px;line-height:1.55;color:#1f2937;padding:16px;word-break:break-word;}
    img{max-width:100%;height:auto;}
    a{color:#0284c7;}
    table{max-width:100%;border-collapse:collapse;}
    blockquote{margin:8px 0;padding-left:10px;border-left:2px solid #e2e8f0;color:#64748b;}
  </style></head><body>${body}</body></html>`;
}

export default function BulkMailbox({ senders = [], defaultEmail = '', onUnreadChange }) {
  const [mailbox, setMailbox] = useState(defaultEmail || '');
  const [folder, setFolder] = useState('INBOX');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [messages, setMessages] = useState([]);
  const [total, setTotal] = useState(0);
  const [inboxTotal, setInboxTotal] = useState(0);
  const [sentTotal, setSentTotal] = useState(0);
  const [failedTotal, setFailedTotal] = useState(0);
  const [unread, setUnread] = useState(0);
  const [starredTotal, setStarredTotal] = useState(0);
  const [importantTotal, setImportantTotal] = useState(0);
  const [scheduledTotal, setScheduledTotal] = useState(0);
  const [allTotal, setAllTotal] = useState(0);
  const [spamTotal, setSpamTotal] = useState(0);
  const [binTotal, setBinTotal] = useState(0);
  const [category, setCategory] = useState('all');
  const [categoryCounts, setCategoryCounts] = useState(EMPTY_MAILBOX_CATEGORY_COUNTS);
  const [labelId, setLabelId] = useState(null);
  const [labelName, setLabelName] = useState('');
  const [labels, setLabels] = useState([]);
  const [labelsModalOpen, setLabelsModalOpen] = useState(false);
  const [labelsBusy, setLabelsBusy] = useState(false);
  const [subsOpen, setSubsOpen] = useState(false);
  const [subsData, setSubsData] = useState({ senders: [], muted: [] });
  const [subsLoading, setSubsLoading] = useState(false);
  const [subsBusy, setSubsBusy] = useState('');
  const [composeScheduledAt, setComposeScheduledAt] = useState('');
  const [lastSynced, setLastSynced] = useState(null);
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  const [message, setMessage] = useState(null);
  const [loadingMessage, setLoadingMessage] = useState(false);
  const [allowImages, setAllowImages] = useState(false);
  const [downloading, setDownloading] = useState(null);
  const [toasts, setToasts] = useState([]);
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [selectMenuOpen, setSelectMenuOpen] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [composeOpen, setComposeOpen] = useState(false);
  const [composeTo, setComposeTo] = useState('');
  const [composeCc, setComposeCc] = useState('');
  const [composeBcc, setComposeBcc] = useState('');
  const [composeSubject, setComposeSubject] = useState('');
  const [composeText, setComposeText] = useState('');
  const [composeShowCc, setComposeShowCc] = useState(false);
  const [composeShowBcc, setComposeShowBcc] = useState(false);
  const [composeFiles, setComposeFiles] = useState([]);
  const [composeSending, setComposeSending] = useState(false);
  const [composeError, setComposeError] = useState(null);
  const [composeNotice, setComposeNotice] = useState(null);
  const [replyOpen, setReplyOpen] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [replyTo, setReplyTo] = useState('');
  const [replyCc, setReplyCc] = useState('');
  const [replyBcc, setReplyBcc] = useState('');
  const [replySubject, setReplySubject] = useState('');
  const [showCc, setShowCc] = useState(false);
  const [showBcc, setShowBcc] = useState(false);
  const [replyFiles, setReplyFiles] = useState([]);
  const [sendingReply, setSendingReply] = useState(false);
  const [replyError, setReplyError] = useState(null);
  const [replyNotice, setReplyNotice] = useState(null);
  const lastAutoSyncRef = useRef(0);

  const isSent = folder === 'Sent';
  const isFailed = folder === 'Failed';
  const isInbox = folder === 'INBOX';
  const mailboxOptions = useMemo(
    () => senders.map((sender) => sender.email).filter(Boolean),
    [senders],
  );

  useEffect(() => {
    if (mailbox || !mailboxOptions.length) return;
    const preferred = mailboxOptions.find((email) => email === defaultEmail) || mailboxOptions[0];
    setMailbox(preferred);
  }, [mailboxOptions, defaultEmail, mailbox]);

  const loadLabels = useCallback(async () => {
    if (!mailbox) { setLabels([]); return; }
    try {
      const data = await apiGet(`/accounts/bulk-email/mailbox/labels?email=${encodeURIComponent(mailbox)}`);
      setLabels(Array.isArray(data?.labels) ? data.labels : []);
    } catch {
      setLabels([]);
    }
  }, [mailbox]);

  useEffect(() => { loadLabels(); }, [loadLabels]);

  const loadMessages = useCallback(async ({ silent = false } = {}) => {
    if (!mailbox) return;
    if (!silent) setLoading(true);
    try {
      const params = new URLSearchParams({
        email: mailbox,
        folder,
        page: String(page),
        limit: String(PAGE_SIZE),
      });
      if (search.trim()) params.set('search', search.trim());
      if (folder === 'INBOX' && category) params.set('category', category);
      if (folder === 'Label' && labelId) params.set('labelId', String(labelId));
      const data = await apiGet(`/accounts/bulk-email/mailbox/messages?${params.toString()}`);
      setMessages(Array.isArray(data?.messages) ? data.messages : []);
      setTotal(Number(data?.total) || 0);
      setInboxTotal(Number(data?.inbox_total) || 0);
      setSentTotal(Number(data?.sent_total) || 0);
      setFailedTotal(Number(data?.failed_total) || 0);
      setUnread(Number(data?.unread) || 0);
      setStarredTotal(Number(data?.starred_total) || 0);
      setImportantTotal(Number(data?.important_total) || 0);
      setScheduledTotal(Number(data?.scheduled_total) || 0);
      setAllTotal(Number(data?.all_total) || 0);
      setSpamTotal(Number(data?.spam_total) || 0);
      setBinTotal(Number(data?.bin_total) || 0);
      setLabelName(data?.label_name || '');
      setCategoryCounts(data?.category_counts ? { ...EMPTY_MAILBOX_CATEGORY_COUNTS, ...data.category_counts } : EMPTY_MAILBOX_CATEGORY_COUNTS);
      setLastSynced(data?.last_synced_at || null);
      setError(data?.last_error || null);
    } catch (e) {
      setError(e?.message || 'Could not load the mailbox.');
      setMessages([]);
    } finally {
      if (!silent) setLoading(false);
    }
  }, [mailbox, folder, search, page, category, labelId]);

  useEffect(() => {
    if (!mailbox) return undefined;
    const timer = setTimeout(() => { loadMessages(); }, search.trim() ? 350 : 0);
    return () => clearTimeout(timer);
  }, [loadMessages, search]);

  useEffect(() => {
    if (!mailbox) return undefined;
    const timer = setInterval(() => { loadMessages({ silent: true }); }, POLL_GRACE_MS);
    return () => clearInterval(timer);
  }, [loadMessages]);

  // Sync once when a mailbox is opened/selected, so nobody has to press Sync.
  // The 60s guard keeps tab switches from hammering IMAP.
  useEffect(() => {
    if (!mailbox) return undefined;
    if (Date.now() - lastAutoSyncRef.current < 60000) return undefined;
    lastAutoSyncRef.current = Date.now();
    let cancelled = false;
    (async () => {
      try {
        const result = await apiPost('/accounts/bulk-email/mailbox/sync', { email: mailbox }, 120000);
        if (!cancelled && result?.error) setError(result.error);
        if (!cancelled) await loadMessages({ silent: true });
      } catch {
        // Keep whatever list is already on screen; the manual button still works.
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mailbox]);

  // Keep the Mailbox tab badge in step with the mailbox we are actually
  // showing: reading a message here immediately lowers the top count too.
  useEffect(() => {
    if (typeof onUnreadChange === 'function') onUnreadChange(unread);
  }, [unread, onUnreadChange]);

  const pushToast = useCallback((row) => {
    const id = row?.id || Date.now();
    setToasts((prev) => {
      if (prev.some((toast) => toast.id === id)) return prev;
      return [...prev.slice(-2), { id, row }];
    });
    setTimeout(() => {
      setToasts((prev) => prev.filter((toast) => toast.id !== id));
    }, 9000);
    loadMessages({ silent: true }).catch(() => {});
  }, [loadMessages]);

  // Backend broadcasts a db:change INSERT whenever the IMAP poll stores new
  // mail, so the list and the notification arrive without a manual refresh.
  useRealtime('email_messages', {
    event: 'INSERT',
    enabled: Boolean(mailbox),
    onInsert: (row) => {
      if (!row || row.folder !== 'INBOX') return;
      if (String(row.account_email || '').toLowerCase() !== String(mailbox || '').toLowerCase()) return;
      if (isFailedMailRow(row)) {
        if (isFailed) pushToast(row);
        else loadMessages({ silent: true }).catch(() => {});
        return;
      }
      if (isInbox) pushToast(row);
      else loadMessages({ silent: true }).catch(() => {});
    },
  });

  const clearReply = () => {
    setReplyOpen(false);
    setReplyText('');
    setReplyTo('');
    setReplyCc('');
    setReplyBcc('');
    setReplySubject('');
    setShowCc(false);
    setShowBcc(false);
    setReplyFiles([]);
    setReplyError(null);
  };

  const resetView = () => {
    setSelectedId(null);
    setMessage(null);
    setAllowImages(false);
    setReplyNotice(null);
    clearReply();
  };

  const clearSelection = () => setSelectedIds(new Set());

  const toggleSelect = (id) => setSelectedIds((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });

  const toggleSelectAll = () => setSelectedIds((prev) => (
    messages.length > 0 && prev.size === messages.length
      ? new Set()
      : new Set(messages.map((item) => item.id))
  ));

  const applySelectOption = (kind) => {
    setSelectMenuOpen(false);
    if (kind === 'all') {
      setSelectedIds(new Set(messages.map((item) => item.id)));
      return;
    }
    if (kind === 'none') {
      setSelectedIds(new Set());
      return;
    }
    const predicate = {
      read: (row) => isSent || row.is_read,
      unread: (row) => !isSent && !row.is_read,
      starred: (row) => row.is_starred,
      unstarred: (row) => !row.is_starred,
    }[kind];
    if (!predicate) return;
    setSelectedIds(new Set(messages.filter(predicate).map((item) => item.id)));
  };

  const runBulk = async (action, ids) => {
    const list = Array.isArray(ids) && ids.length ? ids : Array.from(selectedIds);
    if (!list.length || bulkBusy) return;
    if (action === 'delete' && !window.confirm(
      `Delete ${list.length} message${list.length === 1 ? '' : 's'}? This also moves them to Trash on the mail server.`,
    )) return;

    setBulkBusy(true);
    setError(null);
    try {
      await apiPost('/accounts/bulk-email/mailbox/messages/bulk', { ids: list, action });
      clearSelection();
      if (['delete', 'spam', 'notspam', 'restore', 'delete_forever'].includes(action) && selectedId && list.includes(selectedId)) resetView();
      await Promise.all([loadMessages({ silent: true }), loadLabels()]);
    } catch (e) {
      setError(e?.message || 'Could not update the selected messages.');
    } finally {
      setBulkBusy(false);
    }
  };

  const toggleRead = async (row) => {
    const read = !row.is_read;
    setMessages((prev) => prev.map((item) => (item.id === row.id ? { ...item, is_read: read } : item)));
    try {
      await apiPost(`/accounts/bulk-email/mailbox/messages/${row.id}/read`, { read });
      if (isInbox) setUnread((prev) => Math.max(0, prev + (read ? -1 : 1)));
    } catch (e) {
      setMessages((prev) => prev.map((item) => (item.id === row.id ? { ...item, is_read: row.is_read } : item)));
      setError(e?.message || 'Could not change the read state.');
    }
  };

  const toggleStar = async (row) => {
    const starred = !row.is_starred;
    setMessages((prev) => prev.map((item) => (item.id === row.id ? { ...item, is_starred: starred } : item)));
    setMessage((prev) => (prev && prev.id === row.id ? { ...prev, is_starred: starred } : prev));
    try {
      await apiPost('/accounts/bulk-email/mailbox/messages/bulk', {
        ids: [row.id],
        action: starred ? 'star' : 'unstar',
      });
    } catch (e) {
      setMessages((prev) => prev.map((item) => (item.id === row.id ? { ...item, is_starred: row.is_starred } : item)));
      setMessage((prev) => (prev && prev.id === row.id ? { ...prev, is_starred: row.is_starred } : prev));
      setError(e?.message || 'Could not update the star.');
    }
  };

  const openCompose = () => {
    setComposeError(null);
    setComposeNotice(null);
    setComposeOpen(true);
  };

  const resetCompose = () => {
    setComposeOpen(false);
    setComposeTo('');
    setComposeCc('');
    setComposeBcc('');
    setComposeSubject('');
    setComposeText('');
    setComposeShowCc(false);
    setComposeShowBcc(false);
    setComposeFiles([]);
    setComposeError(null);
    setComposeScheduledAt('');
  };

  const sendCompose = async (schedule = false) => {
    if (!mailbox) { setComposeError('Choose a mailbox first.'); return; }
    if (!composeTo.trim()) { setComposeError('Add at least one recipient.'); return; }
    if (!composeSubject.trim()) { setComposeError('Subject is required.'); return; }
    if (!composeText.trim()) { setComposeError('Write a message before sending.'); return; }
    let scheduledIso = '';
    if (schedule) {
      if (!composeScheduledAt) { setComposeError('Pick a date and time to schedule this email.'); return; }
      const when = new Date(composeScheduledAt);
      if (Number.isNaN(when.getTime()) || when.getTime() <= Date.now()) {
        setComposeError('Pick a future date and time.');
        return;
      }
      scheduledIso = when.toISOString();
    }
    if (composeSending) return;

    setComposeSending(true);
    setComposeError(null);
    try {
      const form = new FormData();
      form.append('email', mailbox);
      form.append('to', composeTo.trim());
      form.append('subject', composeSubject.trim());
      form.append('text', composeText);
      if (composeCc.trim()) form.append('cc', composeCc.trim());
      if (composeBcc.trim()) form.append('bcc', composeBcc.trim());
      composeFiles.forEach((file) => form.append('attachments', file));
      if (scheduledIso) form.append('scheduled_at', scheduledIso);
      await apiPost('/accounts/bulk-email/mailbox/compose', form, 180000);
      resetCompose();
      setComposeNotice(scheduledIso ? 'Message scheduled.' : 'Message sent.');
      if (scheduledIso) setScheduledTotal((prev) => prev + 1);
      else setSentTotal((prev) => prev + 1);
      setTimeout(() => setComposeNotice(null), 6000);
      if (isSent || scheduledIso) loadMessages({ silent: true });
    } catch (e) {
      setComposeError(e?.message || 'Could not send the message.');
    } finally {
      setComposeSending(false);
    }
  };

  const openFolder = (next) => {
    setFolder(next);
    setLabelId(null);
    setLabelName('');
    setCategory('all');
    setPage(1);
    setMessages([]);
    clearSelection();
    resetView();
  };

  const changeFolder = (next) => {
    if (next === folder && (next !== 'INBOX' || (category === 'all' && !labelId))) return;
    openFolder(next);
  };

  const changeMailbox = (next) => {
    setMailbox(next);
    openFolder('INBOX');
  };

  const createLabel = async (name) => {
    setLabelsBusy(true);
    try {
      await apiPost('/accounts/bulk-email/mailbox/labels', { email: mailbox, name });
      await loadLabels();
    } catch (e) {
      setError(e?.message || 'Could not create label.');
    } finally { setLabelsBusy(false); }
  };

  const renameLabel = async (id, name) => {
    setLabelsBusy(true);
    try {
      await apiPut(`/accounts/bulk-email/mailbox/labels/${id}`, { name });
      await loadLabels();
    } catch (e) {
      setError(e?.message || 'Could not rename label.');
    } finally { setLabelsBusy(false); }
  };

  const deleteLabel = async (label) => {
    if (!window.confirm(`Delete label "${label.name}"? Mail stays in the mailbox.`)) return;
    setLabelsBusy(true);
    try {
      await apiDelete(`/accounts/bulk-email/mailbox/labels/${label.id}`);
      if (folder === 'Label' && String(labelId) === String(label.id)) openFolder('INBOX');
      await loadLabels();
    } catch (e) {
      setError(e?.message || 'Could not delete label.');
    } finally { setLabelsBusy(false); }
  };

  const loadSubscriptions = useCallback(async () => {
    if (!mailbox) return;
    setSubsLoading(true);
    try {
      const data = await apiGet(`/accounts/bulk-email/mailbox/subscriptions?email=${encodeURIComponent(mailbox)}`);
      setSubsData({
        senders: Array.isArray(data?.senders) ? data.senders : [],
        muted: Array.isArray(data?.muted) ? data.muted : [],
      });
    } catch (e) {
      setError(e?.message || 'Could not load subscriptions.');
    } finally { setSubsLoading(false); }
  }, [mailbox]);

  const openSubscriptions = () => {
    setSubsOpen(true);
    loadSubscriptions();
  };

  const muteSender = async (senderEmail) => {
    if (!senderEmail) return;
    setSubsBusy(senderEmail);
    try {
      await apiPost('/accounts/bulk-email/mailbox/subscriptions/mute', { email: mailbox, sender_email: senderEmail });
      await Promise.all([loadSubscriptions(), loadMessages({ silent: true })]);
    } catch (e) {
      setError(e?.message || 'Could not unsubscribe this sender.');
    } finally { setSubsBusy(''); }
  };

  const assignMessageLabels = async (labelIds) => {
    if (!message?.id) return;
    try {
      const res = await apiPost(`/accounts/bulk-email/mailbox/messages/${message.id}/labels`, { label_ids: labelIds });
      setMessage((prev) => (prev ? { ...prev, labels: Array.isArray(res?.labels) ? res.labels : [] } : prev));
      await Promise.all([loadLabels(), loadMessages({ silent: true })]);
    } catch (e) {
      setError(e?.message || 'Could not update labels.');
    }
  };

  const openMessage = async (row) => {
    setSelectedId(row.id);
    setMessage(null);
    setLoadingMessage(true);
    setAllowImages(false);
    setError(null);
    setReplyNotice(null);
    clearReply();
    try {
      const data = await apiGet(`/accounts/bulk-email/mailbox/messages/${row.id}`);
      setMessage(data);
      setReplyTo(data.from_email || '');
      setReplySubject(replySubjectFor(data.subject));
      if (!isSent && !row.is_read) {
        setMessages((prev) => prev.map((item) => (item.id === row.id ? { ...item, is_read: true } : item)));
        if (isInbox) setUnread((prev) => Math.max(0, prev - 1));
        apiPost(`/accounts/bulk-email/mailbox/messages/${row.id}/read`, { read: true }).catch(() => {});
      }
    } catch (e) {
      setError(e?.message || 'Could not open this message.');
    } finally {
      setLoadingMessage(false);
    }
  };

  const runSync = async () => {
    if (!mailbox || syncing) return;
    setSyncing(true);
    setError(null);
    try {
      const result = await apiPost('/accounts/bulk-email/mailbox/sync', { email: mailbox }, 180000);
      if (result?.error) setError(result.error);
      await loadMessages({ silent: true });
    } catch (e) {
      setError(e?.message || 'Could not sync this mailbox.');
    } finally {
      setSyncing(false);
    }
  };

  const downloadAttachment = async (attachment) => {
    if (!message || downloading !== null) return;
    setDownloading(attachment.index);
    try {
      const blob = await apiGetBlob(
        `/accounts/bulk-email/mailbox/messages/${message.id}/attachments/${attachment.index}`,
      );
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = attachment.filename || 'attachment';
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    } catch (e) {
      setError(e?.message || 'Could not download this attachment.');
    } finally {
      setDownloading(null);
    }
  };

  const sendReply = async () => {
    if (!message || sendingReply) return;
    if (!replyText.trim()) { setReplyError('Write a reply first.'); return; }
    setSendingReply(true);
    setReplyError(null);
    try {
      const form = new FormData();
      form.append('text', replyText);
      form.append('to', replyTo.trim());
      form.append('subject', replySubject.trim());
      if (replyCc.trim()) form.append('cc', replyCc.trim());
      if (replyBcc.trim()) form.append('bcc', replyBcc.trim());
      replyFiles.forEach((file) => form.append('attachments', file));
      await apiPost(`/accounts/bulk-email/mailbox/messages/${message.id}/reply`, form, 180000);
      clearReply();
      setReplyNotice('Reply sent.');
      setSentTotal((prev) => prev + 1);
      setTimeout(() => setReplyNotice(null), 6000);
    } catch (e) {
      setReplyError(e?.message || 'Could not send the reply.');
    } finally {
      setSendingReply(false);
    }
  };

  if (!mailboxOptions.length) {
    return (
      <section className="be-card be-gmail-empty">
        <Inbox size={26} strokeWidth={1.6} aria-hidden="true" />
        <span>No sender email added yet. Add a sender to read its mailbox here.</span>
      </section>
    );
  }

  const attachments = attachmentsOf(message);
  const hasBodyHtml = Boolean(message?.body_html);
  const pageStart = total ? (page - 1) * PAGE_SIZE + 1 : 0;
  const pageEnd = Math.min(page * PAGE_SIZE, total);
  const hasPrev = page > 1;
  const hasNext = page * PAGE_SIZE < total;
  const initializing = !mailbox;

  return (
    <section className="be-gmail">
      <div className="be-gmail-topbar">
        <div className="be-gmail-tools">
          <div className="be-gmail-select">
            <input
              type="checkbox"
              className="be-gmail-check"
              checked={messages.length > 0 && selectedIds.size === messages.length}
              onChange={toggleSelectAll}
              aria-label="Select all messages"
              title="Select all"
            />
            <button
              type="button"
              className="be-gmail-select-caret"
              onClick={() => setSelectMenuOpen((value) => !value)}
              aria-label="Select options"
              title="Select"
            >
              <ChevronDown size={13} strokeWidth={2} />
            </button>
            {selectMenuOpen && (
              <>
                <button
                  type="button"
                  className="be-gmail-select-backdrop"
                  aria-label="Close select menu"
                  onClick={() => setSelectMenuOpen(false)}
                />
                <div className="be-gmail-select-menu" role="menu">
                  {SELECT_OPTIONS.map((option) => (
                    <button
                      key={option.id}
                      type="button"
                      role="menuitem"
                      className="be-gmail-select-item"
                      onClick={() => applySelectOption(option.id)}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
          <button
            type="button"
            className="be-gmail-icon"
            onClick={runSync}
            disabled={syncing}
            title="Refresh"
            aria-label="Refresh"
          >
            <RefreshCw size={15} className={syncing ? 'be-spin' : undefined} />
          </button>
          {selectedIds.size > 0 && (
            <>
              <span className="be-gmail-selcount">{selectedIds.size} selected</span>
              <button
                type="button"
                className="be-gmail-icon"
                onClick={() => runBulk('read')}
                disabled={bulkBusy}
                title="Mark as read"
                aria-label="Mark as read"
              >
                <MailOpen size={15} />
              </button>
              <button
                type="button"
                className="be-gmail-icon"
                onClick={() => runBulk('unread')}
                disabled={bulkBusy}
                title="Mark as unread"
                aria-label="Mark as unread"
              >
                <Mail size={15} />
              </button>
              <button
                type="button"
                className="be-gmail-icon is-danger"
                onClick={() => runBulk('delete')}
                disabled={bulkBusy}
                title="Move to Bin"
                aria-label="Move to Bin"
              >
                <Trash2 size={15} />
              </button>
              {folder === 'Spam' ? (
                <button type="button" className="be-link-btn" onClick={() => runBulk('notspam')} disabled={bulkBusy}>Not spam</button>
              ) : folder === 'Bin' ? (
                <>
                  <button type="button" className="be-link-btn" onClick={() => runBulk('restore')} disabled={bulkBusy}>Restore</button>
                  <button type="button" className="be-link-btn" onClick={() => runBulk('delete_forever')} disabled={bulkBusy}>Delete forever</button>
                </>
              ) : (
                <>
                  <button type="button" className="be-link-btn" onClick={() => runBulk('spam')} disabled={bulkBusy}>Spam</button>
                  <button type="button" className="be-link-btn" onClick={() => runBulk('important')} disabled={bulkBusy}>Important</button>
                </>
              )}
            </>
          )}
        </div>

        <label className="be-gmail-search">
          <Search size={16} strokeWidth={2} aria-hidden="true" />
          <input
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); clearSelection(); }}
            placeholder="Search mail"
            aria-label="Search mail"
          />
        </label>

        <div className="be-gmail-topbar-actions">
          <select
            className="be-gmail-mailbox"
            value={mailbox}
            onChange={(e) => changeMailbox(e.target.value)}
            aria-label="Mailbox"
          >
            {mailboxOptions.map((email) => (
              <option key={email} value={email}>{email}</option>
            ))}
          </select>
        </div>

        <div className="be-gmail-pager-top">
          <span>{total ? `${pageStart}–${pageEnd} of ${total}` : '0 messages'}</span>
          <button
            type="button"
            onClick={() => { setPage((value) => Math.max(1, value - 1)); clearSelection(); }}
            disabled={!hasPrev || loading}
            aria-label="Previous page"
          >
            <ChevronLeft size={15} strokeWidth={2} />
          </button>
          <button
            type="button"
            onClick={() => { setPage((value) => value + 1); clearSelection(); }}
            disabled={!hasNext || loading}
            aria-label="Next page"
          >
            <ChevronRight size={15} strokeWidth={2} />
          </button>
        </div>
      </div>

      {error && (
        <div className="be-alert be-gmail-alert">
          <AlertCircle size={15} strokeWidth={2} aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {composeNotice && (
        <div className="be-gmail-sentnotice">
          <Mail size={14} strokeWidth={2} aria-hidden="true" /> {composeNotice}
        </div>
      )}

      <div className="be-gmail-toasts" aria-live="polite">
        {toasts.map((toast) => (
          <div key={toast.id} className="be-gmail-toast">
            <button
              type="button"
              className="be-gmail-toast-main"
              onClick={() => {
                openMessage(toast.row);
                setToasts((prev) => prev.filter((item) => item.id !== toast.id));
              }}
            >
              <span className="be-gmail-toast-icon"><Mail size={15} strokeWidth={2} aria-hidden="true" /></span>
              <span className="be-gmail-toast-text">
                <strong>{senderLabel(toast.row)}</strong>
                <span>{toast.row.subject || '(no subject)'}</span>
              </span>
            </button>
            <button
              type="button"
              className="be-gmail-toast-close"
              onClick={() => setToasts((prev) => prev.filter((item) => item.id !== toast.id))}
              aria-label="Dismiss notification"
            >
              <X size={13} strokeWidth={2} />
            </button>
          </div>
        ))}
      </div>

      <div className="be-gmail-body">
        <nav className="be-gmail-nav" aria-label="Mailbox folders">
          <button type="button" className="be-gmail-compose" onClick={openCompose}>
            <Pencil size={15} strokeWidth={2} aria-hidden="true" />
            <span>Compose</span>
          </button>
          <div className="be-gmail-nav-label">Mailbox</div>
          {FOLDERS.map((item) => {
            const Icon = item.Icon;
            const folderCounts = {
              INBOX: unread,
              Starred: starredTotal,
              Important: importantTotal,
              Scheduled: scheduledTotal,
              Sent: sentTotal,
              Failed: failedTotal,
              All: allTotal,
              Spam: spamTotal,
              Bin: binTotal,
            };
            const count = folderCounts[item.id] ?? 0;
            const active = item.id === 'INBOX' ? (folder === 'INBOX' && category === 'all') : folder === item.id;
            return (
              <button
                key={item.id}
                type="button"
                className={`be-gmail-folder${active ? ' is-active' : ''}`}
                onClick={() => changeFolder(item.id)}
              >
                <Icon size={16} strokeWidth={2} aria-hidden="true" />
                <span>{item.label}</span>
                {count > 0 && <span className="be-gmail-folder-count">{count}</span>}
              </button>
            );
          })}
          <div className="be-gmail-nav-label">Categories</div>
          {MAILBOX_CATEGORIES.map((tab) => {
            const CatIcon = CATEGORY_ICONS[tab.id] || Inbox;
            const active = folder === 'INBOX' && category === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                className={`be-gmail-folder${active ? ' is-active' : ''}`}
                onClick={() => {
                  setFolder('INBOX');
                  setLabelId(null);
                  setLabelName('');
                  setCategory(tab.id);
                  setPage(1);
                  setMessages([]);
                  clearSelection();
                  resetView();
                }}
              >
                <CatIcon size={16} strokeWidth={2} aria-hidden="true" />
                <span>{tab.label}</span>
                <span className="be-gmail-folder-count">{Number(categoryCounts[tab.id] || 0).toLocaleString('en-IN')}</span>
              </button>
            );
          })}
          <div className="be-gmail-nav-label">Labels</div>
          {labels.map((label) => {
            const active = folder === 'Label' && String(labelId) === String(label.id);
            return (
              <button
                key={label.id}
                type="button"
                className={`be-gmail-folder${active ? ' is-active' : ''}`}
                onClick={() => {
                  setFolder('Label');
                  setLabelId(label.id);
                  setLabelName(label.name);
                  setCategory('all');
                  setPage(1);
                  setMessages([]);
                  clearSelection();
                  resetView();
                }}
              >
                <Tag size={16} strokeWidth={2} aria-hidden="true" />
                <span>{label.name}</span>
                <span className="be-gmail-folder-count">{Number(label.total || 0).toLocaleString('en-IN')}</span>
              </button>
            );
          })}
          <div className="be-gmail-cat-tools">
            <button type="button" onClick={openSubscriptions}>Manage subscriptions</button>
            <button type="button" onClick={() => setLabelsModalOpen(true)}>Manage labels</button>
            <button type="button" onClick={() => setLabelsModalOpen(true)}>Create new label</button>
          </div>
          <div className="be-gmail-nav-foot">
            {inboxTotal} in inbox{failedTotal > 0 ? ` · ${failedTotal} failed` : ''}
            <br />
            {lastSynced ? `Synced ${formatWhen(lastSynced)}` : 'Not synced yet'}
          </div>
        </nav>

        <div className="be-gmail-content">
          {!selectedId && (
            <>
              <div className="be-gmail-list" role="list" aria-busy={loading || initializing}>
                {(loading || initializing) && (
                  <div className="be-gmail-loading">
                    <Loader2 size={22} className="be-spin" />
                    <span>Loading mailbox…</span>
                  </div>
                )}

                {!loading && !initializing && !messages.length && (
                  <div className="be-empty">
                    <Mail size={24} strokeWidth={1.6} aria-hidden="true" />
                    <span>
                      {search.trim()
                        ? 'No mail matches this search.'
                        : isSent
                          ? 'Nothing sent from this mailbox yet. Sent campaigns appear here.'
                          : isFailed
                            ? 'No failed emails.'
                            : folder === 'Starred' ? 'No starred emails.'
                              : folder === 'Important' ? 'No important emails.'
                                : folder === 'Scheduled' ? 'No scheduled emails.'
                                  : folder === 'All' ? 'No mail in this mailbox yet.'
                                    : folder === 'Spam' ? 'No spam emails.'
                                      : folder === 'Bin' ? 'Bin is empty.'
                                        : folder === 'Label' ? `No mail with label "${labelName || 'Label'}".`
                                          : category === 'all'
                                            ? 'No messages yet. Press Sync to check the inbox.'
                                            : `No ${mailboxCategoryLabel(category)} mail.`}
                    </span>
                  </div>
                )}

                {!loading && !initializing && messages.map((row) => {
                  const files = attachmentsOf(row);
                  return (
                    <div
                      key={row.id}
                      role="listitem"
                      tabIndex={0}
                      className={`be-gmail-row${isSent ? '' : row.is_read ? ' is-read' : ' is-unread'}${selectedIds.has(row.id) ? ' is-selected' : ''}`}
                      onClick={() => openMessage(row)}
                      onKeyDown={(e) => { if (e.key === 'Enter') openMessage(row); }}
                    >
                      <input
                        type="checkbox"
                        className="be-gmail-check"
                        checked={selectedIds.has(row.id)}
                        onClick={(e) => e.stopPropagation()}
                        onChange={() => toggleSelect(row.id)}
                        aria-label={`Select ${row.subject || 'message'}`}
                      />
                      <button
                        type="button"
                        className={`be-gmail-star${row.is_starred ? ' is-on' : ''}`}
                        onClick={(e) => { e.stopPropagation(); toggleStar(row); }}
                        title={row.is_starred ? 'Unstar' : 'Star'}
                        aria-label={row.is_starred ? 'Unstar' : 'Star'}
                      >
                        <Star size={14} strokeWidth={2} fill={row.is_starred ? 'currentColor' : 'none'} />
                      </button>

                      <span className="be-gmail-sender">
                        {isSent
                          ? (row.to_name || row.to_email || 'Recipients')
                          : senderLabel(row)}
                      </span>
                      <span className="be-gmail-summary">
                        <span className="be-gmail-line">
                          <span className="be-gmail-subject">{row.subject || '(no subject)'}</span>
                          {row.snippet ? <span className="be-gmail-snippet"> - {row.snippet}</span> : null}
                        </span>
                        {files.length > 0 && (
                          <span className="be-gmail-chips">
                            {files.slice(0, 3).map((file) => (
                              <span key={file.index} className="be-gmail-chip">
                                <FileText size={11} strokeWidth={2} aria-hidden="true" />
                                {shortFile(file.filename)}
                              </span>
                            ))}
                            {files.length > 3 && (
                              <span className="be-gmail-chip">+{files.length - 3}</span>
                            )}
                          </span>
                        )}
                      </span>
                      <span className="be-gmail-time">{formatWhen(row.received_at)}</span>
                      <span className="be-gmail-row-actions">
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); toggleRead(row); }}
                          title={row.is_read ? 'Mark as unread' : 'Mark as read'}
                          aria-label={row.is_read ? 'Mark as unread' : 'Mark as read'}
                        >
                          {row.is_read ? <Mail size={14} /> : <MailOpen size={14} />}
                        </button>
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); runBulk('delete', [row.id]); }}
                          title="Delete"
                          aria-label="Delete"
                        >
                          <Trash2 size={14} />
                        </button>
                      </span>
                    </div>
                  );
                })}
              </div>
            </>
          )}

          {selectedId && (
            <div className="be-gmail-read">
              <div className="be-gmail-read-toolbar">
                <button type="button" className="be-gmail-back" onClick={resetView}>
                  <ArrowLeft size={14} strokeWidth={2} /> Back
                </button>
                {message?.campaign_id ? (
                  <span className="be-gmail-campaign">Campaign #{message.campaign_id}</span>
                ) : null}
                {message && (
                  <span className="be-gmail-read-tools">
                    <button
                      type="button"
                      className={`be-gmail-star${message.is_starred ? ' is-on' : ''}`}
                      onClick={() => toggleStar(message)}
                      title={message.is_starred ? 'Unstar' : 'Star'}
                      aria-label={message.is_starred ? 'Unstar' : 'Star'}
                    >
                      <Star size={15} strokeWidth={2} fill={message.is_starred ? 'currentColor' : 'none'} />
                    </button>
                    {folder === 'Spam' ? (
                      <button type="button" className="be-link-btn" onClick={() => runBulk('notspam', [message.id])}>Not spam</button>
                    ) : folder === 'Bin' ? (
                      <>
                        <button type="button" className="be-link-btn" onClick={() => runBulk('restore', [message.id])}>Restore</button>
                        <button type="button" className="be-link-btn" onClick={() => runBulk('delete_forever', [message.id])}>Delete forever</button>
                      </>
                    ) : (
                      <>
                        {folder !== 'Sent' && folder !== 'Scheduled' && (
                          <>
                            <button type="button" className="be-link-btn" onClick={() => runBulk(message.is_important ? 'unimportant' : 'important', [message.id])}>{message.is_important ? 'Not important' : 'Important'}</button>
                            <button type="button" className="be-link-btn" onClick={() => runBulk('spam', [message.id])}>Spam</button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => runBulk('delete', [message.id])}
                          title="Move to Bin"
                          aria-label="Move to Bin"
                        >
                          <Trash2 size={15} />
                        </button>
                      </>
                    )}
                  </span>
                )}
              </div>

              {loadingMessage && (
                <div className="be-gmail-loading"><Loader2 size={22} className="be-spin" /><span>Opening…</span></div>
              )}

              {!loadingMessage && !message && (
                <div className="be-gmail-empty">
                  <AlertCircle size={22} strokeWidth={1.6} aria-hidden="true" />
                  <span>Could not open this message.</span>
                </div>
              )}

              {!loadingMessage && message && (
                <div className="be-gmail-read-scroll">
                  <h2 className="be-gmail-read-subject">{message.subject || '(no subject)'}</h2>

                  {folder === 'Scheduled' && message.scheduled_at && (
                    <div className="be-gmail-address">
                      Scheduled for {formatFullDate(message.scheduled_at)}
                      {message.scheduled_error ? ` · Could not send: ${message.scheduled_error}` : ''}
                    </div>
                  )}

                  {!['Sent', 'Scheduled', 'Failed'].includes(folder) && (() => {
                    const assigned = Array.isArray(message.labels) ? message.labels : [];
                    const assignedIds = assigned.map((label) => label.id);
                    return (
                      <div className="be-gmail-detail-labels">
                        {assigned.map((label) => (
                          <span key={label.id} className="gmail-label">
                            {label.name}
                            <button
                              type="button"
                              onClick={() => assignMessageLabels(assignedIds.filter((id) => id !== label.id))}
                              aria-label={`Remove label ${label.name}`}
                              style={{ border: 'none', background: 'transparent', padding: '0 0 0 5px', color: 'inherit', cursor: 'pointer' }}
                            >×</button>
                          </span>
                        ))}
                        <select
                          value=""
                          onChange={(e) => {
                            const nextId = Number(e.target.value);
                            if (nextId) assignMessageLabels([...assignedIds, nextId]);
                          }}
                          aria-label="Add label"
                        >
                          <option value="">+ Add label</option>
                          {labels.filter((label) => !assignedIds.includes(label.id)).map((label) => (
                            <option key={label.id} value={label.id}>{label.name}</option>
                          ))}
                        </select>
                      </div>
                    );
                  })()}

                  <div className="be-gmail-read-head">
                    <span className="be-gmail-avatar" aria-hidden="true">{initialsFor(senderLabel(message))}</span>
                    <div className="be-gmail-read-who">
                      <div>
                        <strong>{senderLabel(message)}</strong>
                        {message.from_email ? <span className="be-gmail-address"> &lt;{message.from_email}&gt;</span> : null}
                      </div>
                      <div className="be-gmail-address">
                        to {message.to_name
                          ? `${message.to_name}${message.to_email ? ` <${message.to_email}>` : ''}`
                          : (message.to_email || mailbox)}
                      </div>
                      {message.cc ? (
                        <div className="be-gmail-address">cc {message.cc}</div>
                      ) : null}
                    </div>
                    <span className="be-gmail-read-date">{formatFullDate(message.received_at)}</span>
                  </div>

                  {hasBodyHtml && !allowImages && (
                    <div className="be-gmail-read-actions">
                      <button type="button" className="be-link-btn" onClick={() => setAllowImages(true)}>
                        Load images
                      </button>
                    </div>
                  )}

                  {hasBodyHtml ? (
                    <iframe
                      key={`${message.id}-${allowImages ? 'img' : 'noimg'}`}
                      className="be-gmail-frame"
                      title={`Message: ${message.subject || 'email'}`}
                      sandbox=""
                      referrerPolicy="no-referrer"
                      srcDoc={buildEmailDocument(message.body_html, { allowImages })}
                    />
                  ) : (
                    <pre className="be-gmail-text">{message.body_text || message.snippet || '(no text)'}</pre>
                  )}

                  {attachments.length > 0 && (
                    <div className="be-gmail-attachments">
                      <div className="be-gmail-attachments-label">
                        <Paperclip size={13} strokeWidth={2} aria-hidden="true" />
                        {attachments.length} attachment{attachments.length === 1 ? '' : 's'}
                      </div>
                      {attachments.map((file) => (
                        <button
                          key={file.index}
                          type="button"
                          className="be-gmail-attachment"
                          onClick={() => downloadAttachment(file)}
                          disabled={downloading !== null}
                        >
                          {downloading === file.index
                            ? <Loader2 size={14} className="be-spin" />
                            : <Paperclip size={14} />}
                          <span className="be-gmail-attachment-name">{file.filename}</span>
                          <span className="be-gmail-attachment-size">{formatBytes(file.size)}</span>
                        </button>
                      ))}
                    </div>
                  )}

                  {!isSent && !isFailed && !['Spam', 'Bin', 'Scheduled'].includes(folder) && (
                    <div className="be-gmail-reply">
                      {replyNotice && <div className="be-gmail-reply-notice">{replyNotice}</div>}

                      {!replyOpen ? (
                        <button
                          type="button"
                          className="be-gmail-reply-open"
                          onClick={() => { setReplyOpen(true); setReplyError(null); }}
                        >
                          <Reply size={15} strokeWidth={2} /> Reply
                        </button>
                      ) : (
                        <div className="be-gmail-composer">
                          <div className="be-gmail-composer-head">
                            <span>Reply</span>
                            <span className="be-gmail-composer-head-actions">
                              <button type="button" className="be-link-btn" onClick={() => setShowCc((v) => !v)}>
                                Cc
                              </button>
                              <button type="button" className="be-link-btn" onClick={() => setShowBcc((v) => !v)}>
                                Bcc
                              </button>
                              <button type="button" onClick={clearReply} aria-label="Close reply">
                                <X size={14} strokeWidth={2} />
                              </button>
                            </span>
                          </div>

                          <label className="be-gmail-composer-field">
                            <span>To</span>
                            <input
                              value={replyTo}
                              onChange={(e) => setReplyTo(e.target.value)}
                              placeholder="name@example.com"
                            />
                          </label>

                          {showCc && (
                            <label className="be-gmail-composer-field">
                              <span>Cc</span>
                              <input
                                value={replyCc}
                                onChange={(e) => setReplyCc(e.target.value)}
                                placeholder="cc@example.com, another@example.com"
                              />
                            </label>
                          )}

                          {showBcc && (
                            <label className="be-gmail-composer-field">
                              <span>Bcc</span>
                              <input
                                value={replyBcc}
                                onChange={(e) => setReplyBcc(e.target.value)}
                                placeholder="bcc@example.com"
                              />
                            </label>
                          )}

                          <label className="be-gmail-composer-field">
                            <span>Subject</span>
                            <input
                              value={replySubject}
                              onChange={(e) => setReplySubject(e.target.value)}
                              placeholder="Subject"
                            />
                          </label>

                          <textarea
                            className="be-gmail-composer-input"
                            value={replyText}
                            onChange={(e) => setReplyText(e.target.value)}
                            placeholder="Write your reply…"
                            rows={6}
                          />
                          <div className="be-gmail-composer-actions">
                            <label className="be-gmail-composer-attach" title="Attach files">
                              <Paperclip size={15} strokeWidth={2} />
                              <input
                                type="file"
                                multiple
                                hidden
                                onChange={(e) => setReplyFiles(Array.from(e.target.files || []))}
                              />
                            </label>
                            {replyFiles.length > 0 && (
                              <span className="be-gmail-composer-files">{replyFiles.length} file(s)</span>
                            )}
                            <button
                              type="button"
                              className="be-gmail-send"
                              onClick={sendReply}
                              disabled={sendingReply || !replyText.trim()}
                            >
                              {sendingReply
                                ? <><Loader2 size={14} className="be-spin" /> Sending…</>
                                : <><Send size={14} strokeWidth={2} /> Send</>}
                            </button>
                          </div>
                          {replyError && <div className="be-alert">{replyError}</div>}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {composeOpen && (
        <div className="be-compose-overlay" onClick={resetCompose}>
          <div className="be-compose" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="New message">
            <div className="be-compose-head">
              <strong>New message</strong>
              <span className="be-compose-head-actions">
                <button type="button" className="be-link-btn" onClick={() => setComposeShowCc((v) => !v)}>Cc</button>
                <button type="button" className="be-link-btn" onClick={() => setComposeShowBcc((v) => !v)}>Bcc</button>
                <button type="button" onClick={resetCompose} aria-label="Close compose">
                  <X size={15} strokeWidth={2} />
                </button>
              </span>
            </div>

            <label className="be-gmail-composer-field">
              <span>From</span>
              <input value={mailbox} readOnly />
            </label>

            <label className="be-gmail-composer-field">
              <span>To</span>
              <input
                value={composeTo}
                onChange={(e) => setComposeTo(e.target.value)}
                placeholder="name@example.com, another@example.com"
                autoFocus
              />
            </label>

            {composeShowCc && (
              <label className="be-gmail-composer-field">
                <span>Cc</span>
                <input
                  value={composeCc}
                  onChange={(e) => setComposeCc(e.target.value)}
                  placeholder="cc@example.com"
                />
              </label>
            )}

            {composeShowBcc && (
              <label className="be-gmail-composer-field">
                <span>Bcc</span>
                <input
                  value={composeBcc}
                  onChange={(e) => setComposeBcc(e.target.value)}
                  placeholder="bcc@example.com"
                />
              </label>
            )}

            <label className="be-gmail-composer-field">
              <span>Subject</span>
              <input
                value={composeSubject}
                onChange={(e) => setComposeSubject(e.target.value)}
                placeholder="Subject"
              />
            </label>

            <textarea
              className="be-gmail-composer-input be-compose-body"
              value={composeText}
              onChange={(e) => setComposeText(e.target.value)}
              placeholder="Write your message…"
              rows={10}
            />

            {composeError && <div className="be-compose-error">{composeError}</div>}

            <label className="be-gmail-composer-field">
              <span>Schedule send (optional)</span>
              <input
                type="datetime-local"
                value={composeScheduledAt}
                onChange={(e) => setComposeScheduledAt(e.target.value)}
              />
            </label>

            <div className="be-gmail-composer-actions">
              <label className="be-gmail-composer-attach" title="Attach files">
                <Paperclip size={15} strokeWidth={2} />
                <input
                  type="file"
                  multiple
                  hidden
                  onChange={(e) => setComposeFiles(Array.from(e.target.files || []))}
                />
              </label>
              {composeFiles.length > 0 && (
                <span className="be-gmail-composer-files">{composeFiles.length} file(s)</span>
              )}
              <button
                type="button"
                className="be-link-btn"
                onClick={() => sendCompose(true)}
                disabled={composeSending || !composeScheduledAt}
              >
                Schedule send
              </button>
              <button
                type="button"
                className="be-gmail-send"
                onClick={() => sendCompose(false)}
                disabled={composeSending}
              >
                {composeSending
                  ? <><Loader2 size={14} className="be-spin" /> Sending…</>
                  : <><Send size={14} strokeWidth={2} /> Send</>}
              </button>
            </div>
          </div>
        </div>
      )}

      <MailboxLabelsModal
        open={labelsModalOpen}
        labels={labels}
        busy={labelsBusy}
        onCreate={createLabel}
        onRename={renameLabel}
        onDelete={deleteLabel}
        onClose={() => setLabelsModalOpen(false)}
      />
      <MailboxSubscriptionsModal
        open={subsOpen}
        data={subsData}
        loading={subsLoading}
        busy={subsBusy}
        onMute={muteSender}
        onRefresh={loadSubscriptions}
        onClose={() => setSubsOpen(false)}
      />
    </section>
  );
}
