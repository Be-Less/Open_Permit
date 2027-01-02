import { Link } from 'react-router';
import { get } from '../api/client';
import type { Paginated, Permit, PermitStatus, Project } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { Icon } from '../components/Icon';
import { PermitList } from '../components/PermitList';
import { CRITICAL, NEUTRAL, StatCard, Stats } from '../components/Stats';
import { Hero } from '../components/Tiles';
import { Empty, ErrorBox, Loading, Notice, ProgressBar } from '../components/ui';
import { MapLegend, WorkMap } from '../components/WorkMap';
import { formatDate } from '../lib/labels';
import { MAP_GROUPS } from '../lib/mapGroups';
import { usePageTitle } from '../lib/usePageTitle';
import { useLoad } from '../lib/useLoad';
import { loadPending, PendingRequests } from './AdminPage';

const COLOR = Object.fromEntries(MAP_GROUPS.map((g) => [g.key, g.color])) as Record<(typeof MAP_GROUPS)[number]['key'], string>;

/** Every permit the user can see, with its work sites for the map. */
const loadPermits = () =>
  get<Paginated<Permit>>('/permits?limit=100&includeGeometry=true&sortBy=createdAt&sortOrder=desc').then((r) => r.data);

const withStatus = (permits: Permit[], ...statuses: PermitStatus[]) => permits.filter((p) => statuses.includes(p.status));

/** The map card beside the lists. */
function AreaMap({ title, permits }: { title: string; permits: Permit[] }) {
  return (
    <section className="card map-card">
      <div className="card-head">
        <h2>{title}</h2>
        <Link to="/map" className="btn btn-ghost btn-small">
          <Icon name="map" size={18} /> Full map
        </Link>
      </div>
      <WorkMap permits={permits} height={360} />
      <MapLegend permits={permits} />
    </section>
  );
}

function UtilityHome() {
  const { data, error, loading } = useLoad(loadPermits);
  const permits = data ?? [];
  const attention = withStatus(permits, 'DRAFT', 'REQUESTED_MODIFICATION');
  const active = withStatus(permits, 'SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'IN_PROGRESS');
  const count = (...s: PermitStatus[]) => (data ? withStatus(permits, ...s).length : null);

  return (
    <>
      <Stats>
        <StatCard label="Not sent yet" value={count('DRAFT')} icon="pencil" color={NEUTRAL} to="/permits?show=draft" />
        <StatCard label="Waiting for approval" value={count('SUBMITTED', 'UNDER_REVIEW', 'REQUESTED_MODIFICATION')} icon="clock" color={COLOR.waiting} to="/permits?show=waiting" />
        <StatCard label="Approved, not started" value={count('APPROVED')} icon="checkCircle" color={COLOR.approved} to="/permits?show=approved" />
        <StatCard label="Work under way" value={count('IN_PROGRESS')} icon="cone" color={COLOR.progress} to="/permits?show=progress" />
      </Stats>
      <ErrorBox message={error} />
      <div className="dash-grid">
        <div>
          <section className="card">
            <h2>Needs your attention ({attention.length})</h2>
            <p className="muted small">Not sent yet, or the municipality asked for changes.</p>
            {loading ? <Loading /> : <PermitList permits={attention} empty="Nothing needs your attention." showApplicant={false} />}
          </section>
          <section className="card">
            <h2>In progress ({active.length})</h2>
            <p className="muted small">Waiting for approval, approved or being built.</p>
            {loading ? <Loading /> : <PermitList permits={active} empty="No applications in progress." showApplicant={false} />}
          </section>
        </div>
        <AreaMap title="Your work on the map" permits={permits} />
      </div>
    </>
  );
}

function AuthorityHome() {
  const { activeMemberships } = useAuth();
  const myOffices = activeMemberships.filter((m) => m.role === 'AUTHORITY');
  const isWardOnly = myOffices.length > 0 && myOffices.every((m) => m.organization.jurisdictionLevel === 'WARD');
  const myIds = myOffices.map((m) => m.organizationId);
  const { data, error, loading } = useLoad(loadPermits);
  const clashes = useLoad(() =>
    get<Paginated<unknown>>('/conflicts?status=OPEN&severity=CRITICAL&limit=1').then((r) => r.meta.total),
  );

  const permits = data ?? [];
  const waiting = withStatus(permits, 'SUBMITTED', 'UNDER_REVIEW');
  const mine = (p: Permit) => p.authorities.filter((a) => myIds.includes(a.organizationId));
  const needsDecision = waiting.filter((p) => mine(p).some((a) => a.responsibility === 'APPROVAL' && a.decision === 'PENDING'));
  const waitingOnOthers = waiting.filter(
    (p) =>
      mine(p).some((a) => a.responsibility === 'APPROVAL' && a.decision !== 'PENDING') &&
      p.authorities.some((a) => a.responsibility === 'APPROVAL' && a.decision === 'PENDING'),
  );
  const count = (list: Permit[]) => (data ? list.length : null);

  if (isWardOnly) {
    return (
      <>
        <Stats>
          <StatCard label="Waiting for the municipality" value={count(waiting)} icon="clock" color={COLOR.waiting} to="#ward" />
          <StatCard label="Approved, not started" value={count(withStatus(permits, 'APPROVED'))} icon="checkCircle" color={COLOR.approved} to="/permits?show=approved" />
          <StatCard label="Work under way" value={count(withStatus(permits, 'IN_PROGRESS'))} icon="cone" color={COLOR.progress} to="/permits?show=progress" />
        </Stats>
        <ErrorBox message={error} />
        <div className="dash-grid">
          <section className="card" id="ward">
            <h2>Road work planned in your ward ({waiting.length})</h2>
            <p className="muted small">
              The municipality decides. Open one to see it on the map and write a note, for example about
              schools, markets or festivals the work should avoid.
            </p>
            {loading ? <Loading /> : <PermitList permits={waiting} empty="No road work planned in your ward." />}
          </section>
          <AreaMap title="Road work in your ward" permits={permits} />
        </div>
      </>
    );
  }

  return (
    <>
      <Stats>
        <StatCard label="Needs your decision" value={count(needsDecision)} icon="clock" color={COLOR.waiting} to="#decide" />
        <StatCard
          label="Serious clashes to settle"
          value={clashes.data ?? null}
          icon="stop"
          color={clashes.data ? CRITICAL : NEUTRAL}
          hint="Same place, same time"
          to="#decide"
        />
        <StatCard label="Approved, not started" value={count(withStatus(permits, 'APPROVED'))} icon="checkCircle" color={COLOR.approved} to="/permits?show=approved" />
        <StatCard label="Work under way" value={count(withStatus(permits, 'IN_PROGRESS'))} icon="cone" color={COLOR.progress} to="/permits?show=progress" />
      </Stats>
      <ErrorBox message={error} />
      <div className="dash-grid">
        <div>
          <section className="card" id="decide">
            <h2>Needs your decision ({needsDecision.length})</h2>
            <p className="muted small">Applications to dig in your area, oldest first.</p>
            {loading ? <Loading /> : <PermitList permits={needsDecision} empty="Nothing is waiting for your decision." />}
          </section>
          {waitingOnOthers.length > 0 && (
            <section className="card">
              <h2>Approved by you, waiting for another office ({waitingOnOthers.length})</h2>
              <p className="muted small">The work crosses into a neighbouring area, which must approve too.</p>
              <PermitList permits={waitingOnOthers} empty="" />
            </section>
          )}
        </div>
        <AreaMap title="Road work in your area" permits={permits} />
      </div>
    </>
  );
}

function ContractorHome() {
  const { data, error, loading } = useLoad(() =>
    get<Paginated<Project>>('/projects?limit=100&sortBy=updatedAt').then((r) => r.data),
  );
  const jobs = data ?? [];
  const count = (status: PermitStatus) => (data ? jobs.filter((j) => j.permit.status === status).length : null);
  return (
    <>
      <Stats>
        <StatCard label="Ready to start" value={count('APPROVED')} icon="checkCircle" color={COLOR.approved} to="#jobs" />
        <StatCard label="Under way" value={count('IN_PROGRESS')} icon="cone" color={COLOR.progress} to="#jobs" />
        <StatCard label="Finished" value={count('COMPLETED')} icon="check" color={COLOR.finished} to="#jobs" />
      </Stats>
      <section className="card" id="jobs">
        <h2>My jobs</h2>
        <p className="muted small">Road work your company has been hired to do.</p>
        <ErrorBox message={error} />
        {loading ? (
          <Loading />
        ) : jobs.length > 0 ? (
          <ul className="list">
            {jobs.map((project) => (
              <li key={project.id}>
                <Link to={`/projects/${project.id}`} className="list-item">
                  <div>
                    <strong>{project.permit.projectName}</strong>
                    <div className="meta">
                      <span>
                        <Icon name="mapPin" size={15} /> {project.permit.roadName}
                      </span>
                      <span>
                        <Icon name="calendar" size={15} /> {formatDate(project.permit.startDate)} – {formatDate(project.permit.endDate)}
                      </span>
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
    </>
  );
}

function AdminHome() {
  const pending = useLoad(loadPending);
  const organizations = useLoad(() =>
    get<Paginated<unknown>>('/organization-requests?status=PENDING&limit=1').then((r) => r.meta.total),
  );
  const total = useLoad(() => get<Paginated<Permit>>('/permits?limit=1').then((r) => r.meta.total));
  return (
    <>
      <Stats>
        <StatCard label="People waiting for approval" value={pending.data?.length ?? null} icon="users" color={pending.data?.length ? COLOR.waiting : NEUTRAL} to="#people" />
        <StatCard
          label="Organizations waiting for review"
          value={organizations.data ?? null}
          icon="building"
          color={organizations.data ? COLOR.waiting : NEUTRAL}
          to="/admin#requests"
        />
        <StatCard label="Applications in the system" value={total.data ?? null} icon="file" color={NEUTRAL} to="/permits" />
      </Stats>
      <section className="card" id="people">
        <h2>People waiting for approval</h2>
        <PendingRequests compact />
      </section>
    </>
  );
}

export function HomePage() {
  const { user, has, roles, activeMemberships } = useAuth();
  usePageTitle('Home');
  const firstName = user?.name.split(' ')[0];

  return (
    <>
      <Hero inset title={`Namaste, ${firstName}`}>
        <p className="hero-sub">{activeMemberships.map((m) => m.organization.name).join(', ')}</p>
        {has('UTILITY_PROVIDER') && (
          <Link to="/permits/new" className="btn btn-accent hero-cta">
            <Icon name="plus" /> Apply for a permit
          </Link>
        )}
      </Hero>
      {roles.length === 0 && (
        <Notice>Your account is active but you are not a member of any organization yet. Ask an administrator.</Notice>
      )}
      {has('ADMIN') && <AdminHome />}
      {has('UTILITY_PROVIDER') && <UtilityHome />}
      {has('AUTHORITY') && <AuthorityHome />}
      {has('CONTRACTOR') && <ContractorHome />}
    </>
  );
}
