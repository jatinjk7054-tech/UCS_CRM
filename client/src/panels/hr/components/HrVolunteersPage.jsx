import { useState, useEffect, useMemo, useRef, useCallback } from 'react'
import { useHR } from '../store'
import { deptLabel } from '../../../lib/labels'
import { api } from '../../../api/auth'
import { parseDocumentsValue, joinDocumentLabels } from '../../../lib/documents'
import { istDayKey } from '../../../utils/istDate'
import NgoSalary from './NgoSalary'
import * as XLSX from 'xlsx-js-style'
import './hrVolunteers.css'

const PAGE_SIZE = 25

const CLIENT_COLORS = {
  BSCT: '#1d4ed8',
  AFLF: '#0284c7',
  MANN: '#b45309',
  Other: '#64748b',
}
const FALLBACK_COLORS = ['#7c3aed', '#0f766e', '#be185d', '#4338ca']
const AVATAR_TONES = [
  { bg: '#fef3c7', fg: '#b45309' },
  { bg: '#eff6ff', fg: '#1d4ed8' },
  { bg: '#e0f2fe', fg: '#075985' },
  { bg: '#f1f5f9', fg: '#475569' },
]

const STATUS_OPTIONS = [
  { value: 'Active', label: 'Active' },
  { value: 'all', label: 'All statuses' },
  { value: 'Inactive', label: 'Inactive' },
  { value: 'Absconded', label: 'Absconded' },
  { value: 'Offboarded', label: 'Offboarded' },
]

const initialsOf = (name) => String(name || '')
  .trim().split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase()

function joinedLabel(w) {
  const raw = w.date_of_joining || w.created_at
  if (!raw) return '—'
  const d = new Date(String(raw).length === 10 ? `${raw}T00:00:00` : raw)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })
}

function statusOf(w) {
  const s = String(w.employment_status || '').toLowerCase()
  if (s === 'absconded') return { label: 'Absconded', cls: 'is-amber' }
  if (s === 'offboarded') return { label: 'Offboarded', cls: 'is-red' }
  if (w.is_active === false) return { label: 'Inactive', cls: 'is-gray' }
  return { label: 'Active', cls: 'is-sky' }
}

const formatSalary = (v) => `₹${Number(v || 0).toLocaleString('en-IN')}`

export default function HrVolunteersPage({ onSelect, onOffboard }) {
  const { addWorker, updateWorker, fetchWorkers, fetchNGOs, DEPTS, deptLabel: labelDept } = useHR()
  const [workers, setWorkers] = useState([])
  const [ngos, setNgos] = useState([])
  const [salaryMap, setSalaryMap] = useState({})
  const [loading, setLoading] = useState(true)

  const [search, setSearch] = useState('')
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE)
  const [salariesVisible, setSalariesVisible] = useState(false)

  // New filter toolbar
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [filterNgo, setFilterNgo] = useState('all')
  const [filterRole, setFilterRole] = useState('all')
  const [filterStatus, setFilterStatus] = useState('Active')
  const [filterJoined, setFilterJoined] = useState('')
  const [moreOpen, setMoreOpen] = useState(false)
  const [showTestMembers, setShowTestMembers] = useState(false)
  const [showNgoModal, setShowNgoModal] = useState(false)
  const moreRef = useRef(null)

  // Add-volunteer form
  const [name, setName] = useState('')
  const [dept, setDept] = useState(DEPTS?.[0] || 'FRO')
  const [client, setClient] = useState('BSCT')
  const [isTest, setIsTest] = useState(false)
  const [selectedNgos, setSelectedNgos] = useState([])
  const [nameErr, setNameErr] = useState('')
  const [err, setErr] = useState('')
  const [created, setCreated] = useState(null)
  const [submitting, setSubmitting] = useState(false)
  const nameRef = useRef(null)

  const reload = useCallback(() => {
    setLoading(true)
    return fetchWorkers('all')
      .then(list => { setWorkers(list || []); return list || [] })
      .catch(e => { console.error('API error:', e.message); return [] })
      .finally(() => setLoading(false))
  }, [fetchWorkers])

  useEffect(() => {
    reload()
    fetchNGOs().then(n => setNgos(n || [])).catch(() => {})
    api('/salary/workers-summary', { _prefix: 'ucs' })
      .then(data => {
        const map = {}
        ;(Array.isArray(data) ? data : []).forEach(w => { map[w.id] = w })
        setSalaryMap(map)
      })
      .catch(() => {})
  }, [reload, fetchNGOs])

  useEffect(() => { setVisibleCount(PAGE_SIZE) }, [search, filterNgo, filterRole, filterStatus, filterJoined, showTestMembers])

  // Close the More-actions menu on outside click / Esc
  useEffect(() => {
    if (!moreOpen) return undefined
    const onDown = (e) => { if (moreRef.current && !moreRef.current.contains(e.target)) setMoreOpen(false) }
    const onKey = (e) => { if (e.key === 'Escape') setMoreOpen(false) }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [moreOpen])

  const clients = useMemo(() => {
    const list = [...new Set(
      (ngos || [])
        .filter(n => String(n.name || '').trim().toUpperCase() !== 'TESTING')
        .map(n => {
          const nm = String(n.name || '').trim().toUpperCase()
          return nm === 'OTHER' ? 'Other' : nm
        })
        .filter(Boolean)
    )]
    if (!list.includes('Other')) list.push('Other')
    return list
  }, [ngos])

  useEffect(() => {
    if (clients.length && !clients.includes(client)) {
      setClient(clients.includes('BSCT') ? 'BSCT' : clients[0])
    }
  }, [clients]) // eslint-disable-line react-hooks/exhaustive-deps

  const clientOf = useCallback((w) => {
    if (!w.ngo_id) return 'Other'
    const ngo = (ngos || []).find(n => n.id === w.ngo_id)
    if (!ngo) return 'Other'
    const nm = String(ngo.name || '').trim().toUpperCase()
    return nm === 'OTHER' || !nm ? 'Other' : nm
  }, [ngos])

  const clientColor = (name, i) => CLIENT_COLORS[name] || FALLBACK_COLORS[i % FALLBACK_COLORS.length]

  // NGO distribution over the roster (test members excluded, matching stats).
  const ngoRows = useMemo(() => {
    const counts = {}
    workers.forEach(w => {
      if (w.is_test) return
      const c = clientOf(w)
      counts[c] = (counts[c] || 0) + 1
    })
    const rows = Object.keys(counts).map(name => ({ name, count: counts[name] }))
    rows.sort((a, b) => b.count - a.count)
    const total = rows.reduce((s, r) => s + r.count, 0) || 1
    return {
      total: rows.reduce((s, r) => s + r.count, 0),
      rows: rows.map((r, i) => ({
        ...r,
        color: clientColor(r.name, i),
        pct: Math.round((r.count / total) * 100),
        exactPct: (r.count / total) * 100,
      })),
    }
  }, [workers, clientOf]) // eslint-disable-line react-hooks/exhaustive-deps

  const activeCount = useMemo(() => workers.filter(w =>
    !w.is_test
    && w.is_active !== false
    && !['absconded', 'offboarded'].includes(String(w.employment_status || '').toLowerCase())
  ).length, [workers])

  const roster = useMemo(
    () => workers.filter(w => (showTestMembers ? true : !w.is_test)),
    [workers, showTestMembers]
  )

  const roleOptions = useMemo(() => {
    const set = new Set(roster.map(w => w.department || 'NA'))
    return [...set].sort((a, b) => String(labelDept(a) || a).localeCompare(String(labelDept(b) || b)))
  }, [roster]) // eslint-disable-line react-hooks/exhaustive-deps

  const statusMatches = (w, wanted) => {
    if (wanted === 'all') return true
    const st = statusOf(w).label.toLowerCase()
    if (wanted === 'Active') return st === 'active'
    if (wanted === 'Inactive') return st === 'inactive' || st === 'offboarded'
    if (wanted === 'Absconded') return st === 'absconded'
    if (wanted === 'Offboarded') return st === 'offboarded'
    return true
  }

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    const qDigits = q.replace(/\D/g, '')
    return workers.filter(w => {
      // Test members stay out of the roster by default, but an explicit search
      // for one (name/email/phone/login id) still finds it so HR can locate it.
      if (w.is_test && !showTestMembers) {
        if (!q) return false
        const testHit = [w.name, w.email, w.phone, w.login_id, w.employee_id]
          .some(v => String(v || '').toLowerCase().includes(q))
        if (!testHit) return false
      }
      if (filterNgo !== 'all' && clientOf(w) !== filterNgo) return false
      if (filterRole !== 'all' && (w.department || 'NA') !== filterRole) return false
      if (!statusMatches(w, filterStatus)) return false
      if (filterJoined) {
        const jd = istDayKey(w.date_of_joining || w.created_at)
        if (jd !== filterJoined) return false
      }
      if (!q) return true
      const textMatch = [w.name, w.email, w.phone, w.login_id, w.employee_id, w.department, labelDept(w.department), clientOf(w)]
        .some(v => String(v || '').toLowerCase().includes(q))
      const phoneMatch = qDigits.length >= 3 && String(w.phone || '').replace(/\D/g, '').includes(qDigits)
      return textMatch || phoneMatch
    }).sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')))
  }, [workers, showTestMembers, filterNgo, filterRole, filterStatus, filterJoined, search, clientOf]) // eslint-disable-line react-hooks/exhaustive-deps

  const visible = filtered.slice(0, visibleCount)

  const activeFilterCount = (filterNgo !== 'all' ? 1 : 0) + (filterRole !== 'all' ? 1 : 0)
    + (filterStatus !== 'Active' ? 1 : 0) + (filterJoined ? 1 : 0)

  const resetFilters = () => {
    setSearch('')
    setFilterNgo('all')
    setFilterRole('all')
    setFilterStatus('Active')
    setFilterJoined('')
  }

  const toggleSalaries = () => setSalariesVisible(v => !v)

  const exportAll = async () => {
    setMoreOpen(false)
    try {
      const rows = roster.map(w => ({
        Name: w.name || '',
        'Login ID': w.login_id || '',
        Team: labelDept(w.department) || '',
        NGO: clientOf(w),
        Joined: joinedLabel(w),
        Salary: salaryMap[w.id]?.current_salary != null ? Number(salaryMap[w.id].current_salary) : '',
        Documents: w.documents_submitted
          ? (joinDocumentLabels(parseDocumentsValue(w.documents_value, w.documents_other).selected, w.documents_other) || 'Submitted')
          : 'Missing',
        Status: statusOf(w).label,
        'Test Member': w.is_test ? 'Yes' : 'No',
      }))
      const ws = XLSX.utils.json_to_sheet(rows)
      const wb = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(wb, ws, 'Volunteers')
      const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' })
      const link = document.createElement('a')
      link.href = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
      link.download = `volunteers-${new Date().toISOString().slice(0, 10)}.xlsx`
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
      URL.revokeObjectURL(link.href)
    } catch (e) {
      alert(e.message || 'Export failed')
    }
  }

  const scrollToForm = () => {
    document.getElementById('hv-add-form')?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    setTimeout(() => nameRef.current?.focus(), 250)
  }

  const submit = async (e) => {
    e?.preventDefault?.()
    if (!name.trim()) { setNameErr('Name is required'); return }
    if (/\d/.test(name)) { setNameErr('Name cannot contain numbers'); return }
    setNameErr('')
    setErr('')
    setCreated(null)
    setSubmitting(true)
    try {
      const body = { name: name.trim(), department: dept, is_test: isTest }
      const allocations = []
      if (dept === 'NGO Admin' && selectedNgos.length > 0) {
        allocations.push(...selectedNgos.map(id => ({ ngo_id: id, salary_portion: 0 })))
      }
      const clientNgo = ngos.find(n => String(n.name || '').trim().toUpperCase() === String(client).toUpperCase())
      if (clientNgo) allocations.push({ ngo_id: clientNgo.id, salary_portion: 0 })
      if (allocations.length > 0) body.allocations = allocations
      const res = await addWorker(body)
      setCreated(res.worker)
      setName('')
      setDept(DEPTS?.[0] || 'FRO')
      setSelectedNgos([])
      setIsTest(false)
      reload()
    } catch (e2) {
      setErr(e2.message || 'Could not add volunteer')
    } finally {
      setSubmitting(false)
    }
  }

  const toggleTest = async (e, w) => {
    e.stopPropagation()
    try {
      await updateWorker(w.id, { is_test: !w.is_test })
      reload()
    } catch (e2) {
      alert('Could not update test status: ' + (e2?.message || 'unknown error'))
    }
  }

  const removeWorker = (e, w) => {
    e.stopPropagation()
    if (onOffboard) onOffboard(w)
  }

  return (
    <div className="hv-page">
      {/* Page header */}
      <header className="hv-head">
        <div className="hv-head-copy">
          <span className="hv-eyebrow">
            <span className="material-symbols-outlined" aria-hidden="true">badge</span>
            {`VOLUNTEER ROSTER · ${activeCount} ACTIVE`}
          </span>
          <h1>Volunteers</h1>
          <p>Onboard new volunteers, monitor NGO distribution, and manage documents and payroll status.</p>
        </div>
        <div className="hv-head-actions">
          <button type="button" className="hv-btn" onClick={toggleSalaries}>
            <span className="material-symbols-outlined" aria-hidden="true">visibility</span>
            <span>{salariesVisible ? 'Mask Salaries' : 'Reveal Salaries'}</span>
          </button>
          <button type="button" className="hv-btn is-primary" onClick={scrollToForm}>
            <span className="material-symbols-outlined" aria-hidden="true">person_add</span>
            <span>Add Volunteer</span>
          </button>
        </div>
      </header>

      {/* Bento: NGO distribution + add form */}
      <section className="hv-bento">
        <article className="hv-card hv-ngo-card">
          <div className="hv-card-head">
            <div>
              <h2>Volunteers by NGO</h2>
              <span className="hv-sub">{ngoRows.total} total tracked across partner NGOs</span>
            </div>
            <span className="hv-pill is-soft">{ngoRows.rows.length} Client{ngoRows.rows.length === 1 ? '' : 's'}</span>
          </div>

          <div className="hv-stack-bar" role="img" aria-label="NGO distribution">
            {ngoRows.rows.map(r => (
              <span
                key={r.name}
                title={`${r.name}: ${r.count} (${r.pct}%)`}
                style={{ width: `${r.exactPct}%`, background: r.color }}
              />
            ))}
          </div>

          <div className="hv-ngo-grid">
            {ngoRows.rows.map(r => (
              <div key={r.name} className="hv-ngo-tile">
                <span className="hv-ngo-name">
                  <span className="hv-dot" style={{ background: r.color }} />
                  {r.name}
                </span>
                <span className="hv-ngo-val" style={{ color: r.name === 'BSCT' ? '#1d4ed8' : r.name === 'AFLF' ? '#075985' : r.name === 'MANN' ? '#78350f' : '#475569' }}>
                  {r.count} ({r.pct}%)
                </span>
              </div>
            ))}
            {ngoRows.rows.length === 0 && <span className="hv-sub">No volunteers yet.</span>}
          </div>
        </article>

        <form id="hv-add-form" className="hv-card hv-add-card" onSubmit={submit}>
          <div className="hv-card-head">
            <div>
              <h2>Add a volunteer</h2>
              <span className="hv-sub">Create a new roster entry with team and client assignment</span>
            </div>
            <label className="hv-check">
              <input type="checkbox" checked={isTest} onChange={e => setIsTest(e.target.checked)} />
              <span>Test member</span>
            </label>
          </div>

          <div className="hv-form-grid">
            <label className="hv-field is-name">
              <span className="hv-lbl">Full name</span>
              <input
                ref={nameRef}
                type="text"
                placeholder="Jane Doe"
                value={name}
                onChange={e => { setName(e.target.value); setNameErr('') }}
              />
            </label>
            <label className="hv-field">
              <span className="hv-lbl">Team</span>
              <select value={dept} onChange={e => { setDept(e.target.value); setSelectedNgos([]) }}>
                {(DEPTS || []).map(d => <option key={d} value={d}>{labelDept(d)}</option>)}
              </select>
            </label>
            <label className="hv-field">
              <span className="hv-lbl">Client</span>
              <select value={client} onChange={e => setClient(e.target.value)}>
                {clients.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </label>
          </div>

          {dept === 'NGO Admin' && ngos.length > 0 && (
            <div className="hv-ngo-assign">
              <span className="hv-lbl">Assign NGOs</span>
              <div className="hv-chips">
                {ngos.map(n => {
                  const active = selectedNgos.includes(n.id)
                  return (
                    <button
                      type="button"
                      key={n.id}
                      className={`hv-chip${active ? ' is-on' : ''}`}
                      onClick={() => setSelectedNgos(prev => prev.includes(n.id) ? prev.filter(id => id !== n.id) : [...prev, n.id])}
                    >
                      {n.name}
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          {nameErr && <div className="hv-msg is-error">{nameErr}</div>}
          {err && <div className="hv-msg is-error">{err}</div>}
          {created && (
            <div className="hv-msg is-success">
              <strong>{created.name}</strong> added · Login ID: <code>{created.login_id}</code> · Password: <code>{created.generated_password}</code>
            </div>
          )}

          <div className="hv-add-foot">
            <button type="submit" className="hv-btn is-primary" disabled={submitting}>
              <span className="material-symbols-outlined" aria-hidden="true">add</span>
              <span>{submitting ? 'Adding…' : 'Add volunteer'}</span>
            </button>
          </div>
        </form>
      </section>

      {/* Directory */}
      <section className="hv-card hv-directory" aria-label="Volunteers directory">
        <div className="hv-dir-toolbar">
          <div className="hv-dir-topline">
            <div className="hv-dir-title">
              <h2>Volunteers</h2>
              <span className="hv-pill is-neutral">{filtered.length} total</span>
            </div>
            <div className="hv-dir-tools">
              <label className="hv-search">
                <span className="material-symbols-outlined" aria-hidden="true">search</span>
                <input
                  type="search"
                  placeholder="Search"
                  aria-label="Search volunteers"
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                />
              </label>

              <button
                type="button"
                className={`hv-filter-toggle${filtersOpen ? ' is-on' : ''}`}
                aria-expanded={filtersOpen}
                aria-controls="hv-filters-bar"
                onClick={() => setFiltersOpen(v => !v)}
              >
                <span className="material-symbols-outlined" aria-hidden="true">filter_alt</span>
                <span>Filters</span>
                {activeFilterCount > 0 && <span className="hv-filter-count">{activeFilterCount}</span>}
              </button>

              <div className="hv-more" ref={moreRef}>
                <button
                  type="button"
                  className="hv-more-btn"
                  aria-label="More volunteer actions"
                  aria-expanded={moreOpen}
                  aria-controls="hv-more-menu"
                  onClick={() => setMoreOpen(v => !v)}
                >
                  <span className="material-symbols-outlined" aria-hidden="true">more_vert</span>
                </button>
                {moreOpen && (
                  <div id="hv-more-menu" className="hv-menu" role="menu">
                    <button type="button" role="menuitem" className="hv-menu-item" onClick={() => { setMoreOpen(false); setShowNgoModal(true) }}>
                      <span className="material-symbols-outlined" aria-hidden="true">payments</span>
                      <span>NGO &amp; Salary</span>
                    </button>
                    <button type="button" role="menuitem" className="hv-menu-item" onClick={exportAll}>
                      <span className="material-symbols-outlined" aria-hidden="true">download</span>
                      <span>Export All</span>
                    </button>
                    <div className="hv-menu-sep" />
                    <button
                      type="button"
                      role="menuitemcheckbox"
                      aria-checked={showTestMembers}
                      className="hv-menu-item is-between"
                      onClick={() => { setShowTestMembers(v => !v); setMoreOpen(false) }}
                    >
                      <span className="hv-menu-item-left">
                        <span className="material-symbols-outlined" aria-hidden="true">science</span>
                        <span>Show test members</span>
                      </span>
                      <span className="hv-menu-state">{showTestMembers ? 'On' : 'Off'}</span>
                    </button>
                    <button type="button" role="menuitem" className="hv-menu-item" onClick={() => { toggleSalaries(); setMoreOpen(false) }}>
                      <span className="material-symbols-outlined" aria-hidden="true">{salariesVisible ? 'lock' : 'lock_open'}</span>
                      <span>{salariesVisible ? 'Lock Salary' : 'Unlock Salary'}</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>

          {filtersOpen && (
            <div id="hv-filters-bar" className="hv-filter-bar">
              <div className="hv-filter-head">
                <span className="hv-filter-title">Filters</span>
                <button type="button" className="hv-filter-reset" onClick={resetFilters}>Reset all</button>
              </div>
              <div className="hv-filter-grid">
                <label className="hv-filter-field">
                  <span className="hv-lbl">NGO</span>
                  <select value={filterNgo} onChange={e => setFilterNgo(e.target.value)}>
                    <option value="all">All</option>
                    {clients.map(c => <option key={c} value={c}>{c}</option>)}
                  </select>
                </label>
                <label className="hv-filter-field">
                  <span className="hv-lbl">Role</span>
                  <select value={filterRole} onChange={e => setFilterRole(e.target.value)}>
                    <option value="all">All members</option>
                    {roleOptions.map(r => <option key={r} value={r}>{labelDept(r) || r}</option>)}
                  </select>
                </label>
                <label className="hv-filter-field">
                  <span className="hv-lbl">Status</span>
                  <select value={filterStatus} onChange={e => setFilterStatus(e.target.value)}>
                    {STATUS_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                </label>
                <label className="hv-filter-field">
                  <span className="hv-lbl">Joined On</span>
                  <input
                    type="date"
                    aria-label="Joined on date"
                    value={filterJoined}
                    onChange={e => setFilterJoined(e.target.value)}
                  />
                </label>
              </div>
            </div>
          )}
        </div>

        <div className="hv-table-wrap">
          <table className="hv-table">
            <colgroup>
              <col style={{ width: '26%' }} />
              <col style={{ width: '10%' }} />
              <col style={{ width: '12%' }} />
              <col style={{ width: '12%' }} />
              <col style={{ width: '14%' }} />
              <col style={{ width: '11%' }} />
              <col style={{ width: '15%' }} />
            </colgroup>
            <thead>
              <tr>
                <th>Name</th>
                <th>NGO</th>
                <th>Joined</th>
                <th>Salary</th>
                <th>Documents</th>
                <th>Status</th>
                <th className="is-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                Array.from({ length: 6 }).map((_, i) => (
                  <tr key={i} aria-hidden="true">
                    <td>
                      <div className="hv-person">
                        <span className="hv-sk is-avatar" />
                        <div>
                          <span className="hv-sk" style={{ width: 120, height: 12, display: 'block', marginBottom: 5 }} />
                          <span className="hv-sk" style={{ width: 64, height: 9, display: 'block' }} />
                        </div>
                      </div>
                    </td>
                    <td><span className="hv-sk" style={{ width: 48, height: 20, borderRadius: 6, display: 'block' }} /></td>
                    <td><span className="hv-sk" style={{ width: 64, height: 10, display: 'block' }} /></td>
                    <td><span className="hv-sk" style={{ width: 70, height: 10, display: 'block' }} /></td>
                    <td><span className="hv-sk" style={{ width: 72, height: 20, borderRadius: 6, display: 'block' }} /></td>
                    <td><span className="hv-sk" style={{ width: 56, height: 20, borderRadius: 6, display: 'block' }} /></td>
                    <td />
                  </tr>
                ))
              ) : (
                <>
                  {visible.map((w, idx) => {
                    const st = statusOf(w)
                    const tone = AVATAR_TONES[idx % AVATAR_TONES.length]
                    const sw = salaryMap[w.id]
                    const hasSalary = sw?.current_salary != null && sw?.current_salary !== ''
                    const docsLabels = w.documents_submitted
                      ? (joinDocumentLabels(parseDocumentsValue(w.documents_value, w.documents_other).selected, w.documents_other) || 'Yes')
                      : ''
                    return (
                      <tr key={w.id} className="hv-row" onClick={() => onSelect?.(w)}>
                        <td>
                          <div className="hv-person">
                            <span className="hv-avatar" style={{ background: tone.bg, color: tone.fg }}>{initialsOf(w.name) || '?'}</span>
                            <div className="hv-person-copy">
                              <span className="hv-name">{w.name}</span>
                              <span className="hv-role">{labelDept(w.department) || 'Team Member'}</span>
                            </div>
                            {w.is_test && <span className="hv-tag-test">TEST</span>}
                          </div>
                        </td>
                        <td><span className="hv-ngo-chip">{clientOf(w)}</span></td>
                        <td className="hv-joined">{joinedLabel(w)}</td>
                        <td className="hv-salary">
                          {hasSalary
                            ? (salariesVisible ? formatSalary(sw.current_salary) : '₹ ••••••')
                            : '—'}
                        </td>
                        <td>
                          {w.documents_submitted
                            ? <span className="hv-pill is-green" title={`Documents submitted: ${docsLabels}`}>Submitted</span>
                            : <span className="hv-pill is-red">Missing</span>}
                        </td>
                        <td><span className={`hv-pill ${st.cls}`}>{st.label}</span></td>
                        <td className="is-right">
                          <div className="hv-row-actions">
                            <button
                              type="button"
                              className={`hv-icon-btn${w.is_test ? ' is-on' : ''}`}
                              aria-label="Mark as test member"
                              title={w.is_test ? 'Unmark as test member' : 'Mark as test member (excluded from dashboard stats)'}
                              onClick={(e) => toggleTest(e, w)}
                            >
                              <span className="material-symbols-outlined" aria-hidden="true">science</span>
                            </button>
                            <button
                              type="button"
                              className="hv-icon-btn is-danger"
                              aria-label="Remove volunteer"
                              title="Offboard volunteer"
                              onClick={(e) => removeWorker(e, w)}
                            >
                              <span className="material-symbols-outlined" aria-hidden="true">delete</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                  {!filtered.length && (
                    <tr>
                      <td colSpan={7}>
                        <div className="hv-empty">No volunteers found.</div>
                      </td>
                    </tr>
                  )}
                </>
              )}
            </tbody>
          </table>
        </div>

        {visibleCount < filtered.length && (
          <div className="hv-load-more">
            <button type="button" className="hv-btn" onClick={() => setVisibleCount(c => c + PAGE_SIZE)}>
              Load more <span>({filtered.length - visibleCount} more)</span>
            </button>
          </div>
        )}
      </section>

      {showNgoModal && (
        <div className="hv-modal-overlay" onClick={() => setShowNgoModal(false)}>
          <div className="hv-modal" role="dialog" aria-modal="true" aria-label="NGO & Salary" onClick={e => e.stopPropagation()}>
            <div className="hv-modal-head">
              <h3>NGO &amp; Salary</h3>
              <button type="button" className="hv-modal-close" aria-label="Close" onClick={() => setShowNgoModal(false)}>
                <span className="material-symbols-outlined" aria-hidden="true">close</span>
              </button>
            </div>
            <div className="hv-modal-body">
              <NgoSalary />
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
