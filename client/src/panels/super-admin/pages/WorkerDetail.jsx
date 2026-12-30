import { useState, useEffect } from 'react'
import { api } from '../api/auth'
import AttendanceCalendar from './AttendanceCalendar'
import ResetPasswordModal from '../components/ResetPasswordModal'
import { deptLabel } from '../../../lib/labels'
import './workerDetailNew.css'

export default function WorkerDetail({ workerId, onBack }) {
  const [worker, setWorker] = useState(null)
  const [allocations, setAllocations] = useState([])
  const [salary, setSalary] = useState(null)
  const [ngos, setNgos] = useState([])
  const [err, setErr] = useState('')
  const [showReset, setShowReset] = useState(false)
  const [headBusy, setHeadBusy] = useState(false)
  const [headError, setHeadError] = useState('')

  const toggleDigitalHead = async () => {
    if (!worker) return
    const next = !worker.is_digital_head
    const label = next ? 'Make this worker the Digital Head?' : 'Remove Digital Head access from this worker?'
    if (!window.confirm(label)) return
    setHeadBusy(true)
    setHeadError('')
    try {
      const res = await api(`/workers/${worker.id}`, {
        method: 'PUT',
        body: JSON.stringify({ is_digital_head: next }),
      })
      setWorker((w) => ({ ...w, is_digital_head: next, ...(res?.worker?.is_digital_head !== undefined ? { is_digital_head: res.worker.is_digital_head } : {}) }))
    } catch (e) {
      setHeadError(e?.message || 'Could not update the Digital Head flag.')
    } finally {
      setHeadBusy(false)
    }
  }

  useEffect(() => {
    Promise.all([
      api(`/workers/${workerId}`),
      api(`/workers/${workerId}/allocations`),
      api(`/ngos`).catch((error) => { console.error('Error:', error.message); return [] }),
      api(`/salary/worker/${workerId}/allocations`).catch((error) => { console.error('Error:', error.message); }),
    ]).then(([w, a, n, s]) => {
      setWorker(w); setAllocations(a || []); setNgos(n || []); setSalary(s)
    }).catch(e => setErr(e.message))
  }, [workerId])

  if (err) return <div className="sa-vol-error">{err}</div>

  if (!worker) {
    return (
      <div className="sa-vol-detail-page">
        <div className="vd-skel-head" aria-hidden="true">
          <span className="vd-sk is-avatar" />
          <div className="vd-skel-head-copy">
            <span className="vd-sk" style={{ width: 150, height: 10 }} />
            <span className="vd-sk" style={{ width: 210, height: 22 }} />
            <span className="vd-sk" style={{ width: 280, height: 11 }} />
          </div>
          <div className="vd-skel-head-actions">
            <span className="vd-sk" style={{ width: 84, height: 36 }} />
            <span className="vd-sk" style={{ width: 140, height: 36 }} />
          </div>
        </div>
        <div className="vd-grid">
          <div className="vd-col">
            {[0, 1].map(card => (
              <div key={card} className="vd-card">
                <span className="vd-sk" style={{ width: 160, height: 14, marginBottom: 14 }} />
                {Array.from({ length: card === 0 ? 5 : 3 }).map((_, i) => (
                  <div key={i} style={{ display: 'flex', justifyContent: 'space-between', padding: '9px 0' }}>
                    <span className="vd-sk" style={{ width: 90, height: 10 }} />
                    <span className="vd-sk" style={{ width: 110, height: 11 }} />
                  </div>
                ))}
              </div>
            ))}
          </div>
          <div className="vd-col">
            <div className="vd-card">
              <span className="vd-sk" style={{ width: 190, height: 14, marginBottom: 14 }} />
              <span className="vd-sk" style={{ width: '100%', height: 46, display: 'block', marginBottom: 12 }} />
              <span className="vd-sk" style={{ width: '100%', height: 280, display: 'block' }} />
            </div>
            <div className="vd-card">
              <span className="vd-sk" style={{ width: 160, height: 14, marginBottom: 14 }} />
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12 }}>
                {[0, 1, 2].map(i => <span key={i} className="vd-sk" style={{ height: 78 }} />)}
              </div>
            </div>
          </div>
        </div>
      </div>
    )
  }

  const isActive = worker.is_active !== false
  const formatMoney = (v) => (v != null && v !== '' ? `₹${Number(v).toLocaleString('en-IN')}` : '₹0')
  const initials = (worker.name || '?').trim().split(/\s+/).map(w => w[0]).slice(0, 2).join('').toUpperCase()

  const allocatedNgoIds = new Set(allocations.map(a => a.ngo_id))
  const ngoText = ngos.filter(n => allocatedNgoIds.has(n.id)).map(n => n.name).join(', ')
  const deptText = deptLabel(worker.department) || '—'
  const ngoLabel = ngoText || '—'

  const infoRows = [
    { label: 'Login ID', value: worker.login_id, code: true },
    { label: 'Phone', value: worker.phone },
    { label: 'Date of Birth', value: worker.dob },
    { label: 'Salary', value: formatMoney(worker.salary) },
    { label: 'Joined On', value: worker.created_at ? new Date(worker.created_at).toLocaleDateString() : null },
  ]

  const totalSalary = formatMoney(salary?.totalSalary)
  const perDay = formatMoney(salary?.perDay)
  const daysInMonth = salary?.daysInMonth || '—'
  const salaryMonthLabel = new Date().toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })
  const isFro = worker.department?.toLowerCase() === 'fro'

  return (
    <div className="sa-vol-detail-page">
      <header className="vd-head">
        <div className="vd-head-left">
          <div className="vd-avatar-wrap">
            <div className="vd-avatar">{initials}</div>
            {isActive && <span className="vd-avatar-dot" aria-hidden="true" />}
          </div>
          <div className="vd-head-copy">
            <div className="vd-breadcrumb">
              <span>Volunteers / Profile</span>
            </div>
            <div className="vd-name-row">
              <h1>{worker.name}</h1>
              <span className={`vd-status ${isActive ? 'is-active' : 'is-inactive'}`}>
                <span className="vd-status-dot" aria-hidden="true" />
                <span>{isActive ? 'Active' : 'Inactive'}</span>
              </span>
            </div>
            <div className="vd-meta">
              <span className="vd-meta-item">
                <span className="material-symbols-outlined" aria-hidden="true">badge</span>
                {deptText}
              </span>
              <span className="vd-meta-item">
                <span className="material-symbols-outlined" aria-hidden="true">apartment</span>
                {ngoLabel}
              </span>
              {worker.gender && (
                <span className="vd-meta-item">
                  <span className="material-symbols-outlined" aria-hidden="true">person</span>
                  {worker.gender}
                </span>
              )}
            </div>
          </div>
        </div>
        <div className="vd-head-actions">
          <button type="button" className="vd-btn" onClick={onBack}>
            <span className="material-symbols-outlined" aria-hidden="true">arrow_back</span>
            <span>Back</span>
          </button>
          <button type="button" className="vd-btn" onClick={() => setShowReset(true)}>
            <span className="material-symbols-outlined is-primary-ico" aria-hidden="true">key</span>
            <span>Reset Password</span>
          </button>
          <button
            type="button"
            className={`vd-btn${worker.is_digital_head ? ' is-head-on' : ' is-primary'}`}
            onClick={toggleDigitalHead}
            disabled={headBusy}
            title={worker.is_digital_head ? 'Remove Digital Head access' : 'Grant Digital Head access over the Social panel'}
          >
            <span className="material-symbols-outlined" aria-hidden="true">verified_user</span>
            <span>{headBusy ? 'Saving…' : worker.is_digital_head ? 'Digital Head ✓' : 'Make Digital Head'}</span>
          </button>
        </div>
      </header>
      {headError && (
        <div role="alert" style={{ padding: '10px 14px', borderRadius: 10, background: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c', fontSize: 13 }}>
          {headError}
        </div>
      )}
      {worker.is_digital_head && (
        <div style={{ padding: '10px 14px', borderRadius: 10, background: '#f5f3ff', border: '1px solid #ddd6fe', color: '#5b21b6', fontSize: 12.5 }}>
          Digital Head access is ON: this worker can assign WhatsApp accounts and email senders to the Social/Digital team from Social panel &gt; Account Access, manage accounts/templates, and see all extracted leads and folders.
        </div>
      )}

      <section className="vd-grid">
        <div className="vd-col">
          <article className="vd-card">
            <header className="vd-card-head">
              <span className="vd-icon-tile">
                <span className="material-symbols-outlined" aria-hidden="true">verified_user</span>
              </span>
              <h2>Personal Information</h2>
            </header>
            <div className="vd-info-list">
              {infoRows.map(row => (
                <div className="vd-info-row" key={row.label}>
                  <span className="vd-info-label">{row.label}</span>
                  {row.code && row.value ? (
                    <span className="vd-code-chip">{row.value}</span>
                  ) : (
                    <span className="vd-info-value">{row.value || '—'}</span>
                  )}
                </div>
              ))}
            </div>
          </article>

          {salary && (
            <article className="vd-card vd-salary-card">
              <header className="vd-card-head">
                <span className="vd-icon-tile">
                  <span className="material-symbols-outlined" aria-hidden="true">account_balance_wallet</span>
                </span>
                <h2>Salary Breakdown</h2>
              </header>
              <div className="vd-salary-total">
                <div className="vd-salary-total-left">
                  <span className="vd-salary-total-lbl">Total Monthly Salary</span>
                  <span className="vd-salary-total-val">{totalSalary}</span>
                </div>
                <span className="vd-salary-month-pill">{salaryMonthLabel}</span>
              </div>
              <div className="vd-salary-grid">
                <div className="vd-salary-tile is-blue">
                  <span className="vd-salary-tile-lbl">Per Day</span>
                  <span className="vd-salary-tile-val">{perDay}</span>
                </div>
                <div className="vd-salary-tile is-amber">
                  <span className="vd-salary-tile-lbl">Days in Month</span>
                  <span className="vd-salary-tile-val">{daysInMonth}</span>
                </div>
              </div>
            </article>
          )}
        </div>

        <div className="vd-col">
          <AttendanceCalendar workerId={workerId} worker={worker} />
        </div>
      </section>

      {showReset && <ResetPasswordModal worker={worker} onClose={() => setShowReset(false)} />}
    </div>
  )
}
