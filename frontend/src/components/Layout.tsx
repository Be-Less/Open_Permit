import { useEffect, useState } from 'react';
import { Link, NavLink, Navigate, Outlet, useLocation } from 'react-router';
import { get } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { PORTAL } from '../lib/portal';
import { Loading } from './ui';

const UNREAD_REFRESH_MS = 60_000;

function UnreadBell() {
  const [count, setCount] = useState(0);
  const location = useLocation();

  useEffect(() => {
    let active = true;
    const refresh = () =>
      get<{ unreadCount: number }>('/notifications/unread-count')
        .then((r) => active && setCount(r.unreadCount))
        .catch(() => undefined);
    void refresh();
    const timer = setInterval(refresh, UNREAD_REFRESH_MS);
    return () => {
      active = false;
      clearInterval(timer);
    };
    // Refresh when the page changes, e.g. after reading notifications.
  }, [location.pathname]);

  return (
    <NavLink to="/notifications" className="bell" aria-label={`Notices: ${count} unread`}>
      🔔 Notices
      {count > 0 && <span className="bell-count">{count}</span>}
    </NavLink>
  );
}

/** Portal header used on every page, signed in or not. */
export function PortalHeader({ right }: { right?: React.ReactNode }) {
  return (
    <>
      {PORTAL.demo && (
        <div className="demo-banner">
          Demonstration system: data and municipal boundaries shown here are examples, not official records.
        </div>
      )}
      <div className="gov-strip">
        <span>
          <strong>{PORTAL.owner}</strong>
        </span>
        <span>Dig once, restore once: one excavation, coordinated between all service providers</span>
      </div>
      <header className="gov-header">
        <div className="gov-header-inner">
          <Link to="/" className="gov-title">
            <img src="/favicon.svg" alt="" className="seal" />
            <span>
              <strong>
                {PORTAL.name}
                <span className="beta">beta</span>
              </strong>
              <small>Apply for and track permission to dig up public roads</small>
            </span>
          </Link>
          {right}
        </div>
      </header>
    </>
  );
}

export function PortalFooter() {
  return (
    <footer className="gov-footer">
      <div className="gov-footer-inner">
        <div>
          <strong>{PORTAL.name}</strong>
          Road excavation permits for utilities, contractors and municipalities.
        </div>
        <div>
          <strong>Who approves?</strong>
          The municipality (or road authority) whose roads are dug up. Ward offices are informed.
        </div>
        <div>
          <strong>Help</strong>
          {PORTAL.helpline || PORTAL.email
            ? [PORTAL.helpline && `Helpline: ${PORTAL.helpline}`, PORTAL.email].filter(Boolean).join(' · ')
            : 'Contact your municipality’s infrastructure section.'}
        </div>
      </div>
    </footer>
  );
}

/** The frame around every signed-in page. Redirects to sign-in when needed. */
export function Layout() {
  const { user, loading, has, activeMemberships, signOut } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <main className="container">
        <Loading />
      </main>
    );
  }
  if (!user) {
    return <Navigate to="/login" state={{ from: location.pathname }} replace />;
  }

  const office = activeMemberships.map((m) => m.organization.name).join(', ');
  const links = [
    { to: '/', label: 'Home', show: true },
    {
      to: '/permits',
      label: has('UTILITY_PROVIDER') ? 'My applications' : has('AUTHORITY') ? 'Applications for our area' : 'Applications',
      show: !has('CONTRACTOR') || has('ADMIN') || has('UTILITY_PROVIDER'),
    },
    { to: '/projects', label: has('CONTRACTOR') ? 'My jobs' : 'Road work', show: true },
    { to: '/admin', label: 'Offices & users', show: has('ADMIN') },
  ];

  return (
    <>
      <PortalHeader
        right={
          <div className="header-user">
            <span className="who" title={user.email}>
              <strong>{user.name}</strong>
              <small>{office || 'Not a member of any office yet'}</small>
            </span>
            <button className="btn btn-ghost btn-small" onClick={() => signOut()}>
              Sign out
            </button>
          </div>
        }
      />
      <nav className="gov-nav">
        <div className="gov-nav-inner">
          {links
            .filter((l) => l.show)
            .map((l) => (
              <NavLink key={l.to} to={l.to} end={l.to === '/'}>
                {l.label}
              </NavLink>
            ))}
          <UnreadBell />
        </div>
      </nav>
      <main className="container">
        <Outlet />
      </main>
      <PortalFooter />
    </>
  );
}
