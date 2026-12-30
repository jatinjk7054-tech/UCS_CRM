import { useState, useEffect, useRef, useCallback } from 'react';
import { Inbox, CheckCircle2, AlertTriangle, Search } from 'lucide-react';
import { api } from '../../../api/auth';
import { toast } from '../../../components/Toast';
import { useRealtime } from '../../../hooks/useRealtime';
import { deptLabel } from '../../../lib/labels';
import { routeFor, routeLabel, categoryLabel } from '../../../lib/ticketRouting';

const CATEGORIES = [
  { value: 'suspense', label: 'Suspense' },
  { value: 'payment_issue', label: 'Payment Issue' },
  { value: 'receipt_issue', label: 'Receipt Issue' },
  { value: 'technical', label: 'Technical' },
  { value: 'social_media', label: 'Social Media Team' },
  { value: 'hr_issue', label: 'HR Related' },
  { value: 'super_admin', label: 'Super Admin' },
  { value: 'other', label: 'Other' },
];

const PRIORITIES = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
];

// FRO-facing status is deliberately only Open or Resolved.
//   • open / in_progress  -> Open
//   • resolved / closed   -> Resolved
// The internal four-state workflow is unchanged for the teams that work the
// ticket; this page simply presents the two states an FRO can act on.
const normalizeStatus = (status) => {
  const s = String(status || '').toLowerCase();
  return s === 'resolved' || s === 'closed' ? 'resolved' : 'open';
};

const STATUS_META = {
  open: { label: 'Open', bg: '#fffbeb', color: '#b45309', dot: '#f59e0b' },
  resolved: { label: 'Resolved', bg: '#f0fdf4', color: '#15803d', dot: '#22c55e' },
};

const PANEL_LABELS = {
  fro: 'FRO',
  accounts: 'Accounts',
  hr: 'HR',
  dev_panel: 'Developer',
  ngo_admin: 'Admin',
  event_head: 'Event Head',
  recruiter: 'Recruiter',
  social: 'Social Media',
  super_admin: 'Super Admin',
  other: 'Other',
};

const apiGet = (p) => api(p, { _prefix: 'ucs' });
const apiPost = (p, b) => api(p, { method: 'POST', body: JSON.stringify(b), _prefix: 'ucs' });

// Never `.catch(() => [])` a ticket list: it renders a backend failure as
// "No tickets yet", which looks identical to "the team never replied".
const settle = (p) => p.then(data => ({ data, error: null })).catch(error => ({ data: [], error }));

const readKey = (workerId) => `fro_ticket_read_${workerId}`;
const getReadMap = (workerId) => { try { return JSON.parse(localStorage.getItem(readKey(workerId))) || {}; } catch { return {}; } };
const setReadMap = (workerId, map) => { try { localStorage.setItem(readKey(workerId), JSON.stringify(map)); } catch {} };

export default function FroTickets() {
  const [tickets, setTickets] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [lastUpdated, setLastUpdated] = useState(null);
  const [raiseMounted, setRaiseMounted] = useState(false);
  const [raiseClosing, setRaiseClosing] = useState(false);
  const [showDetail, setShowDetail] = useState(null);
  const [replies, setReplies] = useState([]);
  const [loadError, setLoadError] = useState(null);
  const [replyText, setReplyText] = useState('');
  const [form, setForm] = useState({
    department: 'fro',
    category: 'suspense',
    subject: '',
    description: '',
    reference_id: '',
    priority: 'medium',
    desk_number: '',
    ngo: '',
  });
  const [submitting, setSubmitting] = useState(false);
  const [deskLoading, setDeskLoading] = useState(false);
  const [sendingReply, setSendingReply] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  // FRO works from two tabs only: Open (default) and Resolved.
  const [statusFilter, setStatusFilter] = useState('open');
  const [query, setQuery] = useState('');
  const [formErrors, setFormErrors] = useState({});
  const raiseBtnRef = useRef(null);
  const raiseDrawerRef = useRef(null);
  const raiseTimerRef = useRef(null);
  // Which ticket the detail modal currently has open, so a realtime reply can be
  // matched to it without threading state through the render tree.
  const openTicketRef = useRef(null);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setRefreshing(true);
    try {
      const [regular, dev] = await Promise.all([
        settle(apiGet('/tickets/my')),
        settle(apiGet('/developer-tickets/my')),
      ]);
      const failure = regular.error || dev.error;
      setLoadError(failure ? failure.message : null);
      if (failure) console.error('[tickets] failed to load my tickets:', failure);
      const allTickets = [
        ...(regular.data || []).map(t => ({ ...t, _source: 'regular' })),
        ...(dev.data || []).map(t => ({ ...t, _source: 'developer' })),
      ].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
      setTickets(allTickets);
      setLastUpdated(new Date());
    } finally { setRefreshing(false); setLoading(false); }
  }, []);

  const fetchMyAsset = async () => {
    setDeskLoading(true);
    try {
      const assets = await apiGet('/assets/my-assigned').catch(() => []);
      const asset = Array.isArray(assets) ? assets[0] : null;
      if (asset) {
        setForm(p => ({
          ...p,
          desk_number: p.desk_number || asset.code || '',
          ngo: p.ngo || asset.location || '',
        }));
      }
    } catch (err) { /* silent */ }
    finally { setDeskLoading(false); }
  };

  const openRaise = () => {
    if (raiseTimerRef.current) clearTimeout(raiseTimerRef.current);
    setRaiseClosing(false);
    setRaiseMounted(true);
  };

  const closeRaise = () => {
    if (!raiseMounted || raiseClosing) return;
    setRaiseClosing(true);
    if (raiseTimerRef.current) clearTimeout(raiseTimerRef.current);
    raiseTimerRef.current = setTimeout(() => {
      setRaiseMounted(false);
      setRaiseClosing(false);
      raiseBtnRef.current?.focus();
    }, 280);
  };

  useEffect(() => () => { if (raiseTimerRef.current) clearTimeout(raiseTimerRef.current); }, []);

  useEffect(() => {
    if (raiseMounted && !raiseClosing) raiseDrawerRef.current?.focus();
  }, [raiseMounted, raiseClosing]);

  useEffect(() => {
    if (!raiseMounted) return;
    const onKey = (e) => { if (e.key === 'Escape') closeRaise(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [raiseMounted, raiseClosing]);

  useEffect(() => { fetchMyAsset(); }, []);

  // FRO sees exactly two states. Count everything not resolved/closed as Open,
  // including tickets the team is actively working on (in_progress).
  const openCount = tickets.filter(t => normalizeStatus(t.status) === 'open').length;
  const resolvedCount = tickets.length - openCount;
  const q = query.trim().toLowerCase();
  const filteredTickets = tickets
    .filter(t => normalizeStatus(t.status) === statusFilter)
    .filter(t => !q
      || (t.subject || '').toLowerCase().includes(q)
      || (t.reference_id || '').toLowerCase().includes(q)
      || String(categoryLabel(t.category) || '').toLowerCase().includes(q)
      || String(deptLabel(t.department) || '').toLowerCase().includes(q));

  useEffect(() => { setPage(1); }, [tickets.length, statusFilter, pageSize, query]);

  const totalPages = Math.max(1, Math.ceil(filteredTickets.length / pageSize));
  useEffect(() => { setPage(p => Math.min(p, totalPages)); }, [totalPages]);

  const paginatedTickets = filteredTickets.slice((page - 1) * pageSize, page * pageSize);

  useEffect(() => {
    load();
    const id = setInterval(() => load(true), 30000);
    return () => clearInterval(id);
  }, [load]);

  // The open detail modal keeps its own `replies` copy, so refreshing the list
  // alone would leave a reply that arrives while the modal is open invisible.
  const refreshOpenDetail = useCallback(async () => {
    const open = openTicketRef.current;
    if (!open) return;
    try {
      const endpoint = open._source === 'developer' ? '/developer-tickets' : '/tickets';
      const data = await apiGet(`${endpoint}/${open.id}`);
      setShowDetail(prev => (prev ? { ...data, _source: open._source } : prev));
      setReplies(data.replies || []);
    } catch { /* keep the thread already on screen rather than blanking it */ }
  }, []);

  // A team reply used to surface only on the next 30s poll, which read as
  // "the reply never arrived". These tables are broadcast on write, so refetch
  // as soon as a reply lands — the interval above stays as the fallback.
  useRealtime('ticket_replies', {
    onInsert: (row) => {
      load(true);
      if (row?.ticket_id && String(row.ticket_id) === String(openTicketRef.current?.id)) refreshOpenDetail();
    },
  });
  useRealtime('support_tickets', {
    onInsert: () => { load(true); refreshOpenDetail(); },
    onUpdate: () => { load(true); refreshOpenDetail(); },
  });

  const handleRaise = async () => {
    const errs = {};
    if (!form.subject.trim()) errs.subject = 'Subject is required';
    if (!form.desk_number.trim()) errs.desk_number = 'Desk Number is required';
    if (Object.keys(errs).length) { setFormErrors(errs); return; }
    setFormErrors({});
    setSubmitting(true);
    try {
      const route = routeFor(form.category);
      const base = {
        subject: form.subject,
        description: form.description,
        category: form.category,
        priority: form.priority,
        reference_id: form.reference_id,
        desk_number: form.desk_number,
        ngo: form.ngo,
        raised_by_panel: 'fro',
      };
      if (route.system === 'developer') {
        await apiPost('/developer-tickets', base);
      } else {
        await apiPost('/tickets', { ...base, department: route.department });
      }
      toast(`Ticket raised to ${route.dest}`, 'success');
      closeRaise();
      setForm({ department: 'fro', category: 'suspense', subject: '', description: '', reference_id: '', priority: 'medium', desk_number: '', ngo: '' });
      setFormErrors({});
      load();
    } catch (err) { setFormErrors({ _general: err.message }); }
    finally { setSubmitting(false); }
  };

  const openDetail = async (ticket) => {
    try {
      const endpoint = ticket._source === 'developer' ? '/developer-tickets' : '/tickets';
      const data = await apiGet(`${endpoint}/${ticket.id}`);
      openTicketRef.current = { id: ticket.id, _source: ticket._source };
      setShowDetail({ ...data, _source: ticket._source });
      setReplies(data.replies || []);
      setReplyText('');
      const count = ticket.reply_count || 0;
      if (count && ticket.raised_by) {
        const map = getReadMap(ticket.raised_by);
        if ((map[ticket.id] || 0) < count) {
          map[ticket.id] = count;
          setReadMap(ticket.raised_by, map);
        }
      }
    } catch (err) { alert(err.message); }
  };

  const closeDetail = () => {
    openTicketRef.current = null;
    setShowDetail(null);
  };

  const handleReply = async () => {
    if (!replyText || !showDetail) return;
    setSendingReply(true);
    try {
      const endpoint = showDetail._source === 'developer' ? '/developer-tickets' : '/tickets';
      await apiPost(`${endpoint}/${showDetail.id}/reply`, { message: replyText });
      setReplyText('');
      const data = await apiGet(`${endpoint}/${showDetail.id}`);
      setReplies(data.replies || []);
    } catch (err) { alert(err.message); }
    finally { setSendingReply(false); }
  };

  const tabs = [
    { key: 'open', label: 'Open', count: openCount, color: '#b45309', dot: '#f59e0b', bg: '#fffbeb' },
    { key: 'resolved', label: 'Resolved', count: resolvedCount, color: '#15803d', dot: '#22c55e', bg: '#f0fdf4' },
  ];

  const drawerOpen = raiseMounted && !raiseClosing;

  return (
    <div style={{ padding: '2px 0 24px' }}>
      <div className="card" style={{ overflow: 'hidden' }}>
        {/* Page header */}
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap', padding: '20px 22px 18px', borderBottom: '1px solid var(--line)', background: 'linear-gradient(135deg, #ffffff 0%, #f8fafc 100%)' }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 11 }}>
              <span style={{ width: 38, height: 38, borderRadius: 11, background: '#eff6ff', color: '#2563eb', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, boxShadow: 'inset 0 0 0 1px #dbeafe' }}>
                <Inbox size={19} strokeWidth={2.2} />
              </span>
              <div>
                <h2 style={{ margin: 0, fontSize: 19, lineHeight: 1.2, fontWeight: 800, letterSpacing: '-.25px', color: 'var(--ink)' }}>My Tickets</h2>
                <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginTop: 3, fontSize: 11, color: 'var(--ink-soft)', flexWrap: 'wrap' }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                    <span style={{ width: 6, height: 6, borderRadius: 999, background: refreshing ? '#2563eb' : '#16a34a', boxShadow: refreshing ? '0 0 0 3px #2563eb22' : '0 0 0 3px #16a34a22' }} />
                    <span style={{ color: refreshing ? '#2563eb' : '#15803d', fontWeight: 700 }}>{refreshing ? 'Syncing…' : 'Live'}</span>
                  </span>
                  {lastUpdated && <span>Updated {lastUpdated.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}</span>}
                  <span style={{ color: 'var(--line)' }}>·</span>
                  <span>Track issues raised to the teams</span>
                </div>
              </div>
            </div>
          </div>
          <button ref={raiseBtnRef} className="btn btn-primary" onClick={openRaise} style={{ padding: '9px 18px', borderRadius: 9, fontSize: 12.5, fontWeight: 700, boxShadow: '0 6px 16px rgba(37,99,235,.22)', whiteSpace: 'nowrap' }}>
            + Raise Ticket
          </button>
        </div>

        {/* Open / Resolved tabs */}
        <div role="tablist" aria-label="Ticket status" style={{ display: 'flex', alignItems: 'stretch', padding: '0 12px', borderBottom: '1px solid var(--line)', background: '#fff', flexWrap: 'wrap' }}>
          {tabs.map(t => {
            const active = statusFilter === t.key;
            return (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setStatusFilter(t.key)}
                style={{
                  display: 'inline-flex', alignItems: 'center', gap: 8,
                  padding: '14px 16px 13px', border: 'none',
                  borderBottom: active ? `2.5px solid ${t.dot}` : '2.5px solid transparent',
                  background: 'transparent', color: active ? 'var(--ink)' : 'var(--ink-soft)',
                  fontFamily: 'inherit', fontSize: 13, fontWeight: 700, cursor: 'pointer',
                  transition: 'color .15s, border-color .15s',
                }}
              >
                <span style={{ width: 7, height: 7, borderRadius: 999, background: t.dot, opacity: active ? 1 : .45 }} />
                {t.label}
                <span style={{ minWidth: 20, padding: '1px 7px', borderRadius: 999, fontSize: 10, fontWeight: 800, background: active ? t.bg : 'var(--bg)', color: active ? t.color : 'var(--ink-soft)', border: active ? `1px solid ${t.dot}44` : '1px solid var(--line)' }}>
                  {t.count}
                </span>
              </button>
            );
          })}
          <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 10, padding: '6px 8px 6px 0', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
            <span style={{ fontSize: 11, color: 'var(--ink-soft)', whiteSpace: 'nowrap' }}>
              {filteredTickets.length} {statusFilter} ticket{filteredTickets.length === 1 ? '' : 's'}
            </span>
            <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
              <Search size={13} style={{ position: 'absolute', left: 9, color: 'var(--ink-soft)', pointerEvents: 'none' }} />
              <input
                value={query}
                onChange={e => setQuery(e.target.value)}
                placeholder="Search tickets…"
                aria-label="Search tickets"
                style={{ width: 230, padding: '7px 10px 7px 28px', border: '1px solid var(--line)', borderRadius: 8, background: 'var(--bg)', color: 'var(--ink)', fontSize: 11.5, fontFamily: 'inherit', outline: 'none' }}
              />
            </div>
          </div>
        </div>

        <div className="table-wrap">
          <table className="fro-ticket-table" style={{ tableLayout: 'fixed', width: '100%', minWidth: 860 }}>
            <colgroup>
              <col style={{ width: '34%' }} />
              <col style={{ width: '12%' }} />
              <col style={{ width: '13%' }} />
              <col style={{ width: '10%' }} />
              <col style={{ width: '10%' }} />
              <col style={{ width: '12%' }} />
              <col style={{ width: '9%' }} />
            </colgroup>
            <thead>
              <tr>
                <th>Subject</th>
                <th>Department</th>
                <th>Category</th>
                <th>Priority</th>
                <th>Status</th>
                <th>Date</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={7} style={{ textAlign: 'center', padding: 20, color: 'var(--ink-soft)' }}>Loading...</td></tr>
              ) : loadError ? (
                <tr>
                  <td colSpan={7}>
                    <div className="fro-ticket-empty">
                      <div className="fro-ticket-empty-ico" style={{ color: '#dc2626' }}><AlertTriangle size={30} strokeWidth={1.6} /></div>
                      <div className="fro-ticket-empty-title">Could not load your tickets</div>
                      <div className="fro-ticket-empty-sub">{loadError}</div>
                      <button className="btn btn-sm btn-primary" onClick={() => load()}>
                        Retry
                      </button>
                    </div>
                  </td>
                </tr>
              ) : tickets.length === 0 ? (
                <tr>
                  <td colSpan={7}>
                    <div className="fro-ticket-empty">
                      <div className="fro-ticket-empty-ico"><CheckCircle2 size={30} strokeWidth={1.6} /></div>
                      <div className="fro-ticket-empty-title">No tickets yet</div>
                      <div className="fro-ticket-empty-sub">Raise a ticket when you need help.</div>
                      <button className="btn btn-sm btn-primary" onClick={openRaise}>
                        + Raise Ticket
                      </button>
                    </div>
                  </td>
                </tr>
              ) : filteredTickets.length === 0 ? (
                <tr>
                  <td colSpan={7}>
                    <div className="fro-ticket-empty">
                      <div className="fro-ticket-empty-ico">{q ? <Search size={30} strokeWidth={1.6} /> : <Inbox size={30} strokeWidth={1.6} />}</div>
                      <div className="fro-ticket-empty-title">{q ? `No tickets match “${query.trim()}”` : `No ${statusFilter} tickets`}</div>
                      <div className="fro-ticket-empty-sub">
                        {q
                          ? 'Try another subject, reference, category or department.'
                          : statusFilter === 'open'
                            ? 'You are all caught up — check Resolved for closed tickets.'
                            : 'Nothing resolved yet — tickets appear here once the team closes them.'}
                      </div>
                      {q ? (
                        <button className="btn btn-sm" onClick={() => setQuery('')}>Clear search</button>
                      ) : (
                        <button className="btn btn-sm" onClick={() => setStatusFilter(statusFilter === 'open' ? 'resolved' : 'open')}>
                          View {statusFilter === 'open' ? 'Resolved' : 'Open'} tickets
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ) : paginatedTickets.length === 0 ? (
                <tr><td colSpan={7} style={{ textAlign: 'center', padding: 20, color: 'var(--ink-soft)' }}>No tickets on this page</td></tr>
              ) : (
                paginatedTickets.map(t => {
                    const replyCount = t.reply_count || 0;
                    const readMap = getReadMap(t.raised_by);
                    const unread = replyCount > 0 && (readMap[t.id] || 0) < replyCount;
                    const statusMeta = STATUS_META[normalizeStatus(t.status)];
                    return (
                  <tr key={t.id}>
                    <td>
                      <div style={{ fontWeight: 700, fontSize: 13.5, color: 'var(--ink)', lineHeight: 1.35, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        {t.subject}
                        {replyCount > 0 && (
                          <span className="pill" style={{ background: unread ? '#2563eb' : '#e2e8f0', color: unread ? '#fff' : '#475569', fontSize: 10, fontWeight: 700 }}>
                            {replyCount} reply{replyCount === 1 ? '' : 's'}
                          </span>
                        )}
                        {unread && <span style={{ width: 8, height: 8, borderRadius: 999, background: '#2563eb', flexShrink: 0 }} />}
                      </div>
                      {t.reference_id && (
                        <div style={{ fontSize: 11, color: 'var(--ink-soft)', marginTop: 2 }}>Ref: {t.reference_id}</div>
                      )}
                    </td>
                    <td>
                      <span className="pill" style={{
                        textTransform: 'capitalize',
                        fontSize: 11,
                        background: t._source === 'developer' ? '#eef2ff' : undefined,
                        color: t._source === 'developer' ? '#4338ca' : undefined,
                      }}>
                        {t._source === 'developer' ? 'Dev' : deptLabel(t.department)}
                      </span>
                    </td>
                    <td style={{ fontSize: 12, textTransform: 'capitalize', color: 'var(--ink-soft)' }}>{categoryLabel(t.category)}</td>
                    <td>
                      <span className={`pill ${t.priority === 'high' ? 'pill-red' : t.priority === 'medium' ? 'pill-yellow' : 'pill-gray'}`} style={{ textTransform: 'capitalize', fontSize: 11 }}>
                        {t.priority}
                      </span>
                    </td>
                    <td>
                      <span className="pill" style={{ background: statusMeta.bg, color: statusMeta.color, fontSize: 11, fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                        <span style={{ width: 6, height: 6, borderRadius: 999, background: statusMeta.dot }} />
                        {statusMeta.label}
                      </span>
                    </td>
                    <td style={{ fontSize: 11, color: 'var(--ink-soft)', whiteSpace: 'nowrap' }}>{new Date(t.created_at).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}</td>
                    <td>
                      <button className="btn btn-sm" onClick={() => openDetail(t)} style={{ fontSize: 11, padding: '2px 10px' }}>
                        View
                      </button>
                    </td>
                  </tr>
                );
                }))}
            </tbody>
          </table>
        </div>
        {filteredTickets.length > 0 && (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 14px', borderTop: '1px solid var(--line)', fontSize: 11, color: 'var(--ink-soft)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span>Rows:</span>
              <select value={pageSize} onChange={e => { setPageSize(Number(e.target.value)); setPage(1); }}
                style={{ padding: '2px 6px', borderRadius: 4, border: '1px solid var(--line)', fontSize: 11, fontFamily: 'inherit', cursor: 'pointer' }}>
                {[10, 20, 50, 100].map(n => <option key={n} value={n}>{n}</option>)}
              </select>
              <span style={{ marginLeft: 4 }}>Showing {Math.min((page - 1) * pageSize + 1, filteredTickets.length)}&ndash;{Math.min(page * pageSize, filteredTickets.length)} of {filteredTickets.length}</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <button className="btn btn-sm" disabled={page <= 1} onClick={() => setPage(p => p - 1)}
                style={{ padding: '3px 10px', fontSize: 11, cursor: page <= 1 ? 'not-allowed' : 'pointer', opacity: page <= 1 ? 0.4 : 1 }}>
                Prev
              </button>
              <span style={{ fontSize: 11, fontWeight: 600 }}>{page} / {totalPages || 1}</span>
              <button className="btn btn-sm" disabled={page >= totalPages} onClick={() => setPage(p => p + 1)}
                style={{ padding: '3px 10px', fontSize: 11, cursor: page >= totalPages ? 'not-allowed' : 'pointer', opacity: page >= totalPages ? 0.4 : 1 }}>
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      {showDetail && (
        <div className="modal-overlay" onClick={closeDetail}>
          <div className="modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 600, maxHeight: '80vh', display: 'flex', flexDirection: 'column' }}>
            <div className="modal-head" style={{ flexShrink: 0 }}>
              <div style={{ flex: 1 }}>
                <h3 style={{ margin: 0, fontSize: 15 }}>{showDetail.subject}</h3>
                <div style={{ display: 'flex', gap: 6, marginTop: 4, flexWrap: 'wrap' }}>
                  <span className="pill" style={{ background: STATUS_META[normalizeStatus(showDetail.status)].bg, color: STATUS_META[normalizeStatus(showDetail.status)].color, fontSize: 10, fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <span style={{ width: 5, height: 5, borderRadius: 999, background: STATUS_META[normalizeStatus(showDetail.status)].dot }} />
                    {STATUS_META[normalizeStatus(showDetail.status)].label}
                  </span>
                  <span className="pill" style={{ textTransform: 'capitalize', fontSize: 10 }}>{deptLabel(showDetail.department)}</span>
                  <span className="pill" style={{ textTransform: 'capitalize', fontSize: 10 }}>{categoryLabel(showDetail.category)}</span>
                  <span className={`pill ${showDetail.priority === 'high' ? 'pill-red' : showDetail.priority === 'medium' ? 'pill-yellow' : 'pill-gray'}`} style={{ textTransform: 'capitalize', fontSize: 10 }}>
                    {showDetail.priority}
                  </span>
                </div>
              </div>
              <button className="btn btn-sm btn-icon" onClick={closeDetail} style={{ padding: 4 }}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
              </button>
            </div>
            <div className="modal-body" style={{ flex: 1, overflowY: 'auto' }}>
              {showDetail.description && (
                <div style={{ padding: '10px 14px', background: 'var(--bg)', borderRadius: 'var(--radius-sm)', marginBottom: 14, fontSize: 13, whiteSpace: 'pre-wrap', lineHeight: 1.5 }}>
                  {showDetail.description}
                </div>
              )}
              {showDetail.reference_id && (
                <div style={{ fontSize: 12, color: 'var(--ink-soft)', marginBottom: 14 }}>
                  Reference: <strong>{showDetail.reference_id}</strong>
                </div>
              )}
              {showDetail.resolution && (
                <div style={{ padding: '10px 14px', background: '#f0fdf4', borderRadius: 'var(--radius-sm)', marginBottom: 14, fontSize: 13 }}>
                  <strong style={{ color: '#16a34a', fontSize: 12 }}>Resolution:</strong>
                  <div style={{ marginTop: 4, whiteSpace: 'pre-wrap', lineHeight: 1.5 }}>{showDetail.resolution}</div>
                </div>
              )}

              <div style={{ borderTop: '1px solid var(--line)', paddingTop: 14 }}>
                <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 10 }}>Conversation</div>
                {replies.length === 0 ? (
                  <div style={{ fontSize: 12, color: 'var(--ink-soft)', textAlign: 'center', padding: 20 }}>No replies yet</div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {replies.map(r => (
                      <div key={r.id} style={{ padding: '10px 14px', background: 'var(--bg)', borderRadius: 'var(--radius-sm)', fontSize: 13 }}>
                        <div style={{ fontSize: 11, color: 'var(--ink-soft)', marginBottom: 4 }}>
                          {r.sender_panel ? (
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                              <span className="pill" style={{ fontSize: 10, fontWeight: 700, textTransform: 'capitalize', background: '#eef2ff', color: '#4338ca' }}>
                                {PANEL_LABELS[r.sender_panel] || r.sender_panel}
                              </span>
                              {r.sender_name && <span>{r.sender_name}</span>}
                              <span>&middot; {new Date(r.created_at).toLocaleString('en-IN')}</span>
                            </span>
                          ) : (
                            <>{r.sender_type === 'user' ? 'Accounts' : 'You'} &middot; {new Date(r.created_at).toLocaleString('en-IN')}</>
                          )}
                        </div>
                        <div style={{ whiteSpace: 'pre-wrap', lineHeight: 1.5 }}>{r.message}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {normalizeStatus(showDetail.status) === 'open' && (
                <div style={{ marginTop: 14, borderTop: '1px solid var(--line)', paddingTop: 14 }}>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <textarea
                      value={replyText}
                      onChange={e => setReplyText(e.target.value)}
                      placeholder="Type your reply..."
                      rows={2}
                      style={{ flex: 1, padding: '8px 10px', fontSize: 13, border: '1px solid var(--line)', borderRadius: 'var(--radius-sm)', fontFamily: 'inherit', resize: 'vertical' }}
                    />
                    <button className="btn btn-sm btn-primary" onClick={handleReply} disabled={sendingReply || !replyText} style={{ alignSelf: 'flex-end' }}>
                      {sendingReply ? '...' : 'Send'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {raiseMounted && (
        <>
          <div className={`fro-raise-drawer-overlay${drawerOpen ? ' open' : ''}`} onClick={closeRaise} aria-hidden="true" />
          <div ref={raiseDrawerRef} role="dialog" aria-modal="true" aria-label="Raise a Ticket" tabIndex={-1} className={`fro-raise-drawer${drawerOpen ? ' open' : ''}`}>
            <div className="fro-raise-drawer-head">
              <div style={{ minWidth: 0 }}>
                <h3>Raise a Ticket</h3>
                <p>Tell us about the issue and we'll route it to the right team.</p>
              </div>
              <button className="btn btn-sm btn-icon" onClick={closeRaise} aria-label="Close" style={{ padding: 6, flexShrink: 0 }}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
              </button>
            </div>

            <div className="fro-raise-drawer-body">
              {formErrors._general && (
                <div style={{ padding: '8px 12px', marginBottom: 14, background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 6, fontSize: 12, color: '#dc2626' }}>
                  {formErrors._general}
                </div>
              )}

              <div className="fro-raise-section">
                <div className="fro-raise-section-title">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><path d="M3 9h18"/><path d="M9 21V9"/></svg>
                  Ticket Details
                </div>
                <div className="fro-raise-grid">
                  <label className="field">
                    Category *
                    <select value={form.category} onChange={e => setForm(p => ({ ...p, category: e.target.value }))}>
                      {CATEGORIES.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
                    </select>
                    <div style={{ fontSize: 10, fontWeight: 700, color: '#0284c7', marginTop: 4 }}>→ Routed to: {routeLabel(form.category)}</div>
                  </label>
                </div>
                <div className="fro-raise-grid">
                  <label className="field">
                    Priority
                    <select value={form.priority} onChange={e => setForm(p => ({ ...p, priority: e.target.value }))}>
                      {PRIORITIES.map(p => <option key={p.value} value={p.value}>{p.label}</option>)}
                    </select>
                  </label>
                  <label className="field">
                    Reference ID (optional)
                    <input value={form.reference_id} onChange={e => setForm(p => ({ ...p, reference_id: e.target.value }))} placeholder="Payment/suspense ID" />
                  </label>
                </div>
                <div className="fro-raise-grid" style={{ marginBottom: 0 }}>
                  <label className="field">
                    Desk Number *
                    <input value={form.desk_number} onChange={e => { setForm(p => ({ ...p, desk_number: e.target.value })); if (formErrors.desk_number) setFormErrors(p => { const n = { ...p }; delete n.desk_number; return n; }); }} placeholder={deskLoading ? 'Fetching your desk...' : 'Auto-filled from your desk'} style={formErrors.desk_number ? { borderColor: '#dc2626' } : undefined} />
                    {formErrors.desk_number && <div style={{ color: '#dc2626', fontSize: 11, marginTop: 3 }}>{formErrors.desk_number}</div>}
                  </label>
                  <label className="field">
                    NGO
                    <input value={form.ngo} onChange={e => setForm(p => ({ ...p, ngo: e.target.value }))} placeholder={deskLoading ? 'Fetching...' : 'Auto-filled from your desk'} />
                  </label>
                </div>
              </div>

              <div className="fro-raise-section">
                <div className="fro-raise-section-title">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/></svg>
                  Issue Information
                </div>
                <label className="field" style={{ marginBottom: 12 }}>
                  Subject *
                  <input value={form.subject} onChange={e => { setForm(p => ({ ...p, subject: e.target.value })); if (formErrors.subject) setFormErrors(p => { const n = { ...p }; delete n.subject; return n; }); }}
                    placeholder="Brief title of the issue"
                    style={formErrors.subject ? { borderColor: '#dc2626' } : undefined} />
                  {formErrors.subject && <div style={{ color: '#dc2626', fontSize: 11, marginTop: 3 }}>{formErrors.subject}</div>}
                </label>
                <label className="field" style={{ marginBottom: 0 }}>
                  Description
                  <div style={{ position: 'relative' }}>
                    <textarea value={form.description} onChange={e => setForm(p => ({ ...p, description: e.target.value }))} placeholder="Describe the issue in detail..." maxLength={200} rows={4} style={{ padding: '10px 12px', paddingRight: 56, border: '1px solid var(--line)', borderRadius: 'var(--radius-sm)', fontSize: 13, fontFamily: 'inherit', resize: 'vertical', width: '100%', boxSizing: 'border-box' }} />
                    <span style={{ position: 'absolute', bottom: 6, right: 8, fontSize: 10, fontWeight: 600, color: form.description.length > 180 ? '#dc2626' : 'var(--ink-soft)' }}>
                      {form.description.length}/200
                    </span>
                  </div>
                </label>
              </div>
            </div>

            <div className="fro-raise-foot">
              <button className="btn" onClick={closeRaise}
                style={{ padding: '8px 20px', color: '#dc2626', border: '1px solid #dc2626', borderRadius: 6, background: '#fff', fontSize: 12, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer', transition: 'all .15s' }}
                onMouseOver={e => { e.currentTarget.style.background = '#fef2f2'; }}
                onMouseOut={e => { e.currentTarget.style.background = '#fff'; }}>
                Cancel
              </button>
              <button className="btn btn-primary" onClick={handleRaise} disabled={submitting}
                style={{ padding: '8px 20px', fontSize: 12, borderRadius: 6 }}>
                {submitting ? 'Submitting...' : 'Submit Ticket'}
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
