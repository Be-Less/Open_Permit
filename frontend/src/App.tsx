import { lazy, Suspense } from 'react';
import { Link, Route, Routes } from 'react-router';
import { AuthProvider } from './auth/AuthContext';
import { Icon } from './components/Icon';
import { Layout } from './components/Layout';
import { ToastProvider } from './components/Toasts';
import { Loading } from './components/ui';
import { usePageTitle } from './lib/usePageTitle';
import { LoginPage, RegisterPage } from './pages/AuthPages';

// Signed-in pages load on first visit, so the sign-in page opens quickly.
const named = <K extends string>(load: () => Promise<Record<K, React.ComponentType>>, name: K) =>
  lazy(() => load().then((m) => ({ default: m[name] })));
const AdminPage = named(() => import('./pages/AdminPage'), 'AdminPage');
const RegisterOrganizationPage = named(() => import('./pages/OrganizationRegistrationPages'), 'RegisterOrganizationPage');
const RegistrationStatusPage = named(() => import('./pages/OrganizationRegistrationPages'), 'RegistrationStatusPage');
const HomePage = named(() => import('./pages/HomePage'), 'HomePage');
const MapPage = named(() => import('./pages/MapPage'), 'MapPage');
const NotificationsPage = named(() => import('./pages/NotificationsPage'), 'NotificationsPage');
const PermitDetailPage = named(() => import('./pages/PermitDetailPage'), 'PermitDetailPage');
const PermitFormPage = named(() => import('./pages/PermitFormPage'), 'PermitFormPage');
const PermitsPage = named(() => import('./pages/PermitsPage'), 'PermitsPage');
const ProjectDetailPage = named(() => import('./pages/ProjectPages'), 'ProjectDetailPage');
const ProjectsPage = named(() => import('./pages/ProjectPages'), 'ProjectsPage');

function NotFound() {
  usePageTitle('Page not found');
  return (
    <section className="card page-message">
      <span className="page-message-icon">
        <Icon name="map" size={40} />
      </span>
      <h1>We couldn’t find that page</h1>
      <p className="muted">The link may be old or mistyped.</p>
      <div className="row">
        <Link to="/" className="btn btn-primary">
          Go to the home page
        </Link>
        <Link to="/permits" className="btn btn-ghost">
          See applications
        </Link>
      </div>
    </section>
  );
}

const page = (element: React.ReactNode) => <Suspense fallback={<Loading what="Opening the page" />}>{element}</Suspense>;

export function App() {
  return (
    <AuthProvider>
      <ToastProvider>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/register-organization" element={page(<RegisterOrganizationPage />)} />
          <Route path="/registration-status" element={page(<RegistrationStatusPage />)} />
          <Route element={<Layout />}>
            <Route index element={page(<HomePage />)} />
            <Route path="permits" element={page(<PermitsPage />)} />
            <Route path="permits/new" element={page(<PermitFormPage />)} />
            <Route path="permits/:id" element={page(<PermitDetailPage />)} />
            <Route path="permits/:id/edit" element={page(<PermitFormPage />)} />
            <Route path="map" element={page(<MapPage />)} />
            <Route path="projects" element={page(<ProjectsPage />)} />
            <Route path="projects/:id" element={page(<ProjectDetailPage />)} />
            <Route path="notifications" element={page(<NotificationsPage />)} />
            <Route path="admin" element={page(<AdminPage />)} />
            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
      </ToastProvider>
    </AuthProvider>
  );
}
