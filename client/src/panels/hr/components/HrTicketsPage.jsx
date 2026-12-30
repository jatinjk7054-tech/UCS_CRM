import { useCallback, useEffect, useMemo, useState } from 'react'
import { api } from '../../../api/auth'
import { routeFor, categoryLabel } from '../../../lib/ticketRouting'
import { toast } from '../../../components/Toast'
import './hrTickets.css'

const apiGet = (p) => api(p, { _prefix: 'ucs' })
const apiPost = (p, b) => api(p, { method: 'POST', body: JSON.stringify(b), _prefix: 'ucs' })
const apiPut = (p, b) => api(p, { method: 'PUT', body: JSON.stringify(b), _prefix: 'ucs' })

const DEPT_TO_CATEGORY = {
  HR: 'hr_issue',
  FRO: 'technical',
  Developer: 'other',
  Operations: 'technical',
}

const PRIORITY_STYLE = {
  critical: 'is-red',
  high: 'is-amber',
  medium: 'is-amber',
  low: 'is-gray',
}
const PRIORITY_LABEL = { critical: 'Critical', high: 'High', medium: 'Medium', low: 'Low' }

const titleCase = (s) => String(s || '').replace(/[_]+/g, ' ').trim().replace(/\b\w/g, (c) => c.toUpperCase())
const personName = (t) => t?.raised_by_name || t?.workers?.name || '—'
const deskNgo = (t) => {
  const desk = t?.desk_number ? `Desk ${t.desk_number}` : ''
  const ngo = String(t?.ngo || '').trim()
  if (desk && ngo) return `${desk} · ${ngo}`
  return desk || ngo || '—'
}
const isResolved = (t) => ['resolved', 'closed'].includes(String(t?.status || '').toLowerCase())
const fmtDateTime = (ts) => {
  if (!ts) return '—'
  const d = new Date(ts)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}
const fmtShortDate = (ts) => {
  if (!ts) return '—'
  const d = new Date(ts)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })
}

const blankQuick = () => ({
  subject: '', department: 'HR', priority: 'Medium', ngo: 'Being Sevak', desk: '', details: '',
})
const blankModal = () => ({
  subject: '', department: 'HR', priority: 'Medium', ngo: 'Being Sevak Charitable Trust', desk: '', details: '',
})

export default function HrTicketsPage() {
  const [tickets, setTickets] = useState([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState('')
  const [tab, setTab] = useState('open')
  const [search, setSearch] = useState('')
  const [now, setNow] = useState(() => new Date())

  const [modalOpen, setModalOpen] = useState(false)
  const [modalForm, setModalForm] = useState(blankModal)
  const [modalErr, setModalErr] = useState({})
  const [quickForm, setQuickForm] = useState(blankQuick)
  const [quickErr, setQuickErr] = useState({})
  const [submitting, setSubmitting] = useState('')

  const [detail, setDetail] = useState(null)

  const loadTickets = useCallback(async (silent = false) => {
    if (!silent) setLoading(true)
    else setRefreshing(true)
    try {
      const [queue, mine, devMine] = await Promise.all([
        apiGet('/tickets?department=hr').catch(() => []),
        apiGet('/tickets/my').catch(() => []),
        apiGet('/developer-tickets/my').catch(() => []),
      ])
      const tagged = [
        ...(queue || []).map((t) => ({ ...t, _source: 'regular' })),
        ...(mine || []).map((t) => ({ ...t, _source: 'regular' })),
        ...(devMine || []).map((t) => ({ ...t, _source: 'developer' })),
      ]
      const seen = new Set()
      const all = tagged
        .filter((t) => {
          const key = `${t._source}:${t.id}`
          if (seen.has(key)) return false
          seen.add(key)
          return true
        })
        .sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0))
      setTickets(all)
      setError('')
    } catch (e) {
      setError(e.message || 'Could not load tickets')
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [])

  useEffect(() => { loadTickets() }, [loadTickets])
  useEffect(() => {
    const id = setInterval(() => loadTickets(true), 45000)
    return () => clearInterval(id)
  }, [loadTickets])
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 30000)
    return () => clearInterval(id)
  }, [])

  // Lock page scroll while the raise modal / ticket detail is open.
  useEffect(() => {
    if (!modalOpen && !detail) return undefined
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = prev }
  }, [modalOpen, detail])

  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'Escape') return
      if (detail) { setDetail(null); return }
      if (modalOpen) setModalOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [modalOpen, detail])

  const counts = useMemo(() => {
    let open = 0
    let resolved = 0
    tickets.forEach((t) => { if (isResolved(t)) resolved += 1; else open += 1 })
    return { total: tickets.length, open, resolved }
  }, [tickets])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return tickets.filter((t) => {
      const done = isResolved(t)
      if (tab === 'resolved' && !done) return false
      if (tab === 'open' && done) return false
      if (!q) return true
      return [
        t.subject, personName(t), t.desk_number, t.ngo, t.department,
        categoryLabel(t.category), t.category,
      ].some((v) => String(v || '').toLowerCase().includes(q))
    })
  }, [tickets, tab, search])

  const liveLabel = useMemo(
    () => now.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true }).toLowerCase(),
    [now]
  )

  /* ── raise ticket (shared by modal and quick escalation) ── */
  const submitTicket = async (form, source) => {
    const errs = {}
    if (!String(form.subject || '').trim()) errs.subject = 'Subject is required.'
    if (!String(form.desk || '').trim()) errs.desk = 'Desk Number is required.'
    const setErrs = source === 'quick' ? setQuickErr : setModalErr
    setErrs(errs)
    if (Object.keys(errs).length) return
    if (submitting) return
    setSubmitting(source)
    try {
      const category = DEPT_TO_CATEGORY[form.department] || 'hr_issue'
      const route = routeFor(category)
      const base = {
        subject: String(form.subject).trim(),
        description: String(form.details || '').trim(),
        category,
        priority: String(form.priority || 'medium').toLowerCase(),
        reference_id: '',
        raised_by_panel: 'hr',
        desk_number: String(form.desk).trim(),
        ngo: form.ngo || null,
        department: route.department,
      }
      if (route.system === 'developer') {
        const { department, ...devPayload } = base
        await apiPost('/developer-tickets', devPayload)
      } else {
        await apiPost('/tickets', base)
      }
      toast('Ticket raised successfully', 'success')
      if (source === 'quick') {
        setQuickForm(blankQuick())
        setQuickErr({})
      } else {
        setModalOpen(false)
        setModalForm(blankModal())
        setModalErr({})
      }
      await loadTickets(true)
    } catch (e) {
      const msg = e.message || 'Could not raise the ticket'
      setErrs({ _general: msg })
      toast(msg, 'error')
    } finally {
      setSubmitting('')
    }
  }

  /* ── ticket detail ── */
  const openDetail = async (t) => {
    const source = t._source === 'developer' ? 'developer' : 'regular'
    setDetail({
      row: { ...t, _source: source }, source, loading: true, error: '',
      replies: [], replyText: '', resolution: '', busy: '', repliesOpen: true,
    })
    try {
      const endpoint = source === 'developer' ? '/developer-tickets' : '/tickets'
      const data = await apiGet(`${endpoint}/${t.id}`)
      setDetail((d) => (d ? { ...d, loading: false, row: { ...data, _source: source }, replies: Array.isArray(data.replies) ? data.replies : [] } : d))
    } catch (e) {
      setDetail((d) => (d ? { ...d, loading: false, error: e.message || 'Could not load ticket' } : d))
    }
  }

  const refreshDetail = async (d) => {
    const endpoint = d.source === 'developer' ? '/developer-tickets' : '/tickets'
    const data = await apiGet(`${endpoint}/${d.row.id}`)
    setDetail((cur) => (cur && cur.row.id === d.row.id
      ? { ...cur, row: { ...data, _source: cur.source }, replies: Array.isArray(data.replies) ? data.replies : [], loading: false }
      : cur))
  }

  const sendReply = async () => {
    if (!detail || detail.busy) return
    const text = String(detail.replyText || '').trim()
    if (!text) { toast('Write a reply first.', 'error'); return }
    const d = detail
    setDetail((cur) => ({ ...cur, busy: 'reply' }))
    try {
      const endpoint = d.source === 'developer' ? '/developer-tickets' : '/tickets'
      await apiPost(`${endpoint}/${d.row.id}/reply`, { message: text })
      setDetail((cur) => (cur ? { ...cur, replyText: '' } : cur))
      await refreshDetail(d)
    } catch (e) {
      toast(e.message || 'Could not send the reply', 'error')
    } finally {
      setDetail((cur) => (cur ? { ...cur, busy: '' } : cur))
    }
  }

  const setTicketStatus = async (status) => {
    if (!detail || detail.busy) return
    const d = detail
    if (status === 'resolved' && !String(d.resolution || '').trim()) {
      toast('Please add a resolution note before resolving.', 'error')
      return
    }
    setDetail((cur) => ({ ...cur, busy: 'status' }))
    try {
      const endpoint = d.source === 'developer' ? '/developer-tickets' : '/tickets'
      const payload = { status }
      if (status === 'resolved') payload.resolution = String(d.resolution || '').trim()
      await apiPut(`${endpoint}/${d.row.id}`, payload)
      toast(status === 'resolved' ? 'Ticket marked as resolved.' : 'Ticket reopened.', 'success')
      setDetail((cur) => (cur ? { ...cur, resolution: '', row: { ...cur.row, status } } : cur))
      await Promise.all([refreshDetail(d), loadTickets(true)])
    } catch (e) {
      toast(e.message || 'Could not update the ticket', 'error')
    } finally {
      setDetail((cur) => (cur ? { ...cur, busy: '' } : cur))
    }
  }

  const detailResolved = detail ? isResolved(detail.row) : false

  return (
    <div className="tk-page">
      {/* Top action bar */}
      <div className="tk-top">
        <div className="tk-title-row">
          <h1>Support Inbox</h1>
          <span className="tk-pill is-sky">Live · {liveLabel}</span>
        </div>
        <button type="button" className="tk-btn is-primary" onClick={() => { setModalErr({}); setModalForm(blankModal()); setModalOpen(true) }}>
          <span className="material-symbols-outlined" aria-hidden="true">add</span>
          <span>Raise Ticket</span>
        </button>
      </div>

      {/* KPI strip */}
      <section className="tk-kpis" aria-label="Support ticket summary">
        <div className="tk-kpi">
          <div>
            <span className="tk-kicker">TOTAL TICKETS</span>
            <b>{loading && !tickets.length ? '—' : counts.total}</b>
          </div>
          <span className="tk-kpi-ico is-primary"><span className="material-symbols-outlined" aria-hidden="true">confirmation_number</span></span>
        </div>
        <div className="tk-kpi">
          <div>
            <span className="tk-kicker is-amber">OPEN</span>
            <b className="is-amber">{loading && !tickets.length ? '—' : counts.open}</b>
          </div>
          <span className="tk-kpi-ico is-amber"><span className="material-symbols-outlined" aria-hidden="true">pending_actions</span></span>
        </div>
        <div className="tk-kpi">
          <div>
            <span className="tk-kicker is-primary">RESOLVED</span>
            <b className="is-primary">{loading && !tickets.length ? '—' : counts.resolved}</b>
          </div>
          <span className="tk-kpi-ico is-sky"><span className="material-symbols-outlined" aria-hidden="true">task_alt</span></span>
        </div>
      </section>

      {error && (
        <div className="tk-error" role="alert">
          <span className="material-symbols-outlined" aria-hidden="true">warning</span>
          <span>Could not load tickets: {error}.</span>
          <button type="button" className="tk-btn" onClick={() => loadTickets()}>Retry</button>
        </div>
      )}

      <section className="tk-split">
        {/* Ticket queue */}
        <div className="tk-card tk-queue">
          <div className="tk-queue-tools">
            <div className="tk-tabs" role="tablist" aria-label="Ticket status tabs">
              <button
                type="button" role="tab" aria-selected={tab === 'open'}
                className={tab === 'open' ? 'is-active' : ''}
                onClick={() => setTab('open')}
              >
                Open ({counts.open})
              </button>
              <button
                type="button" role="tab" aria-selected={tab === 'resolved'}
                className={tab === 'resolved' ? 'is-active' : ''}
                onClick={() => setTab('resolved')}
              >
                Resolved ({counts.resolved})
              </button>
            </div>
            <label className="tk-search">
              <span className="material-symbols-outlined" aria-hidden="true">search</span>
              <input
                type="search"
                placeholder="Search tickets by subject, desk #, NGO, or department..."
                aria-label="Search tickets"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
          </div>

          <div className="tk-cols" aria-hidden="true">
            <span className="is-subject">SUBJECT</span>
            <span className="is-raised">RAISED BY</span>
            <span className="is-desk">DESK &amp; NGO</span>
            <span className="is-priority">PRIORITY</span>
            <span className="is-status">STATUS</span>
          </div>

          {loading && !tickets.length ? (
            <div className="tk-queue-list">
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="tk-row-sk">
                  <span className="tk-sk" style={{ width: `${40 + (i % 3) * 10}%`, height: 12 }} />
                  <span className="tk-sk" style={{ width: 90, height: 10 }} />
                  <span className="tk-sk" style={{ width: 110, height: 10 }} />
                  <span className="tk-sk" style={{ width: 60, height: 20, borderRadius: 999 }} />
                </div>
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <div className="tk-empty">
              <span className="tk-empty-ico"><span className="material-symbols-outlined" aria-hidden="true">inbox</span></span>
              <div className="tk-empty-copy">
                <h2>No tickets found</h2>
                <p>Your support inbox is clear. New tickets from coordinators or volunteers will appear here.</p>
              </div>
              <button type="button" className="tk-btn is-soft" onClick={() => { setModalErr({}); setModalForm(blankModal()); setModalOpen(true) }}>
                <span className="material-symbols-outlined" aria-hidden="true">add</span>
                <span>Raise Ticket</span>
              </button>
            </div>
          ) : (
            <div className="tk-queue-list">
              {filtered.map((t) => {
                const priority = String(t.priority || 'medium').toLowerCase()
                const resolved = isResolved(t)
                return (
                  <button key={`${t._source}:${t.id}`} type="button" className="tk-row" onClick={() => openDetail(t)}>
                    <span className="tk-c-subject">
                      <b>{t.subject || 'Untitled ticket'}</b>
                      <span>{categoryLabel(t.category) || titleCase(t.category) || 'Ticket'} · {fmtShortDate(t.created_at)}</span>
                    </span>
                    <span className="tk-c-raised">{personName(t)}</span>
                    <span className="tk-c-desk">{deskNgo(t)}</span>
                    <span className="tk-c-priority">
                      <span className={`tk-pill ${PRIORITY_STYLE[priority] || 'is-gray'}`}>{PRIORITY_LABEL[priority] || titleCase(priority)}</span>
                    </span>
                    <span className="tk-c-status">
                      <span className={`tk-pill ${resolved ? 'is-sky' : 'is-amber'}`}>{resolved ? 'Resolved' : 'Open'}</span>
                    </span>
                  </button>
                )
              })}
            </div>
          )}
        </div>

        {/* Quick escalation */}
        <aside className="tk-card tk-escalation" aria-label="Quick escalation">
          <div className="tk-esc-head">
            <span className="tk-kicker is-primary">QUICK ESCALATION</span>
            <h2>Log a Desk Issue</h2>
            <p>Avg response under 2 hrs across HR, FRO, and Dev teams.</p>
          </div>

          <form
            className="tk-form"
            onSubmit={(e) => { e.preventDefault(); submitTicket(quickForm, 'quick') }}
          >
            <label className="tk-field">
              <span>Subject</span>
              <input
                type="text" placeholder="Brief summary of the issue"
                value={quickForm.subject}
                onChange={(e) => setQuickForm((f) => ({ ...f, subject: e.target.value }))}
              />
              {quickErr.subject && <em>{quickErr.subject}</em>}
            </label>

            <div className="tk-form-grid">
              <label className="tk-field">
                <span>Department</span>
                <select value={quickForm.department} onChange={(e) => setQuickForm((f) => ({ ...f, department: e.target.value }))}>
                  <option>HR</option>
                  <option>FRO</option>
                  <option>Developer</option>
                  <option>Operations</option>
                </select>
              </label>
              <label className="tk-field">
                <span>Priority</span>
                <select value={quickForm.priority} onChange={(e) => setQuickForm((f) => ({ ...f, priority: e.target.value }))}>
                  <option>Medium</option>
                  <option>Low</option>
                  <option>High</option>
                </select>
              </label>
            </div>

            <div className="tk-form-grid">
              <label className="tk-field">
                <span>NGO</span>
                <select value={quickForm.ngo} onChange={(e) => setQuickForm((f) => ({ ...f, ngo: e.target.value }))}>
                  <option>Being Sevak</option>
                  <option>United Care</option>
                </select>
              </label>
              <label className="tk-field">
                <span>Desk #</span>
                <input
                  type="text" placeholder="e.g. D-14"
                  value={quickForm.desk}
                  onChange={(e) => setQuickForm((f) => ({ ...f, desk: e.target.value }))}
                />
                {quickErr.desk && <em>{quickErr.desk}</em>}
              </label>
            </div>

            <label className="tk-field">
              <span>Details</span>
              <textarea
                rows={2} placeholder="Describe the issue..."
                value={quickForm.details}
                onChange={(e) => setQuickForm((f) => ({ ...f, details: e.target.value }))}
              />
            </label>

            {quickErr._general && <span className="tk-form-err">{quickErr._general}</span>}

            <button type="submit" className="tk-btn is-primary is-full" disabled={submitting === 'quick'}>
              <span className="material-symbols-outlined" aria-hidden="true">send</span>
              <span>{submitting === 'quick' ? 'Submitting…' : 'Submit Ticket'}</span>
            </button>
          </form>
        </aside>
      </section>

      {/* Raise Ticket Modal */}
      {modalOpen && (
        <div className="tk-modal-backdrop" role="presentation" onClick={() => setModalOpen(false)}>
          <div className="tk-modal" role="dialog" aria-modal="true" aria-label="Raise Support Ticket" onClick={(e) => e.stopPropagation()}>
            <div className="tk-modal-head">
              <div>
                <span className="tk-kicker is-primary">NEW ESCALATION</span>
                <h2>Raise Support Ticket</h2>
              </div>
              <button type="button" className="tk-icon-btn" aria-label="Close modal" onClick={() => setModalOpen(false)}>
                <span className="material-symbols-outlined" aria-hidden="true">close</span>
              </button>
            </div>
            <form className="tk-modal-body" onSubmit={(e) => { e.preventDefault(); submitTicket(modalForm, 'modal') }}>
              <label className="tk-field">
                <span>Subject</span>
                <input
                  type="text" placeholder="Brief summary of the issue"
                  value={modalForm.subject}
                  onChange={(e) => setModalForm((f) => ({ ...f, subject: e.target.value }))}
                />
                {modalErr.subject && <em>{modalErr.subject}</em>}
              </label>
              <div className="tk-form-grid">
                <label className="tk-field">
                  <span>NGO</span>
                  <select value={modalForm.ngo} onChange={(e) => setModalForm((f) => ({ ...f, ngo: e.target.value }))}>
                    <option>Being Sevak Charitable Trust</option>
                    <option>United Care Foundation</option>
                  </select>
                </label>
                <label className="tk-field">
                  <span>Department</span>
                  <select value={modalForm.department} onChange={(e) => setModalForm((f) => ({ ...f, department: e.target.value }))}>
                    <option>HR</option>
                    <option>FRO</option>
                    <option>Developer</option>
                    <option>Operations</option>
                  </select>
                </label>
                <label className="tk-field">
                  <span>Desk #</span>
                  <input
                    type="text" placeholder="e.g. D-14"
                    value={modalForm.desk}
                    onChange={(e) => setModalForm((f) => ({ ...f, desk: e.target.value }))}
                  />
                  {modalErr.desk && <em>{modalErr.desk}</em>}
                </label>
                <label className="tk-field">
                  <span>Priority</span>
                  <select value={modalForm.priority} onChange={(e) => setModalForm((f) => ({ ...f, priority: e.target.value }))}>
                    <option>Medium</option>
                    <option>Low</option>
                    <option>High</option>
                  </select>
                </label>
              </div>
              <label className="tk-field">
                <span>Description</span>
                <textarea
                  rows={3} placeholder="Provide details to help resolve this quickly..."
                  value={modalForm.details}
                  onChange={(e) => setModalForm((f) => ({ ...f, details: e.target.value }))}
                />
              </label>
              {modalErr._general && <span className="tk-form-err">{modalErr._general}</span>}
              <div className="tk-modal-foot">
                <button type="button" className="tk-btn" onClick={() => setModalOpen(false)} disabled={submitting === 'modal'}>Cancel</button>
                <button type="submit" className="tk-btn is-primary" disabled={submitting === 'modal'}>
                  {submitting === 'modal' ? 'Submitting…' : 'Submit Ticket'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Ticket Detail Modal */}
      {detail && (
        <div className="tk-modal-backdrop" role="presentation" onClick={() => setDetail(null)}>
          <div className="tk-modal is-wide" role="dialog" aria-modal="true" aria-label="Ticket details" onClick={(e) => e.stopPropagation()}>
            <div className="tk-modal-head">
              <div className="tk-detail-head-copy">
                <span className="tk-kicker is-primary">TICKET DETAIL</span>
                <h2>{detail.row.subject || 'Untitled ticket'}</h2>
              </div>
              <div className="tk-detail-head-actions">
                <span className={`tk-pill ${detailResolved ? 'is-sky' : 'is-amber'}`}>{detailResolved ? 'Resolved' : 'Open'}</span>
                <button type="button" className="tk-icon-btn" aria-label="Close ticket details" onClick={() => setDetail(null)}>
                  <span className="material-symbols-outlined" aria-hidden="true">close</span>
                </button>
              </div>
            </div>

            <div className="tk-detail-body">
              {detail.loading ? (
                <div className="tk-detail-loading">
                  <span className="tk-sk" style={{ width: '100%', height: 14 }} />
                  <span className="tk-sk" style={{ width: '70%', height: 14 }} />
                </div>
              ) : detail.error ? (
                <div className="tk-form-err">{detail.error}</div>
              ) : (
                <>
                  <div className="tk-detail-meta">
                    <div><span className="tk-kicker">RAISED BY</span><b>{personName(detail.row)}</b></div>
                    <div><span className="tk-kicker">DESK &amp; NGO</span><b>{deskNgo(detail.row)}</b></div>
                    <div><span className="tk-kicker">PRIORITY</span><b>{PRIORITY_LABEL[String(detail.row.priority || '').toLowerCase()] || titleCase(detail.row.priority || '—')}</b></div>
                    <div><span className="tk-kicker">DEPARTMENT · CATEGORY</span><b>{titleCase(detail.row.department)} · {categoryLabel(detail.row.category) || '—'}</b></div>
                    <div><span className="tk-kicker">CREATED</span><b>{fmtDateTime(detail.row.created_at)}</b></div>
                    <div><span className="tk-kicker">SOURCE</span><b>{detail.source === 'developer' ? 'Developer Desk' : 'Support Desk'}</b></div>
                  </div>

                  {detail.row.description && (
                    <div className="tk-detail-desc">
                      <span className="tk-kicker">DESCRIPTION</span>
                      <p>{detail.row.description}</p>
                    </div>
                  )}

                  {detailResolved && detail.row.resolution && (
                    <div className="tk-detail-resolved">
                      <span className="tk-kicker is-primary">RESOLUTION</span>
                      <p>{detail.row.resolution}</p>
                    </div>
                  )}

                  <div className="tk-replies">
                    <span className="tk-kicker">CONVERSATION{detail.replies.length ? ` · ${detail.replies.length}` : ''}</span>
                    {detail.replies.length === 0 && <span className="tk-muted-line">No replies yet.</span>}
                    {detail.replies.map((r) => (
                      <div key={r.id} className="tk-reply">
                        <div className="tk-reply-head">
                          <b>{r.sender_name || r.sender_type || 'Reply'}</b>
                          <span>{fmtDateTime(r.created_at)}</span>
                        </div>
                        <p>{r.message}</p>
                      </div>
                    ))}
                    <div className="tk-reply-box">
                      <textarea
                        rows={2}
                        placeholder="Write a reply..."
                        value={detail.replyText}
                        onChange={(e) => setDetail((d) => ({ ...d, replyText: e.target.value }))}
                      />
                      <button type="button" className="tk-btn is-primary" onClick={sendReply} disabled={detail.busy === 'reply'}>
                        <span className="material-symbols-outlined" aria-hidden="true">send</span>
                        <span>{detail.busy === 'reply' ? 'Sending…' : 'Send Reply'}</span>
                      </button>
                    </div>
                  </div>

                  <div className="tk-detail-foot">
                    {detailResolved ? (
                      <button type="button" className="tk-btn" onClick={() => setTicketStatus('open')} disabled={!!detail.busy}>
                        <span className="material-symbols-outlined" aria-hidden="true">restart_alt</span>
                        <span>{detail.busy === 'status' ? 'Reopening…' : 'Reopen Ticket'}</span>
                      </button>
                    ) : (
                      <>
                        <input
                          type="text"
                          placeholder="Resolution note..."
                          value={detail.resolution}
                          onChange={(e) => setDetail((d) => ({ ...d, resolution: e.target.value }))}
                        />
                        <button type="button" className="tk-btn is-primary" onClick={() => setTicketStatus('resolved')} disabled={!!detail.busy}>
                          <span className="material-symbols-outlined" aria-hidden="true">task_alt</span>
                          <span>{detail.busy === 'status' ? 'Resolving…' : 'Mark Resolved'}</span>
                        </button>
                      </>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
