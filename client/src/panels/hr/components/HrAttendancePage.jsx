import { useState, useEffect, useMemo, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { useHR } from '../store'
import { api } from '../../../api/auth'
import { deptLabel } from '../../../lib/labels'
import * as XLSX from 'xlsx-js-style'
import './hrAttendance.css'

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const pad2 = (n) => String(n).padStart(2, '0')
const IST_OFFSET = 5.5 * 60 * 60 * 1000
const DOW_LETTER = ['S', 'M', 'T', 'W', 'T', 'F', 'S']

const istNowDate = () => new Date(Date.now() + IST_OFFSET)
const istToday = () => istNowDate().toISOString().slice(0, 10)
const currentMonthKey = () => {
  const d = istNowDate()
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}`
}
const dateLabelUpper = () => {
  const d = istNowDate()
  return `${MONTHS[d.getUTCMonth()].toUpperCase()} ${d.getUTCDate()}, ${d.getUTCFullYear()} · LIVE ATTENDANCE`
}
const monthLabel = (key) => {
  const [y, m] = String(key || '').split('-').map(Number)
  return m ? `${MONTHS[m - 1]} ${y}` : ''
}
const fmtTime12 = (iso) => {
  if (!iso) return '—'
  const d = new Date(iso)
  if (isNaN(d.getTime())) return '—'
  const ist = new Date(d.getTime() + IST_OFFSET)
  const h24 = ist.getUTCHours()
  const h = h24 % 12 || 12
  return `${pad2(h)}:${pad2(ist.getUTCMinutes())} ${h24 < 12 ? 'AM' : 'PM'}`
}
const fmtClockShort = (iso) => {
  if (!iso) return '—'
  const d = new Date(iso)
  if (isNaN(d.getTime())) return '—'
  const ist = new Date(d.getTime() + IST_OFFSET)
  const h24 = ist.getUTCHours()
  const h = h24 % 12 || 12
  return `${pad2(h)}:${pad2(ist.getUTCMinutes())} ${h24 < 12 ? 'AM' : 'PM'}`
}
const initialsOf = (name) => String(name || '').trim().split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase()
const isLateRow = (r) => String(r.status || '').toLowerCase() === 'late' || Number(r.late_minutes) > 0
const isPresentRow = (r) => ['present', 'late', 'half-day'].includes(String(r.status || '').toLowerCase())

export default function HrAttendancePage() {
  const navigate = useNavigate()
  const { fetchWorkers, fetchNGOs } = useHR()
  const [tab, setTab] = useState('today')

  const [workers, setWorkers] = useState([])
  const [ngos, setNgos] = useState([])
  const [todayRows, setTodayRows] = useState([])
  const [todayLoading, setTodayLoading] = useState(true)
  const [selectedRowId, setSelectedRowId] = useState(null)

  const [todayDept, setTodayDept] = useState('all')
  const [todayStatus, setTodayStatus] = useState('all')
  const [todaySearch, setTodaySearch] = useState('')

  const [histMonth, setHistMonth] = useState(currentMonthKey)
  const [histDay, setHistDay] = useState('')
  const [histDept, setHistDept] = useState('all')
  const [histStatus, setHistStatus] = useState('all')
  const [histSearch, setHistSearch] = useState('')
  const [histMode, setHistMode] = useState('list')
  const [histRows, setHistRows] = useState([])
  const [histLoading, setHistLoading] = useState(true)

  const loadCore = useCallback(() => {
    Promise.all([fetchWorkers('all').catch(() => []), fetchNGOs().catch(() => [])])
      .then(([w, n]) => { setWorkers(Array.isArray(w) ? w : []); setNgos(Array.isArray(n) ? n : []) })
  }, [fetchWorkers, fetchNGOs])

  const loadToday = useCallback(() => {
    setTodayLoading(true)
    const t = istToday()
    return api(`/attendance/hr-range?from=${t}&to=${t}`, { _prefix: 'ucs' })
      .then(d => setTodayRows(Array.isArray(d) ? d : []))
      .catch(() => setTodayRows([]))
      .finally(() => setTodayLoading(false))
  }, [])

  useEffect(() => { loadCore(); loadToday() }, [loadCore, loadToday])

  const histRange = useMemo(() => {
    if (histDay) return { from: histDay, to: histDay }
    const [y, m] = histMonth.split('-').map(Number)
    if (!y || !m) return { from: istToday(), to: istToday() }
    const last = new Date(y, m, 0).getDate()
    return { from: `${histMonth}-01`, to: `${histMonth}-${pad2(last)}` }
  }, [histMonth, histDay])

  const loadHistory = useCallback(() => {
    setHistLoading(true)
    return api(`/attendance/hr-range?from=${histRange.from}&to=${histRange.to}`, { _prefix: 'ucs' })
      .then(d => setHistRows(Array.isArray(d) ? d : []))
      .catch(() => setHistRows([]))
      .finally(() => setHistLoading(false))
  }, [histRange.from, histRange.to])

  useEffect(() => { loadHistory() }, [loadHistory])

  const activeRoster = useMemo(() => workers.filter(w =>
    !w.is_test
    && w.is_active !== false
    && !['absconded', 'offboarded'].includes(String(w.employment_status || '').toLowerCase())
  ), [workers])

  const ngoNameOf = useCallback((ngoId) => ngos.find(n => n.id === ngoId)?.name || '—', [ngos])

  // Today stats
  const today = useMemo(() => {
    const presentRows = todayRows.filter(isPresentRow)
    const onTime = presentRows.filter(r => !isLateRow(r)).length
    const late = presentRows.filter(isLateRow).length
    const presentIds = new Set(presentRows.map(r => r.worker_id))
    const total = activeRoster.length || presentRows.length
    const absent = Math.max(0, total - presentIds.size)
    const pct = total ? Math.round((presentIds.size / total) * 100) : 0
    return { presentRows, onTime, late, presentCount: presentIds.size, total, absent, pct, presentIds }
  }, [todayRows, activeRoster])

  const deptOptions = useMemo(() => {
    const set = new Set()
    todayRows.forEach(r => { if (r.department) set.add(r.department) })
    activeRoster.forEach(w => { if (w.department) set.add(w.department) })
    return [...set].sort((a, b) => String(deptLabel(a) || a).localeCompare(String(deptLabel(b) || b)))
  }, [todayRows, activeRoster])

  // Punch log rows
  const punchRows = useMemo(() => {
    const rows = today.presentRows.map(r => ({ ...r }))
    rows.sort((a, b) => {
      const ta = a.punch_in_time ? new Date(a.punch_in_time).getTime() : Infinity
      const tb = b.punch_in_time ? new Date(b.punch_in_time).getTime() : Infinity
      return ta - tb || String(a.worker_name || '').localeCompare(String(b.worker_name || ''))
    })
    return rows
  }, [today.presentRows])

  const filteredPunch = useMemo(() => {
    const q = todaySearch.trim().toLowerCase()
    return punchRows.filter(r => {
      if (todayDept !== 'all' && (r.department || '') !== todayDept) return false
      if (todayStatus === 'on-time' && isLateRow(r)) return false
      if (todayStatus === 'late' && !isLateRow(r)) return false
      if (q) {
        const hay = `${r.worker_name || ''} ${r.login_id || ''}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [punchRows, todayDept, todayStatus, todaySearch])

  const selectedRow = useMemo(() => {
    if (!filteredPunch.length) return null
    return filteredPunch.find(r => r.id === selectedRowId) || filteredPunch[0]
  }, [filteredPunch, selectedRowId])

  // Department presence (top 3 by roster size)
  const deptPresence = useMemo(() => {
    const map = {}
    activeRoster.forEach(w => {
      const d = w.department || 'NA'
      if (!map[d]) map[d] = { dept: d, total: 0, present: 0, ids: new Set() }
      map[d].total++
      map[d].ids.add(w.id)
    })
    today.presentIds.forEach(id => {
      const w = activeRoster.find(x => x.id === id)
      const d = w?.department || today.presentRows.find(r => r.worker_id === id)?.department || 'NA'
      if (map[d]) map[d].present++
    })
    return Object.values(map).sort((a, b) => b.total - a.total).slice(0, 3)
  }, [activeRoster, today])

  // Absent today list
  const absentList = useMemo(() => {
    const rowByWorker = {}
    todayRows.forEach(r => { if (!rowByWorker[r.worker_id]) rowByWorker[r.worker_id] = r })
    return activeRoster
      .filter(w => !today.presentIds.has(w.id))
      .map(w => {
        const rec = rowByWorker[w.id]
        const st = String(rec?.status || '').toLowerCase()
        const label = st === 'leave' ? 'Leave' : st === 'absent' ? 'Absent' : 'No Punch'
        return { id: w.id, name: w.name, dept: deptLabel(w.department) || '—', ngo: ngoNameOf(w.ngo_id), status: label }
      })
      .sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')))
      .slice(0, 14)
  }, [activeRoster, today, todayRows, ngoNameOf])

  // History filtered rows
  const filteredHist = useMemo(() => {
    const q = histSearch.trim().toLowerCase()
    return histRows.filter(r => {
      if (histDept !== 'all' && (r.department || '') !== histDept) return false
      if (histStatus === 'on-time' && (isLateRow(r) || !isPresentRow(r))) return false
      if (histStatus === 'late' && !isLateRow(r)) return false
      if (q) {
        const hay = `${r.worker_name || ''} ${r.login_id || ''}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [histRows, histDept, histStatus, histSearch])

  const histDeptOptions = useMemo(() => {
    const set = new Set()
    histRows.forEach(r => { if (r.department) set.add(r.department) })
    workers.forEach(w => { if (w.department) set.add(w.department) })
    return [...set].sort((a, b) => String(deptLabel(a) || a).localeCompare(String(deptLabel(b) || b)))
  }, [histRows, workers])

  const histStatusText = (r) => {
    const st = String(r.status || '').toLowerCase()
    if (st === 'absent') return 'Absent'
    if (st === 'leave') return 'Leave'
    if (st === 'half-day') return 'Half Day'
    return isLateRow(r) ? 'Late' : 'On Time'
  }
  const histStatusCls = (r) => {
    const st = histStatusText(r)
    if (st === 'Late') return 'is-amber'
    if (st === 'Absent' || st === 'Leave') return 'is-red'
    if (st === 'Half Day') return 'is-gray'
    return 'is-sky'
  }

  // Detail matrix (monthly In/Out per worker)
  const matrix = useMemo(() => {
    const baseKey = histDay ? histDay.slice(0, 7) : histMonth
    const [y, m] = baseKey.split('-').map(Number)
    if (!y || !m) return null
    const daysInMonth = new Date(y, m, 0).getDate()
    const days = Array.from({ length: daysInMonth }, (_, i) => {
      const d = i + 1
      const dow = new Date(y, m - 1, d).getDay()
      return { day: d, dow: DOW_LETTER[dow], isSun: dow === 0 }
    })
    const groups = {}
    filteredHist.forEach(r => {
      const key = r.worker_id || r.worker_name
      if (!groups[key]) groups[key] = { key, name: r.worker_name || 'Unknown', dept: r.department || '', days: {} }
      const day = Number(String(r.date || '').slice(8, 10))
      if (day) groups[key].days[day] = r
    })
    const workerRows = Object.values(groups).sort((a, b) => String(a.name).localeCompare(String(b.name)))
    return { label: monthLabel(baseKey), days, workers: workerRows }
  }, [histDay, histMonth, filteredHist])

  const exportExcel = () => {
    try {
      const data = filteredHist.map(r => ({
        Date: r.date,
        Name: r.worker_name || '',
        'Login ID': r.login_id || '',
        Department: deptLabel(r.department) || r.department || '',
        'Punch In': fmtClockShort(r.punch_in_time),
        'Punch Out': fmtClockShort(r.punch_out_time),
        Status: histStatusText(r),
        'Late Minutes': Number(r.late_minutes) || 0,
      }))
      const ws = XLSX.utils.json_to_sheet(data)
      const wb = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(wb, ws, 'Attendance')
      const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' })
      const url = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
      const a = document.createElement('a')
      a.href = url
      a.download = `attendance-${histRange.from}-to-${histRange.to}.xlsx`
      a.click()
      URL.revokeObjectURL(url)
    } catch (e) { alert(e.message || 'Export failed') }
  }
  const exportJson = () => {
    const blob = new Blob([JSON.stringify(filteredHist, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `attendance-${histRange.from}-to-${histRange.to}.json`
    a.click()
    URL.revokeObjectURL(url)
  }

  const pctOf = (n) => (today.total ? Math.round((n / today.total) * 1000) / 10 : 0)
  const latePct = Math.round(pctOf(today.late))
  const onTimePct = pctOf(today.onTime)
  const absentPct = pctOf(today.absent)

  return (
    <div className="hat-page">
      {/* Header */}
      <header className="hat-head">
        <div className="hat-head-copy">
          <span className="hat-eyebrow">
            <span className="material-symbols-outlined" aria-hidden="true">schedule</span>
            {dateLabelUpper()}
          </span>
          <h1>Attendance Command</h1>
          <p>Real-time punch-in telemetry, department presence, and historical attendance logs.</p>
        </div>
        <div className="hat-tabs" role="tablist" aria-label="Attendance views">
          <button type="button" role="tab" aria-selected={tab === 'today'} className={tab === 'today' ? 'is-active' : ''} onClick={() => setTab('today')}>Today's Attendance</button>
          <button type="button" role="tab" aria-selected={tab === 'history'} className={tab === 'history' ? 'is-active' : ''} onClick={() => setTab('history')}>Attendance History</button>
        </div>
      </header>

      {/* TODAY */}
      {tab === 'today' && (
        <section className="hat-section">
          {/* Top telemetry strip: 4 equal KPI cards */}
          <div className="hat-kpi-strip">
            <div className="hat-kpi-card">
              <div className="hat-kpi-top">
                <span className="hat-lbl">TOTAL PRESENT</span>
                <span className="material-symbols-outlined is-primary" aria-hidden="true">groups</span>
              </div>
              <div className="hat-kpi-row">
                <div className="hat-kpi-num"><b>{today.presentCount}</b><em>/ {today.total}</em></div>
                <span className="hat-kpi-pill is-soft">{pctOf(today.presentCount)}% rate</span>
              </div>
              <div className="hat-kpi-bar"><span style={{ width: `${today.pct}%`, background: '#1d4ed8' }} /></div>
            </div>

            <div className="hat-kpi-card">
              <div className="hat-kpi-top">
                <span className="hat-lbl">ON TIME</span>
                <span className="material-symbols-outlined is-sky" aria-hidden="true">verified</span>
              </div>
              <div className="hat-kpi-row">
                <div className="hat-kpi-num"><b>{today.onTime}</b></div>
                <span className="hat-kpi-pill is-sky">≤ 10:00 AM</span>
              </div>
              <div className="hat-kpi-bar"><span style={{ width: `${onTimePct}%`, background: '#0284c7' }} /></div>
            </div>

            <div className="hat-kpi-card">
              <div className="hat-kpi-top">
                <span className="hat-lbl">LATE ARRIVALS</span>
                <span className="material-symbols-outlined is-amber" aria-hidden="true">schedule</span>
              </div>
              <div className="hat-kpi-row">
                <div className="hat-kpi-num"><b className="is-amber">{today.late}</b></div>
                <span className="hat-kpi-pill is-amber">{latePct}% of total</span>
              </div>
              <div className="hat-kpi-bar"><span style={{ width: `${pctOf(today.late)}%`, background: '#b45309' }} /></div>
            </div>

            <div className="hat-kpi-card">
              <div className="hat-kpi-top">
                <span className="hat-lbl">ABSENT</span>
                <span className="material-symbols-outlined is-red" aria-hidden="true">person_off</span>
              </div>
              <div className="hat-kpi-row">
                <div className="hat-kpi-num"><b className="is-red">{today.absent}</b></div>
                <span className="hat-kpi-pill is-red">No Punch</span>
              </div>
              <div className="hat-kpi-bar"><span style={{ width: `${absentPct}%`, background: 'rgba(220,38,38,.7)' }} /></div>
            </div>
          </div>

          {/* Split workspace */}
          <div className="hat-split">
            <div className="hat-card hat-table-card hat-split-left">
              <div className="hat-table-toolbar">
                <div className="hat-toolbar-title">
                  <h2>Today's Punch Log</h2>
                  <span className="hat-pill is-sky">{filteredPunch.length} shown</span>
                </div>
                <div className="hat-toolbar-tools">
                  <select value={todayDept} onChange={e => setTodayDept(e.target.value)} aria-label="Filter by department">
                    <option value="all">All Depts</option>
                    {deptOptions.map(d => <option key={d} value={d}>{deptLabel(d) || d}</option>)}
                  </select>
                  <select value={todayStatus} onChange={e => setTodayStatus(e.target.value)} aria-label="Filter by status">
                    <option value="all">All Status</option>
                    <option value="on-time">On Time</option>
                    <option value="late">Late</option>
                  </select>
                  <label className="hat-search">
                    <span className="material-symbols-outlined" aria-hidden="true">search</span>
                    <input type="search" placeholder="Search worker..." aria-label="Search worker" value={todaySearch} onChange={e => setTodaySearch(e.target.value)} />
                  </label>
                  <button type="button" className="hat-icon-primary" aria-label="Refresh today's attendance" onClick={loadToday}>
                    <span className="material-symbols-outlined" aria-hidden="true">refresh</span>
                  </button>
                </div>
              </div>
              <div className="hat-table-wrap">
                <table className="hat-table">
                  <thead>
                    <tr>
                      <th>Worker</th><th>Dept</th><th>In</th><th>Out</th><th className="is-right">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {todayLoading ? (
                      Array.from({ length: 5 }).map((_, i) => (
                        <tr key={i}><td colSpan={5}><span className="hat-sk" style={{ width: '100%', height: 16, display: 'block' }} /></td></tr>
                      ))
                    ) : filteredPunch.length ? filteredPunch.map(r => {
                      const late = isLateRow(r)
                      const sel = selectedRow && selectedRow.id === r.id
                      return (
                        <tr key={r.id} className={`hat-click${late ? ' is-late' : ''}${sel ? ' is-selected' : ''}`} onClick={() => setSelectedRowId(r.id)}>
                          <td>
                            <div className="hat-worker">
                              <i className={late ? 'is-amber' : 'is-sky'} />
                              <span className="hat-avatar">{initialsOf(r.worker_name) || '?'}</span>
                              <span className="hat-worker-name">{r.worker_name || 'Unknown'}</span>
                            </div>
                          </td>
                          <td><span className="hat-chip">{deptLabel(r.department) || r.department || '—'}</span></td>
                          <td className="hat-mono">{fmtTime12(r.punch_in_time)}</td>
                          <td className="hat-mono is-muted">{fmtTime12(r.punch_out_time)}</td>
                          <td className="is-right"><span className={`hat-pill ${late ? 'is-amber' : 'is-sky'}`}>{late ? 'Late' : 'On Time'}</span></td>
                        </tr>
                      )
                    }) : (
                      <tr><td colSpan={5}><div className="hat-empty">No matching workers found.</div></td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="hat-split-right">
              {/* Inspector */}
              <div className="hat-card hat-inspector">
                <div className="hat-card-head">
                  <span className="hat-lbl">PUNCH INSPECTOR</span>
                  {selectedRow && <span className={`hat-pill ${isLateRow(selectedRow) ? 'is-amber' : 'is-sky'}`}>{isLateRow(selectedRow) ? 'Late' : 'On Time'}</span>}
                </div>
                {selectedRow ? (
                  <>
                    <div className="hat-insp-person">
                      <span className="hat-avatar is-lg">{initialsOf(selectedRow.worker_name) || '?'}</span>
                      <div>
                        <b className="hat-insp-name">{selectedRow.worker_name || 'Unknown'}</b>
                        <span className="hat-sub">{deptLabel(selectedRow.department) || '—'} · Shift {selectedRow.shift_start_time || '10:00'} – {selectedRow.shift_end_time || '19:00'}</span>
                      </div>
                    </div>
                    <div className="hat-insp-grid">
                      <div className="hat-insp-tile"><span className="hat-lbl">PUNCH IN</span><b>{fmtClockShort(selectedRow.punch_in_time)}</b></div>
                      <div className="hat-insp-tile"><span className="hat-lbl">PUNCH OUT</span><b className={selectedRow.punch_out_time ? '' : 'is-muted'}>{fmtClockShort(selectedRow.punch_out_time)}</b></div>
                    </div>
                    <div className="hat-insp-foot">
                      <span className="hat-insp-selfie"><span className="material-symbols-outlined" aria-hidden="true">verified_user</span>{selectedRow.has_selfie ? 'Selfie verified' : 'No selfie uploaded'}</span>
                      <button type="button" className="hat-link" onClick={() => navigate(`/hr/employees/${selectedRow.worker_id}`)}>Open Profile →</button>
                    </div>
                  </>
                ) : (
                  <div className="hat-empty">Select a worker from the punch log.</div>
                )}
              </div>

              {/* Absent list */}
              <div className="hat-card hat-absent">
                <div className="hat-card-head">
                  <div>
                    <h3>Absent Today</h3>
                    <span className="hat-sub">No punch recorded by 12:30 PM</span>
                  </div>
                  <span className="hat-pill is-red">{today.absent}</span>
                </div>
                <div className="hat-absent-list">
                  {absentList.map(a => (
                    <div key={a.id} className="hat-absent-row">
                      <div>
                        <b>{a.name}</b>
                        <span>{a.dept} · {a.ngo}</span>
                      </div>
                      <span className={`hat-pill ${a.status === 'Leave' ? 'is-gray' : 'is-red'}`}>{a.status}</span>
                    </div>
                  ))}
                  {!absentList.length && <span className="hat-sub">Everyone has punched in today.</span>}
                </div>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* HISTORY */}
      {tab === 'history' && (
        <section className="hat-section">
          <div className="hat-card hat-filters">
            <label className="hat-filter-field">
              <span className="hat-lbl">MONTH</span>
              <input type="month" value={histMonth} onChange={e => { setHistMonth(e.target.value); setHistDay('') }} />
            </label>
            <label className="hat-filter-field">
              <span className="hat-lbl">SINGLE DAY</span>
              <input type="date" value={histDay} onChange={e => setHistDay(e.target.value)} />
            </label>
            <label className="hat-filter-field is-sm">
              <span className="hat-lbl">DEPARTMENT</span>
              <select value={histDept} onChange={e => setHistDept(e.target.value)}>
                <option value="all">All</option>
                {histDeptOptions.map(d => <option key={d} value={d}>{deptLabel(d) || d}</option>)}
              </select>
            </label>
            <label className="hat-filter-field is-sm">
              <span className="hat-lbl">STATUS</span>
              <select value={histStatus} onChange={e => setHistStatus(e.target.value)}>
                <option value="all">All</option>
                <option value="on-time">On Time</option>
                <option value="late">Late</option>
              </select>
            </label>
            <label className="hat-filter-field is-grow">
              <span className="hat-lbl">SEARCH WORKER</span>
              <input type="search" placeholder="Name or ID..." value={histSearch} onChange={e => setHistSearch(e.target.value)} />
            </label>
            <button type="button" className="hat-btn is-primary" onClick={loadHistory}>
              <span className="material-symbols-outlined" aria-hidden="true">refresh</span><span>Refresh</span>
            </button>
          </div>

          <div className="hat-card hat-table-card">
            <div className="hat-table-toolbar is-history">
              <div className="hat-toolbar-title">
                <h2>Attendance History</h2>
                <span className="hat-pill is-neutral">{histMode === 'list' ? `${filteredHist.length} records` : `${matrix?.workers.length || 0} workers`}</span>
              </div>
              <div className="hat-toolbar-tools">
                <div className="hat-seg">
                  <button type="button" className={histMode === 'list' ? 'is-active' : ''} onClick={() => setHistMode('list')}>List</button>
                  <button type="button" className={histMode === 'detail' ? 'is-active' : ''} onClick={() => setHistMode('detail')}>Detail</button>
                </div>
                <button type="button" className="hat-btn" onClick={exportExcel}><span className="material-symbols-outlined" aria-hidden="true">table_view</span><span>Export Excel</span></button>
                <button type="button" className="hat-btn" onClick={exportJson}><span className="material-symbols-outlined" aria-hidden="true">data_object</span><span>Export JSON</span></button>
                <button type="button" className="hat-btn" onClick={() => window.print()}><span className="material-symbols-outlined" aria-hidden="true">print</span><span>Print</span></button>
              </div>
            </div>

            {histMode === 'list' && (
              <div className="hat-table-wrap">
                <table className="hat-table is-history">
                  <thead>
                    <tr><th>Date</th><th>Name</th><th>Punch In</th><th>Punch Out</th><th className="is-right">Status</th></tr>
                  </thead>
                  <tbody>
                    {histLoading ? (
                      Array.from({ length: 5 }).map((_, i) => (
                        <tr key={i}><td colSpan={5}><span className="hat-sk" style={{ width: '100%', height: 16, display: 'block' }} /></td></tr>
                      ))
                    ) : filteredHist.length ? filteredHist.map(r => {
                      const late = isLateRow(r)
                      const stText = histStatusText(r)
                      return (
                        <tr key={r.id} className={late ? 'is-late' : ''}>
                          <td className="hat-mono is-muted">{r.date}</td>
                          <td>
                            <div className="hat-worker">
                              <i className={late ? 'is-amber' : isPresentRow(r) ? 'is-sky' : 'is-red'} />
                              <button type="button" className="hat-link is-name" onClick={() => navigate(`/hr/employees/${r.worker_id}`)}>{r.worker_name || 'Unknown'}</button>
                            </div>
                          </td>
                          <td className="hat-mono">
                            {fmtClockShort(r.punch_in_time)}
                            {r.has_selfie && <span className="hat-selfie-chip"><span className="material-symbols-outlined" aria-hidden="true">photo_camera</span>Punch-in selfie</span>}
                          </td>
                          <td className="hat-mono is-muted">{fmtClockShort(r.punch_out_time)}</td>
                          <td className="is-right"><span className={`hat-pill ${histStatusCls(r)}`}>{stText}</span></td>
                        </tr>
                      )
                    }) : (
                      <tr><td colSpan={5}><div className="hat-empty">No attendance history matches these filters.</div></td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {histMode === 'detail' && matrix && (
              <div className="hat-matrix-wrap">
                <div className="hat-matrix-legend">
                  <span className="hat-sub">{matrix.label} · Daily In / Out Matrix</span>
                  <div>
                    <span><i className="is-sky" />Present (In ≤ 10:00)</span>
                    <span><i className="is-amber" />Late (&gt; 10:00)</span>
                    <span><i className="is-red" />Absent (A)</span>
                    <span><i className="is-gray" />Sunday</span>
                  </div>
                </div>
                <div className="hat-matrix-scroll">
                  <table className="hat-matrix">
                    <thead>
                      <tr>
                        <th className="is-sticky">NAME</th>
                        <th>IN/OUT</th>
                        {matrix.days.map(d => (
                          <th key={d.day} className={d.isSun ? 'is-sun' : ''}>
                            <span>{pad2(d.day)}</span><em>{d.dow}</em>
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {matrix.workers.length ? matrix.workers.map(w => (
                        <FragmentRow key={w.key} w={w} days={matrix.days} onOpen={(id) => navigate(`/hr/employees/${id}`)} />
                      )) : (
                        <tr><td colSpan={2 + matrix.days.length}><div className="hat-empty">No workers match these filters.</div></td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  )
}

function FragmentRow({ w, days, onOpen }) {
  return (
    <>
      <tr className="hat-matrix-row">
        <td rowSpan={2} className="is-sticky is-name">
          <button type="button" className="hat-link is-name" onClick={() => onOpen?.(w.key)}>{w.name}</button>
        </td>
        <td className="hat-matrix-lbl">In</td>
        {days.map(d => {
          const r = w.days[d.day]
          const st = String(r?.status || '').toLowerCase()
          if (!r) return <td key={d.day} className={d.isSun ? 'is-sun' : 'is-blank'} />
          if (st === 'absent' || st === 'leave') return <td key={d.day} className="is-absent">{st === 'leave' ? 'L' : 'A'}</td>
          const t = fmtTime12(r.punch_in_time)
          const late = isLateRow(r)
          return <td key={d.day} className={`${late ? 'is-late-cell' : 'is-in-cell'}${d.isSun ? ' is-sun' : ''}`}>{t === '—' ? '' : t}</td>
        })}
      </tr>
      <tr className="hat-matrix-row is-out">
        <td className="hat-matrix-lbl">Out</td>
        {days.map(d => {
          const r = w.days[d.day]
          const st = String(r?.status || '').toLowerCase()
          if (!r) return <td key={d.day} className={d.isSun ? 'is-sun' : 'is-blank'} />
          if (st === 'absent' || st === 'leave') return <td key={d.day} className="is-absent-out" />
          const t = fmtTime12(r.punch_out_time)
          return <td key={d.day} className={`is-out-cell${d.isSun ? ' is-sun' : ''}`}>{t === '—' ? '' : t}</td>
        })}
      </tr>
    </>
  )
}
