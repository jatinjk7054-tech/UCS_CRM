import { useEffect, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { Trophy, BarChart3, LineChart, Plus } from 'lucide-react'
import { api } from '../../../api/auth'
import './superAdminIncentives.css'

const TABS = [
  { to: 'sir', label: 'NGO wise Incentive', Icon: Trophy },
  { to: 'lead', label: 'Lead Incentive', Icon: BarChart3 },
  { to: 'setup', label: 'Incentive Daily Chart', Icon: LineChart },
]

// Merged "Incentives" page: NGO wise Incentive + Lead Incentive + the Daily
// AKI slab editor as tabs. Each tab keeps its own page, data logic and
// realtime behavior untouched.
export default function IncentivesPage() {
  const location = useLocation()
  const navigate = useNavigate()
  const [summary, setSummary] = useState({ active: [], pendingAmount: 0, pendingCount: 0, slabs: [], todayTop: 0, todayDay: '' })

  useEffect(() => {
    let alive = true
    const todayDay = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][new Date().getDay()]
    Promise.all([
      api('/incentive/special', { _prefix: 'ucs' }).catch(() => []),
      api('/incentive/lead/slabs', { _prefix: 'ucs' }).catch(() => []),
      api('/incentive/aki-config', { _prefix: 'ucs' }).catch(() => null),
    ]).then(([special, slabs, aki]) => {
      if (!alive) return
      const list = Array.isArray(special) ? special : []
      const active = list.filter(i => i.status === 'active' && !i.archived_at)
      const unpaid = list.filter(i => i.status === 'won' && !i.archived_at && i.claim_status !== 'verified')
      const slabList = Array.isArray(slabs) ? slabs : (Array.isArray(slabs?.slabs) ? slabs.slabs : [])
      const daySlabs = (aki?.slabs && Array.isArray(aki.slabs[todayDay])) ? aki.slabs[todayDay] : []
      const todayTop = daySlabs.reduce((m, r) => Math.max(m, Number(r.incentive) || 0), 0)
      setSummary({
        active,
        pendingAmount: unpaid.reduce((s, i) => s + (Number(i.incentive_amount) || 0), 0),
        pendingCount: unpaid.length,
        slabs: slabList,
        todayTop,
        todayDay: todayDay.slice(0, 3),
      })
    })
    return () => { alive = false }
  }, [location.pathname])

  const fmtInr = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`
  const activeRace = summary.active[0] || null
  const activeEnd = activeRace?.end_at ? new Date(activeRace.end_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true }) : ''

  const openCreate = () => {
    if (!location.pathname.endsWith('/sir')) navigate('/sa/incentives/sir')
    setTimeout(() => window.dispatchEvent(new CustomEvent('sa:create-incentive')), 60)
  }

  return (
    <div className="sa-page inc-page">
      <header className="inc-head">
        <div className="inc-head-copy">
          <div className="inc-eyebrow-row">
            <span className="inc-eyebrow">Rewards &amp; Races · BSCT · MANN · AFLF</span>
          </div>
          <h1>Incentives</h1>
          <p>Launch live NGO collection races, manage FRO lead tiers, and configure daily Aaj Ka Incentive slabs.</p>
        </div>
        <button type="button" className="inc-btn is-primary" onClick={openCreate}>
          <Plus size={16} />
          <span>Create New</span>
        </button>
      </header>

      <nav className="inc-tabs" role="tablist" aria-label="Incentive modes">
        {TABS.map(({ to, label, Icon }) => (
          <NavLink
            key={to}
            to={to}
            className={({ isActive }) => `inc-tab${isActive ? ' is-active' : ''}`}
          >
            <Icon size={15} />
            <span>{label}</span>
          </NavLink>
        ))}
      </nav>

      {/* Executive KPI summary strip */}
      <section className="inc-kpi-strip" aria-label="Incentives summary">
        <article className="inc-kpi-card">
          <div className="inc-kpi-top">
            <span>Active races</span>
            <span className="inc-kpi-pill is-error">Live</span>
          </div>
          <strong className="is-primary">{summary.active.length} Race{summary.active.length === 1 ? '' : 's'}</strong>
          <span className="inc-kpi-foot">
            {activeRace ? `${activeRace.ngo_name || 'All NGOs'} · Ends ${activeEnd}` : 'No active race right now'}
          </span>
        </article>
        <article className="inc-kpi-card">
          <div className="inc-kpi-top">
            <span>Pending payouts</span>
            <span className="inc-kpi-pill is-secondary">{summary.pendingCount} due</span>
          </div>
          <strong>{fmtInr(summary.pendingAmount)}</strong>
          <span className="inc-kpi-foot">Awaiting verification</span>
        </article>
        <article className="inc-kpi-card">
          <div className="inc-kpi-top">
            <span>Lead brackets</span>
            <span className="inc-kpi-pill is-tertiary">{summary.slabs.length} active</span>
          </div>
          <strong>{summary.slabs.length} Range{summary.slabs.length === 1 ? '' : 's'}</strong>
          <span className="inc-kpi-foot">Reward tiers per range</span>
        </article>
        <article className="inc-kpi-card">
          <div className="inc-kpi-top">
            <span>Today's AKI top slab</span>
            <span className="inc-kpi-pill is-primary">{summary.todayDay || 'Today'}</span>
          </div>
          <strong>{fmtInr(summary.todayTop)}</strong>
          <span className="inc-kpi-foot">Daily collection incentive</span>
        </article>
      </section>

      <div className="inc-outlet">
        <Outlet />
      </div>
    </div>
  )
}
