import { Link } from 'react-router';
import { get } from '../api/client';
import type { Paginated, Permit, Project } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { PermitList } from '../components/PermitList';
import { Empty, ErrorBox, Loading, Notice, ProgressBar } from '../components/ui';
import { formatDate } from '../lib/labels';
import { useLoad } from '../lib/useLoad';
import { PendingRequests } from './AdminPage';

const permitsWhere = (query: string) =>
  get<Paginated<Permit>>(`/permits?limit=50&${query}`).then((r) => r.data);

function UtilityHome() {
  const { data, error, loading } = useLoad(() => permitsWhere('sortBy=createdAt'));
  const permits = data ?? [];
  const needsAction = permits.filter((p) => p.status === 'DRAFT' || p.status === 'REQUESTED_MODIFICATION');
  const active = permits.filter((p) => !['DRAFT', 'REQUESTED_MODIFICATION', 'CANCELLED', 'REJECTED', 'COMPLETED'].includes(p.status));

  return (
    <>
      <Link to="/permits/new" className="hero-action">
        <span className="hero-icon">➕</span>
        <span>
          <strong>Apply for a new permit</strong>
          <small>Tell us where and when you need to dig. It takes about two minutes.</small>
        </span>
      </Link>
      <ErrorBox message={error} />
      {loading ? (
        <Loading />
      ) : (
        <div className="grid-2">
          <section className="card">
            <h2>Needs your attention ({needsAction.length})</h2>
            <p className="muted small">Not sent yet, or the reviewer asked for changes.</p>
            <PermitList permits={needsAction} empty="Nothing needs your attention. 👍" />
          </section>
          <section className="card">
            <h2>In progress ({active.length})</h2>
            <p className="muted small">Sent, being reviewed, approved or being built.</p>
            <PermitList permits={active} empty="No applications in progress." />
          </section>
        </div>
      )}
    </>
  );
}

function ReviewerHome() {
  const waiting = useLoad(() => permitsWhere('status=SUBMITTED&sortBy=submittedAt&sortOrder=asc'));
  const reviewing = useLoad(() => permitsWhere('status=UNDER_REVIEW&sortBy=submittedAt&sortOrder=asc'));
  const conflicts = useLoad(() =>
    get<Paginated<unknown>>('/conflicts?status=OPEN&severity=CRITICAL&limit=1').then((r) => r.meta.total),
  );

  return (
    <>
      {conflicts.data ? (
        <Notice tone="warning">
          ⛔ There {conflicts.data === 1 ? 'is' : 'are'} <strong>{conflicts.data}</strong> serious
          clash{conflicts.data === 1 ? '' : 'es'} (same place, same time) not handled yet. Open an
          application to see and handle it.
        </Notice>
      ) : null}
      <div className="grid-2">
        <section className="card">
          <h2>New applications ({waiting.data?.length ?? 0})</h2>
          <p className="muted small">Oldest first. Open one and press “Start reviewing”.</p>
          {waiting.loading ? <Loading /> : <PermitList permits={waiting.data ?? []} empty="No new applications." />}
        </section>
        <section className="card">
          <h2>You are reviewing ({reviewing.data?.length ?? 0})</h2>
          <p className="muted small">Approve, ask for changes, or reject.</p>
          {reviewing.loading ? <Loading /> : <PermitList permits={reviewing.data ?? []} empty="Nothing under review." />}
        </section>
      </div>
      <ErrorBox message={waiting.error ?? reviewing.error} />
    </>
  );
}

function ContractorHome() {
  const { data, error, loading } = useLoad(() =>
    get<Paginated<Project>>('/projects?limit=50&sortBy=updatedAt').then((r) => r.data),
  );
  return (
    <section className="card">
      <h2>My jobs</h2>
      <p className="muted small">Road work your company has been hired to do.</p>
      <ErrorBox message={error} />
      {loading ? (
        <Loading />
      ) : data && data.length > 0 ? (
        <ul className="list">
          {data.map((project) => (
            <li key={project.id}>
              <Link to={`/projects/${project.id}`} className="list-item">
                <div>
                  <strong>{project.permit.projectName}</strong>
                  <div className="muted small">
                    {project.permit.roadName} · {formatDate(project.permit.startDate)} – {formatDate(project.permit.endDate)}
                  </div>
                </div>
                <div className="list-side">
                  <ProgressBar percent={project.progressPercent} />
                </div>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <Empty>No jobs yet. You will see work here when a utility company assigns it to you.</Empty>
      )}
    </section>
  );
}

export function HomePage() {
  const { user, has, roles } = useAuth();
  const firstName = user?.name.split(' ')[0];

  return (
    <>
      <h1>Hello, {firstName} 👋</h1>
      {roles.length === 0 && (
        <Notice>Your account is active but you are not a member of any organization yet. Ask an administrator.</Notice>
      )}
      {has('ADMIN') && (
        <section className="card">
          <h2>People waiting for approval</h2>
          <PendingRequests compact />
        </section>
      )}
      {has('UTILITY_PROVIDER') && <UtilityHome />}
      {has('AUTHORITY') && <ReviewerHome />}
      {has('CONTRACTOR') && <ContractorHome />}
    </>
  );
}
