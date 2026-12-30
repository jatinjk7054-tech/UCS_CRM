import { useCallback, useEffect, useMemo, useState } from 'react'
import { getBugs, getBugStats, getBugAssignees, createBug, deleteBug } from '../../dev-panel/api/bugs'
import { useRealtime } from '../../../hooks/useRealtime'
import './bugTrackerNew.css'

const STATUS_LABEL = {
  reported: 'Reported',
  in_progress: 'In Progress',
  ready_for_test: 'Ready for Test',
  fixed: 'Ready for Test',
  reopened: 'Reopened',
  closed: 'Closed',
}
const statusLabel = (s) => STATUS_LABEL[s] || s || '—'
const statusTone = (s) => {
  if (s === 'closed') return 'is-tertiary'
  if (s === 'reported' || s === 'in_progress') return 'is-primary'
  if (s === 'ready_for_test' || s === 'fixed') return 'is-primary'
  if (s === 'reopened') return 'is-error'
  return 'is-neutral'
}
const SEVERITY_TONE = { critical: 'is-error', high: 'is-secondary', medium: 'is-primary', low: 'is-neutral' }
const MODULES = ['Dev Panel', 'NGO Admin', 'FRO', 'Accounts', 'Chat', 'Recruiter', 'HR', 'Social', 'Other']
const agoLabel = (iso) => {
  if (!iso) return '—'
  const t = new Date(iso).getTime()
  if (Number.isNaN(t)) return '—'
  const mins = Math.floor((Date.now() - t) / 60000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins}m ago`
  const hrs = Math.floor(mins / 60)
  if (hrs < 24) return `${hrs}h ago`
  const days = Math.floor(hrs / 24)
  return `${days}d ago`
}

export default function BugTracker() {
  const [bugs, setBugs] = useState([])
  const [stats, setStats] = useState({ reported: 0, in_progress: 0, ready_for_test: 0, reopened: 0, closed: 0, by_severity: { critical: 0 } })
  const [assignees, setAssignees] = useState([])
  const [loading, setLoading] = useState(true)
  const [liveTime, setLiveTime] = useState(() => new Date())

  const [search, setSearch] = useState('')
  const [priority, setPriority] = useState('all')
  const [moduleFilter, setModuleFilter] = useState('all')
  const [assigneeFilter, setAssigneeFilter] = useState('all')

  const [modalOpen, setModalOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const [form, setForm] = useState({ title: '', module: 'Dev Panel', severity: 'critical', description: '', assigned_to: '' })

  const load = useCallback(async () => {
    try {
      const [list, st, asg] = await Promise.all([
        getBugs().catch(() => []),
        getBugStats().catch(() => null),
        getBugAssignees().catch(() => []),
      ])
      setBugs(Array.isArray(list) ? list : [])
      if (st) setStats(st)
      setAssignees(Array.isArray(asg) ? asg : [])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])
  useEffect(() => {
    const id = window.setInterval(() => setLiveTime(new Date()), 30000)
    return () => window.clearInterval(id)
  }, [])
  useRealtime('bugs', { event: '*', onInsert: load, onUpdate: load, onDelete: load })

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase()
    return bugs.filter((b) => {
      if (priority !== 'all' && b.severity !== priority) return false
      if (moduleFilter !== 'all' && b.module !== moduleFilter) return false
      if (assigneeFilter !== 'all' && String(b.assigned_to || '') !== assigneeFilter) return false
      if (!q) return true
      const hay = [b.title, b.description, b.module, b.reported_by_name, b.assigned_name, `#${b.id}`, String(b.id)].filter(Boolean).join(' ').toLowerCase()
      return hay.includes(q)
    })
  }, [bugs, search, priority, moduleFilter, assigneeFilter])

  const criticalCount = stats?.by_severity?.critical || bugs.filter(b => b.severity === 'critical').length
  const liveLabel = liveTime.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true }).toLowerCase()

  const openCreate = () => {
    setForm({ title: '', module: 'Dev Panel', severity: 'critical', description: '', assigned_to: '' })
    setFormError('')
    setModalOpen(true)
  }

  const submitCreate = async () => {
    if (saving) return
    if (!form.title.trim()) { setFormError('Summary is required.'); return }
    setSaving(true)
    setFormError('')
    try {
      await createBug({
        title: form.title.trim(),
        description: form.description.trim() || null,
        module: form.module,
        type: 'bug',
        severity: form.severity,
        assigned_to: form.assigned_to || null,
      })
      setModalOpen(false)
      await load()
    } catch (e) {
      setFormError(e.message || 'Could not create bug.')
    } finally {
      setSaving(false)
    }
  }

  const dismissBug = async (bug) => {
    if (!window.confirm(`Delete bug #${bug.id} “${bug.title}”?`)) return
    try {
      await deleteBug(bug.id)
      setBugs((prev) => prev.filter((b) => b.id !== bug.id))
      load()
    } catch (e) {
      window.alert(e.message || 'Could not delete bug.')
    }
  }

  return (
    <div className="sa-bugs">
      <header className="sa-bugs-head">
        <div className="sa-bugs-head-left">
          <div className="sa-bugs-head-ico">
            <span className="material-symbols-outlined" aria-hidden="true">bug_report</span>
          </div>
          <div>
            <div className="sa-bugs-title-row">
              <h1>Bug Tracker</h1>
              <span className="sa-bugs-live">● Live · {liveLabel}</span>
            </div>
            <p>Track, triage, and verify engineering issues across Dev Panel, NGO Admin, and FRO modules.</p>
          </div>
        </div>
        <button type="button" className="sa-bugs-create-btn" onClick={openCreate}>
          <span className="material-symbols-outlined" aria-hidden="true">add</span>
          <span>Create Bug</span>
        </button>
      </header>

      <section className="sa-bugs-kpis" aria-label="Issue status counts">
        <div className="sa-bugs-kpi">
          <strong>{stats.reported || 0}</strong>
          <span>Reported</span>
        </div>
        <div className="sa-bugs-kpi">
          <strong className="is-primary">{stats.in_progress || 0}</strong>
          <span>In Progress</span>
        </div>
        <div className="sa-bugs-kpi">
          <strong className="is-secondary">{stats.ready_for_test || 0}</strong>
          <span>Ready for Test</span>
        </div>
        <div className="sa-bugs-kpi">
          <strong>{stats.reopened || 0}</strong>
          <span>Reopened</span>
        </div>
        <div className="sa-bugs-kpi">
          <strong className="is-tertiary">{stats.closed || 0}</strong>
          <span>Closed</span>
        </div>
        <div className="sa-bugs-kpi is-critical">
          <strong>{criticalCount}</strong>
          <span>Critical</span>
        </div>
      </section>

      <section className="sa-bugs-card" aria-label="Issues table">
        <div className="sa-bugs-toolbar">
          <div className="sa-bugs-toolbar-left">
            <div className="sa-bugs-search">
              <span className="material-symbols-outlined" aria-hidden="true">search</span>
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search issues..." aria-label="Search issues" />
            </div>
            <select value={priority} onChange={(e) => setPriority(e.target.value)} aria-label="Filter by priority">
              <option value="all">All Priorities</option>
              <option value="critical">Critical</option>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>
            <select value={moduleFilter} onChange={(e) => setModuleFilter(e.target.value)} aria-label="Filter by module">
              <option value="all">All Modules</option>
              {MODULES.map(m => <option key={m} value={m}>{m}</option>)}
            </select>
            <select value={assigneeFilter} onChange={(e) => setAssigneeFilter(e.target.value)} aria-label="Filter by assignee">
              <option value="all">All Assignees</option>
              {assignees.map(a => <option key={a.id} value={String(a.id)}>{a.name || a.login_id}</option>)}
            </select>
          </div>
          <div className="sa-bugs-toolbar-right">
            <button
              type="button"
              className="sa-bugs-refresh"
              onClick={() => {
                setSearch(''); setPriority('all'); setModuleFilter('all'); setAssigneeFilter('all')
                load()
              }}
            >
              <span className="material-symbols-outlined" aria-hidden="true">refresh</span>
              <span>Refresh</span>
            </button>
            <span className="sa-bugs-count">{rows.length} shown · {bugs.length} total</span>
          </div>
        </div>

        <div className="sa-bugs-table-wrap">
          <table className="sa-bugs-table">
            <thead>
              <tr>
                <th>Type</th>
                <th>Key</th>
                <th>Summary</th>
                <th>Status</th>
                <th>Priority</th>
                <th>Module</th>
                <th>Assignee</th>
                <th>Reporter</th>
                <th>Created</th>
                <th aria-label="Action" />
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={10} className="sa-bugs-empty">Loading issues…</td></tr>
              ) : rows.length === 0 ? (
                <tr><td colSpan={10} className="sa-bugs-empty">No issues match the current filters.</td></tr>
              ) : rows.map((b) => (
                <tr key={b.id}>
                  <td>
                    <span className="sa-bugs-type">
                      <span className="material-symbols-outlined" aria-hidden="true">bug_report</span>
                      <span>{(b.type || 'bug').charAt(0).toUpperCase() + (b.type || 'bug').slice(1)}</span>
                    </span>
                  </td>
                  <td><span className="sa-bugs-key">#{b.id}</span></td>
                  <td className="sa-bugs-summary-cell">
                    <div className="sa-bugs-summary-copy">
                      <span className="sa-bugs-summary-title">{b.title}</span>
                      {Number(b.reopen_count) > 0 && (
                        <span className="sa-bugs-reopened">Reopened {b.reopen_count}×</span>
                      )}
                    </div>
                  </td>
                  <td>
                    <span className={`sa-bugs-pill ${statusTone(b.status)}`}>{statusLabel(b.status)}</span>
                  </td>
                  <td>
                    <span className={`sa-bugs-pill ${SEVERITY_TONE[b.severity] || 'is-neutral'}`}>↑ {b.severity || 'medium'}</span>
                  </td>
                  <td><span className="sa-bugs-soft">{b.module || '—'}</span></td>
                  <td>
                    <span className="sa-bugs-assignee">
                      {b.assigned_name || (assignees.find(a => String(a.id) === String(b.assigned_to))?.name) || 'Unassigned'}
                    </span>
                  </td>
                  <td><span className="sa-bugs-soft">{b.reported_by_name || '—'}</span></td>
                  <td><span className="sa-bugs-ago">{agoLabel(b.created_at)}</span></td>
                  <td className="sa-bugs-action-cell">
                    <button type="button" className="sa-bugs-dismiss" aria-label={`Dismiss issue #${b.id}`} title="Delete issue" onClick={() => dismissBug(b)}>
                      <span className="material-symbols-outlined" aria-hidden="true">close</span>
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {modalOpen && (
        <div className="sa-bugs-modal-overlay" role="dialog" aria-modal="true" aria-labelledby="bug-modal-title" onMouseDown={(e) => { if (e.target === e.currentTarget && !saving) setModalOpen(false) }}>
          <div className="sa-bugs-modal">
            <header>
              <div className="sa-bugs-modal-head-left">
                <div className="sa-bugs-modal-ico">
                  <span className="material-symbols-outlined" aria-hidden="true">bug_report</span>
                </div>
                <div>
                  <h2 id="bug-modal-title">Log New Bug</h2>
                  <span>Assign to module owner and set severity</span>
                </div>
              </div>
              <button type="button" className="sa-bugs-modal-close" aria-label="Close modal" onClick={() => setModalOpen(false)}>
                <span className="material-symbols-outlined" aria-hidden="true">close</span>
              </button>
            </header>

            {formError && <div className="sa-bugs-form-error">{formError}</div>}

            <div className="sa-bugs-modal-body">
              <label className="sa-bugs-field">
                <span>Summary</span>
                <input
                  type="text"
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  placeholder="e.g. Export CSV button fails on Firefox"
                  autoFocus
                />
              </label>
              <div className="sa-bugs-form-grid">
                <label className="sa-bugs-field">
                  <span>Module</span>
                  <select value={form.module} onChange={(e) => setForm({ ...form, module: e.target.value })}>
                    {MODULES.map(m => <option key={m} value={m}>{m}</option>)}
                  </select>
                </label>
                <label className="sa-bugs-field">
                  <span>Priority</span>
                  <select value={form.severity} onChange={(e) => setForm({ ...form, severity: e.target.value })}>
                    <option value="critical">Critical</option>
                    <option value="high">High</option>
                    <option value="medium">Medium</option>
                    <option value="low">Low</option>
                  </select>
                </label>
              </div>
              <label className="sa-bugs-field">
                <span>Assignee (optional)</span>
                <select value={form.assigned_to} onChange={(e) => setForm({ ...form, assigned_to: e.target.value })}>
                  <option value="">Unassigned</option>
                  {assignees.map(a => <option key={a.id} value={String(a.id)}>{a.name || a.login_id}</option>)}
                </select>
              </label>
              <label className="sa-bugs-field">
                <span>Description (optional)</span>
                <textarea rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="What happened, and how can it be reproduced?" />
              </label>
            </div>

            <footer>
              <button type="button" className="sa-bugs-cancel" onClick={() => setModalOpen(false)} disabled={saving}>Cancel</button>
              <button type="button" className="sa-bugs-submit" onClick={submitCreate} disabled={saving}>{saving ? 'Creating…' : 'Create Bug'}</button>
            </footer>
          </div>
        </div>
      )}
    </div>
  )
}
