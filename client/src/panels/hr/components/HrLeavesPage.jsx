import { useState, useEffect, useMemo, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { useHR } from '../store'
import './hrLeaves.css'

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const pad2 = (n) => String(n).padStart(2, '0')
const initialsOf = (name) => String(name || '').trim().split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase()

const typeLabel = (raw) => {
  const s = String(raw || 'full_day').replace(/[_-]+/g, ' ').trim().toLowerCase()
  if (!s) return 'Full Day'
  return s.replace(/\b\w/g, c => c.toUpperCase())
}
const typeKey = (raw) => String(raw || 'full_day').replace(/[_-]+/g, ' ').trim().toLowerCase()
const fmtDay = (s) => {
  if (!s) return '—'
  const d = new Date(String(s).slice(0, 10) + 'T00:00:00')
  if (isNaN(d.getTime())) return '—'
  return `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}`
}
const leaveDays = (l) => {
  if (l.days != null && l.days !== '') return Number(l.days) || 0
  const key = typeKey(l.type)
  if (key === 'emergency') return 0
  const s = l.leave_date || l.start_date
  const e = l.end_date
  if (s && e) {
    const a = new Date(`${String(s).slice(0, 10)}T00:00:00`)
    const b = new Date(`${String(e).slice(0, 10)}T00:00:00`)
    if (!isNaN(a) && !isNaN(b)) return Math.max(1, Math.round((b - a) / 86400000) + 1)
  }
  return 1
}
const statusKey = (s) => String(s || '').trim().toLowerCase()

export default function HrLeavesPage() {
  const navigate = useNavigate()
  const { fetchLeaves, decideLeave, fetchWorkers } = useHR()
  const [leaves, setLeaves] = useState([])
  const [workers, setWorkers] = useState([])
  const [loading, setLoading] = useState(true)
  const [reloading, setReloading] = useState(false)
  const [tab, setTab] = useState('active')
  const [busyId, setBusyId] = useState(null)

  const [typeFilter, setTypeFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState('all')
  const [search, setSearch] = useState('')

  const load = useCallback((isReload = false) => {
    if (isReload) setReloading(true)
    else setLoading(true)
    return Promise.all([
      fetchLeaves().catch(() => []),
      fetchWorkers('all').catch(() => []),
    ]).then(([lv, ws]) => {
      setLeaves(Array.isArray(lv) ? lv : [])
      setWorkers(Array.isArray(ws) ? ws : [])
      if (!isReload) setLoading(false)
    }).finally(() => { if (isReload) setReloading(false) })
  }, [fetchLeaves, fetchWorkers])

  useEffect(() => { load() }, [load])

  const workerMap = useMemo(() => {
    const m = {}
    workers.forEach(w => { m[w.id] = w.name })
    return m
  }, [workers])
  const workerName = (l) => l.workers?.name || workerMap[l.worker_id] || 'Unknown'

  const pendingLeaves = useMemo(() => leaves.filter(l => statusKey(l.status) === 'pending'), [leaves])
  const historyLeaves = useMemo(() => leaves.filter(l => statusKey(l.status) !== 'pending'), [leaves])
  const approved = useMemo(() => leaves.filter(l => statusKey(l.status) === 'approved').length, [leaves])
  const rejected = useMemo(() => leaves.filter(l => statusKey(l.status) === 'rejected').length, [leaves])

  const reviewed = approved + rejected
  const approvedPct = reviewed ? Math.round((approved / reviewed) * 1000) / 10 : 0
  const rejectedPct = reviewed ? Math.round((rejected / reviewed) * 1000) / 10 : 0
  const topRejectedType = useMemo(() => {
    const counts = {}
    leaves.forEach(l => {
      if (statusKey(l.status) !== 'rejected') return
      const k = typeLabel(l.type)
      counts[k] = (counts[k] || 0) + 1
    })
    const top = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]
    return top ? top[0] : '—'
  }, [leaves])

  const filteredHistory = useMemo(() => {
    const q = search.trim().toLowerCase()
    return historyLeaves.filter(l => {
      const tk = typeKey(l.type)
      if (typeFilter !== 'all' && tk !== typeFilter) return false
      if (statusFilter !== 'all' && statusKey(l.status) !== statusFilter.toLowerCase()) return false
      if (q && !workerName(l).toLowerCase().includes(q) && !String(l.login_id || '').toLowerCase().includes(q)) return false
      return true
    })
  }, [historyLeaves, typeFilter, statusFilter, search, workerMap]) // eslint-disable-line react-hooks/exhaustive-deps

  const actOnLeave = async (id, decision) => {
    setBusyId(id)
    try {
      await decideLeave(id, decision)
      await load(true)
    } catch (e) {
      alert(e.message || 'Could not update leave')
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="hlv-page">
      <header className="hlv-head">
        <div className="hlv-head-copy">
          <span className="hlv-eyebrow">
            <span className="material-symbols-outlined" aria-hidden="true">event_busy</span>
            LEAVE MANAGEMENT · {pendingLeaves.length} PENDING
          </span>
          <h1>Leave Requests</h1>
          <p>Review pending time-off applications, leave types, and historical approval decisions.</p>
        </div>
        <div className="hlv-head-actions">
          <div className="hlv-tabs" role="tablist" aria-label="Leave views">
            <button type="button" role="tab" aria-selected={tab === 'active'} className={tab === 'active' ? 'is-active' : ''} onClick={() => setTab('active')}>
              Active ({pendingLeaves.length})
            </button>
            <button type="button" role="tab" aria-selected={tab === 'history'} className={tab === 'history' ? 'is-active' : ''} onClick={() => setTab('history')}>
              History ({historyLeaves.length})
            </button>
          </div>
          <button type="button" className="hlv-btn is-primary" onClick={() => load(true)} disabled={reloading}>
            <span className="material-symbols-outlined" aria-hidden="true">refresh</span>
            <span>{reloading ? 'Reloading…' : 'Reload'}</span>
          </button>
        </div>
      </header>

      {/* KPI strip */}
      <section className="hlv-kpis" aria-label="Leave summary">
        <div className="hlv-kpi">
          <div className="hlv-kpi-top">
            <span className="hlv-lbl">PENDING QUEUE</span>
            <span className="material-symbols-outlined is-primary" aria-hidden="true">inbox</span>
          </div>
          <div className="hlv-kpi-row">
            <b>{pendingLeaves.length}</b>
            <span className={`hlv-pill ${pendingLeaves.length ? 'is-amber' : 'is-sky'}`}>{pendingLeaves.length ? 'Needs review' : 'All cleared'}</span>
          </div>
          <div className="hlv-bar"><span style={{ width: pendingLeaves.length ? `${Math.min(100, (pendingLeaves.length / Math.max(leaves.length, 1)) * 100)}%` : '100%', background: pendingLeaves.length ? '#b45309' : '#0284c7' }} /></div>
        </div>

        <div className="hlv-kpi">
          <div className="hlv-kpi-top">
            <span className="hlv-lbl">TOTAL HISTORY</span>
            <span className="material-symbols-outlined is-primary" aria-hidden="true">history</span>
          </div>
          <div className="hlv-kpi-row">
            <b>{leaves.length}</b>
            <span className="hlv-pill is-soft">All-time</span>
          </div>
          <div className="hlv-bar"><span style={{ width: '78%', background: '#1d4ed8' }} /></div>
        </div>

        <div className="hlv-kpi">
          <div className="hlv-kpi-top">
            <span className="hlv-lbl">APPROVED</span>
            <span className="material-symbols-outlined is-sky" aria-hidden="true">check_circle</span>
          </div>
          <div className="hlv-kpi-row">
            <b>{approved}</b>
            <span className="hlv-pill is-sky">{approvedPct}% recent</span>
          </div>
          <div className="hlv-bar"><span style={{ width: `${approvedPct}%`, background: '#0284c7' }} /></div>
        </div>

        <div className="hlv-kpi">
          <div className="hlv-kpi-top">
            <span className="hlv-lbl">REJECTED</span>
            <span className="material-symbols-outlined is-red" aria-hidden="true">cancel</span>
          </div>
          <div className="hlv-kpi-row">
            <b className="is-red">{rejected}</b>
            <span className="hlv-pill is-red">{topRejectedType}</span>
          </div>
          <div className="hlv-bar"><span style={{ width: `${rejectedPct}%`, background: 'rgba(220,38,38,.7)' }} /></div>
        </div>
      </section>

      {/* Active queue */}
      {tab === 'active' && (
        <section className="hlv-active-card" aria-label="Active leave requests">
          {pendingLeaves.length === 0 ? (
            <>
              <div className="hlv-empty-ico"><span className="material-symbols-outlined" aria-hidden="true">task_alt</span></div>
              <h2>No pending leave requests</h2>
              <p>Every submitted leave application has been reviewed. Switch to History ({historyLeaves.length}) to inspect past approvals and rejections.</p>
            </>
          ) : (
            <div className="hlv-pending-list">
              {pendingLeaves.map(l => (
                <div key={l.id} className="hlv-pending-row">
                  <div className="hlv-worker">
                    <span className="hlv-avatar">{initialsOf(workerName(l)) || '?'}</span>
                    <div>
                      <b>{workerName(l)}</b>
                      <span>{typeLabel(l.type)} · {fmtDay(l.leave_date || l.start_date)}{l.end_date && l.end_date !== (l.leave_date || l.start_date) ? ` – ${fmtDay(l.end_date)}` : ''} · {leaveDays(l)}d</span>
                    </div>
                  </div>
                  <div className="hlv-row-actions">
                    <button type="button" className="hlv-btn is-sky" disabled={busyId === l.id} onClick={() => actOnLeave(l.id, 'Approved')}>Approve</button>
                    <button type="button" className="hlv-btn is-danger" disabled={busyId === l.id} onClick={() => actOnLeave(l.id, 'Rejected')}>Reject</button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* History table */}
      {tab === 'history' && (
        <section className="hlv-card hlv-table-card" aria-label="Leave history">
          <div className="hlv-toolbar">
            <div className="hlv-toolbar-title">
              <h2>Leave Log</h2>
              <span className="hlv-pill is-soft">{filteredHistory.length} shown</span>
            </div>
            <div className="hlv-toolbar-tools">
              <select value={typeFilter} onChange={e => setTypeFilter(e.target.value)} aria-label="Filter by leave type">
                <option value="all">All Types</option>
                <option value="full day">Full Day</option>
                <option value="half day">Half Day</option>
                <option value="emergency">Emergency</option>
                <option value="vacational">Vacational</option>
              </select>
              <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)} aria-label="Filter by status">
                <option value="all">All Status</option>
                <option value="approved">Approved</option>
                <option value="rejected">Rejected</option>
              </select>
              <label className="hlv-search">
                <span className="material-symbols-outlined" aria-hidden="true">search</span>
                <input type="search" placeholder="Search worker..." aria-label="Search worker" value={search} onChange={e => setSearch(e.target.value)} />
              </label>
            </div>
          </div>

          <div className="hlv-table-wrap">
            <table className="hlv-table">
              <thead>
                <tr>
                  <th>Worker</th><th>Type</th><th>Days</th><th>Starts</th><th>Status</th><th className="is-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  Array.from({ length: 6 }).map((_, i) => (
                    <tr key={i}><td colSpan={6}><span className="hlv-sk" style={{ display: 'block', width: '100%', height: 16 }} /></td></tr>
                  ))
                ) : filteredHistory.length ? filteredHistory.map(l => {
                  const tk = typeKey(l.type)
                  const st = statusKey(l.status)
                  const stLabel = st ? st[0].toUpperCase() + st.slice(1) : '—'
                  const badgeCls = tk === 'emergency' ? 'is-amber' : tk === 'vacational' ? 'is-soft' : 'is-neutral'
                  return (
                    <tr key={l.id}>
                      <td>
                        <div className="hlv-worker">
                          <span className="hlv-avatar">{initialsOf(workerName(l)) || '?'}</span>
                          <button type="button" className="hlv-link is-name" onClick={() => l.worker_id && navigate(`/hr/employees/${l.worker_id}`)}>{workerName(l)}</button>
                        </div>
                      </td>
                      <td><span className={`hlv-pill ${badgeCls}`}>{typeLabel(l.type)}</span></td>
                      <td className="hlv-mono">{leaveDays(l)}</td>
                      <td className="hlv-mono is-muted">{fmtDay(l.leave_date || l.start_date)}</td>
                      <td>
                        <span className={`hlv-pill ${st === 'approved' ? 'is-sky' : st === 'rejected' ? 'is-red' : 'is-amber'}`}>
                          <i className={st === 'approved' ? 'is-sky' : st === 'rejected' ? 'is-red' : 'is-amber'} />{stLabel}
                        </span>
                      </td>
                      <td className="is-right">
                        <button type="button" className="hlv-link" onClick={() => l.worker_id && navigate(`/hr/employees/${l.worker_id}`)}>View Profile →</button>
                      </td>
                    </tr>
                  )
                }) : (
                  <tr><td colSpan={6}><div className="hlv-empty">No leave records match these filters.</div></td></tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  )
}
