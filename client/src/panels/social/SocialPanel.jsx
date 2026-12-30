import { useState, lazy, Suspense, useEffect, useRef } from 'react'
import { Routes, Route, Navigate, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { Settings, LogOut } from 'lucide-react'
import { useUcs } from '../../store'
import SocialDailyReport from './pages/SocialDailyReport'
import SocialLeadsReport from './pages/SocialLeadsReport'
import ChatWorkspace from '../../components/chat/ChatWorkspace'
import ChatNavBadge from '../../components/chat/ChatNavBadge'
import ToastContainer from '../../components/Toast'
import { fetchTaskAssignAccess } from '../../api/taskAssignments'
import { fetchSocialAccess } from '../../api/socialAccess'
import './socialSidebar.css'

// A focused screen for the AI programme ideas: pick the segment and turn an
// idea into a real programme that shows on the Monthly Planner. Shares the
// planner's suggestion store, so both screens read and write the same rows.
const SuggestProgrammes = lazy(() => import('./pages/SocialSuggestProgrammes'))
const ReelsChecklist = lazy(() => import('../event-head/components/ReelsChecklist'))
// Social-specific Calendar and Monthly Planner pages styled to match the
// Social Panel design and backed by the same live Event Head feeds.
const SocialCalendar = lazy(() => import('./pages/SocialCalendar'))
const SocialMonthlyPlanner = lazy(() => import('./pages/SocialMonthlyPlanner'))
const SocialTickets = lazy(() => import('./pages/SocialTickets'))
// Reports & Analytics (Event Manager's Event Reports, Monthly tab) surfaced
// for the Social team with the pink/purple social accent.
const EventReports = lazy(() => import('../event-head/pages/EventReports'))
// Outreach & growth tools reused from the Accounts panel so the social team
// works from one workspace: bulk email, WhatsApp bulk, Google Ads/Analytics
// (incl. GA4) and the Maps Scraper all point at the same live data.
const SocialBulk = lazy(() => import('./pages/SocialBulk'))
const MetaAdsPage = lazy(() => import('./pages/SocialMetaAds'))
const SocialGoogleAds = lazy(() => import('./pages/SocialGoogleAds'))
const SocialAiScrapper = lazy(() => import('./pages/SocialAiScrapper'))
const SocialMasterDatabase = lazy(() => import('./pages/SocialMasterDatabase'))
const CsrFinder = lazy(() => import('../accounts/pages/CsrFinder'))
const SocialSettings = lazy(() => import('./pages/SocialSettings'))
const SocialAccess = lazy(() => import('./pages/SocialAccess'))
const SocialEmployeeReport = lazy(() => import('./pages/SocialEmployeeReport'))

// Social Media Manager workspace. Mirrors the Developer panel's self-contained
// shell (inline styles, own toast host) and hosts the report, the shared monthly
// planner (borrowed from the Event Manager workspace) and community.

const NAV = [
  { id: 'master-database', path: '/social/master-database', label: 'Master Database', icon: 'database' },
  { id: 'ai-scrapper', path: '/social/ai-scrapper', label: 'AI Scrapper', icon: 'sparkle' },
  { id: 'csr-finder', path: '/social/csr-finder', label: 'CSR Finder', icon: 'csr' },
  { id: 'calendar', path: '/social/calendar', label: 'Calendar', icon: 'calendar' },
  { id: 'planner', path: '/social/planner', label: 'Monthly Planner', icon: 'planner' },
  { id: 'suggest-programmes', path: '/social/suggest-programmes', label: 'Suggest Programmes', icon: 'sparkle' },
  { id: 'monthly-report', path: '/social/monthly-report', label: 'Report Card', icon: 'reportcard' },
  { id: 'leads', path: '/social/leads', label: 'Dashboard', icon: 'dashboard' },
  { id: 'employee-report', path: '/social/employee-report', label: 'Employee Report', icon: 'employees', headOnly: true },
  { id: 'bulk', path: '/social/bulk/email', label: 'Bulk', icon: 'mail', children: [
    { id: 'bulk-email', path: '/social/bulk/email', label: 'Email', icon: 'mail' },
    { id: 'bulk-whatsapp', path: '/social/bulk/whatsapp', label: 'WhatsApp', icon: 'chat' },
  ] },
  { id: 'google-ads', path: '/social/google-ads', label: 'Google Analytics', icon: 'analytics' },
  { id: 'meta-ads', path: '/social/meta-ads', label: 'Meta Ads', icon: 'meta' },
  { id: 'chat', path: '/social/chat', label: 'Community', icon: 'chat' },
  { id: 'tickets', path: '/social/tickets', label: 'Tickets', icon: 'ticket' },
  { id: 'access', path: '/social/access', label: 'Account Access', icon: 'access', headOnly: true },
]

const ICONS = {
  description: <svg className="ss-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>,
  calendar: <svg className="ss-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/><path d="m9 16 2 2 4-4"/></svg>,
  planner: <svg className="ss-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>,
  sparkle: <svg className="ss-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L21 12l-5.813-1.912a2 2 0 0 1-1.275-1.275L12 3Z"/></svg>,
  ticket: <svg className="ss-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z"/></svg>,
  reels: <svg className="ss-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><polygon points="10 8 16 12 10 16 10 8"/></svg>,
  media: <svg className="ss-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/></svg>,
  report: <svg className="ss-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>,
  reportcard: <svg className="ss-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="10" r="1.6"/><path d="M13 8.5h4M13 12h4M7 15.5h10"/></svg>,
  leads: <svg className="ss-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 3v18h18"/><path d="m19 9-5 5-4-4-3 3"/></svg>,
  dashboard: <svg className="ss-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="7" height="9" rx="1.2"/><rect x="14" y="3" width="7" height="5" rx="1.2"/><rect x="14" y="12" width="7" height="9" rx="1.2"/><rect x="3" y="16" width="7" height="5" rx="1.2"/></svg>,
  approvals: <svg className="ss-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m7 15 5 5 5-5"/><path d="m7 9 5-5 5 5"/></svg>,
  chat: <svg className="ss-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>,
  mail: <svg className="ss-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect width="20" height="16" x="2" y="4" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/></svg>,
  send: <svg className="ss-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>,
  analytics: <svg className="ss-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>,
  meta: <svg className="ss-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m9 9 5 12 2-5 5-2z"/><path d="M5 4v3M3.5 5.5h3M20 3v2M19 4h2"/></svg>,
  map: <svg className="ss-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 21s-6-5.2-6-10a6 6 0 1 1 12 0c0 4.8-6 10-6 10z"/><circle cx="12" cy="11" r="2.2"/></svg>,
  scrapper: <svg className="ss-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r="1" fill="currentColor" stroke="none"/><line x1="12" y1="2" x2="12" y2="5.5"/><line x1="12" y1="18.5" x2="12" y2="22"/><line x1="2" y1="12" x2="5.5" y2="12"/><line x1="18.5" y1="12" x2="22" y2="12"/></svg>,
  csr: <svg className="ss-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M6 3h12"/><path d="M6 21h12"/><path d="M17 3a9 9 0 0 1-9 9"/><path d="M7 3a9 9 0 0 0 9 9"/><path d="M12 12v9"/><path d="m9 16 3 3 3-3"/></svg>,
  database: <svg className="ss-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v6c0 1.7 3.6 3 8 3s8-1.3 8-3V5"/><path d="M4 11v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6"/></svg>,
  help: <svg className="ss-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>,
  access: <svg className="ss-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/></svg>,
  employees: <svg className="ss-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>,
  logout: <svg className="ss-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>,
}

const PLANNING_IDS = new Set([
  'calendar', 'planner', 'suggest-programmes', 'monthly-report',
])

const initialsOf = (name) => String(name || '')
  .trim()
  .split(/\s+/)
  .filter(Boolean)
  .slice(0, 2)
  .map((part) => part[0])
  .join('')
  .toUpperCase()

export default function SocialPanel() {
  const location = useLocation()
  const navigate = useNavigate()
  const { user, logout } = useUcs()
  const isSuperAdmin = user?.role === 'super_admin'
  const [query, setQuery] = useState('')
  const searchRef = useRef(null)
  const accountRef = useRef(null)
  const [accountMenuOpen, setAccountMenuOpen] = useState(false)
  const [mobileNavOpen, setMobileNavOpen] = useState(false)

  // Close the mobile navigation drawer whenever the route changes.
  useEffect(() => { setMobileNavOpen(false) }, [location.pathname])

  useEffect(() => {
    if (!mobileNavOpen) return undefined
    const onKey = (event) => { if (event.key === 'Escape') setMobileNavOpen(false) }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [mobileNavOpen])

  useEffect(() => {
    if (!accountMenuOpen) return undefined
    const onDown = (event) => {
      if (accountRef.current && !accountRef.current.contains(event.target)) setAccountMenuOpen(false)
    }
    const onKey = (event) => { if (event.key === 'Escape') setAccountMenuOpen(false) }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [accountMenuOpen])

  // Assign UI is for the Social head only; everyone else sees the plan read-only
  // (their tasks still show in the Daily Report). Starts hidden so no member ever
  // flashes the picker before the check resolves.
  const [canAssign, setCanAssign] = useState(false)
  useEffect(() => {
    let alive = true
    fetchTaskAssignAccess()
      .then((res) => { if (alive) setCanAssign(Boolean(res?.can_assign)) })
      .catch(() => { if (alive) setCanAssign(false) })
    return () => { alive = false }
  }, [])

  // Digital/Social head (or super_admin) manages WhatsApp + email account
  // assignments. Members never see the Access screen or account Settings.
  // The Employee Report is stricter: only the worker flagged as Digital Head.
  const [canManageAccess, setCanManageAccess] = useState(null)
  const [canViewEmployeeReport, setCanViewEmployeeReport] = useState(null)
  useEffect(() => {
    let alive = true
    fetchSocialAccess()
      .then((res) => {
        if (!alive) return
        setCanManageAccess(Boolean(res?.can_manage))
        setCanViewEmployeeReport(res?.can_view_employee_report === true)
      })
      .catch(() => {
        if (!alive) return
        setCanManageAccess(false)
        setCanViewEmployeeReport(false)
      })
    return () => { alive = false }
  }, [])

  // Cmd/Ctrl+K jumps to the sidebar tool filter.
  useEffect(() => {
    const onKeyDown = (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        searchRef.current?.focus()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const activeNav = NAV.find((n) => location.pathname === n.path)
  const bulkActive = location.pathname.startsWith('/social/bulk')
  const pageTitle = location.pathname.endsWith('/settings') ? 'Settings'
    : location.pathname.startsWith('/social/bulk/email') ? 'Bulk Email'
      : location.pathname.startsWith('/social/bulk/whatsapp') ? 'Bulk WhatsApp'
        : activeNav?.label || 'Social Panel'
  const q = query.trim().toLowerCase()
  const [bulkOpen, setBulkOpen] = useState(bulkActive)
  useEffect(() => { if (bulkActive) setBulkOpen(true) }, [bulkActive])
  const visibleItems = NAV.filter((item) => {
    const allowedHeadOnly = item.id === 'access'
      ? canManageAccess === true
      : item.id === 'employee-report'
        ? canViewEmployeeReport === true
        : canAssign
    return (
      (!item.headOnly || allowedHeadOnly)
      && (!q || item.label.toLowerCase().includes(q) || (item.children || []).some((c) => c.label.toLowerCase().includes(q)))
    )
  })
  const dashboardItems = visibleItems.filter((item) => item.id === 'leads')
  const planningItems = visibleItems.filter((item) => PLANNING_IDS.has(item.id))
  const reachItems = visibleItems.filter((item) => item.id !== 'leads' && !PLANNING_IDS.has(item.id))
  const displayName = String(user?.name || 'Signed in').trim()
  const firstName = displayName.split(/\s+/)[0]

  const renderItem = (item) => {
    if (item.children?.length) {
      return (
        <div key={item.id} className="ss-nav-group">
          <button
            type="button"
            className={`ss-nav-item ss-nav-parent${bulkActive ? ' is-current' : ''}`}
            onClick={() => setBulkOpen((open) => !open)}
            aria-expanded={bulkOpen}
            title={item.label}
          >
            <span className="ss-nav-item-left">
              {ICONS[item.icon]}
              <span className="ss-nav-item-label">{item.label}</span>
            </span>
            <svg className={`ss-nav-chevron${bulkOpen ? ' is-open' : ''}`} width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9" /></svg>
          </button>
          {bulkOpen && (
            <div className="ss-nav-sub">
              {item.children.map((child) => (
                <NavLink key={child.id} to={child.path} end
                  className={({ isActive }) => `ss-nav-item ss-nav-subitem${isActive ? ' is-active' : ''}`}
                  title={child.label}>
                  <span className="ss-nav-item-left">
                    {ICONS[child.icon]}
                    <span className="ss-nav-item-label">{child.label}</span>
                  </span>
                </NavLink>
              ))}
            </div>
          )}
        </div>
      )
    }
    return (
      <NavLink key={item.id} to={item.path} end
        className={({ isActive }) => `ss-nav-item${isActive ? ' is-active' : ''}`}
        title={item.label}>
        <span className="ss-nav-item-left">
          {ICONS[item.icon]}
          <span className="ss-nav-item-label">{item.label}</span>
        </span>
        {item.id === 'chat' && <ChatNavBadge quiet />}
      </NavLink>
    )
  }

  return (
    <div style={{ display: 'flex', height: '100vh', overflow: 'hidden', background: 'var(--bg)' }}>
      <ToastContainer />
      {mobileNavOpen && (
        <div className="social-nav-overlay" onClick={() => setMobileNavOpen(false)} aria-hidden="true" />
      )}
      <aside className={`social-sidebar-shell${mobileNavOpen ? ' open' : ''}`} style={isSuperAdmin ? { display: 'none' } : undefined} aria-label="Social Panel Navigation">
        <div className="social-sidebar">
          <div className="ss-brand-row">
            <div className="ss-brand-left">
              <div className="ss-brand-mark">SM</div>
              <div>
                <div className="ss-brand-title">Social Panel</div>
                <div className="ss-brand-sub">Content &amp; Reach</div>
              </div>
            </div>
          </div>

          <div className="ss-search-box">
            <svg className="ss-search-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
            <input
              ref={searchRef}
              className="ss-search-input"
              type="text"
              placeholder="Filter tools..."
              aria-label="Filter Social Panel tools"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <span className="ss-kbd-pill">⌘K</span>
          </div>

          <div className="ss-nav-scroll">
            {dashboardItems.length > 0 && (
              <nav className="ss-nav-section" aria-label="Dashboard">
                {dashboardItems.map(renderItem)}
              </nav>
            )}

            {planningItems.length > 0 && (
              <nav className="ss-nav-section" aria-label="Planning">
                <div className="ss-section-label">Planning</div>
                {planningItems.map(renderItem)}
              </nav>
            )}

            {reachItems.length > 0 && (
              <nav className="ss-nav-section" aria-label="Analytics and Outreach">
                <div className="ss-section-label">Analytics &amp; Reach</div>
                {reachItems.map(renderItem)}
              </nav>
            )}

            {visibleItems.length === 0 && (
              <div className="ss-empty">No tools match “{query.trim()}”.</div>
            )}
          </div>

          <div className="ss-divider" />

          <div className="ss-account-wrap" ref={accountRef}>
            {accountMenuOpen && (
              <div className="ss-account-menu" role="menu" aria-label="Account menu">
                {canManageAccess && (
                  <button
                    type="button"
                    role="menuitem"
                    className="ss-account-menu-item"
                    onClick={() => { setAccountMenuOpen(false); navigate('/social/settings') }}
                  >
                    <Settings size={14} />
                    <span>Settings</span>
                  </button>
                )}
                <button
                  type="button"
                  role="menuitem"
                  className="ss-account-menu-item is-danger"
                  onClick={() => { setAccountMenuOpen(false); logout() }}
                >
                  <LogOut size={14} />
                  <span>Log out</span>
                </button>
              </div>
            )}
            <button
              type="button"
              className="ss-account-card"
              title="Account menu"
              aria-label="Open account menu"
              aria-haspopup="menu"
              aria-expanded={accountMenuOpen}
              onClick={() => setAccountMenuOpen((open) => !open)}
            >
              <div className="ss-account-left">
                <div className="ss-account-avatar">{initialsOf(displayName) || '?'}</div>
                <div style={{ minWidth: 0 }}>
                  <div className="ss-account-name">{firstName}</div>
                  <div className="ss-account-role">Social Panel · Online</div>
                </div>
              </div>
              <svg className="ss-account-gear" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ transform: accountMenuOpen ? 'rotate(180deg)' : 'none', transition: 'transform .15s' }}>
                <polyline points="6 9 12 15 18 9" />
              </svg>
            </button>
          </div>
        </div>
      </aside>

      <main className="social-main" style={{ flex: 1, overflow: 'hidden', display: 'flex', flexDirection: 'column', minWidth: 0 }}>
        <header className="panel-dev-topbar" style={{ padding: '10px 20px', borderBottom: '1px solid var(--line)', background: 'var(--card-bg)', display: 'flex', alignItems: 'center', gap: 12, flexShrink: 0 }}>
          <button
            type="button"
            className="social-mobile-btn"
            aria-label="Open navigation"
            onClick={() => setMobileNavOpen(true)}
          >
            <span />
            <span />
            <span />
          </button>
          <div style={{ fontSize: 14, fontWeight: 700, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{pageTitle}</div>
        </header>

        {/* Chat runs edge to edge (no padding, no second scrollbar) so the
            workspace touches the header, right and bottom like in the other
            panels; every other page keeps its padded scroller. */}
        <div
          className={`social-main-scroll${location.pathname.endsWith('/chat') ? ' is-chat' : ''}`}
          style={{ flex: 1, minHeight: 0 }}
        >
          <Routes>
            <Route index element={<Navigate to="csr-finder" replace />} />
            <Route path="daily-report" element={<SocialDailyReport />} />
            <Route path="calendar" element={
              <Suspense fallback={<div style={{ padding: 8, color: 'var(--ink-soft)', fontSize: 13 }}>Loading calendar…</div>}>
                <SocialCalendar />
              </Suspense>
            } />
            <Route path="planner" element={
              <Suspense fallback={<div style={{ padding: 8, color: 'var(--ink-soft)', fontSize: 13 }}>Loading planner…</div>}>
                <SocialMonthlyPlanner canAssign={canAssign} />
              </Suspense>
            } />
            <Route path="suggest-programmes" element={
              <Suspense fallback={<div style={{ padding: 8, color: 'var(--ink-soft)', fontSize: 13 }}>Loading suggestions…</div>}>
                <SuggestProgrammes />
              </Suspense>
            } />
            <Route path="tickets" element={
              <Suspense fallback={<div style={{ padding: 8, color: 'var(--ink-soft)', fontSize: 13 }}>Loading tickets…</div>}>
                <SocialTickets canResolve canDelete />
              </Suspense>
            } />
            <Route path="reels-checklist" element={
              <div className="panel-event-head">
                <Suspense fallback={<div style={{ padding: 8, color: 'var(--ink-soft)', fontSize: 13 }}>Loading checklist…</div>}>
                  <ReelsChecklist />
                </Suspense>
              </div>
            } />
            <Route path="monthly-report" element={
              <div className="panel-event-head">
                <Suspense fallback={<div style={{ padding: 8, color: 'var(--ink-soft)', fontSize: 13 }}>Loading report…</div>}>
                  <EventReports initialMode="monthly" accent="#ec4899" accent2="#8b5cf6" />
                </Suspense>
              </div>
            } />
            <Route path="leads" element={<SocialLeadsReport />} />
            <Route path="employee-report" element={canViewEmployeeReport === null ? (
              <div style={{ padding: 8, color: 'var(--ink-soft)', fontSize: 13 }}>Checking access…</div>
            ) : canViewEmployeeReport ? (
              <Suspense fallback={<div style={{ padding: 8, color: 'var(--ink-soft)', fontSize: 13 }}>Loading employee report…</div>}>
                <SocialEmployeeReport />
              </Suspense>
            ) : <Navigate to="/social/calendar" replace />} />
            <Route path="bulk" element={<Navigate to="/social/bulk/email" replace />} />
            <Route path="bulk/email" element={
              <Suspense fallback={<div style={{ padding: 8, color: 'var(--ink-soft)', fontSize: 13 }}>Loading bulk email…</div>}>
                <SocialBulk channel="email" />
              </Suspense>
            } />
            <Route path="bulk/whatsapp" element={
              <Suspense fallback={<div style={{ padding: 8, color: 'var(--ink-soft)', fontSize: 13 }}>Loading bulk WhatsApp…</div>}>
                <SocialBulk channel="whatsapp" />
              </Suspense>
            } />
            <Route path="bulk-email" element={<Navigate to="/social/bulk/email" replace />} />
            <Route path="whatsapp-bulk" element={<Navigate to="/social/bulk/whatsapp" replace />} />
            <Route path="google-ads" element={
              <Suspense fallback={<div style={{ padding: 8, color: 'var(--ink-soft)', fontSize: 13 }}>Loading Google Analytics…</div>}>
                <SocialGoogleAds />
              </Suspense>
            } />
            <Route path="meta-ads" element={
              <Suspense fallback={<div style={{ padding: 8, color: 'var(--ink-soft)', fontSize: 13 }}>Loading Meta Ads…</div>}>
                <MetaAdsPage />
              </Suspense>
            } />

            <Route path="master-database" element={
              <Suspense fallback={<div style={{ padding: 8, color: 'var(--ink-soft)', fontSize: 13 }}>Loading master database…</div>}>
                <SocialMasterDatabase />
              </Suspense>
            } />
            <Route path="ai-scrapper" element={
              <Suspense fallback={<div style={{ padding: 8, color: 'var(--ink-soft)', fontSize: 13 }}>Loading AI scrapper…</div>}>
                <SocialAiScrapper />
              </Suspense>
            } />
            <Route path="csr-finder" element={
              <Suspense fallback={<div style={{ padding: 8, color: 'var(--ink-soft)', fontSize: 13 }}>Loading CSR Finder…</div>}>
                <CsrFinder />
              </Suspense>
            } />
            <Route path="settings" element={canManageAccess === null ? (
              <div style={{ padding: 8, color: 'var(--ink-soft)', fontSize: 13 }}>Checking access…</div>
            ) : canManageAccess ? (
              <Suspense fallback={<div style={{ padding: 8, color: 'var(--ink-soft)', fontSize: 13 }}>Loading settings…</div>}>
                <SocialSettings />
              </Suspense>
            ) : <Navigate to="/social/calendar" replace />} />
            <Route path="access" element={
              <Suspense fallback={<div style={{ padding: 8, color: 'var(--ink-soft)', fontSize: 13 }}>Loading account access…</div>}>
                <SocialAccess />
              </Suspense>
            } />
            <Route path="chat" element={<ChatWorkspace />} />
            <Route path="*" element={<Navigate to="/social/calendar" replace />} />
          </Routes>
        </div>
      </main>
    </div>
  )
}
