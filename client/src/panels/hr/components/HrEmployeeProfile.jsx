import { useState, useEffect, useMemo, useCallback } from 'react'
import { useHR } from '../store'
import { api } from '../../../api/auth'
import { deptLabel } from '../../../lib/labels'
import './hrEmployeeProfile.css'

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const pad2 = (n) => String(n).padStart(2, '0')
const IST_OFFSET = 5.5 * 60 * 60 * 1000
const inr = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`

// ISO timestamp -> "10:04 AM" in IST (backend stores IST wall-clock in UTC fields)
const fmtTime12 = (iso) => {
  if (!iso) return '—'
  const d = new Date(iso)
  if (isNaN(d.getTime())) return '—'
  const ist = new Date(d.getTime() + IST_OFFSET)
  const h24 = ist.getUTCHours()
  const h = h24 % 12 || 12
  return `${h}:${pad2(ist.getUTCMinutes())} ${h24 < 12 ? 'AM' : 'PM'}`
}

// "10:04 AM" / "10:04" / "1004" -> "HH:mm"
const parseTime = (raw) => {
  const s = String(raw || '').trim().toUpperCase()
  if (!s || s === '—' || s === '-' || s === '--:--') return ''
  const m = s.match(/^(\d{1,2})(?:[:.]?(\d{2}))?\s*(AM|PM)?$/)
  if (!m) return ''
  let h = Number(m[1])
  const mi = Number(m[2] || 0)
  const ap = m[3]
  if (ap === 'AM') { if (h === 12) h = 0 }
  else if (ap === 'PM') { if (h < 12) h += 12 }
  else if (h > 23) return ''
  if (h > 23 || mi > 59) return ''
  return `${pad2(h)}:${pad2(mi)}`
}
const hhmmToIso = (dateStr, hhmm) => {
  if (!hhmm) return null
  const [hh, mm] = hhmm.split(':').map(Number)
  const [y, m, d] = dateStr.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d) - IST_OFFSET + ((hh * 60 + mm) * 60000)).toISOString()
}

const monthLabel = (key) => {
  const [y, m] = String(key || '').split('-').map(Number)
  return m ? `${MONTHS[m - 1]} ${y}` : '—'
}
const fmtDate = (v) => {
  if (!v) return '—'
  const d = new Date(String(v).length === 10 ? `${v}T00:00:00` : v)
  return isNaN(d.getTime()) ? '—' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}
const initialsOf = (name) => String(name || '').trim().split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase()

const TABS = [
  { key: 'overview', label: 'Overview' },
  { key: 'attendance', label: 'Attendance' },
  { key: 'salary', label: 'Salary' },
  { key: 'leaves', label: 'Leaves' },
  { key: 'loans', label: 'Loans & Advances' },
  { key: 'settings', label: 'Settings' },
]

export default function HrEmployeeProfile({ workerId, onBack, onOpenFull, onOffboard }) {
  const { fetchWorkerById, fetchNGOs, updateWorker, fetchWorkerSalaries, addWorkerSalary, updateWorkerSalary, fetchWorkerLoans, fetchLeaves, fetchWorkerTargetForMonth, fetchIncentiveSummary, fetchWorkerAchievements, setAchievement, fetchWorkerPeopleAllocations, fetchWorkerSalaryAlloc, generateWorkerSalaryAlloc } = useHR()
  const [worker, setWorker] = useState(null)
  const [ngos, setNgos] = useState([])
  const [salaries, setSalaries] = useState([])
  const [loans, setLoans] = useState([])
  const [leaves, setLeaves] = useState([])
  const [achs, setAchs] = useState([])
  const [target, setTarget] = useState(null)
  const [incSummary, setIncSummary] = useState(null)
  const [peopleAllocs, setPeopleAllocs] = useState([])
  const [salaryAllocs, setSalaryAllocs] = useState([])
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState('')
  const [tab, setTab] = useState('overview')

  const nowIst = new Date(Date.now() + IST_OFFSET)
  const [viewMonth, setViewMonth] = useState({ y: nowIst.getUTCFullYear(), m: nowIst.getUTCMonth() })
  const monthKey = `${viewMonth.y}-${pad2(viewMonth.m + 1)}`
  const monthStart = `${monthKey}-01`

  const [attRows, setAttRows] = useState([])
  const [attLoading, setAttLoading] = useState(true)
  const [selectedDate, setSelectedDate] = useState(() => `${nowIst.getUTCFullYear()}-${pad2(nowIst.getUTCMonth() + 1)}-${pad2(nowIst.getUTCDate())}`)
  const [punchInDraft, setPunchInDraft] = useState('—')
  const [punchOutDraft, setPunchOutDraft] = useState('—')
  const [punchBusy, setPunchBusy] = useState(false)
  const [punchMsg, setPunchMsg] = useState('')

  const [revealed, setRevealed] = useState(false)
  const [addSalary, setAddSalary] = useState({ amount: '', month: `${nowIst.getUTCFullYear()}-${pad2(nowIst.getUTCMonth() + 1)}` })
  const [salaryBusy, setSalaryBusy] = useState(false)
  const [salaryMsg, setSalaryMsg] = useState('')
  const [shiftStart, setShiftStart] = useState('')
  const [shiftEnd, setShiftEnd] = useState('')
  const [shiftMsg, setShiftMsg] = useState('')
  const [shiftBusy, setShiftBusy] = useState(false)

  useEffect(() => {
    let alive = true
    setLoading(true)
    Promise.all([
      fetchWorkerById(workerId),
      fetchNGOs().catch(() => []),
      fetchWorkerSalaries(workerId).catch(() => []),
      fetchWorkerLoans(workerId).catch(() => []),
      fetchLeaves().catch(() => []),
      fetchWorkerPeopleAllocations(workerId).catch(() => []),
    ]).then(([w, ng, sal, ln, lv, pa]) => {
      if (!alive) return
      setWorker(w)
      setNgos(ng || [])
      setSalaries(sal || [])
      setLoans(ln || [])
      setLeaves((lv || []).filter(l => l.worker_id === workerId))
      setPeopleAllocs(pa || [])
      setShiftStart(w?.shift_start_time || '')
      setShiftEnd(w?.shift_end_time || '')
    }).catch(e => { if (alive) setErr(e.message) }).finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [workerId]) // eslint-disable-line react-hooks/exhaustive-deps

  const loadAttendance = useCallback(() => {
    setAttLoading(true)
    return api(`/attendance/worker/${workerId}?month=${monthKey}`, { _prefix: 'ucs' })
      .then(rows => setAttRows(Array.isArray(rows) ? rows : []))
      .catch(() => setAttRows([]))
      .finally(() => setAttLoading(false))
  }, [workerId, monthKey])

  useEffect(() => { loadAttendance() }, [loadAttendance])

  // Reset the selected day when switching months (today if current month, else 1st)
  useEffect(() => {
    const isCurrent = viewMonth.y === nowIst.getUTCFullYear() && viewMonth.m === nowIst.getUTCMonth()
    setSelectedDate(`${viewMonth.y}-${pad2(viewMonth.m + 1)}-${pad2(isCurrent ? nowIst.getUTCDate() : 1)}`)
    setPunchMsg('')
  }, [viewMonth]) // eslint-disable-line react-hooks/exhaustive-deps

  // Salary-tab extras for the viewed month
  useEffect(() => {
    if (!worker) return
    let alive = true
    fetchWorkerTargetForMonth(workerId, monthStart).then(t => { if (alive) setTarget(t || null) }).catch(() => {})
    fetchIncentiveSummary(workerId, monthStart).then(s => { if (alive) setIncSummary(s || null) }).catch(() => {})
    fetchWorkerAchievements(workerId, monthStart).then(a => { if (alive) setAchs(Array.isArray(a) ? a : []) }).catch(() => {})
    fetchWorkerSalaryAlloc(workerId, monthStart).then(r => { if (alive) setSalaryAllocs(r?.allocations || []) }).catch(() => {})
    return () => { alive = false }
  }, [worker, workerId, monthStart]) // eslint-disable-line react-hooks/exhaustive-deps

  const daysInMonth = new Date(viewMonth.y, viewMonth.m + 1, 0).getDate()
  const firstDow = new Date(viewMonth.y, viewMonth.m, 1).getDay()

  const recByDate = useMemo(() => {
    const map = {}
    attRows.forEach(r => { map[r.date] = r })
    return map
  }, [attRows])

  const stats = useMemo(() => {
    let present = 0, onTime = 0, lateMin = 0, sundayAttended = 0, absent = 0
    let sundays = 0
    for (let d = 1; d <= daysInMonth; d++) {
      const dt = new Date(viewMonth.y, viewMonth.m, d)
      const isSun = dt.getDay() === 0
      if (isSun) sundays++
      const key = `${viewMonth.y}-${pad2(viewMonth.m + 1)}-${pad2(d)}`
      const rec = recByDate[key]
      if (!rec) continue
      const st = String(rec.status || '').toLowerCase()
      if (st === 'present' || st === 'late') {
        present += 1
        if (isSun) sundayAttended++
        if (st === 'present' && !(Number(rec.late_minutes) > 0)) onTime++
      } else if (st === 'half-day') present += 0.5
      else if (st === 'absent') absent++
      lateMin += Number(rec.late_minutes) || 0
    }
    return { present, onTime, lateMin, sundayAttended, sundays, absent }
  }, [recByDate, daysInMonth, viewMonth])

  const selectedRec = recByDate[selectedDate] || null
  useEffect(() => {
    setPunchInDraft(selectedRec?.punch_in_time ? fmtTime12(selectedRec.punch_in_time) : '—')
    setPunchOutDraft(selectedRec?.punch_out_time ? fmtTime12(selectedRec.punch_out_time) : '—')
    setPunchMsg('')
  }, [selectedDate, selectedRec]) // eslint-disable-line react-hooks/exhaustive-deps

  const savePunch = async () => {
    const inHHmm = parseTime(punchInDraft)
    const outHHmm = parseTime(punchOutDraft)
    if (punchInDraft !== '—' && punchInDraft.trim() && !inHHmm) { setPunchMsg('Punch In must look like 10:04 AM'); return }
    setPunchBusy(true); setPunchMsg('')
    try {
      const body = {
        punch_in_time: inHHmm ? hhmmToIso(selectedDate, inHHmm) : null,
        punch_out_time: outHHmm ? hhmmToIso(selectedDate, outHHmm) : null,
      }
      if (selectedRec?.id) {
        await api(`/attendance/${selectedRec.id}`, { method: 'PUT', body: JSON.stringify(body), _prefix: 'ucs' })
      } else {
        if (!body.punch_in_time) throw new Error('Enter a Punch In time to add a record')
        await api('/attendance', { method: 'POST', body: JSON.stringify({ worker_id: workerId, date: selectedDate, status: 'present', ...body }), _prefix: 'ucs' })
      }
      await loadAttendance()
      setPunchMsg('Punch updated')
    } catch (e) {
      setPunchMsg(e.message || 'Could not update punch')
    } finally {
      setPunchBusy(false)
    }
  }

  // Salary calculations for the viewed month
  const sortedSalaries = useMemo(() => [...salaries].sort((a, b) => String(b.from_month || '').localeCompare(String(a.from_month || ''))), [salaries])
  const activeSalary = useMemo(() => sortedSalaries.find(s =>
    String(s.from_month || '').slice(0, 7) <= monthKey && (!s.to_month || String(s.to_month).slice(0, 7) >= monthKey)
  ) || sortedSalaries[0] || null, [sortedSalaries, monthKey])
  const monthlySalary = Number(activeSalary?.salary) || 0
  const perDay = daysInMonth > 0 ? Math.round(monthlySalary / daysInMonth) : 0
  const joinDate = worker?.date_of_joining || worker?.created_at
  const monthsEmployed = (() => {
    if (!joinDate) return 12
    const jd = new Date(joinDate)
    if (isNaN(jd.getTime())) return 12
    const diff = (nowIst.getUTCFullYear() - jd.getFullYear()) * 12 + (nowIst.getUTCMonth() - jd.getMonth())
    return Math.max(0, diff + 1)
  })()
  const joinDeductionDays = monthsEmployed <= 3 ? 1.5 : 0
  const graceLimit = Number(worker?.late_grace_minutes ?? 180)
  const lateDeductionDays = stats.lateMin > graceLimit ? Math.floor((stats.lateMin - graceLimit) / 60) : 0
  const paidDays = Math.max(0, daysInMonth - stats.absent - lateDeductionDays - joinDeductionDays)
  const salaryDue = Math.max(0, Math.round(perDay * paidDays))
  const incentiveAki = Number(incSummary?.incentiveAKI ?? incSummary?.aki ?? 0) || 0
  const incentiveMonthly = Number(incSummary?.incentiveMonthly ?? incSummary?.monthly ?? 0) || 0
  const totalDue = salaryDue + incentiveAki + incentiveMonthly
  const paidDaysPct = daysInMonth ? Math.min(100, Math.round((paidDays / daysInMonth) * 100)) : 0
  const salaryReleased = !!activeSalary?.paid_at
  const mask = (val, text = '₹ ••••••') => (revealed ? inr(val) : text)

  const akiByDay = useMemo(() => {
    const map = {}
    ;(achs || []).forEach(a => {
      const sum = Number(a.incentive ?? a.aki_amount ?? a.amount ?? a.value ?? 0) || 0
      const date = String(a.date || a.achievement_date || a.day || '').slice(0, 10)
      if (date && sum) map[Number(date.slice(8, 10))] = sum
    })
    return map
  }, [achs])

  const saveShift = async () => {
    setShiftBusy(true); setShiftMsg('')
    try {
      await updateWorker(workerId, { shift_start_time: shiftStart || null, shift_end_time: shiftEnd || null })
      const w = await fetchWorkerById(workerId)
      setWorker(w)
      setShiftMsg('Shift settings saved')
    } catch (e) { setShiftMsg(e.message || 'Could not save shift') } finally { setShiftBusy(false) }
  }

  const submitAddSalary = async () => {
    const amount = Number(addSalary.amount)
    if (!amount || amount <= 0) { setSalaryMsg('Enter a valid salary amount'); return }
    if (!addSalary.month) { setSalaryMsg('Pick a salary from month'); return }
    setSalaryBusy(true); setSalaryMsg('')
    try {
      const from_month = `${addSalary.month}-01`
      const asc = [...salaries].sort((a, b) => String(a.from_month).localeCompare(String(b.from_month)))
      const next = asc.find(s => String(s.from_month) > from_month)
      const prev = [...asc].reverse().find(s => String(s.from_month) < from_month)
      const prevMonthOf = (ymd) => { const d = new Date(ymd); d.setDate(0); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-01` }
      const to_month = next ? prevMonthOf(next.from_month) : null
      if (prev && (!prev.to_month || String(prev.to_month) > prevMonthOf(from_month))) {
        await updateWorkerSalary(prev.id, { to_month: prevMonthOf(from_month) })
      }
      const res = await addWorkerSalary({ worker_id: workerId, salary: amount, from_month, to_month })
      setSalaries(p => [...p, res.record])
      setAddSalary(f => ({ ...f, amount: '' }))
      setSalaryMsg('Salary added')
    } catch (e) { setSalaryMsg(e.message || 'Could not add salary') } finally { setSalaryBusy(false) }
  }

  const deleteSalary = async (row) => {
    if (!window.confirm(`Delete salary record of ${inr(row.salary)} from ${monthLabel(row.from_month)}?`)) return
    try {
      await api(`/salary/${row.id}`, { method: 'DELETE', _prefix: 'ucs' })
      setSalaries(p => p.filter(s => s.id !== row.id))
    } catch (e) { alert(e.message || 'Could not delete salary record') }
  }

  const generateAlloc = async () => {
    try {
      await generateWorkerSalaryAlloc(workerId, monthStart)
      const r = await fetchWorkerSalaryAlloc(workerId, monthStart)
      setSalaryAllocs(r?.allocations || [])
    } catch (e) { alert(e.message || 'Could not generate allocation') }
  }

  const editAchievement = async (day) => {
    const key = `${monthKey}-${pad2(day)}`
    const current = akiByDay[day] || ''
    const raw = window.prompt(`AKI amount for ${day} ${MONTHS[viewMonth.m]} ${viewMonth.y}`, current)
    if (raw === null) return
    const amount = Number(raw)
    if (!Number.isFinite(amount) || amount < 0) return
    try {
      await setAchievement(workerId, key, amount)
      const a = await fetchWorkerAchievements(workerId, monthStart)
      setAchs(Array.isArray(a) ? a : [])
    } catch (e) { alert(e.message || 'Could not save AKI') }
  }

  if (err) return <div className="hep-page"><div className="hep-err">{err}</div></div>
  if (loading || !worker) {
    return (
      <div className="hep-page" aria-busy="true" aria-label="Loading volunteer profile">
        <div className="hep-skel-hero">
          <span className="hep-sk" style={{ width: 64, height: 64, borderRadius: 12 }} />
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <span className="hep-sk" style={{ width: 220, height: 24 }} />
            <span className="hep-sk" style={{ width: 320, height: 12 }} />
          </div>
          <span className="hep-sk" style={{ width: 280, height: 62, borderRadius: 12 }} />
        </div>
        <div className="hep-skel-grid">
          {[0, 1, 2].map(i => <div key={i} className="hep-card"><span className="hep-sk" style={{ width: '60%', height: 16 }} /><span className="hep-sk" style={{ width: '100%', height: 140, borderRadius: 10 }} /></div>)}
        </div>
      </div>
    )
  }

  const ngoName = ngos.find(n => n.id === worker.ngo_id)?.name || '—'
  const statusLabel = worker.employment_status === 'absconded' ? 'Absconded' : worker.employment_status === 'offboarded' ? 'Offboarded' : worker.is_active === false ? 'Inactive' : 'Active'
  const statusCls = statusLabel === 'Active' ? 'is-sky' : statusLabel === 'Absconded' ? 'is-amber' : 'is-red'
  const tabsToShow = TABS
  const aadharPan = [worker.aadhar_number, worker.pan_number].filter(Boolean).join(' / ') || '—'
  const addressLine = [worker.city, worker.state].filter(Boolean).join(', ') || '—'
  const docsOk = !!worker.documents_submitted
  const peoplePct = peopleAllocs.reduce((s, a) => s + (Number(a.pct) || 0), 0)

  return (
    <div className="hep-page">
      {/* Contextual header */}
      <header className="hep-topbar">
        <button type="button" className="hep-btn" onClick={onBack}>
          <span className="material-symbols-outlined" aria-hidden="true">arrow_back</span>
          <span>Back to Volunteers</span>
        </button>
        <div className="hep-topbar-actions">
          <button type="button" className="hep-btn" onClick={onOpenFull}>
            <span className="material-symbols-outlined" aria-hidden="true">edit_square</span>
            <span>Edit Profile</span>
          </button>
          <button type="button" className="hep-icon-btn is-danger" aria-label="Delete volunteer" title="Offboard / delete volunteer" onClick={onOffboard}>
            <span className="material-symbols-outlined" aria-hidden="true">delete</span>
          </button>
        </div>
      </header>

      {/* Hero banner */}
      <section className="hep-hero" aria-label="Volunteer summary">
        <div className="hep-hero-left">
          <div className="hep-hero-avatar">{initialsOf(worker.name) || '?'}</div>
          <div className="hep-hero-copy">
            <div className="hep-hero-title-row">
              <h1>{worker.name}</h1>
              <span className={`hep-pill ${statusCls}`}>{statusLabel}</span>
              <span className="hep-pill is-neutral">{deptLabel(worker.department) || '—'} · {ngoName}</span>
              <span className={`hep-pill ${docsOk ? 'is-green' : 'is-red'}`}>{docsOk ? 'Docs Submitted' : 'Docs Missing'}</span>
            </div>
            <div className="hep-hero-meta">
              <span><span className="material-symbols-outlined" aria-hidden="true">mail</span>{worker.email || '—'}</span>
              <span><span className="material-symbols-outlined" aria-hidden="true">call</span>{worker.phone || '—'}</span>
              <span><span className="material-symbols-outlined" aria-hidden="true">calendar_today</span>Joined {fmtDate(worker.date_of_joining || worker.created_at)}</span>
            </div>
          </div>
        </div>
        <div className="hep-hero-kpis">
          <div className="hep-hero-kpi">
            <span className="hep-lbl">ATTENDANCE</span>
            <b className="is-primary">{stats.present.toFixed(stats.present % 1 ? 1 : 0)} / {daysInMonth}d</b>
          </div>
          <div className="hep-hero-kpi">
            <span className="hep-lbl">LATE ({MONTHS_SHORT[viewMonth.m].toUpperCase()})</span>
            <b className="is-amber">{stats.lateMin} min</b>
          </div>
          <div className="hep-hero-kpi is-sky">
            <span className="hep-lbl">PAYROLL</span>
            <b className="is-sky">{salaryReleased ? 'Released' : 'Pending'}</b>
          </div>
        </div>
      </section>

      {/* Tabs */}
      <section className="hep-tabs-wrap">
        <div className="hep-tabs" role="tablist" aria-label="Volunteer profile sections">
          {tabsToShow.map(t => (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={tab === t.key}
              className={tab === t.key ? 'is-active' : ''}
              onClick={() => setTab(t.key)}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* OVERVIEW */}
        {tab === 'overview' && (
          <div className="hep-tab-panel">
            <div className="hep-grid-3">
              <div className="hep-card">
                <div className="hep-card-head">
                  <h2>Account &amp; Role</h2>
                  <span className="material-symbols-outlined" aria-hidden="true">badge</span>
                </div>
                <div className="hep-kv-list">
                  <div className="hep-kv"><span>Login ID</span><b className="hep-mono">{worker.login_id || '—'}</b></div>
                  <div className="hep-kv"><span>Department</span><b>{deptLabel(worker.department) || '—'}</b></div>
                  <div className="hep-kv"><span>NGO Client</span><b>{ngoName}</b></div>
                  <div className="hep-kv"><span>Team</span><span className="is-muted">{worker.team || 'No Team'}</span></div>
                  <div className="hep-kv"><span>Joining Date</span><b className="hep-mono">{worker.created_at ? new Date(worker.created_at).toLocaleDateString('en-US') : '—'}</b></div>
                </div>
              </div>

              <div className="hep-card">
                <div className="hep-card-head">
                  <h2>Personal &amp; KYC</h2>
                  <span className="material-symbols-outlined" aria-hidden="true">person</span>
                </div>
                <div className="hep-kv-list">
                  <div className="hep-kv"><span>Gender</span><span>{worker.gender || '—'}</span></div>
                  <div className="hep-kv"><span>Date of Birth</span><b className="hep-mono">{worker.dob || '—'}</b></div>
                  <div className="hep-kv"><span>Father / Husband</span><span>{worker.father_husband_name || '—'}</span></div>
                  <div className="hep-kv"><span>Marital Status</span><span>{worker.marital_status || '—'}</span></div>
                  <div className="hep-kv"><span>Aadhar / PAN</span><b className="hep-mono">{aadharPan}</b></div>
                </div>
              </div>

              <div className="hep-card">
                <div className="hep-card-head">
                  <h2>Address &amp; Contact</h2>
                  <span className="material-symbols-outlined" aria-hidden="true">location_on</span>
                </div>
                <div className="hep-kv-list">
                  <div className="hep-kv"><span>City &amp; State</span><span>{addressLine}</span></div>
                  <div className="hep-kv"><span>Pincode</span><b className="hep-mono">{worker.pincode || '—'}</b></div>
                  <div className="hep-kv"><span>Alternate Phone</span><span className={worker.alternate_phone ? '' : 'is-muted'}>{worker.alternate_phone || '—'}</span></div>
                  <div className="hep-kv is-col"><span>Permanent Address</span><span>{worker.permanent_address || worker.address || '—'}</span></div>
                </div>
              </div>
            </div>

            <div className="hep-grid-2">
              <div className="hep-card hep-snapshot">
                <div className="hep-card-head">
                  <div>
                    <h3>{monthLabel(monthKey)} Attendance</h3>
                    <span className="hep-sub">Within {graceLimit} min monthly grace window</span>
                  </div>
                  <button type="button" className="hep-link" onClick={() => setTab('attendance')}>View Calendar →</button>
                </div>
                <div className="hep-mini-grid">
                  <div className="hep-mini-tile"><b>{stats.present.toFixed(1)}d</b><span>Present</span></div>
                  <div className="hep-mini-tile"><b>{stats.sundays} / {stats.sundays}</b><span>Sundays Paid</span></div>
                  <div className="hep-mini-tile is-amber"><b>{stats.lateMin}m</b><span>Late Minutes</span></div>
                </div>
              </div>

              <div className="hep-card hep-snapshot">
                <div className="hep-card-head">
                  <div>
                    <h3>Bank &amp; Payroll Status</h3>
                    <span className="hep-sub">{monthLabel(monthKey)} cycle {salaryReleased ? 'released' : 'pending'} · {paidDays}d paid days</span>
                  </div>
                  <button type="button" className="hep-link" onClick={() => setTab('salary')}>Open Salary →</button>
                </div>
                <div className="hep-bank-box">
                  <div>
                    <b>Bank Details</b>
                    <span>{worker.account_number && worker.ifsc_code ? `${worker.bank_name || 'Bank'} · ${worker.account_number}` : 'Account & IFSC not submitted yet'}</span>
                  </div>
                  <span className={`hep-pill ${worker.account_number && worker.ifsc_code ? 'is-green' : 'is-amber'}`}>
                    {worker.account_number && worker.ifsc_code ? 'Verified' : 'Pending KYC'}
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ATTENDANCE */}
        {tab === 'attendance' && (
          <div className="hep-tab-panel">
            <div className="hep-att-stats">
              <div className="hep-att-stat">
                <span className="hep-lbl">PRESENT DAYS</span>
                <div><b className="is-primary">{stats.present.toFixed(1)}d</b><span>of {daysInMonth}d</span></div>
              </div>
              <div className="hep-att-stat">
                <span className="hep-lbl">ON-TIME PUNCHES</span>
                <div><b className="is-sky">{stats.onTime}d</b><span>≤ 10:00 AM</span></div>
              </div>
              <div className="hep-att-stat is-amber">
                <span className="hep-lbl">LATE THIS MONTH</span>
                <div><b className="is-amber">{stats.lateMin} min</b><span>{graceLimit}m grace</span></div>
              </div>
              <div className="hep-att-stat">
                <span className="hep-lbl">SUNDAYS PAID</span>
                <div><b>{stats.sundays} / {stats.sundays}</b><span>{stats.sundayAttended} attended</span></div>
              </div>
            </div>

            <div className="hep-card hep-cal-card">
              <div className="hep-cal-head">
                <div className="hep-cal-nav">
                  <button type="button" className="hep-icon-btn" aria-label="Previous month" onClick={() => setViewMonth(v => v.m === 0 ? { y: v.y - 1, m: 11 } : { y: v.y, m: v.m - 1 })}>
                    <span className="material-symbols-outlined" aria-hidden="true">chevron_left</span>
                  </button>
                  <h2>{monthLabel(monthKey)}</h2>
                  <button type="button" className="hep-icon-btn" aria-label="Next month" onClick={() => setViewMonth(v => v.m === 11 ? { y: v.y + 1, m: 0 } : { y: v.y, m: v.m + 1 })}>
                    <span className="material-symbols-outlined" aria-hidden="true">chevron_right</span>
                  </button>
                </div>
                <div className="hep-cal-legend">
                  <span className="hep-pill is-sky">On Time</span>
                  <span className="hep-pill is-amber">Late</span>
                  <span className="hep-pill is-neutral">Week Off / No Punch</span>
                </div>
              </div>

              <div className="hep-att-dow">
                {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(d => <span key={d}>{d}</span>)}
              </div>
              <div className="hep-att-grid">
                {Array.from({ length: firstDow }).map((_, i) => <span key={`e${i}`} className="hep-att-blank" />)}
                {Array.from({ length: daysInMonth }).map((_, i) => {
                  const day = i + 1
                  const key = `${viewMonth.y}-${pad2(viewMonth.m + 1)}-${pad2(day)}`
                  const rec = recByDate[key]
                  const st = String(rec?.status || '').toLowerCase()
                  const isLate = st === 'late' || Number(rec?.late_minutes) > 0
                  const isPresent = st === 'present' || st === 'late' || st === 'half-day'
                  const tone = isPresent ? (isLate ? 'is-late' : 'is-ontime') : 'is-off'
                  const selected = key === selectedDate
                  return (
                    <button
                      type="button"
                      key={key}
                      className={`hep-att-cell ${tone}${selected ? ' is-selected' : ''}`}
                      onClick={() => setSelectedDate(key)}
                    >
                      <span className="hep-att-day">{day}</span>
                      {isPresent ? (
                        <span className="hep-att-times">
                          <span>IN {fmtTime12(rec.punch_in_time)}</span>
                          <span>OUT {fmtTime12(rec.punch_out_time)}</span>
                        </span>
                      ) : <span className="hep-att-off">{rec ? (st === 'absent' ? 'Absent' : st === 'leave' ? 'Leave' : '—') : '—'}</span>}
                    </button>
                  )
                })}
              </div>
              {attLoading && <span className="hep-sub">Loading attendance…</span>}
            </div>

            <div className="hep-card hep-day-card">
              <div className="hep-day-copy">
                <div className="hep-day-top">
                  <span className="hep-lbl">SELECTED DAY</span>
                  <span className={`hep-pill ${Number(selectedRec?.late_minutes) > 0 ? 'is-amber' : selectedRec ? 'is-sky' : 'is-neutral'}`}>
                    {Number(selectedRec?.late_minutes) > 0 ? `Late (+${selectedRec.late_minutes} min)` : selectedRec ? (String(selectedRec.status) === 'present' ? 'On Time' : String(selectedRec.status || 'Recorded')) : 'No Punch'}
                  </span>
                </div>
                <h3>{selectedDate ? fmtDate(selectedDate) : '—'}</h3>
                <p>Shift: {worker.shift_start_time || '10:00'} – {worker.shift_end_time || '19:00'} · Click any date above to inspect or adjust punch times.</p>
              </div>
              <div className="hep-punch-form">
                <label>
                  <span className="hep-lbl">Punch In</span>
                  <input value={punchInDraft} onChange={e => setPunchInDraft(e.target.value)} placeholder="10:04 AM" />
                </label>
                <label>
                  <span className="hep-lbl">Punch Out</span>
                  <input value={punchOutDraft} onChange={e => setPunchOutDraft(e.target.value)} placeholder="7:00 PM" />
                </label>
                <button type="button" className="hep-btn is-primary" onClick={savePunch} disabled={punchBusy}>
                  <span className="material-symbols-outlined" aria-hidden="true">check</span>
                  <span>{punchBusy ? 'Saving…' : 'Update Punch'}</span>
                </button>
              </div>
              {punchMsg && <span className="hep-sub">{punchMsg}</span>}
            </div>
          </div>
        )}

        {/* SALARY */}
        {tab === 'salary' && (
          <div className="hep-tab-panel">
            <div className="hep-card">
              <div className="hep-salary-head">
                <div className="hep-salary-title">
                  <h2>Salary</h2>
                  <span className={`hep-pill ${salaryReleased ? 'is-sky' : 'is-amber'}`}>{salaryReleased ? 'Released' : 'Pending'}</span>
                  <span className="hep-pill is-amber"><span className="material-symbols-outlined" aria-hidden="true">lock</span>Confidential</span>
                </div>
                <div className="hep-salary-actions">
                  <span className="hep-pill is-neutral">{monthLabel(monthKey)}</span>
                  <button type="button" className="hep-btn" onClick={() => setRevealed(v => !v)}>
                    <span className="material-symbols-outlined" aria-hidden="true">visibility</span>
                    <span>{revealed ? 'Hide Salary' : 'View / Update Salary'}</span>
                  </button>
                </div>
              </div>

              <div className="hep-salary-hero">
                <div className="hep-salary-total">
                  <div className="hep-ring" style={{ '--pct': paidDaysPct }}>
                    <span>{paidDaysPct}%</span>
                  </div>
                  <div>
                    <span className="hep-lbl">TOTAL DUE · {MONTHS_SHORT[viewMonth.m].toUpperCase()} {viewMonth.y}</span>
                    <b className="hep-total-val">{mask(totalDue)}</b>
                    <span className="hep-sub">{paidDays} paid days · {lateDeductionDays > 0 ? `${lateDeductionDays}d late deduction` : 'No late deduction'}</span>
                  </div>
                </div>
                <div className="hep-salary-breakdown">
                  <div className="hep-mini-grid is-four">
                    <div className="hep-mini-tile"><span>Available</span><b>{daysInMonth}d</b></div>
                    <div className="hep-mini-tile"><span>Present</span><b className="is-primary">{stats.present.toFixed(1)}d</b></div>
                    <div className="hep-mini-tile"><span>Sundays Paid</span><b>{stats.sundays} / {stats.sundays}d</b></div>
                    <div className="hep-mini-tile"><span>Deducted</span><b>{stats.absent + lateDeductionDays}d</b></div>
                  </div>
                  <div className="hep-salary-bar">
                    <span style={{ width: `${paidDaysPct}%`, background: '#1d4ed8' }} />
                    <span style={{ width: `${100 - paidDaysPct}%`, background: '#b45309' }} />
                  </div>
                </div>
              </div>

              <div className="hep-calc-section">
                <div className="hep-calc-head">
                  <span className="hep-lbl">PAYROLL CALCULATION BREAKDOWN</span>
                  <span className="hep-sub">Base days × per-day rate + incentives</span>
                </div>
                <div className="hep-calc-box">
                  <div className="hep-calc-row">
                    <div className="hep-calc-tile"><b className="is-primary">{daysInMonth}</b><span>Available Days</span></div>
                    <i>→</i>
                    <div className="hep-calc-tile"><b className="is-red">{stats.absent}</b><span>Absent Days</span></div>
                    <i>=</i>
                    <div className="hep-calc-tile is-soft"><b className="is-primary">{Math.max(0, daysInMonth - stats.absent)}</b><span>Paid Days</span></div>
                    <i>×</i>
                    <div className="hep-calc-tile"><b>{mask(perDay, '₹ XXX')}</b><span>Per Day Rate</span></div>
                    <i>→</i>
                    <div className="hep-calc-tile"><b>{lateDeductionDays}</b><span>Late Deduction</span></div>
                    <i>→</i>
                    <div className="hep-calc-tile is-amber"><b>-{joinDeductionDays}d</b><span>Join Deduction</span></div>
                  </div>
                  <div className="hep-calc-row is-second">
                    <div className="hep-calc-tile is-soft"><b className="is-primary">{mask(salaryDue)}</b><span>Salary Due</span></div>
                    <i>→</i>
                    <div className="hep-calc-tile"><b>+{mask(incentiveAki, '₹0')}</b><span>Incentive AKI</span></div>
                    <i>→</i>
                    <div className="hep-calc-tile"><b>+{mask(incentiveMonthly, '₹0')}</b><span>Incentive Monthly</span></div>
                    <i>=</i>
                    <div className="hep-calc-tile is-sky"><b>{mask(totalDue)}</b><span>Total Due</span></div>
                  </div>
                </div>
              </div>

              <div className="hep-rules">
                <div className="hep-rule is-amber">
                  <div>
                    <span className="hep-lbl">SUNDAY PAY</span>
                    <p>Total {stats.sundays} · Attended {stats.sundayAttended} · Paid {stats.sundays}</p>
                  </div>
                  <span className="hep-pill is-amber">{stats.sundays} / {stats.sundays} paid</span>
                </div>
                <div className="hep-rule is-sky">
                  <div>
                    <span className="hep-lbl">LATE GRACE WINDOW</span>
                    <p>{stats.lateMin} min late — {stats.lateMin <= graceLimit ? `within the ${graceLimit} min monthly grace window.` : `over the ${graceLimit} min grace window.`}</p>
                  </div>
                  <span className={`hep-pill ${lateDeductionDays > 0 ? 'is-red' : 'is-sky'}`}>{lateDeductionDays > 0 ? `-${lateDeductionDays}d` : 'No deduction'}</span>
                </div>
              </div>
            </div>

            {/* Salary History */}
            <div className="hep-card hep-table-card">
              <div className="hep-table-head"><h3>Salary History ({sortedSalaries.length} records)</h3></div>
              <div className="hep-table-wrap">
                <table className="hep-table">
                  <thead>
                    <tr><th>#</th><th>SALARY</th><th>FROM</th><th>TO</th><th /></tr>
                  </thead>
                  <tbody>
                    {sortedSalaries.map((s, i) => (
                      <tr key={s.id || i}>
                        <td className="hep-mono">{i + 1}</td>
                        <td><b>{mask(s.salary)}</b></td>
                        <td>{monthLabel(s.from_month)}</td>
                        <td className="is-muted">{s.to_month ? monthLabel(s.to_month) : '— (Current)'}</td>
                        <td className="is-right">
                          <button type="button" className="hep-icon-btn is-danger" aria-label="Delete salary record" onClick={() => deleteSalary(s)}>
                            <span className="material-symbols-outlined" aria-hidden="true">delete</span>
                          </button>
                        </td>
                      </tr>
                    ))}
                    {!sortedSalaries.length && <tr><td colSpan={5}><div className="hep-empty-line">No salary records.</div></td></tr>}
                  </tbody>
                </table>
              </div>
            </div>

            {/* FRO Target & Incentives */}
            <div className="hep-card">
              <div className="hep-card-head">
                <div>
                  <h3>FRO Target &amp; Incentives</h3>
                  <span className="hep-sub">{target?.target_amount ? `Monthly target ${inr(target.target_amount)}` : 'Monthly target not set'}</span>
                </div>
                <button type="button" className="hep-btn is-primary is-sm" onClick={onOpenFull}>Set Target</button>
              </div>
              <div className="hep-mini-grid is-three">
                <div className="hep-mini-tile"><b>{mask(incentiveAki)}</b><span className="hep-lbl">TOTAL AKI</span></div>
                <div className="hep-mini-tile"><b>{mask(incentiveMonthly)}</b><span className="hep-lbl">MONTHLY (10%)</span></div>
                <div className="hep-mini-tile"><b className="is-red">{inr(incentiveAki + incentiveMonthly)}</b><span className="hep-lbl">TOTAL INCENTIVE</span></div>
              </div>

              <div className="hep-aki-section">
                <span className="hep-lbl">DAILY ACHIEVEMENTS &amp; AKI</span>
                <div className="hep-att-dow">
                  {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(d => <span key={d}>{d}</span>)}
                </div>
                <div className="hep-aki-grid">
                  {Array.from({ length: firstDow }).map((_, i) => <span key={`e${i}`} className="hep-att-blank" />)}
                  {Array.from({ length: daysInMonth }).map((_, i) => {
                    const day = i + 1
                    const val = akiByDay[day]
                    return (
                      <button type="button" key={day} className={`hep-aki-cell${val ? ' is-earned' : ''}`} onClick={() => editAchievement(day)} title="Click to enter AKI amount">
                        <span>{day}</span>
                        <b>{val ? inr(val) : 'amt'}</b>
                      </button>
                    )
                  })}
                </div>
                <div className="hep-aki-legend">
                  <span><i className="is-earned" />AKI earned</span>
                  <span><i />No entry</span>
                  <span className="is-muted">Click any day to enter AKI amount</span>
                </div>
              </div>
            </div>

            {/* NGO Employment Split */}
            <div className="hep-card">
              <div className="hep-card-head">
                <h3>NGO Employment Split</h3>
                <div className="hep-inline-actions">
                  <span className="hep-pill is-neutral">{peopleAllocs.length} NGOs · {Math.round(peoplePct)}% allocated</span>
                  <button type="button" className="hep-btn is-sm" onClick={onOpenFull}>Edit</button>
                </div>
              </div>
              {peopleAllocs.length ? (
                <div className="hep-alloc-list">
                  {peopleAllocs.map(a => (
                    <div key={a.ngo_id} className="hep-alloc-row">
                      <span>{ngos.find(n => n.id === a.ngo_id)?.name || 'NGO'}</span>
                      <b className="hep-mono">{Number(a.pct) || 0}%</b>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="hep-dashed-box">No NGO employment split set. Assign the employee to one or more NGOs.</div>
              )}
            </div>

            {/* NGO Salary Allocation */}
            <div className="hep-card">
              <div className="hep-card-head">
                <h3>NGO Salary Allocation</h3>
                <div className="hep-inline-actions">
                  <span className="hep-pill is-neutral">{monthKey}</span>
                  <button type="button" className="hep-btn is-sm" onClick={generateAlloc}>Generate from Payroll</button>
                  <button type="button" className="hep-btn is-sm" onClick={onOpenFull}>Edit</button>
                </div>
              </div>
              {salaryAllocs.length ? (
                <div className="hep-alloc-list">
                  {salaryAllocs.map(a => (
                    <div key={a.ngo_id} className="hep-alloc-row">
                      <span>{ngos.find(n => n.id === a.ngo_id)?.name || 'NGO'}</span>
                      <b className="hep-mono">{inr(a.salary_portion)}</b>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="hep-dashed-box">No salary allocation for this month. Click <strong>Generate from Payroll</strong> to seed it from payroll, or edit to set amounts per NGO.</div>
              )}
            </div>

            {/* Add Salary */}
            <div className="hep-card">
              <div className="hep-card-head"><h3>Add Salary</h3></div>
              <div className="hep-add-salary">
                <label>
                  <span className="hep-lbl">SALARY AMOUNT</span>
                  <input type="number" min="0" placeholder="e.g. 25000" value={addSalary.amount} onChange={e => setAddSalary(f => ({ ...f, amount: e.target.value }))} />
                </label>
                <label>
                  <span className="hep-lbl">SALARY FROM MONTH</span>
                  <input type="month" value={addSalary.month} onChange={e => setAddSalary(f => ({ ...f, month: e.target.value }))} />
                </label>
                <button type="button" className="hep-btn is-primary" onClick={submitAddSalary} disabled={salaryBusy}>
                  {salaryBusy ? 'Adding…' : 'Add Salary'}
                </button>
              </div>
              {salaryMsg && <span className="hep-sub">{salaryMsg}</span>}
            </div>
          </div>
        )}

        {/* LEAVES */}
        {tab === 'leaves' && (
          <div className="hep-card">
            <h2>Leave History ({leaves.length} records)</h2>
            {leaves.length ? (
              <div className="hep-simple-list">
                {leaves.map(l => (
                  <div key={l.id} className="hep-simple-row">
                    <div>
                      <b>{String(l.type || 'Leave').replace(/_/g, ' ')}</b>
                      <span>{fmtDate(l.leave_date || l.start_date)}{l.end_date && l.end_date !== (l.leave_date || l.start_date) ? ` – ${fmtDate(l.end_date)}` : ''} · {l.reason || '—'}</span>
                    </div>
                    <span className={`hep-pill ${String(l.status).toLowerCase() === 'approved' ? 'is-sky' : String(l.status).toLowerCase() === 'rejected' ? 'is-red' : 'is-amber'}`}>
                      {String(l.status || 'pending')}
                    </span>
                  </div>
                ))}
              </div>
            ) : <div className="hep-dashed-box is-center">No leave records found.</div>}
          </div>
        )}

        {/* LOANS */}
        {tab === 'loans' && (
          <div className="hep-card">
            <h2>Loans &amp; Advances</h2>
            {loans.length ? (
              <div className="hep-simple-list">
                {loans.map(l => (
                  <div key={l.id} className="hep-simple-row">
                    <div>
                      <b>{inr(l.amount || l.loan_amount || 0)}</b>
                      <span>{l.reason || l.purpose || 'Loan'} · {fmtDate(l.created_at || l.date)}</span>
                    </div>
                    <span className={`hep-pill ${String(l.status).toLowerCase() === 'approved' || String(l.status).toLowerCase() === 'paid' ? 'is-sky' : String(l.status).toLowerCase() === 'rejected' ? 'is-red' : 'is-amber'}`}>
                      {String(l.status || 'pending')}
                    </span>
                  </div>
                ))}
              </div>
            ) : <div className="hep-dashed-box is-center">No loans or advances.</div>}
          </div>
        )}

        {/* SETTINGS */}
        {tab === 'settings' && (
          <div className="hep-card">
            <h2>Shift Settings</h2>
            <div className="hep-shift-current">
              <b>Current shift:</b> {worker.shift_start_time && worker.shift_end_time ? `${worker.shift_start_time} – ${worker.shift_end_time}` : '10:00 – 19:00 (Default — no override set)'}
            </div>
            <div className="hep-shift-grid">
              <label>
                <span className="hep-lbl">Override Start Time</span>
                <input type="time" value={shiftStart} onChange={e => setShiftStart(e.target.value)} />
              </label>
              <label>
                <span className="hep-lbl">Override End Time</span>
                <input type="time" value={shiftEnd} onChange={e => setShiftEnd(e.target.value)} />
              </label>
            </div>
            <p className="hep-sub">Leave blank to use the default shift timing (10:00 – 19:00). Late calculation and half-day detection will adjust to these timings.</p>
            <div className="hep-inline-actions">
              <button type="button" className="hep-btn is-primary" onClick={saveShift} disabled={shiftBusy}>{shiftBusy ? 'Saving…' : 'Save'}</button>
              {shiftMsg && <span className="hep-sub">{shiftMsg}</span>}
            </div>
          </div>
        )}
      </section>
    </div>
  )
}
