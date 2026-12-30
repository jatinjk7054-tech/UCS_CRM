import { useState, useEffect, useMemo, useRef } from 'react'
import { fetchHrRecruiterDirectory } from '../store'
import { DISPLAY_NAME } from '../recruiterFilters'
import { istDateOf } from '../../../utils/leads'
import './hrRecruiters.css'

const PAGE_SIZE = 25

const fmtInt = (n) => Number(n || 0).toLocaleString('en-IN')
const titleCase = (s) => String(s || '').replace(/[_-]+/g, ' ').trim().replace(/\b\w/g, c => c.toUpperCase())
const ddmmyyyy = (iso) => {
  const d = istDateOf(iso)
  if (!d) return '—'
  const [y, m, day] = d.split('-')
  return `${day}-${m}-${y}`
}
const STATUS_STYLE = (s) => {
  const k = String(s || '').toLowerCase()
  if (['ringing', 'unreachable', 'busy', 'followed_up', 'call_back', 'hold', 're_scheduled'].includes(k)) return 'is-red'
  if (['scheduled', 'selected', 'replied', 'joined'].includes(k)) return 'is-sky'
  if (['not_interested', 'rejected', 'wrong_number'].includes(k)) return 'is-gray'
  return 'is-neutral'
}

const EMPTY_STATS = { total: 0, scheduled: 0, joined: 0, success: 0 }
const EMPTY_FACETS = { statuses: [], sources: [], creators: [] }

export default function HrRecruitersPage() {
  const [tab, setTab] = useState('all')
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [sourceFilter, setSourceFilter] = useState('all')
  const [recruiterFilter, setRecruiterFilter] = useState('all')
  const [dateFilter, setDateFilter] = useState('')

  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState('')
  const [leads, setLeads] = useState([])
  const [total, setTotal] = useState(0)
  const [stats, setStats] = useState(EMPTY_STATS)
  const [leaderboard, setLeaderboard] = useState([])
  const [activeRecruitersCount, setActiveRecruitersCount] = useState(0)
  const [facets, setFacets] = useState(EMPTY_FACETS)

  const reqIdRef = useRef(0)

  // Debounce typing so every keystroke does not hit the server.
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 250)
    return () => clearTimeout(t)
  }, [search])

  useEffect(() => {
    const id = ++reqIdRef.current
    setRefreshing(true)
    setError('')
    fetchHrRecruiterDirectory({
      tab, search: debouncedSearch, status: statusFilter, source: sourceFilter,
      recruiter: recruiterFilter, date: dateFilter, limit: PAGE_SIZE, offset: 0,
    }).then((res) => {
      if (id !== reqIdRef.current) return
      setLeads(Array.isArray(res.leads) ? res.leads : [])
      setTotal(Number(res.total) || 0)
      setStats(res.stats || EMPTY_STATS)
      setLeaderboard(Array.isArray(res.leaderboard) ? res.leaderboard : [])
      setActiveRecruitersCount(Number(res.activeRecruitersCount) || 0)
      setFacets(res.facets || EMPTY_FACETS)
    }).catch((e) => {
      if (id === reqIdRef.current) setError(e.message || 'Could not load leads')
    }).finally(() => {
      if (id === reqIdRef.current) {
        setLoading(false)
        setRefreshing(false)
      }
    })
  }, [tab, debouncedSearch, statusFilter, sourceFilter, recruiterFilter, dateFilter])

  const loadMore = () => {
    if (loadingMore || leads.length >= total) return
    const id = reqIdRef.current
    setLoadingMore(true)
    fetchHrRecruiterDirectory({
      tab, search: debouncedSearch, status: statusFilter, source: sourceFilter,
      recruiter: recruiterFilter, date: dateFilter, limit: PAGE_SIZE, offset: leads.length,
    }).then((res) => {
      if (id !== reqIdRef.current) return
      setLeads((prev) => [...prev, ...(Array.isArray(res.leads) ? res.leads : [])])
      setTotal(Number(res.total) || 0)
    }).catch((e) => {
      if (id === reqIdRef.current) setError(e.message || 'Could not load more leads')
    }).finally(() => setLoadingMore(false))
  }

  const board = useMemo(
    () => leaderboard.map(r => ({ ...r, name: DISPLAY_NAME[r.name] || r.name || 'Recruiter' })),
    [leaderboard]
  )

  const statusOptions = facets.statuses || []
  const sourceOptions = facets.sources || []
  const recruiterOptions = facets.creators || []

  const resetFilters = () => {
    setSearch(''); setStatusFilter('all'); setSourceFilter('all'); setRecruiterFilter('all'); setDateFilter('')
  }

  if (loading) {
    return (
      <div className="hrc-page" aria-busy="true" aria-label="Loading recruiters">
        <header className="hrc-head">
          <div className="hrc-head-copy">
            <span className="hrc-sk" style={{ width: 250, height: 24, borderRadius: 999 }} />
            <h1>Recruiter Command</h1>
            <p>Track recruiter conversion performance, scheduled follow-ups, and inbound candidate leads.</p>
          </div>
          <div className="hrc-tabs">
            <span className="hrc-sk" style={{ width: 118, height: 24, borderRadius: 8 }} />
            <span className="hrc-sk" style={{ width: 105, height: 24, borderRadius: 8 }} />
          </div>
        </header>

        <section className="hrc-kpis" aria-label="Recruitment summary">
          {[0, 1, 2, 3].map(i => (
            <div key={i} className="hrc-kpi">
              <div className="hrc-kpi-top">
                <span className="hrc-sk" style={{ width: 88, height: 10 }} />
                <span className="hrc-sk" style={{ width: 18, height: 18, borderRadius: 5 }} />
              </div>
              <div className="hrc-kpi-row">
                <span className="hrc-sk" style={{ width: 90, height: 28 }} />
                <span className="hrc-sk" style={{ width: 72, height: 20, borderRadius: 999 }} />
              </div>
              <span className="hrc-sk" style={{ width: '100%', height: 6, borderRadius: 999 }} />
            </div>
          ))}
        </section>

        <section className="hrc-board-section" aria-label="Recruiter performance">
          <div className="hrc-sec-head">
            <div>
              <h2>Recruiter Leaderboard</h2>
              <p>Performance overview across active recruiters.</p>
            </div>
            <span className="hrc-sk" style={{ width: 66, height: 20, borderRadius: 999 }} />
          </div>
          <div className="hrc-board">
            {[0, 1, 2, 3].map(i => (
              <div key={i} className="hrc-board-card">
                <div className="hrc-board-top">
                  <span className="hrc-sk" style={{ width: 54, height: 20, borderRadius: 999 }} />
                  <span className="hrc-sk" style={{ width: 68, height: 10 }} />
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <span className="hrc-sk" style={{ width: `${60 + (i % 2) * 14}%`, height: 15 }} />
                  <span className="hrc-sk" style={{ width: '82%', height: 10 }} />
                </div>
                <div className="hrc-board-foot">
                  <span className="hrc-sk" style={{ width: 42, height: 10 }} />
                  <span className="hrc-sk" style={{ width: 32, height: 20, borderRadius: 999 }} />
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="hrc-card hrc-table-card" aria-label="Leads directory">
          <div className="hrc-table-toolbar">
            <div className="hrc-toolbar-row">
              <div className="hrc-toolbar-title">
                <h2>Leads</h2>
                <span className="hrc-sk" style={{ width: 66, height: 20, borderRadius: 999 }} />
              </div>
              <span className="hrc-sk" style={{ width: 74, height: 30, borderRadius: 8 }} />
            </div>
            <div className="hrc-filter-grid">
              {[0, 1, 2, 3, 4].map(i => (
                <span key={i} className="hrc-sk" style={{ width: '100%', height: 32, borderRadius: 8 }} />
              ))}
            </div>
          </div>
          <div className="hrc-table-wrap">
            <table className="hrc-table">
              <thead>
                <tr><th>Name</th><th>Phone</th><th>Source</th><th>Status</th><th>Created By</th><th className="is-right">Date</th></tr>
              </thead>
              <tbody>
                {Array.from({ length: 8 }).map((_, i) => (
                  <tr key={i}>
                    <td><span className="hrc-sk" style={{ width: `${46 + (i % 3) * 10}%`, height: 12 }} /></td>
                    <td><span className="hrc-sk" style={{ width: 78, height: 10 }} /></td>
                    <td><span className="hrc-sk" style={{ width: 70, height: 20, borderRadius: 999 }} /></td>
                    <td><span className="hrc-sk" style={{ width: 64, height: 20, borderRadius: 999 }} /></td>
                    <td><span className="hrc-sk" style={{ width: 96, height: 10 }} /></td>
                    <td className="is-right"><span className="hrc-sk" style={{ width: 72, height: 10, marginLeft: 'auto' }} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="hrc-table-foot">
            <span className="hrc-sk" style={{ width: 170, height: 10 }} />
            <span className="hrc-sk" style={{ width: 150, height: 28, borderRadius: 8 }} />
          </div>
        </section>
      </div>
    )
  }

  return (
    <div className="hrc-page">
      <header className="hrc-head">
        <div className="hrc-head-copy">
          <span className="hrc-eyebrow">
            <span className="material-symbols-outlined" aria-hidden="true">person_search</span>
            RECRUITMENT PIPELINE · {fmtInt(stats.total)} LEADS
          </span>
          <h1>Recruiter Command</h1>
          <p>Track recruiter conversion performance, scheduled follow-ups, and inbound candidate leads.</p>
        </div>
        <div className="hrc-tabs" role="tablist" aria-label="Lead views">
          <button type="button" role="tab" aria-selected={tab === 'all'} className={tab === 'all' ? 'is-active' : ''} onClick={() => setTab('all')}>
            All Leads ({fmtInt(stats.total)})
          </button>
          <button type="button" role="tab" aria-selected={tab === 'scheduled'} className={tab === 'scheduled' ? 'is-active' : ''} onClick={() => setTab('scheduled')}>
            Scheduled ({fmtInt(stats.scheduled)})
          </button>
        </div>
      </header>

      {/* KPI strip */}
      <section className="hrc-kpis" aria-label="Recruitment summary">
        <div className="hrc-kpi">
          <div className="hrc-kpi-top"><span className="hrc-lbl">TOTAL LEADS</span><span className="material-symbols-outlined is-primary" aria-hidden="true">groups</span></div>
          <div className="hrc-kpi-row"><b>{fmtInt(stats.total)}</b><span className="hrc-pill is-soft">Assigned</span></div>
          <div className="hrc-bar"><span style={{ width: '100%', background: '#1d4ed8' }} /></div>
        </div>
        <div className="hrc-kpi">
          <div className="hrc-kpi-top"><span className="hrc-lbl">SCHEDULED</span><span className="material-symbols-outlined is-sky" aria-hidden="true">event</span></div>
          <div className="hrc-kpi-row"><b>{fmtInt(stats.scheduled)}</b><span className="hrc-pill is-sky">Follow-ups</span></div>
          <div className="hrc-bar"><span style={{ width: `${stats.total ? Math.min(100, (stats.scheduled / stats.total) * 100) : 0}%`, background: '#0284c7' }} /></div>
        </div>
        <div className="hrc-kpi">
          <div className="hrc-kpi-top"><span className="hrc-lbl">JOINED</span><span className="material-symbols-outlined is-sky" aria-hidden="true">how_to_reg</span></div>
          <div className="hrc-kpi-row"><b>{fmtInt(stats.joined)}</b><span className="hrc-pill is-sky">Onboarded</span></div>
          <div className="hrc-bar"><span style={{ width: `${stats.total ? Math.min(100, (stats.joined / stats.total) * 100) : 0}%`, background: '#0284c7' }} /></div>
        </div>
        <div className="hrc-kpi">
          <div className="hrc-kpi-top"><span className="hrc-lbl">SUCCESS RATE</span><span className="material-symbols-outlined is-gray" aria-hidden="true">trending_up</span></div>
          <div className="hrc-kpi-row"><b>{`${stats.success}%`}</b><span className="hrc-pill is-neutral">Joined / Total</span></div>
          <div className="hrc-bar"><span style={{ width: `${Math.max(4, Math.min(100, stats.success))}%`, background: '#64748b' }} /></div>
        </div>
      </section>

      {/* Leaderboard */}
      <section className="hrc-board-section" aria-label="Recruiter performance">
        <div className="hrc-sec-head">
          <div>
            <h2>Recruiter Leaderboard</h2>
            <p>Performance overview across active recruiters.</p>
          </div>
          <span className="hrc-pill is-neutral">{activeRecruitersCount} active</span>
        </div>
        <div className="hrc-board">
          {board.map((r, i) => (
            <div key={r.id} className={`hrc-board-card${i === 0 ? ' is-top' : ''}`}>
              <div className="hrc-board-top">
                <span className={`hrc-pill ${i === 0 ? 'is-amber' : i === 1 ? 'is-soft' : i === 2 ? 'is-neutral' : 'is-gray'}`}>{i === 0 ? '#1 Top' : `#${i + 1}`}</span>
                <span className={`hrc-success${i === 3 ? ' is-muted' : ''}`}>{r.success}% Success</span>
              </div>
              <div>
                <b className="hrc-board-name">{r.name}</b>
                <span className="hrc-board-sub">{fmtInt(r.leads)} Leads · {fmtInt(r.scheduled)} Scheduled</span>
              </div>
              <div className="hrc-board-foot">
                <span>Joined</span>
                <span className={`hrc-pill ${i < 2 ? 'is-sky' : 'is-gray'}`}>{fmtInt(r.joined)}</span>
              </div>
            </div>
          ))}
          {!board.length && <div className="hrc-empty">No active recruiters found.</div>}
        </div>
      </section>

      {/* Leads pipeline table */}
      <section className="hrc-card hrc-table-card" aria-label="Leads directory">
        <div className="hrc-table-toolbar">
          <div className="hrc-toolbar-row">
            <div className="hrc-toolbar-title">
              <h2>Leads</h2>
              <span className="hrc-pill is-soft">{fmtInt(leads.length)} shown</span>
            </div>
            <button type="button" className="hrc-btn" onClick={resetFilters}>
              <span className="material-symbols-outlined" aria-hidden="true">restart_alt</span><span>Reset</span>
            </button>
          </div>
          <div className="hrc-filter-grid">
            <label className="hrc-search">
              <span className="material-symbols-outlined" aria-hidden="true">search</span>
              <input type="search" placeholder="Search by name, phone, or email..." aria-label="Search by name, phone, or email" value={search} onChange={e => setSearch(e.target.value)} />
            </label>
            <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)} aria-label="Filter by status">
              <option value="all">All Statuses</option>
              {statusOptions.map(s => <option key={s} value={s}>{titleCase(s)}</option>)}
            </select>
            <select value={sourceFilter} onChange={e => setSourceFilter(e.target.value)} aria-label="Filter by source">
              <option value="all">All Sources</option>
              {sourceOptions.map(s => <option key={s} value={s}>{s}</option>)}
            </select>
            <select value={recruiterFilter} onChange={e => setRecruiterFilter(e.target.value)} aria-label="Filter by recruiter">
              <option value="all">All Recruiters</option>
              {recruiterOptions.map(s => <option key={s} value={s}>{s}</option>)}
            </select>
            <input type="date" value={dateFilter} onChange={e => setDateFilter(e.target.value)} aria-label="Filter by date" />
          </div>
        </div>

        <div className="hrc-table-wrap">
          <table className="hrc-table">
            <thead>
              <tr><th>Name</th><th>Phone</th><th>Source</th><th>Status</th><th>Created By</th><th className="is-right">Date</th></tr>
            </thead>
            <tbody>
              {leads.length ? leads.map(l => {
                const status = String(l.status || '').toLowerCase()
                const hasPhone = l.phone && l.phone !== '—'
                return (
                  <tr key={l.id}>
                    <td>
                      <div className="hrc-name-cell">
                        <span className="hrc-lead-name">{l.name || 'Unnamed lead'}</span>
                        {hasPhone && <span className="material-symbols-outlined is-chat" title="WhatsApp available" aria-hidden="true">chat</span>}
                      </div>
                    </td>
                    <td className="hrc-mono is-muted">{l.phone || '—'}</td>
                    <td><span className="hrc-pill is-neutral">{l.source || '—'}</span></td>
                    <td>
                      <span className={`hrc-pill ${STATUS_STYLE(l.status)}`}>
                        <i className={`is-${STATUS_STYLE(l.status).replace('is-', '')}`} />{titleCase(l.status || '—')}
                      </span>
                    </td>
                    <td className="hrc-created-by">{l.created_by_name || '—'}</td>
                    <td className="is-right hrc-mono is-muted">{ddmmyyyy(l.created_at)}</td>
                  </tr>
                )
              }) : (
                <tr><td colSpan={6}><div className="hrc-empty">{error || 'No leads match these filters.'}</div></td></tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="hrc-table-foot">
          <span>Showing {fmtInt(leads.length)} of {fmtInt(total)} leads{refreshing ? ' · Updating…' : ''}</span>
          {leads.length < total && (
            <button type="button" className="hrc-btn is-primary-outline" onClick={loadMore} disabled={loadingMore}>
              <span className="material-symbols-outlined" aria-hidden="true">arrow_downward</span>
              <span>{loadingMore ? 'Loading…' : `Load More (${fmtInt(total - leads.length)} more)`}</span>
            </button>
          )}
        </div>
      </section>
    </div>
  )
}
