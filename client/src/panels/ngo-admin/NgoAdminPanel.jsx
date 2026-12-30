import { useState, useEffect, useRef, Suspense, lazy } from 'react'
import { Routes, Route, NavLink, useNavigate, useLocation, Navigate } from 'react-router-dom'
import { LogOut, LayoutDashboard, Building2, UsersRound, Ticket, MessagesSquare } from 'lucide-react'
import { useUcs } from '../../store'
import { themes, applyTheme } from '../hr/theme'
import { usePolling } from './hooks/usePolling'
import { api } from '../../api/auth'
import { requestNotifPermission, showDesktopNotification } from '../../utils/desktopNotif'
import { masterSearch } from './api/auth'
import NotificationDrawer from '../../components/NotificationDrawer'
import SettingsDrawer from '../../components/SettingsDrawer'
import DonorDetailModal from '../../components/DonorDetailModal'
import NoticePopup from '../../components/NoticePopup'
import { useMeeting, startMeeting, endMeeting } from '../../meetingStore'
import { toast } from '../../components/Toast'
import ToastContainer from '../../components/Toast'
import ChatWorkspace from '../../components/chat/ChatWorkspace'
import RouteSkeleton from './pages/RouteSkeleton'
import ChatNavBadge from '../../components/chat/ChatNavBadge'
import '../social/socialSidebar.css'
import './ngoAdminSkin.css'

const Dashboard = lazy(() => import('./pages/DashboardNew'))
const StationManagement = lazy(() => import('./pages/StationManagement'))
const WhatsAppReplyLeads = lazy(() => import('./pages/LeadsHubNew'))
const NgoAttendance = lazy(() => import('./pages/Attendance'))
const SearchResults = lazy(() => import('./pages/SearchResults'))
const TechnicalTickets = lazy(() => import('../../components/TechnicalTickets'))
const TicketsNew = lazy(() => import('./pages/TicketsNew'))
const StationWhatsApp = lazy(() => import('../fro/pages/StationWhatsApp'))

const NAV = [
  { id: 'dashboard', path: '/ngo-admin/dashboard', label: 'Dashboard', icon: 'dashboard' },
  { id: 'station-mgmt', path: '/ngo-admin/station-mgmt', label: 'Stations & FROs', icon: 'station' },
  { id: 'leads-hub', path: '/ngo-admin/leads-hub', label: 'Leads Hub', icon: 'leads' },

  // { id: 'attendance', path: '/ngo-admin/attendance', label: 'Attendance', icon: 'attendance' },
  { id: 'my-tickets', path: '/ngo-admin/my-tickets', label: 'Tickets', icon: 'tickets' },
  { id: 'whatsapp', path: '/ngo-admin/whatsapp', label: 'WhatsApp', icon: 'chat' },
  { id: 'chat', path: '/ngo-admin/chat', label: 'UCS Chat', icon: 'chat' },
]

const ICONS = {
  dashboard: <LayoutDashboard size={18} strokeWidth={1.9} />,
  station: <Building2 size={18} strokeWidth={1.9} />,
  leads: <UsersRound size={18} strokeWidth={1.9} />,
  tickets: <Ticket size={18} strokeWidth={1.9} />,
  chat: <MessagesSquare size={18} strokeWidth={1.9} />,
}

// Flat sidebar order.
const SIDEBAR_ITEMS = ['dashboard', 'station-mgmt', 'leads-hub', 'chat', 'my-tickets']

const MAX_DROPDOWN = 4

const currency = n => n != null ? '\u20B9' + Number(n).toLocaleString('en-IN') : '\u2014'

const initialsOf = (name) => String(name || '')
  .trim()
  .split(/\s+/)
  .filter(Boolean)
  .slice(0, 2)
  .map(part => part[0])
  .join('')
  .toUpperCase()

function Sidebar({ open, onClose, onOpenSettings }) {
  const location = useLocation()
  const { user, logout } = useUcs()
  const [filter, setFilter] = useState('')
  const searchRef = useRef(null)
  const accountRef = useRef(null)
  const [logoutMenuOpen, setLogoutMenuOpen] = useState(false)

  useEffect(() => {
    if (!logoutMenuOpen) return undefined
    const onDown = (event) => {
      if (accountRef.current && !accountRef.current.contains(event.target)) setLogoutMenuOpen(false)
    }
    const onKey = (event) => { if (event.key === 'Escape') setLogoutMenuOpen(false) }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [logoutMenuOpen])

  // Cmd/Ctrl+K jumps to the sidebar tool filter, same as the Social Panel.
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

  const q = filter.trim().toLowerCase()
  const visibleIds = SIDEBAR_ITEMS.filter((id) => {
    if (!q) return true
    const item = NAV.find((n) => n.id === id)
    return String(item?.label || '').toLowerCase().includes(q)
  })

  const displayName = String(user?.name || 'Admin').trim()
  const firstName = displayName.split(/\s+/)[0]

  const renderItem = (id) => {
    const n = NAV.find(item => item.id === id)
    if (!n) return null
    const active = location.pathname === n.path || location.pathname.startsWith(n.path + '/')
    return (
      <NavLink
        key={n.id}
        to={n.path}
        className={`ss-nav-item${active ? ' is-active' : ''}`}
        onClick={() => onClose?.()}
        title={n.label}
      >
        <span className="ss-nav-item-left">
          <span className="ss-nav-icon">{ICONS[n.icon]}</span>
          <span className="ss-nav-item-label">{n.label}</span>
        </span>
        {n.id === 'chat' && <ChatNavBadge quiet />}
      </NavLink>
    )
  }

  return (
    <>
      {open && <div className="sidebar-overlay" onClick={onClose} />}
      <aside className={`social-sidebar-shell nga-sidebar-shell${open ? ' open' : ''}`} aria-label="UFS Admin Navigation">
        <div className="social-sidebar">
          <div className="ss-brand-row">
            <div className="ss-brand-left">
              <div className="ss-brand-mark">NA</div>
              <div>
                <div className="ss-brand-title">UFS</div>
                <div className="ss-brand-sub">Admin Panel</div>
              </div>
            </div>
          </div>

          <div className="ss-search-box">
            <svg className="ss-search-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" />
            </svg>
            <input
              ref={searchRef}
              className="ss-search-input"
              type="text"
              placeholder="Filter tools..."
              aria-label="Filter UFS Admin tools"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
            <span className="ss-kbd-pill">⌘K</span>
          </div>

          <div className="ss-nav-scroll">
            {visibleIds.length > 0 ? (
              <nav className="ss-nav-section" aria-label="Admin & Operations">
                <div className="ss-section-label">Admin &amp; Operations</div>
                {visibleIds.map(renderItem)}
              </nav>
            ) : (
              <div className="ss-empty">No tools match “{filter.trim()}”.</div>
            )}
          </div>

          <div className="ss-divider" />

          <div className="ss-account-wrap" ref={accountRef}>
            {logoutMenuOpen && (
              <div className="ss-account-menu" role="menu" aria-label="Account menu">
                <button
                  type="button"
                  role="menuitem"
                  className="ss-account-menu-item is-danger"
                  onClick={() => { setLogoutMenuOpen(false); onClose?.(); logout(); }}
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
              aria-expanded={logoutMenuOpen}
              onClick={() => setLogoutMenuOpen((open) => !open)}
            >
              <div className="ss-account-left">
                <div className="ss-account-avatar">{initialsOf(displayName) || '?'}</div>
                <div style={{ minWidth: 0 }}>
                  <div className="ss-account-name">{firstName}</div>
                  <div className="ss-account-role">UFS Admin · Online</div>
                </div>
              </div>
              <svg className="ss-account-gear" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ transform: logoutMenuOpen ? 'rotate(180deg)' : 'none', transition: 'transform .15s' }}>
                <polyline points="6 9 12 15 18 9" />
              </svg>
            </button>
          </div>
        </div>
      </aside>
    </>
  )
}

export default function NgoAdminPanel() {
  const { user, logout } = useUcs()
  const navigate = useNavigate()
  const [showMenu, setShowMenu] = useState(false)
  const [showSettings, setShowSettings] = useState(false)
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const isSuperAdmin = user?.role === 'super_admin'
  // Desktop rail state, kept across reloads the same way the theme is. Collapsing
  // is a deliberate choice about how much of the board you can see, so it should
  // survive a refresh rather than springing open on every one.
  const [themeName, setThemeName] = useState(() => localStorage.getItem('ngoadmin_theme') || 'sky')
  const [searchQuery, setSearchQuery] = useState('')
  const [searchResults, setSearchResults] = useState({ donors: [], fros: [], stations: [] })
  const [showSearchDropdown, setShowSearchDropdown] = useState(false)
  const [searchingMaster, setSearchingMaster] = useState(false)
  const [selectedResult, setSelectedResult] = useState(null)
  const [showDonorDetail, setShowDonorDetail] = useState(null)
  const searchRef = useRef(null)
  const searchTimer = useRef(null)
  const menuRef = useRef(null)
  const location = useLocation()
  const [allNotifs, setAllNotifs] = useState([]);
  const [showNotifList, setShowNotifList] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const notifRef = useRef(null);
  let _initSeenNotifs = []; try { _initSeenNotifs = JSON.parse(localStorage.getItem('ngoadmin_seen_notifs') || '[]'); } catch { /* corrupted */ }
  const seenNotifIds = useRef(new Set(_initSeenNotifs));

  // Team-scoped meeting mode (admin starts/ends; MeetingGate blocks only selected teams' FROs).
  const meeting = useMeeting();
  const meetingActive = !!meeting;
  const [meetingBusy, setMeetingBusy] = useState(false);
  const [showMeetingPrompt, setShowMeetingPrompt] = useState(false);
  const [meetingTitle, setMeetingTitle] = useState('');
  const [meetingTeams, setMeetingTeams] = useState([]);
  const [teamsList, setTeamsList] = useState([]);

  useEffect(() => {
    if (meetingActive) setShowMeetingPrompt(false);
  }, [meetingActive]);

  const toggleMeetingTeam = (t) => {
    setMeetingTeams(prev => prev.includes(t) ? prev.filter(x => x !== t) : [...prev, t]);
  };

  const loadTeams = () => {
    api('/teams', { _prefix: 'ucs' })
      .then(data => setTeamsList(data?.teams || []))
      .catch(err => console.error('Error:', err.message));
  };

  useEffect(() => {
    if (showMeetingPrompt) loadTeams();
  }, [showMeetingPrompt]);

  const handleStartMeeting = async () => {
    if (meetingBusy) return;
    setMeetingBusy(true);
    try {
      await startMeeting(meetingTitle.trim() || undefined, meetingTeams.length ? meetingTeams : undefined);
    } catch (e) { console.error('Error:', e.message); }
    finally {
      setMeetingBusy(false);
      setShowMeetingPrompt(false);
      setMeetingTitle('');
      setMeetingTeams([]);
    }
  };

  const handleEndMeeting = async () => {
    if (meetingBusy) return;
    setMeetingBusy(true);
    try {
      await endMeeting();
    } catch (e) { console.error('Error:', e.message); }
    finally { setMeetingBusy(false); }
  };

  // Log out every open FRO session: closes their CRM sessions, flips live
  // status to offline, and broadcasts fro:force-logout so each FRO panel is
  // pushed back to the login screen (the heartbeat 401 guard catches stale tabs
  // that missed the event).
  const logoutAllBusy = useRef(false);
  const handleLogoutAllFros = async () => {
    if (logoutAllBusy.current) return;
    if (!window.confirm('Log out ALL FROs?\n\nEvery open FRO panel will be sent back to the login screen. FROs can log in again anytime.')) return;
    logoutAllBusy.current = true;
    try {
      const d = await api('/fro/status/logout-all', { method: 'POST', body: JSON.stringify({}), _prefix: 'ucs' });
      toast(`Logged out ${d?.loggedOut || 0} FRO session(s)`, 'success', 4000);
    } catch (e) {
      toast(e?.message || 'Failed to log out FROs', 'error', 4000);
    } finally {
      logoutAllBusy.current = false;
    }
  };

  const loadNotifications = () => {
    const uid = user?.id;
    if (!uid) return;
    api(`/notifications/${uid}`, { _prefix: 'ucs' })
      .then(data => {
        const all = data || [];
        const unread = all.filter(n => !n.read_at);
        setAllNotifs(unread);
        unread.forEach(n => {
          if (!seenNotifIds.current.has(n.id)) {
            seenNotifIds.current.add(n.id);
            localStorage.setItem('ngoadmin_seen_notifs', JSON.stringify([...seenNotifIds.current]));
            showDesktopNotification(n.title, n.body);
          }
        });
      })
      .catch((err) => { console.error('Error:', err.message); });
  };

  useEffect(() => {
    if (themes[themeName]) {
      applyTheme(themes[themeName], '.panel-ngo-admin')
      const t = themes[themeName]
      const el = document.querySelector('.panel-ngo-admin') || document.documentElement
      el.style.setProperty('--bg', t.sand); el.style.setProperty('--card-bg', t.paper); el.style.setProperty('--sage-light', t['sage-soft'])
    }
    localStorage.setItem('ngoadmin_theme', themeName)
  }, [themeName])

  useEffect(() => {
    loadNotifications();
    requestNotifPermission();
  }, [user?.id]);

  // Polling for notifications (replaces useRealtime)
  usePolling(
    () => loadNotifications(),
    30000,
    {
      enabled: !!user?.id,
    }
  );

  useEffect(() => {
    const handler = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) setShowMenu(false)
      if (notifRef.current && !notifRef.current.contains(e.target)) setShowNotifList(false)
    }
    if (showMenu || showNotifList) document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [showMenu, showNotifList])

  const handleMasterSearch = async (q) => {
    setSearchQuery(q);
    if (!q || q.trim().length < 2) {
      setSearchResults({ donors: [], fros: [], stations: [] });
      setShowSearchDropdown(false);
      return;
    }
    if (searchTimer.current) clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(async () => {
      setSearchingMaster(true);
      try {
        const results = await masterSearch(q.trim());
        setSearchResults(results);
        setShowSearchDropdown(true);
      } catch { setShowSearchDropdown(false); }
      finally { setSearchingMaster(false); }
    }, 300);
  };

  useEffect(() => {
    if (!showSearchDropdown) return;
    const handler = (e) => {
      if (searchRef.current && !searchRef.current.contains(e.target)) setShowSearchDropdown(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [showSearchDropdown]);

  if (user && user.role !== 'admin' && user.role !== 'super_admin') {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100vh', gap: 16, padding: 32, textAlign: 'center' }}>
        <span className="material-symbols-outlined" style={{ fontSize: 48, color: '#94a3b8' }}>lock</span>
        <h2 style={{ margin: 0, fontSize: 20, fontWeight: 700, color: '#1F332B' }}>Access Restricted</h2>
        <p style={{ margin: 0, fontSize: 14, color: '#64748b', maxWidth: 400 }}>
          Admin panel requires an <strong>Admin</strong> account.<br />
          Your current role is <strong>{user?.role || 'unknown'}</strong>.
        </p>
        <button onClick={() => navigate('/sa/dashboard')} style={{ marginTop: 8, padding: '10px 24px', borderRadius: 10, border: 'none', background: '#1d4ed8', color: '#fff', fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>
          Back to Dashboard
        </button>
      </div>
    )
  }
  const searchTotal = (searchResults.donors?.length || 0) + (searchResults.fros?.length || 0) + (searchResults.stations?.length || 0);

  const meta = NAV.find(n => location.pathname === n.path || location.pathname.startsWith(n.path + '/'))
  const userName = user?.name || 'Admin'
  const initials = userName.split(' ').map(w => w[0]).slice(0, 2).join('').toUpperCase()

  const drawerSections = [
    { label: 'Notifications', type: 'notifications', items: allNotifs },
  ];

  const markRead = async (notifId) => {
    try { await api(`/notifications/${notifId}/read`, { method: 'PUT', _prefix: 'ucs' }); loadNotifications(); }
    catch (e) { console.error('Error:', e.message); }
  };

  const handleDrawerItemClick = (item, section) => {
    setDrawerOpen(false);
  };

return (
    <div className="app nga-app">
      {!isSuperAdmin && (
        <Sidebar
          open={sidebarOpen}
          onClose={() => setSidebarOpen(false)}
          onOpenSettings={() => { setSidebarOpen(false); setShowSettings(true) }}
        />
      )}
      <div className="main">
        <header className="topbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flex: 1 }}>
            <button className="hamburger" onClick={() => setSidebarOpen(true)} aria-label="Open menu">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="3" y1="6" x2="21" y2="6" /><line x1="3" y1="12" x2="21" y2="12" /><line x1="3" y1="18" x2="21" y2="18" /></svg>
            </button>
            <div style={{ minWidth: 140 }}>
              <div className="eyebrow">Admin</div>
              <h2>{meta?.label || 'Dashboard'}</h2>
            </div>
            {/* Global search */}
            <div ref={searchRef} style={{ position:'relative', flex: 1, maxWidth: 420 }}>
              <div style={{ display:'flex', gap:4, alignItems:'center', background:'var(--card-bg)', borderRadius:8, border:'1px solid var(--line)', padding:'4px 8px' }}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--ink-soft)" strokeWidth="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
                <input type="text" value={searchQuery}
                  onChange={e => handleMasterSearch(e.target.value)}
                  onFocus={() => { if (searchTotal > 0) setShowSearchDropdown(true); }}
                  onKeyDown={e => { if (e.key === 'Enter' && searchQuery.trim().length >= 2) { setShowSearchDropdown(false); navigate(`/ngo-admin/search?q=${encodeURIComponent(searchQuery.trim())}`); } }}
                  placeholder="Search donors, FROs, stations..."
                  style={{ flex:1, border:'none', outline:'none', fontSize:11, fontFamily:'inherit', background:'transparent', padding:'4px 0', minWidth:0 }} />
                {searchQuery && (
                  <span style={{ fontSize:12, color:'var(--ink-soft)', cursor:'pointer' }}
                    onClick={() => { setSearchQuery(''); setSearchResults({ donors:[], fros:[], stations:[] }); setShowSearchDropdown(false); }}>?</span>
                )}
                {searchingMaster && <span style={{ fontSize:9, color:'var(--ink-soft)' }}>�</span>}
              </div>
              {showSearchDropdown && searchTotal > 0 && (
                <div style={{ position:'absolute', top:'100%', left:0, right:0, background:'#fff', border:'1px solid var(--line)', borderRadius:8, boxShadow:'0 4px 16px rgba(0,0,0,.12)', zIndex:200, maxHeight:360, overflowY:'auto', marginTop:2 }}>
                  {searchResults.donors?.length > 0 && (
                    <div>
                      <div style={{ padding:'6px 10px', fontSize:9, fontWeight:700, color:'var(--ink-soft)', textTransform:'uppercase', letterSpacing:.5, background:'var(--bg)' }}>Donors ({searchResults.donors.length})</div>
                      {searchResults.donors.slice(0, 5).map(d => (
                        <div key={d.id} onClick={() => { setShowSearchDropdown(false); setSelectedResult({ type: 'donor', data: d }); }}
                          style={{ padding:'6px 10px', cursor:'pointer', display:'flex', alignItems:'center', gap:8, transition:'background .1s' }}
                          onMouseEnter={e => e.currentTarget.style.background='#f3f4f6'} onMouseLeave={e => e.currentTarget.style.background=''}>
                          <div style={{ width:24, height:24, borderRadius:'50%', background:'#dcfce7', display:'flex', alignItems:'center', justifyContent:'center', fontSize:9, fontWeight:700, color:'#16a34a' }}>{d.name?.[0] || '?'}</div>
                          <div style={{ flex:1, minWidth:0 }}>
                            <div style={{ fontSize:11, fontWeight:600, color:'#111827' }}>{d.name || 'Unknown'}</div>
                            <div style={{ fontSize:9, color:'var(--ink-soft)' }}>{d.mobile_number || ''}{d.city ? ` � ${d.city}` : ''}</div>
                          </div>
                        </div>
                      ))}
                      {searchResults.donors.length > 5 && <div style={{ padding:'4px 10px', fontSize:9, color:'var(--ink-soft)', textAlign:'center' }}>+{searchResults.donors.length - 5} more</div>}
                    </div>
                  )}
                  {searchResults.fros?.length > 0 && (
                    <div>
                      <div style={{ padding:'6px 10px', fontSize:9, fontWeight:700, color:'var(--ink-soft)', textTransform:'uppercase', letterSpacing:.5, background:'var(--bg)' }}>FROs ({searchResults.fros.length})</div>
                      {searchResults.fros.slice(0, 5).map(f => (
                        <div key={f.id} onClick={() => { setShowSearchDropdown(false); setSelectedResult({ type: 'fro', data: f }); }}
                          style={{ padding:'6px 10px', cursor:'pointer', display:'flex', alignItems:'center', gap:8, transition:'background .1s' }}
                          onMouseEnter={e => e.currentTarget.style.background='#f3f4f6'} onMouseLeave={e => e.currentTarget.style.background=''}>
                          <div style={{ width:24, height:24, borderRadius:'50%', background:'#e0e7ff', display:'flex', alignItems:'center', justifyContent:'center', fontSize:9, fontWeight:700, color:'#4338ca' }}>{f.name?.[0] || '?'}</div>
                          <div style={{ flex:1, minWidth:0 }}>
                            <div style={{ fontSize:11, fontWeight:600, color:'#111827' }}>{f.name || 'Unknown'}</div>
                            <div style={{ fontSize:9, color:'var(--ink-soft)' }}>{f.login_id || ''}{f.is_active !== false ? ' � Active' : ' � Inactive'}</div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                  {searchResults.stations?.length > 0 && (
                    <div>
                      <div style={{ padding:'6px 10px', fontSize:9, fontWeight:700, color:'var(--ink-soft)', textTransform:'uppercase', letterSpacing:.5, background:'var(--bg)' }}>Stations ({searchResults.stations.length})</div>
                      {searchResults.stations.slice(0, 5).map((s, i) => (
                        <div key={`${s.station}-${i}`} onClick={() => { setShowSearchDropdown(false); setSelectedResult({ type: 'station', data: s }); }}
                          style={{ padding:'6px 10px', cursor:'pointer', display:'flex', alignItems:'center', gap:8, transition:'background .1s' }}
                          onMouseEnter={e => e.currentTarget.style.background='#f3f4f6'} onMouseLeave={e => e.currentTarget.style.background=''}>
                          <div style={{ width:24, height:24, borderRadius:'50%', background:'#fef3c7', display:'flex', alignItems:'center', justifyContent:'center', fontSize:9, fontWeight:700, color:'#d97706' }}>S</div>
                          <div style={{ flex:1, minWidth:0 }}>
                            <div style={{ fontSize:11, fontWeight:600, color:'#111827' }}>{s.station || 'Unknown'}</div>
                            <div style={{ fontSize:9, color:'var(--ink-soft)' }}>
                              {s.workers?.name || 'No FRO'}
                              {s.donor_count != null ? ` • ${typeof s.donor_count === 'object' ? Object.values(s.donor_count).reduce((sum, v) => sum + (Number(v) || 0), 0) : s.donor_count} donors` : ''}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                  <div style={{ padding:'6px 10px', borderTop:'1px solid var(--line)', textAlign:'center' }}>
                    <span onClick={() => { setShowSearchDropdown(false); navigate(`/ngo-admin/search?q=${encodeURIComponent(searchQuery.trim())}`); }}
                      style={{ fontSize:10, color:'var(--sage)', cursor:'pointer', fontWeight:600 }}>View all results ?</span>
                  </div>
                </div>
              )}
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            {meetingActive && (
              <span
                title={meeting?.title || 'Meeting in progress'}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6, height: 28, padding: '0 10px', borderRadius: 999, background: '#f5f3ff', color: '#6d28d9', border: '1px solid #ddd6fe', fontSize: 10.5, fontWeight: 800, whiteSpace: 'nowrap' }}
              >
                <span style={{ width: 6, height: 6, borderRadius: '50%', background: '#7c3aed' }} />
                Meeting live
              </span>
            )}
            <div
              className="topbar-user"
              ref={menuRef}
              onClick={() => setShowMenu(!showMenu)}
              style={{ display: 'flex', alignItems: 'center', gap: 9, padding: '4px 9px 4px 4px', borderRadius: 12, cursor: 'pointer', border: '1px solid transparent', background: showMenu ? 'var(--bg)' : 'transparent' }}
            >
              <div className="avatar">{initials}</div>
              <div className="desktop-only" style={{ lineHeight: 1.2, minWidth: 0 }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--ink)', whiteSpace: 'nowrap', maxWidth: 130, overflow: 'hidden', textOverflow: 'ellipsis' }}>{userName}</div>
                <div style={{ fontSize: 10, color: 'var(--ink-soft)' }}>Admin</div>
              </div>
              <svg className="desktop-only" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="var(--ink-soft)" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0, transform: showMenu ? 'rotate(180deg)' : 'none', transition: 'transform .15s' }}>
                <polyline points="6 9 12 15 18 9" />
              </svg>
              {showMenu && (
                <div className="user-menu" onClick={e => e.stopPropagation()}>
                  <div className="user-menu-item" style={{flexDirection:'column', alignItems:'flex-start', gap:2, cursor:'default'}}>
                    <div style={{fontWeight:600, fontSize:13}}>{userName}</div>
                    <div style={{fontSize:11, color:'var(--ink-soft)'}}>Admin</div>
                  </div>
                  <div className="user-menu-divider" />
                  <div className="user-menu-item" onClick={() => { setShowMenu(false); setShowSettings(true); }} style={{cursor:'pointer'}}>
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06A1.65 1.65 0 0 0 19.32 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
                    Settings
                  </div>
                  <div className="user-menu-divider" />
                  <div
                    className="user-menu-item"
                    onClick={() => { setShowMenu(false); if (meetingActive) handleEndMeeting(); else setShowMeetingPrompt(true); }}
                    style={{ cursor: 'pointer', color: meetingActive ? '#b91c1c' : '#6d28d9', fontWeight: 600 }}
                  >
                    {meetingActive ? (
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="6" y="6" width="12" height="12" rx="2" /></svg>
                    ) : (
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polygon points="23 7 16 12 23 17 23 7" /><rect x="1" y="5" width="15" height="14" rx="2" /></svg>
                    )}
                    {meetingActive ? 'End meeting' : 'Start meeting'}
                  </div>
                  <div
                    className="user-menu-item"
                    onClick={() => { setShowMenu(false); handleLogoutAllFros(); }}
                    style={{ cursor: 'pointer', color: '#b91c1c', fontWeight: 600 }}
                  >
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                      <circle cx="9" cy="7" r="4" />
                      <line x1="17" y1="11" x2="23" y2="11" />
                    </svg>
                    Logout all FROs
                  </div>
                  <div className="user-menu-divider" />
                  <button className="user-menu-item" onClick={() => { setShowMenu(false); logout() }}>
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>
                    Sign out
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>
        <SettingsDrawer
          open={showSettings}
          onClose={() => setShowSettings(false)}
          themes={themes}
          themeName={themeName}
          onThemeChange={(key) => setThemeName(key)}
        />

        {!meetingActive && showMeetingPrompt && (
          <div
            onClick={() => !meetingBusy && setShowMeetingPrompt(false)}
            style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 3000, padding: 20 }}
          >
            <div
              onClick={e => e.stopPropagation()}
              style={{ width: 340, maxWidth: '94vw', background: '#fff', border: '1px solid var(--line)', borderRadius: 16, boxShadow: '0 24px 70px rgba(15,23,42,.3)', padding: 18 }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
                <span style={{ width: 34, height: 34, borderRadius: '50%', background: '#f5f3ff', color: '#7c3aed', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polygon points="23 7 16 12 23 17 23 7" /><rect x="1" y="5" width="15" height="14" rx="2" /></svg>
                </span>
                <div>
                  <div style={{ fontSize: 14, fontWeight: 800, color: 'var(--ink)' }}>Start team meeting</div>
                  <div style={{ fontSize: 10.5, color: 'var(--ink-soft)' }}>Selected teams' FROs get a blocking popup; live counters pause.</div>
                </div>
              </div>
              <input
                type="text"
                value={meetingTitle}
                onChange={e => setMeetingTitle(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') handleStartMeeting(); }}
                placeholder="Optional title (e.g. All-hands)"
                style={{ width: '100%', boxSizing: 'border-box', padding: '8px 10px', borderRadius: 8, border: '1px solid var(--line)', fontSize: 12, fontFamily: 'inherit', outline: 'none', background: 'var(--bg)' }}
              />
              {teamsList.length > 0 && (
                <div style={{ marginTop: 12 }}>
                  <div style={{ marginBottom: 6, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <span style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--ink-soft)', textTransform: 'uppercase', letterSpacing: .5 }}>Apply to teams</span>
                    <button
                      onClick={() => setMeetingTeams(meetingTeams.length ? [] : [...teamsList])}
                      style={{ border: 'none', background: 'none', color: '#7c3aed', fontSize: 10.5, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', padding: 0 }}
                    >{meetingTeams.length ? 'Clear' : 'Select all teams'}</button>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                    {teamsList.map(t => (
                      <label key={t} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '6px 8px', borderRadius: 8, border: '1px solid var(--line)', background: meetingTeams.includes(t) ? '#f5f3ff' : 'var(--bg)', cursor: 'pointer', fontSize: 11.5, fontWeight: 600, color: 'var(--ink)' }}>
                        <input type="checkbox" checked={meetingTeams.includes(t)} onChange={() => toggleMeetingTeam(t)} style={{ accentColor: '#7c3aed', margin: 0, cursor: 'pointer' }} />
                        {t}
                      </label>
                    ))}
                  </div>
                  <div style={{ marginTop: 6, fontSize: 10, color: meetingTeams.length ? '#7c3aed' : 'var(--ink-soft)', fontWeight: 600 }}>
                    {meetingTeams.length
                      ? `Only ${meetingTeams.join(', ')} will be paused. FROs with no team assigned always get it too.`
                      : 'No teams selected → applies to all teams (company-wide).'}
                  </div>
                </div>
              )}
              <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
                <button
                  onClick={handleStartMeeting}
                  disabled={meetingBusy}
                  style={{ flex: 1, padding: '9px 0', borderRadius: 9, border: 'none', background: '#7c3aed', color: '#fff', fontSize: 12, fontWeight: 700, cursor: meetingBusy ? 'default' : 'pointer', fontFamily: 'inherit' }}
                >{meetingBusy ? 'Starting…' : 'Start Meeting'}</button>
                <button
                  onClick={() => setShowMeetingPrompt(false)}
                  disabled={meetingBusy}
                  style={{ flex: 1, padding: '9px 0', borderRadius: 9, border: '1px solid var(--line)', background: '#fff', color: 'var(--ink-soft)', fontSize: 12, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}
                >Cancel</button>
              </div>
            </div>
          </div>
        )}

        <div className="content-body" style={{ marginRight: drawerOpen ? 320 : 0, transition: 'margin-right .25s ease' }}>
          <Suspense fallback={<RouteSkeleton path={location.pathname} />}>
          <Routes>
            <Route index element={<Navigate to="dashboard" replace />} />
        <Route path="dashboard" element={<Dashboard />} />
        <Route path="station-mgmt" element={<StationManagement />} />
<Route path="leads-hub" element={<WhatsAppReplyLeads />} />
        {/* Old bookmark: the same screen used to live at /wa-reply-leads. */}
        <Route path="wa-reply-leads" element={<Navigate to="/ngo-admin/leads-hub" replace />} />
            <Route path="attendance" element={<NgoAttendance />} />
            <Route path="search" element={<SearchResults />} />
            <Route path="my-tickets" element={<TicketsNew />} />
            <Route path="to-super-admin" element={<TechnicalTickets panel="ngo_admin" toSuperAdmin canResolve canRaise={false} />} />
            <Route path="chat" element={<ChatWorkspace />} />
        <Route path="whatsapp" element={<StationWhatsApp />} />
            <Route path="*" element={<Navigate to="dashboard" replace />} />
          </Routes>
          </Suspense>
        </div>
      </div>
      {/* Search Result Detail Modal */}
      {selectedResult && (() => {
        const r = selectedResult.data
        const close = () => setSelectedResult(null)
        const iname = (name) => (name || '?').split(' ').map(w => w[0]).slice(0, 2).join('').toUpperCase()
        const bgMap = { donor: '#dcfce7', fro: '#e0e7ff', station: '#fef3c7' }
        const colorMap = { donor: '#16a34a', fro: '#4338ca', station: '#d97706' }
        const iconMap = { donor: '??', fro: '??', station: '??' }

        if (selectedResult.type === 'donor') {
          const asgn = r.assignments?.[0]
          return (
            <div className="modal-overlay" onClick={close}>
              <div className="modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 560, borderRadius: 'var(--radius)', overflow: 'hidden' }}>
                <div style={{ padding: '18px 22px', borderBottom: '1px solid var(--line)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <div style={{ width: 40, height: 40, borderRadius: '50%', background: bgMap.donor, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 14, fontWeight: 700, color: colorMap.donor }}>{iname(r.name)}</div>
                    <div>
                      <div style={{ fontSize: 15, fontWeight: 700 }}>{r.name || 'Unknown'}</div>
                      <div style={{ fontSize: 11, color: 'var(--ink-soft)' }}>{r.mobile_number || ''}{r.email ? ` � ${r.email}` : ''}</div>
                    </div>
                  </div>
                  <span className="material-symbols-outlined" style={{ fontSize: 18, cursor: 'pointer', color: 'var(--ink-soft)' }} onClick={close}>close</span>
                </div>
                <div style={{ padding: '16px 22px', background: 'var(--bg)' }}>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}>
                    <div className="card" style={{ margin: 0, padding: '8px 10px' }}>
                      <div style={{ fontSize: 8, fontWeight: 600, color: 'var(--ink-soft)', textTransform: 'uppercase', letterSpacing: .5, marginBottom: 2 }}>City</div>
                      <div style={{ fontSize: 12, fontWeight: 600 }}>{r.city || '�'}</div>
                    </div>
                    <div className="card" style={{ margin: 0, padding: '8px 10px' }}>
                      <div style={{ fontSize: 8, fontWeight: 600, color: 'var(--ink-soft)', textTransform: 'uppercase', letterSpacing: .5, marginBottom: 2 }}>Amount</div>
                      <div style={{ fontSize: 12, fontWeight: 600 }}>?{Number(r.amount || 0).toLocaleString('en-IN')}</div>
                    </div>
                    <div className="card" style={{ margin: 0, padding: '8px 10px' }}>
                      <div style={{ fontSize: 8, fontWeight: 600, color: 'var(--ink-soft)', textTransform: 'uppercase', letterSpacing: .5, marginBottom: 2 }}>Status</div>
                      <div style={{ fontSize: 12, fontWeight: 600 }}>{asgn?.status?.replace(/_/g, ' ') || 'N/A'}</div>
                    </div>
                    <div className="card" style={{ margin: 0, padding: '8px 10px' }}>
                      <div style={{ fontSize: 8, fontWeight: 600, color: 'var(--ink-soft)', textTransform: 'uppercase', letterSpacing: .5, marginBottom: 2 }}>Project</div>
                      <div style={{ fontSize: 12, fontWeight: 600 }}>{r.project_supported || '�'}</div>
                    </div>
                    <div className="card" style={{ margin: 0, padding: '8px 10px' }}>
                      <div style={{ fontSize: 8, fontWeight: 600, color: 'var(--ink-soft)', textTransform: 'uppercase', letterSpacing: .5, marginBottom: 2 }}>Total Donated</div>
                      <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--sage)' }}>?{Number(r.total_amount || 0).toLocaleString('en-IN')}</div>
                    </div>
                    <div className="card" style={{ margin: 0, padding: '8px 10px' }}>
                      <div style={{ fontSize: 8, fontWeight: 600, color: 'var(--ink-soft)', textTransform: 'uppercase', letterSpacing: .5, marginBottom: 2 }}>Donations</div>
                      <div style={{ fontSize: 12, fontWeight: 600 }}>{r.donation_count || 0} time{(r.donation_count || 0) !== 1 ? 's' : ''}</div>
                    </div>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 8 }}>
                    <div className="card" style={{ margin: 0, padding: '8px 10px' }}>
                      <div style={{ fontSize: 8, fontWeight: 600, color: 'var(--ink-soft)', textTransform: 'uppercase', letterSpacing: .5, marginBottom: 2 }}>Address</div>
                      <div style={{ fontSize: 11, fontWeight: 500 }}>{r.address_1 || '�'}</div>
                    </div>
                    <div className="card" style={{ margin: 0, padding: '8px 10px' }}>
                      <div style={{ fontSize: 8, fontWeight: 600, color: 'var(--ink-soft)', textTransform: 'uppercase', letterSpacing: .5, marginBottom: 2 }}>Last Donation</div>
                      <div style={{ fontSize: 11, fontWeight: 500 }}>{r.last_donation_date ? new Date(r.last_donation_date).toLocaleDateString('en-GB') : '�'}</div>
                    </div>
                  </div>
                  <div style={{ marginTop: 8, display: 'flex', gap: 8, flexWrap: 'wrap', fontSize: 10, color: 'var(--ink-soft)' }}>
                    {asgn?.workers?.name && <span className="card" style={{ margin: 0, padding: '4px 8px' }}>FRO: <strong>{asgn.workers.name}</strong></span>}
                    {asgn?.station && <span className="card" style={{ margin: 0, padding: '4px 8px' }}>Station: <strong>{asgn.station}</strong></span>}
                    {asgn?.ngo_id && <span className="card" style={{ margin: 0, padding: '4px 8px' }}>NGO ID: <strong>{asgn.ngo_id}</strong></span>}
                    {!asgn && <span className="card" style={{ margin: 0, padding: '4px 8px', color: '#dc2626' }}>No assignment data</span>}
                  </div>
                  {(r.pan_number || r.birth_date) && (
                    <div style={{ marginTop: 6, fontSize: 10, color: 'var(--ink-soft)', padding: '6px 10px', background: 'var(--card-bg)', borderRadius: 6 }}>
                      {r.pan_number && <span>PAN: <strong>{r.pan_number}</strong></span>}
                      {r.birth_date && <span> &nbsp;�&nbsp; DOB: <strong>{r.birth_date}</strong></span>}
                    </div>
                  )}
                  <div style={{ marginTop: 14, display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                    <button className="btn btn-sm" onClick={close} style={{ background: 'transparent', border: '1px solid var(--line)' }}>Close</button>
                    <button className="btn btn-primary btn-sm" onClick={() => { close(); setShowDonorDetail(r.id); }}>Open Full Detail ?</button>
                  </div>
                </div>
              </div>
            </div>
          )
        }

        if (selectedResult.type === 'fro') {
          return (
            <div className="modal-overlay" onClick={close}>
              <div className="modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 440, borderRadius: 'var(--radius)', overflow: 'hidden' }}>
                <div style={{ padding: '18px 22px', borderBottom: '1px solid var(--line)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <div style={{ width: 36, height: 36, borderRadius: '50%', background: bgMap.fro, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 700, color: colorMap.fro }}>{iname(r.name)}</div>
                    <div>
                      <div style={{ fontSize: 14, fontWeight: 700 }}>{r.name || 'Unknown'}</div>
                      <div style={{ fontSize: 11, color: 'var(--ink-soft)' }}>{r.login_id || ''}</div>
                    </div>
                  </div>
                  <span className="material-symbols-outlined" style={{ fontSize: 18, cursor: 'pointer', color: 'var(--ink-soft)' }} onClick={close}>close</span>
                </div>
                <div style={{ padding: '16px 22px', background: 'var(--bg)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 8 }}>
                    <span className={`pill ${r.is_active !== false ? 'pill-green' : 'pill-red'}`}>{r.is_active !== false ? 'Active' : 'Inactive'}</span>
                    <span style={{ fontSize: 10, color: 'var(--ink-soft)' }}>ID: {r.id}</span>
                    <span style={{ fontSize: 10, color: 'var(--ink-soft)' }}>Joined {r.created_at ? new Date(r.created_at).toLocaleDateString('en-GB') : '�'}</span>
                  </div>
                  {r.ngos?.name && (
                    <div style={{ fontSize: 10, color: 'var(--ink-soft)', padding: '6px 10px', background: 'var(--card-bg)', borderRadius: 6 }}>
                      NGO: <strong>{r.ngos.name}</strong>
                    </div>
                  )}
                  <div style={{ marginTop: 14, display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                    <button className="btn btn-sm" onClick={close} style={{ background: 'transparent', border: '1px solid var(--line)' }}>Close</button>
                  </div>
                </div>
              </div>
            </div>
          )
        }

        if (selectedResult.type === 'station') {
          const froName = r.workers?.name
          return (
            <div className="modal-overlay" onClick={close}>
              <div className="modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 440, borderRadius: 'var(--radius)', overflow: 'hidden' }}>
                <div style={{ padding: '18px 22px', borderBottom: '1px solid var(--line)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <div style={{ width: 36, height: 36, borderRadius: '50%', background: bgMap.station, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 14, fontWeight: 700, color: colorMap.station }}>S</div>
                    <div>
                      <div style={{ fontSize: 14, fontWeight: 700 }}>{r.station || 'Unknown'}</div>
                      <div style={{ fontSize: 11, color: r.workers?.name ? 'inherit' : '#dc2626' }}>{froName ? `FRO: ${froName}${r.workers?.login_id ? ` (${r.workers.login_id})` : ''}` : 'No FRO assigned'}</div>
                    </div>
                  </div>
                  <span className="material-symbols-outlined" style={{ fontSize: 18, cursor: 'pointer', color: 'var(--ink-soft)' }} onClick={close}>close</span>
                </div>
                <div style={{ padding: '16px 22px', background: 'var(--bg)' }}>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                    <div className="card" style={{ margin: 0, padding: '10px 12px' }}>
                      <div style={{ fontSize: 9, fontWeight: 600, color: 'var(--ink-soft)', textTransform: 'uppercase', letterSpacing: .5, marginBottom: 2 }}>Donors</div>
                      <div style={{ fontSize: 20, fontWeight: 700 }}>{r.donor_count || 0}</div>
                    </div>
                    <div className="card" style={{ margin: 0, padding: '10px 12px' }}>
                      <div style={{ fontSize: 9, fontWeight: 600, color: 'var(--ink-soft)', textTransform: 'uppercase', letterSpacing: .5, marginBottom: 2 }}>NGO</div>
                      <div style={{ fontSize: 12, fontWeight: 600 }}>{r.ngo_id || '�'}</div>
                    </div>
                  </div>
                  {!froName && (
                    <div style={{ marginTop: 8, fontSize: 10, color: '#dc2626', padding: '6px 10px', background: '#fef2f2', borderRadius: 6 }}>
                      This station has no FRO assigned. FRO data may not load if the FK relationship is missing.
                    </div>
                  )}
                  <div style={{ marginTop: 14, display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                    <button className="btn btn-sm" onClick={close} style={{ background: 'transparent', border: '1px solid var(--line)' }}>Close</button>
                    <button className="btn btn-primary btn-sm" onClick={() => { close(); navigate('/ngo-admin/station-mgmt'); }}>Manage Station ?</button>
                  </div>
                </div>
              </div>
            </div>
          )
        }

        return null
      })()}

      <NotificationDrawer topOffset={56}
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        sections={drawerSections}
        onItemClick={handleDrawerItemClick}
        onMarkRead={markRead}
      />

      {showDonorDetail && (
        <DonorDetailModal donorId={showDonorDetail} onClose={() => setShowDonorDetail(null)} />
      )}

      <NoticePopup />
      <ToastContainer />

    </div>
  )
}
