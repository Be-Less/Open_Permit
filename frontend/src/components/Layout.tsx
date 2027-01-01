import { useEffect, useState } from 'react';
import { Link, NavLink, Navigate, Outlet, useLocation } from 'react-router';
import { get } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { ROLE } from '../lib/labels';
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
    <Link to="/notifications" className="bell" aria-label={`Messages: ${count} unread`}>
      🔔 Messages
      {count > 0 && <span className="bell-count">{count}</span>}
    </Link>
  );
}

/** The frame around every signed-in page. Redirects to sign-in when needed. */
export function Layout() {
  const { user, loading, has, roles, signOut } = useAuth();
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

  const links = [
    { to: '/', label: 'Home', show: true },
    { to: '/permits', label: has('UTILITY_PROVIDER') ? 'My permits' : 'Permits', show: !has('CONTRACTOR') || roles.length > 1 },
    { to: '/projects', label: has('CONTRACTOR') ? 'My jobs' : 'Road work', show: true },
    { to: '/admin', label: 'People & organizations', show: has('ADMIN') },
  ];

  return (
    <>
      <header className="topbar">
        <Link to="/" className="brand">
          <img src="/favicon.svg" alt="" width={28} height={28} />
          OpenPermit
          <span className="beta">beta</span>
        </Link>
        <nav className="nav">
          {links
            .filter((l) => l.show)
            .map((l) => (
              <NavLink key={l.to} to={l.to} end={l.to === '/'}>
                {l.label}
              </NavLink>
            ))}
        </nav>
        <div className="topbar-right">
          <UnreadBell />
          <span className="who" title={user.email}>
            {user.name}
            <small>{roles.map((r) => ROLE[r]).join(', ') || 'No access yet'}</small>
          </span>
          <button className="btn btn-ghost btn-small" onClick={() => signOut()}>
            Sign out
          </button>
        </div>
      </header>
      <main className="container">
        <Outlet />
      </main>
    </>
  );
}
