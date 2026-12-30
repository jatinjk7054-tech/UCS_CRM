import { useState, useEffect, useRef, useCallback } from 'react'
import { Routes, Route, NavLink, useNavigate, useLocation, useParams, useSearchParams, Navigate } from 'react-router-dom'
import { useUcs } from '../../store'
import { useHR } from './store'
import { Bell } from './icons'
import { LayoutDashboard, Users, Clock, Palmtree, FileText, Library, Briefcase, BookOpenCheck, Ticket, MessageCircle, LogOut, ClipboardList } from 'lucide-react'
import '../social/socialSidebar.css'
import './hrSidebar.css'
import { themes, applyTheme } from './theme'
import NotificationDrawer from '../../components/NotificationDrawer'
import { api } from '../../api/auth'
import { requestNotifPermission, showDesktopNotification } from '../../utils/desktopNotif'
import { useRealtime } from '../../hooks/useRealtime'
import Overview from './components/Overview'
import HrVolunteersPage from './components/HrVolunteersPage'
import EmployeeDetail from './components/EmployeeDetail'
import HrEmployeeProfile from './components/HrEmployeeProfile'
import Offboarding from './components/Offboarding'
import HrAttendancePage from './components/HrAttendancePage'
import HrLeavesPage from './components/HrLeavesPage'
import HrLettersFormsPage from './components/HrLettersFormsPage'
import HrFormsPage from './components/HrFormsPage'
import HrRecruitersPage from './components/HrRecruitersPage'
import HrTicketsPage from './components/HrTicketsPage'
import HrQuizzesPage from './components/HrQuizzesPage'
import { fetchTicketCount } from './store'
import ToastContainer from '../../components/Toast'
import SpecialIncentive from '../../components/SpecialIncentive'
import LeadChampionCelebration from '../../components/LeadChampionCelebration'
import NoticePopup from '../../components/NoticePopup'
import ChatWorkspace from '../../components/chat/ChatWorkspace'
import ChatNavBadge from '../../components/chat/ChatNavBadge'
import HrLibraryPage from '../sevak-library/HrLibraryPage'
import SuperAdminTicketSection from '../../components/SuperAdminTicketSection'
import HrWhatsAppPage from './components/HrWhatsAppPage'

const NAV = [
  { id:'overview',   path:'/hr/overview',   label:'Overview',    icon:LayoutDashboard, eyebrow:'Dashboard',   sub:'Your team at a glance' },
  { id:'employees',  path:'/hr/employees',   label:'Volunteers',  icon:Users,   eyebrow:'People',      sub:'Add and manage volunteers' },
  { id:'attendance', path:'/hr/attendance',  label:'Attendance',  icon:Clock,   eyebrow:'Daily',       sub:'Mark who is in today' },
  { id:'leaves',     path:'/hr/leaves',      label:'Leaves',      icon:Palmtree, eyebrow:'Time off',    sub:'Requests and approvals' },
  { id:'letters',    path:'/hr/letters',     label:'Letters',     icon:FileText, eyebrow:'Documents',   sub:'NGO letters and volunteer WhatsApp messages' },
  { id:'hr-forms',   path:'/hr/hr-forms',    label:'HR Forms',    icon:ClipboardList, eyebrow:'Documents', sub:'Volunteer joining forms directory' },
  { id:'library',    path:'/hr/library',     label:'Library',     icon:Library,     eyebrow:'Sevak', sub:'Sevak Library memberships' },
  { id:'recruiters', path:'/hr/recruiters',  label:'Recruiters',  icon:Briefcase,   eyebrow:'Pipeline',    sub:'Track leads and hires' },
  { id:'quizzes',    path:'/hr/quizzes',     label:'Quizzes',     icon:BookOpenCheck, eyebrow:'Recruitment',  sub:'AI-marked candidate quiz results' },
  { id:'tickets',    path:'/hr/tickets',     label:'Tickets',     icon:Ticket, eyebrow:'Corrections', sub:'Attendance correction tickets' },
  { id:'chat',       path:'/hr/chat',        label:'UCS Chat',  icon:MessageCircle, eyebrow:'Team', sub:'Company announcements — read only' },
  { id:'whatsapp',   path:'/hr/whatsapp',    label:'WhatsApp',  icon:MessageCircle, eyebrow:'Inbox', sub:'Assigned WhatsApp numbers' },
]

function Sidebar({ open, onClose }) {
  const location = useLocation()
  const { user, logout } = useUcs()
  const [accountMenuOpen, setAccountMenuOpen] = useState(false)
  const accountRef = useRef(null)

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

  const isItemActive = (n) => (
    location.pathname === n.path
    || location.pathname.startsWith(n.path + '/')
    || (n.id === 'employees' && location.pathname.startsWith('/hr/employees/'))
  )

  const displayName = String(user?.name || 'HR User').trim()
  const firstName = displayName.split(/\s+/)[0]
  const initials = displayName.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase()
  const rawRole = String(user?.role || 'hr')
  const roleLabel = rawRole.toLowerCase() === 'hr' ? 'HR' : rawRole.replace(/_/g, ' ').replace(/\b\w/g, m => m.toUpperCase())

  return (
    <>
      {open && <div className="sidebar-overlay" onClick={onClose} />}
      <aside className={`social-sidebar-shell hr-social-sidebar${open ? ' open' : ''}`} aria-label="HR Navigation">
        <div className="social-sidebar">
          <div className="ss-brand-row">
            <div className="ss-brand-left">
              <div className="ss-brand-mark">HR</div>
              <div>
                <div className="ss-brand-title">UCS</div>
                <div className="ss-brand-sub">HR Panel</div>
              </div>
            </div>
          </div>

          <div className="ss-nav-scroll">
            <nav className="ss-nav-section" aria-label="HR">
              <div className="ss-section-label">HR &amp; Operations</div>
              {NAV.map((n) => {
                const Icon = n.icon
                const active = isItemActive(n)
                return (
                  <NavLink
                    key={n.id}
                    to={n.path}
                    onClick={() => { setAccountMenuOpen(false); onClose?.() }}
                    className={`ss-nav-item${active ? ' is-active' : ''}`}
                    title={n.label}
                  >
                    <span className="ss-nav-item-left">
                      <span className="ss-nav-icon"><Icon size={17} strokeWidth={1.8} /></span>
                      <span className="ss-nav-item-label">{n.label}</span>
                    </span>
                    {n.id === 'chat' && <ChatNavBadge quiet />}
                  </NavLink>
                )
              })}
            </nav>
          </div>

          <div className="ss-divider" />

          <div className="ss-account-wrap" ref={accountRef}>
            {accountMenuOpen && (
              <div className="ss-account-menu" role="menu" aria-label="Account menu">
                <button
                  type="button"
                  role="menuitem"
                  className="ss-account-menu-item is-danger"
                  onClick={() => { setAccountMenuOpen(false); onClose?.(); logout() }}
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
              onClick={() => setAccountMenuOpen(o => !o)}
            >
              <div className="ss-account-left">
                <div className="ss-account-avatar">{initials || '?'}</div>
                <div style={{ minWidth: 0 }}>
                  <div className="ss-account-name">{firstName}</div>
                  <div className="ss-account-role">{roleLabel} · Online</div>
                </div>
              </div>
              <svg className="ss-account-gear" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ transform: accountMenuOpen ? 'rotate(180deg)' : 'none', transition: 'transform .15s' }}>
                <polyline points="6 9 12 15 18 9" />
              </svg>
            </button>
          </div>
        </div>
      </aside>
    </>
  )
}

function HRPageShell({ children }) {
  const { user, logout } = useUcs()
  const location = useLocation()
  const [menuOpen, setMenuOpen] = useState(false)
  const [showMenu, setShowMenu] = useState(false)
  const [ticketCount, setTicketCount] = useState(0)
  const isSuperAdmin = user?.role === 'super_admin'
  const [allNotifs, setAllNotifs] = useState([])
  const [drawerOpen, setDrawerOpen] = useState(false)
  const menuRef = useRef(null)
  let _initSeenNotifs = []; try { _initSeenNotifs = JSON.parse(localStorage.getItem('hr_seen_notifs') || '[]'); } catch { /* corrupted */ }
  const seenNotifIds = useRef(new Set(_initSeenNotifs))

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
            localStorage.setItem('hr_seen_notifs', JSON.stringify([...seenNotifIds.current]));
            showDesktopNotification(n.title, n.body);
          }
        });
      })
      .catch((err) => { console.error('Error:', err.message); });
  };

  useEffect(() => {
    loadNotifications();
    requestNotifPermission();
  }, [user?.id]);

  useEffect(() => { if (themes.sky) applyTheme(themes.sky, '.panel-hr') }, [])

  const reloadTicketCount = useCallback(() => {
    fetchTicketCount().then(r => setTicketCount(r?.count ?? 0)).catch((e) => { console.error('Error:', e.message); })
  }, [])
  useEffect(() => { reloadTicketCount() }, [reloadTicketCount])
  useRealtime('attendance_corrections', {
    event: '*',
    onInsert: reloadTicketCount,
    onUpdate: reloadTicketCount,
  })

  useEffect(() => {
    const handler = (e) => { if (menuRef.current && !menuRef.current.contains(e.target)) setShowMenu(false) }
    if (showMenu) document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [showMenu])

  const meta = NAV.find(n => location.pathname === n.path || (n.id === 'employees' && location.pathname.startsWith('/hr/employees/')) || (n.id === 'tickets' && location.pathname === '/hr/tickets'))
  const userName = user?.name || 'HR User'
  const userRole = user?.role || 'HR'
  const userInitials = userName.split(' ').map(w=>w[0]).slice(0,2).join('').toUpperCase()
  const drawerSections = [
    { label: 'Notifications', type: 'notifications', items: allNotifs },
  ];

  return (
    <div className="app">
      <ToastContainer />
      <SpecialIncentive />
      <LeadChampionCelebration />
      <NoticePopup />
      {!isSuperAdmin && <Sidebar open={menuOpen} onClose={() => setMenuOpen(false)} />}
      <div className="main">
        <div className="mobile-top">
          <button className="hamburger" onClick={() => setMenuOpen(true)}><span /><span /><span /></button>
          <div className="mtop-brand">
            <div className="brand-mark" style={{width:30,height:30,borderRadius:8,fontSize:14}}>U</div>
            <span>UCS HR Panel</span>
          </div>
        </div>
        <header className="topbar">
          <div>
            <div className="eyebrow">{meta?.eyebrow || 'Dashboard'}</div>
            <h2>{meta?.label || 'Dashboard'}</h2>
          </div>
          <div style={{display:'flex',alignItems:'center',gap:12}}>
            <NavLink to="/hr/tickets" className="btn btn-icon" style={{position:'relative', display:'none'}} title="Pending Tickets">
              <Bell size={19} />
              {ticketCount > 0 && <span className="badge badge-pending2" style={{position:'absolute',top:-6,right:-6,fontSize:10,padding:'1px 5px',lineHeight:'16px',minWidth:18,textAlign:'center'}}>{ticketCount > 99 ? '99+' : ticketCount}</span>}
            </NavLink>
            <div className="topbar-user" ref={menuRef} onClick={() => setShowMenu(!showMenu)}>
            <div className="avatar" style={{ background:'var(--sage-soft)', color:'var(--sage)', width:36, height:36, cursor:'pointer' }}>{userInitials}</div>
            {showMenu && (
              <div className="user-menu">
                <div className="user-menu-item" style={{flexDirection:'column', alignItems:'flex-start', gap:2, cursor:'default'}}>
                  <div style={{fontWeight:600, fontSize:13}}>{userName}</div>
                  <div style={{fontSize:11, color:'var(--ink-soft)'}}>{userRole}</div>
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
        <NotificationDrawer topOffset={66}
          open={drawerOpen}
          onClose={() => setDrawerOpen(false)}
          sections={drawerSections}
          onItemClick={() => setDrawerOpen(false)}
        />
        <div className="content-body" style={{ marginRight: drawerOpen ? 320 : 0, transition: 'margin-right .25s ease' }}>
          {children}
        </div>
      </div>
    </div>
  )
}

function EmployeeDetailPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  if (params.get('view') === 'full') {
    return <EmployeeDetail worker={{ id }} onBack={() => navigate('/hr/employees')} onOffboard={() => navigate(`/hr/employees/${id}/offboard`)} />
  }
  return (
    <HrEmployeeProfile
      workerId={id}
      onBack={() => navigate('/hr/employees')}
      onOpenFull={() => navigate(`/hr/employees/${id}?view=full`)}
      onOffboard={() => navigate(`/hr/employees/${id}/offboard`)}
    />
  )
}

function EmployeeListPage() {
  const navigate = useNavigate()
  return <HrVolunteersPage onSelect={(w) => navigate(`/hr/employees/${w.id}`)} onOffboard={(w) => navigate(`/hr/employees/${w.id}/offboard`)} />
}

function OffboardPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { fetchWorkerById } = useHR()
  const [worker, setWorker] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    fetchWorkerById(id).then(w => { setWorker(w); setLoading(false) }).catch(() => setLoading(false))
  }, [id])

  if (loading) return <div className="empty">Loading...</div>
  if (!worker) return <div className="empty">Volunteer not found.</div>
  return <Offboarding worker={worker} onBack={() => navigate('/hr/employees')} />
}

export default function HRPanel() {
  return (
    <HRPageShell>
      <Routes>
        <Route index element={<Navigate to="overview" replace />} />
        <Route path="overview" element={<Overview />} />
        <Route path="employees" element={<EmployeeListPage />} />
        <Route path="employees/:id" element={<EmployeeDetailPage />} />
        <Route path="employees/:id/offboard" element={<OffboardPage />} />
        <Route path="attendance" element={<HrAttendancePage />} />
        <Route path="leaves" element={<HrLeavesPage />} />
        <Route path="letters" element={<HrLettersFormsPage />} />
        <Route path="hr-forms" element={<HrFormsPage />} />
        <Route path="recruiters" element={<HrRecruitersPage />} />
        <Route path="quizzes" element={<HrQuizzesPage />} />
        <Route path="tickets" element={<HrTicketsPage />} />
        <Route path="to-super-admin" element={<SuperAdminTicketSection panel="hr" />} />
        <Route path="chat" element={<ChatWorkspace />} />
        <Route path="whatsapp" element={<HrWhatsAppPage />} />
        <Route path="library" element={<HrLibraryPage />} />
        <Route path="*" element={<Navigate to="overview" replace />} />
      </Routes>
    </HRPageShell>
  )
}
