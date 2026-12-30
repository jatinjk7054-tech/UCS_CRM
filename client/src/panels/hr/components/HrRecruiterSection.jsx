import { useEffect, useMemo, useState } from 'react'
import { useHR } from '../store'
import { DISPLAY_NAME, isActiveRecruiter } from '../recruiterFilters'
import { belongsToLead, istDateOf } from '../../../utils/leads'
import { istDayKey, istMonthKey } from '../../../utils/istDate'

const PENDING_STATUSES = ['hold', 'followed_up', 'call_back', 'ringing', 'unreachable', 'busy', 'switched_off']
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

const fmtInt = (n) => Number(n || 0).toLocaleString('en-IN')
const countPending = (leads) => leads.filter(l => PENDING_STATUSES.includes(l.status)).length
const countScheduled = (leads) => leads.filter(l => l.status === 'scheduled').length
const countJoined = (leads) => leads.filter(l => l.status === 'joined').length
const countRejected = (leads) => leads.filter(l => l.status === 'rejected').length

export default function HrRecruiterSection() {
  const { fetchRecruiters, fetchLeads } = useHR()
  const [raw, setRaw] = useState(null)
  const [range, setRange] = useState('all')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let alive = true
    Promise.all([fetchRecruiters().catch(() => []), fetchLeads().catch(() => [])])
      .then(([recruiters, leads]) => {
        if (!alive) return
        setRaw({ recruiters: Array.isArray(recruiters) ? recruiters : [], leads: Array.isArray(leads) ? leads : [] })
      })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [fetchRecruiters, fetchLeads])

  const now = new Date()
  const monthKey = istMonthKey(now)
  const monthLabel = `${MONTHS_SHORT[Number(monthKey.slice(5, 7)) - 1]} ${monthKey.slice(0, 4)}`
  const day30Ago = (() => { const d = new Date(now); d.setDate(d.getDate() - 29); return istDayKey(d) })()

  const data = useMemo(() => {
    if (!raw) return null
    const { recruiters, leads } = raw
    const activeRecruiters = recruiters.filter(isActiveRecruiter)

    const filteredLeads = leads.filter(l => {
      const d = istDateOf(l.created_at) || ''
      if (range === 'month') return d.slice(0, 7) >= monthKey
      if (range === '30d') return d >= day30Ago
      return true
    })

    const stats = activeRecruiters.map(r => {
      const mine = filteredLeads.filter(l => belongsToLead(l, r))
      return {
        id: r.id,
        name: DISPLAY_NAME[r.name] || r.name || 'Recruiter',
        leads: mine.length,
        scheduled: countScheduled(mine),
        pending: countPending(mine),
      }
    }).sort((a, b) => b.leads - a.leads)

    const totalRecruiters = activeRecruiters.length
    const totalLeads = filteredLeads.length
    const totalScheduled = countScheduled(filteredLeads)
    const totalPending = countPending(filteredLeads)
    const totalJoined = countJoined(filteredLeads)
    const totalRejected = countRejected(filteredLeads)
    const convBase = totalJoined + totalRejected
    const conversion = convBase > 0 ? Math.round((totalJoined / convBase) * 1000) / 10 : 0

    // Monthly lead volume for the last 6 months (independent of the range toggle)
    const monthly = []
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1)
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
      const count = leads.filter(l => (istDateOf(l.created_at) || '').slice(0, 7) === key).length
      monthly.push({ label: MONTHS_SHORT[d.getMonth()], count, isCurrent: i === 0 })
    }

    // Team analytics
    const withUpdates = filteredLeads.filter(l => l.created_at && l.updated_at && l.created_at !== l.updated_at)
    const avgResponse = withUpdates.length
      ? withUpdates.reduce((s, l) => s + (new Date(l.updated_at) - new Date(l.created_at)) / 3600000, 0) / withUpdates.length
      : 0
    const avgHiringTime = totalLeads
      ? filteredLeads.reduce((s, l) => s + (now - new Date(l.created_at)) / 86400000, 0) / totalLeads
      : 0
    const leadsPerRecruiter = totalRecruiters ? totalLeads / totalRecruiters : 0
    const days = range === 'month' ? Math.max(1, now.getDate()) : 30
    const avgDailyLeads = totalLeads / days

    return {
      totalRecruiters, totalLeads, totalScheduled, totalPending, totalJoined, conversion,
      leaderboard: stats.slice(0, 4),
      monthly, avgResponse, avgHiringTime, leadsPerRecruiter, avgDailyLeads,
    }
  }, [raw, range, monthKey, day30Ago]) // eslint-disable-line react-hooks/exhaustive-deps

  const maxMonthly = Math.max(...(data?.monthly || []).map(m => m.count), 1)

  return (
    <section id="hro-recruiter-overview" className="hro-section hro-divider" aria-label="Recruiter overview">
      <div className="hro-section-head hro-rv" style={{ '--hro-d': '690ms' }}>
        <div>
          <h2>Recruiter Overview</h2>
          <p>Lead funnel velocity, recruiter leaderboard, and hiring efficiency</p>
        </div>
        <div className="hro-seg" role="tablist" aria-label="Recruiter date range">
          {[
            { key: 'all', label: 'All Time' },
            { key: 'month', label: monthLabel },
            { key: '30d', label: 'Last 30D' },
          ].map(o => (
            <button
              key={o.key}
              type="button"
              role="tab"
              aria-selected={range === o.key}
              className={range === o.key ? 'is-active' : ''}
              onClick={() => setRange(o.key)}
            >
              {o.label}
            </button>
          ))}
        </div>
      </div>

      <div className="hro-rec-kpis">
        {[
          { label: 'TOTAL RECRUITERS', val: fmtInt(data?.totalRecruiters), tone: '' },
          { label: 'TOTAL LEADS', val: fmtInt(data?.totalLeads), tone: 'is-primary' },
          { label: 'SCHEDULED', val: fmtInt(data?.totalScheduled), tone: '' },
          { label: 'PENDING', val: fmtInt(data?.totalPending), tone: 'is-amber' },
          { label: 'JOINED', val: fmtInt(data?.totalJoined), tone: '' },
          { label: 'CONVERSION', val: `${data?.conversion ?? 0}%`, tone: '' },
        ].map((k, ki) => (
          <div key={k.label} className="hro-card hro-rec-kpi hro-rv" style={{ '--hro-d': `${740 + ki * 45}ms` }}>
            <span className="hro-lbl">{k.label}</span>
            <span className={`hro-kpi-val ${k.tone}`}>{loading ? '—' : k.val}</span>
          </div>
        ))}
      </div>

      <div className="hro-grid-12">
        {/* Leaderboard */}
        <div className="hro-card hro-col-5 hro-rv" style={{ '--hro-d': '770ms' }}>
          <div className="hro-card-head">
            <h3>Recruiter Leaderboard</h3>
            <span className="hro-pill is-soft">Top 4</span>
          </div>
          <div className="hro-list">
            {(data?.leaderboard || []).map((r, i) => (
              <div key={r.id} className="hro-list-row hro-rv" style={{ '--hro-d': `${810 + i * 35}ms` }}>
                <div className="hro-row-left">
                  <span className={`hro-rank${i === 0 ? ' is-gold' : ''}`}>#{i + 1}</span>
                  <div className="hro-row-copy">
                    <span className="hro-row-title">{r.name}</span>
                    <span className="hro-row-sub">{r.scheduled} scheduled · {r.pending} pending</span>
                  </div>
                </div>
                <span className={`hro-row-val${i === 0 ? ' is-primary' : ''}`}>{fmtInt(r.leads)} leads</span>
              </div>
            ))}
            {!loading && !(data?.leaderboard || []).length && <div className="hro-empty-line">No recruiter activity yet.</div>}
            {loading && [0, 1, 2, 3].map(i => <div key={i} className="hro-list-row"><span className="hro-sk" style={{ width: '70%', height: 12 }} /></div>)}
          </div>
        </div>

        {/* Monthly performance */}
        <div className="hro-card hro-col-4 hro-rv" style={{ '--hro-d': '810ms' }}>
          <div>
            <h3>Monthly Performance</h3>
            <span className="hro-sub">Leads processed {data?.monthly?.[0]?.label || ''} – {data?.monthly?.[5]?.label || ''}</span>
          </div>
          <div className="hro-bars-6" role="img" aria-label="Monthly leads processed">
            {(data?.monthly || []).map((m, i) => {
              const h = Math.max(6, Math.round((m.count / maxMonthly) * 88))
              return (
                <div key={`${m.label}-${i}`} className="hro-bar-col hro-rv" style={{ '--hro-d': `${850 + i * 30}ms` }}>
                  <span className={`hro-bar-val${m.isCurrent ? ' is-primary' : ''}`}>
                    {m.count >= 1000 ? `${(m.count / 1000).toFixed(1)}k` : m.count}
                  </span>
                  <span className={`hro-bar${m.isCurrent ? ' is-current' : ''}`} style={{ height: `${h}%`, opacity: 0.35 + i * 0.13 }} />
                  <span className={`hro-bar-lbl${m.isCurrent ? ' is-primary' : ''}`}>{m.label}</span>
                </div>
              )
            })}
          </div>
        </div>

        {/* Team analytics */}
        <div className="hro-card hro-col-3 hro-rv" style={{ '--hro-d': '850ms' }}>
          <div>
            <h3>Team Analytics</h3>
            <span className="hro-sub">Team averages</span>
          </div>
          <div className="hro-analytics">
            <div className="hro-analytic-row hro-rv" style={{ '--hro-d': '890ms' }}><span>Avg Response</span><b>{(data?.avgResponse ?? 0).toFixed(2)}h</b></div>
            <div className="hro-analytic-row hro-rv" style={{ '--hro-d': '915ms' }}><span>Avg Hiring Time</span><b>{(data?.avgHiringTime ?? 0).toFixed(1)}d</b></div>
            <div className="hro-analytic-row hro-rv" style={{ '--hro-d': '940ms' }}><span>Leads / Recruiter</span><b className="is-primary">{fmtInt(Math.round(data?.leadsPerRecruiter ?? 0))}</b></div>
            <div className="hro-analytic-row hro-rv" style={{ '--hro-d': '965ms' }}><span>Avg Daily Leads</span><b>{fmtInt(Math.round(data?.avgDailyLeads ?? 0))}</b></div>
          </div>
        </div>
      </div>
    </section>
  )
}
