import { useState, useEffect, lazy, Suspense } from 'react';
import { Routes, Route, Navigate, NavLink, useLocation } from 'react-router-dom';
import { useUcs } from '../../store';
import Dashboard from './pages/Dashboard';
import TicketList from './pages/TicketList';
import MyTickets from './pages/MyTickets';
import TicketDetail from './pages/TicketDetail';
import DevDailyReport from './pages/DevDailyReport';
import GenerateQR from '../hr/components/GenerateQR';
import Bugs from './pages/Bugs';
import ChatWorkspace from '../../components/chat/ChatWorkspace';
import ChatNavBadge from '../../components/chat/ChatNavBadge';


import { ToastProvider } from './components/Toast';
import SidebarFooter from '../../components/admin-sidebar/SidebarFooter';

const TechnicalTickets = lazy(() => import('../../components/TechnicalTickets'));
const SuperAdminTicketSection = lazy(() => import('../../components/SuperAdminTicketSection'));
const StationWhatsApp = lazy(() => import('../fro/pages/StationWhatsApp'));

const NAV = [
  { id: 'dashboard', path: '/dev-panel', label: 'Dashboard', icon: 'dashboard' },
  { id: 'my-tickets', path: '/dev-panel/my-tickets', label: 'My Tickets', icon: 'person' },
  // { id: 'unassigned', path: '/dev-panel/unassigned', label: 'Unassigned', icon: 'assignment_late' },
  { id: 'bugs', path: '/dev-panel/bugs', label: 'Testing / Bugs', icon: 'bug_report' },
  { id: 'daily-report', path: '/dev-panel/daily-report', label: 'Daily Report', icon: 'description' },
  { id: 'qr', path: '/dev-panel/qr', label: 'QR Codes', icon: 'qr_code' },
  { id: 'chat', path: '/dev-panel/chat', label: 'UCS Chat', icon: 'chat' },
  { id: 'whatsapp', path: '/dev-panel/whatsapp', label: 'WhatsApp', icon: 'chat' },
];

const ICONS = {
  dashboard: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/></svg>,
  confirmation_number: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M22 10v6M2 10l10-5 10 5-10 5z"/><path d="M6 12v5c3 3 10 3 12 0v-5"/></svg>,
  person: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>,
  assignment_late: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M16 4h2a2 2 0 012 2v14a2 2 0 01-2 2H6a2 2 0 01-2-2V6a2 2 0 012-2h2"/><rect x="8" y="2" width="8" height="4" rx="1"/><path d="M12 11v4"/><path d="M9.5 13.5L12 11l2.5 2.5"/></svg>,
  description: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><path d="M14 2v6h6"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="13" y2="17"/></svg>,
  chat: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 14a2 2 0 0 1-2 2H8l-4 4V6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2Z"/></svg>,
  qr_code: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM21 14v.01M14 21v.01M17 17v.01M21 17v.01M21 21v.01M17 21v.01"/></svg>,
  bug_report: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><path d="M12 7v5"/><path d="M12 16h.01"/></svg>,
};

export default function DevPanel() {
  const location = useLocation();
  const { user } = useUcs();
  const [collapsed, setCollapsed] = useState(false);
  const isSuperAdmin = user?.role === 'super_admin';

  const activeNav = NAV.find(n => location.pathname === n.path || (n.path !== '/dev-panel' && location.pathname.startsWith(n.path)));

  return (
    <div style={{ display: 'flex', height: '100vh', overflow: 'hidden', background: 'var(--bg)' }}>
      <aside className={`panel-side-aside${collapsed ? ' is-collapsed' : ''}`} style={{
        ...(isSuperAdmin ? { display: 'none' } : {
          width: collapsed ? 68 : 224, flexShrink: 0, background: 'var(--card-bg)', borderRight: '1px solid var(--line)',
          display: 'flex', flexDirection: 'column', transition: 'width .2s', overflow: 'hidden',
        }),
      }}>
        <div style={{ padding: collapsed ? '16px 12px' : '16px 18px', borderBottom: '1px solid var(--line)', display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{ width: 34, height: 34, borderRadius: 9, background: '#1d4ed8', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff', fontSize: 12, fontWeight: 700, flexShrink: 0 }}>
            DP
          </div>
          {!collapsed && <div>
            <div style={{ fontSize: 15, fontWeight: 600, color: 'var(--ink)' }}>Developer Panel</div>
            <div style={{ fontSize: 10, letterSpacing: '.09em', textTransform: 'uppercase', color: 'var(--ink-soft)' }}>CRM Issue Tracker</div>
          </div>}
        </div>

        <nav style={{ flex: 1, padding: '8px 0', overflowY: 'auto' }}>
          {NAV.map(item => (
            <NavLink key={item.id} to={item.path} end={item.path === '/dev-panel'}
              className={({ isActive }) => `panel-side-link${isActive ? ' active' : ''}`}>
              <span style={{ flexShrink: 0, display: 'flex' }}>{ICONS[item.icon]}</span>
              {!collapsed && <span className="panel-side-label">{item.label}</span>}
              {item.id === 'chat' && <ChatNavBadge quiet />}
            </NavLink>
          ))}
        </nav>

        <SidebarFooter helpTo="/dev-panel/my-tickets" />
      </aside>

      <main style={{ flex: 1, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
        <header className="panel-dev-topbar" style={{ padding: '10px 20px', borderBottom: '1px solid var(--line)', background: 'var(--card-bg)', display: 'flex', alignItems: 'center', gap: 12, flexShrink: 0 }}>
          <button onClick={() => setCollapsed(c => !c)} style={{ border: 'none', background: 'none', cursor: 'pointer', color: 'var(--ink-soft)', display: 'flex', padding: 4 }}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="18" x2="21" y2="18"/></svg>
          </button>
          <div style={{ fontSize: 14, fontWeight: 700 }}>{activeNav?.label || 'Developer Panel'}</div>
        </header>

        {/* Chat runs edge to edge (no padding, no second scrollbar) so the
            workspace touches the header, right and bottom like in the other
            panels; every other page keeps its padded scroller. */}
        <div
          style={{
            flex: 1,
            overflowY: location.pathname.endsWith('/chat') ? 'hidden' : 'auto',
            padding: location.pathname.endsWith('/chat') ? 0 : 16,
          }}
        >
          <ToastProvider>
          <Routes>
            <Route index element={<Dashboard />} />
            <Route path="my-tickets" element={<MyTickets />} />
            <Route path="unassigned" element={<TicketList filter="unassigned" />} />
            <Route path="bugs" element={<Bugs />} />
            <Route path="daily-report" element={<DevDailyReport />} />
            <Route path="qr" element={<GenerateQR />} />
            <Route path="chat" element={<ChatWorkspace />} />
        <Route path="whatsapp" element={<StationWhatsApp />} />
            <Route path="tickets/:id" element={<TicketDetail />} />
            <Route path="tickets/new" element={<Suspense fallback={<div style={{ textAlign: 'center', padding: 40, color: 'var(--ink-soft)', fontSize: 13 }}>Loading...</div>}><TechnicalTickets panel="dev_panel" /></Suspense>} />
            <Route path="to-super-admin" element={<Suspense fallback={<div style={{ textAlign: 'center', padding: 40, color: 'var(--ink-soft)', fontSize: 13 }}>Loading...</div>}><SuperAdminTicketSection panel="dev_panel" /></Suspense>} />
            <Route path="*" element={<Navigate to="/dev-panel" replace />} />
          </Routes>
          </ToastProvider>
        </div>
      </main>
    </div>
  );
}
