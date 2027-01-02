import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Navigate, Outlet, useLocation } from 'react-router';
import { get } from '../api/client';
import type { AppNotification, Paginated } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { linkFor } from '../lib/notices';
import { PORTAL } from '../lib/portal';
import { ErrorBoundary } from './ErrorBoundary';
import { Icon } from './Icon';
import { useToast } from './Toasts';
import { Loading } from './ui';

const UNREAD_REFRESH_MS = 20_000;

/**
 * The notices link with its unread count. Checks for new notices every few
 * seconds and pops up the newest one, so people see it without refreshing.
 */
function UnreadBell() {
  const [count, setCount] = useState(0);
  const lastCount = useRef<number | null>(null);
  const location = useLocation();
  const toast = useToast();

  useEffect(() => {
    let active = true;
    const refresh = async () => {
      try {
        const { unreadCount } = await get<{ unreadCount: number }>('/notifications/unread-count');
        if (!active) return;
        if (lastCount.current !== null && unreadCount > lastCount.current) {
          const newest = (await get<Paginated<AppNotification>>('/notifications?limit=1')).data[0];
          if (active && newest) {
            toast({ title: newest.title, body: newest.body, tone: 'info', link: linkFor(newest) });
          }
        }
        lastCount.current = unreadCount;
        setCount(unreadCount);
      } catch {
        // Offline for a moment: try again on the next tick.
      }
    };
    void refresh();
    const timer = setInterval(refresh, UNREAD_REFRESH_MS);
    return () => {
      active = false;
      clearInterval(timer);
    };
    // Refresh when the page changes, e.g. after reading notifications.
  }, [location.pathname, toast]);

  return (
    <NavLink to="/notifications" className="bell" aria-label={`Notices: ${count} unread`}>
      <Icon name="bell" /> Notices
      {count > 0 && (
        <span key={count} className="bell-count">
          {count}
        </span>
      )}
    </NavLink>
  );
}

/** The dark top bar used on every page, signed in or not. */
export function PortalHeader({ nav, right }: { nav?: React.ReactNode; right?: React.ReactNode }) {
  return (
    <header className="topbar">
      <div className="topbar-inner">
        <Link to="/" className="brand">
          <img src="/favicon.svg" alt="" className="seal" />
          <span>
            <strong>
              {PORTAL.name}
              {PORTAL.demo && <span className="beta">demo</span>}
            </strong>
            <small lang="ne">{PORTAL.nameNe}</small>
          </span>
        </Link>
        {nav && <nav className="topnav">{nav}</nav>}
        {right && <div className="topbar-right">{right}</div>}
      </div>
    </header>
  );
}

export function PortalFooter() {
  return (
    <footer className="site-footer">
      <div className="site-footer-inner">
        <img src="/favicon.svg" alt="" className="seal-small" />
        <span>{PORTAL.name}</span>
        <span className="footer-right">
          {PORTAL.helpline || PORTAL.email
            ? [PORTAL.helpline && `Helpline: ${PORTAL.helpline}`, PORTAL.email].filter(Boolean).join(' · ')
            : 'Help: your municipality’s infrastructure section'}
          {PORTAL.demo && ' · Demonstration with sample data'}
        </span>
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
    { to: '/map', label: 'Road work map', show: true },
    { to: '/projects', label: has('CONTRACTOR') ? 'My jobs' : 'Approved work', show: true },
    { to: '/admin', label: 'Offices & users', show: has('ADMIN') },
  ];

  return (
    <>
      <PortalHeader
        nav={
          <>
            {links
              .filter((l) => l.show)
              .map((l) => (
                <NavLink key={l.to} to={l.to} end={l.to === '/'}>
                  {l.label}
                </NavLink>
              ))}
          </>
        }
        right={
          <>
            <UnreadBell />
            <span className="who" title={user.email}>
              <strong>{user.name}</strong>
              <small>{office || 'Not a member of any office yet'}</small>
            </span>
            <button className="btn btn-light btn-small" onClick={() => signOut()}>
              <Icon name="logout" size={18} /> Sign out
            </button>
          </>
        }
      />
      <main className="container" id="main">
        <ErrorBoundary resetKey={location.pathname}>
          <Outlet />
        </ErrorBoundary>
      </main>
      <PortalFooter />
    </>
  );
}
