import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { del, get, patch, post } from '../api/client';
import type { Organization, Paginated, Permit, Project } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { ShapesMap } from '../components/Maps';
import {
  ActionForm,
  Empty,
  ErrorBox,
  Field,
  Loading,
  Notice,
  ProgressBar,
  StatusBadge,
} from '../components/ui';
import { Icon } from '../components/Icon';
import { usePageTitle } from '../lib/usePageTitle';
import { formatDate, formatDateTime, PROJECT_ACTION, RESTORATION } from '../lib/labels';
import { useLoad } from '../lib/useLoad';

const todayIso = () => new Date().toLocaleDateString('en-CA');

export function ProjectsPage() {
  const { has } = useAuth();
  usePageTitle(has('CONTRACTOR') ? 'My jobs' : 'Approved work');
  const { data, error, loading } = useLoad(() =>
    get<Paginated<Project>>('/projects?limit=100&sortBy=updatedAt'),
  );

  return (
    <>
      <h1>{has('CONTRACTOR') ? 'My jobs' : 'Approved work'}</h1>
      <p className="muted">Approved permits and the work being done on them.</p>
      <ErrorBox message={error} />
      {loading ? (
        <Loading />
      ) : data && data.data.length > 0 ? (
        <section className="card">
          <ul className="list">
            {data.data.map((project) => (
              <li key={project.id}>
                <Link to={`/projects/${project.id}`} className="list-item">
                  <div>
                    <strong>{project.permit.projectName}</strong>
                    <div className="muted small">
                      {project.permit.permitNumber} · {project.permit.roadName} · {project.permit.applicantOrganization.name}
                    </div>
                    <div className="muted small">
                      Contractor: {project.contractors.map((c) => c.name).join(', ') || 'not chosen yet'}
                    </div>
                  </div>
                  <div className="list-side">
                    <StatusBadge status={project.permit.status} />
                    <ProgressBar percent={project.progressPercent} />
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <Empty>No road work yet. Work appears here once a permit is approved.</Empty>
      )}
    </>
  );
}

type OpenForm = 'assign' | 'progress' | 'complete' | 'verify' | null;

export function ProjectDetailPage() {
  usePageTitle('Road work');
  const { id } = useParams() as { id: string };
  const project = useLoad(() => get<Project>(`/projects/${id}`), [id]);
  const permit = useLoad(
    () => (project.data ? get<Permit>(`/permits/${project.data.permit.id}`) : Promise.resolve(null)),
    [project.data?.permit.id],
  );
  const [open, setOpen] = useState<OpenForm>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (project.loading && !project.data) return <Loading />;
  if (!project.data) return <ErrorBox message={project.error ?? 'Not found'} />;
  const p = project.data;
  const can = (action: string) => p.availableActions?.includes(action as never) ?? false;

  function done(note: string) {
    setOpen(null);
    setMessage(note);
    setError(null);
    void project.reload();
  }

  async function quick(work: () => Promise<unknown>, note: string) {
    setError(null);
    try {
      await work();
      done(note);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <>
      <p className="breadcrumb">
        <Link to="/">Home</Link> › <Link to="/projects">Approved work</Link> › {p.permit.permitNumber}
      </p>
      {message && <Notice tone="success">{message}</Notice>}
      <div className="page-head">
        <div>
          <h1>{p.permit.projectName}</h1>
          <p className="muted">
            Permit <Link to={`/permits/${p.permit.id}`}>{p.permit.permitNumber}</Link> · {p.permit.roadName} ·{' '}
            {p.permit.applicantOrganization.name}
          </p>
        </div>
        <StatusBadge status={p.permit.status} />
      </div>

      <section className="card">
        <h2>Progress</h2>
        <ProgressBar percent={p.progressPercent} />
        <dl className="facts">
          <dt>Allowed dates</dt>
          <dd>
            {formatDate(p.permit.startDate)} – {formatDate(p.permit.endDate)}
          </dd>
          <dt>Work started</dt>
          <dd>{formatDate(p.actualStartDate)}</dd>
          <dt>Work finished</dt>
          <dd>{formatDate(p.actualEndDate)}</dd>
          <dt>Road restoration</dt>
          <dd>{RESTORATION[p.restorationStatus]}</dd>
          <dt>Contractor</dt>
          <dd>{p.contractors.map((c) => c.name).join(', ') || 'Not chosen yet'}</dd>
        </dl>
        {p.restorationNotes && <div className="quote">Restoration: “{p.restorationNotes}”</div>}
      </section>

      {(p.availableActions?.length ?? 0) > 0 && (
        <section className="card">
          <h2>What can you do now?</h2>
          <ErrorBox message={error} />
          {!open && (
            <div className="row wrap">
              {can('assignContractor') && (
                <button className="btn btn-primary" onClick={() => setOpen('assign')}>
                  👷 {PROJECT_ACTION.assignContractor}
                </button>
              )}
              {can('startWork') &&
                (todayIso() < p.permit.startDate ? (
                  <button className="btn btn-primary" disabled title="The permit does not allow work before this date">
                    Work can start on {formatDate(p.permit.startDate)}
                  </button>
                ) : (
                  <button className="btn btn-primary" onClick={() => quick(() => post(`/projects/${id}/start`), 'Work started today.')}>
                    <Icon name="cone" /> {PROJECT_ACTION.startWork} today
                  </button>
                ))}
              {can('updateProgress') && (
                <button className="btn btn-primary" onClick={() => setOpen('progress')}>
                  📈 {PROJECT_ACTION.updateProgress}
                </button>
              )}
              {can('complete') && (
                <button className="btn btn-secondary" onClick={() => setOpen('complete')}>
                  🏁 {PROJECT_ACTION.complete}
                </button>
              )}
              {can('verifyRestoration') && (
                <button className="btn btn-primary" onClick={() => setOpen('verify')}>
                  <Icon name="checkCircle" /> {PROJECT_ACTION.verifyRestoration}
                </button>
              )}
              {can('removeContractor') &&
                p.contractors.map((c) => (
                  <button
                    key={c.organizationId}
                    className="btn btn-ghost btn-small"
                    onClick={() => quick(() => del(`/projects/${id}/assignments/${c.organizationId}`), `${c.name} removed.`)}
                  >
                    Remove {c.name}
                  </button>
                ))}
            </div>
          )}
          {open === 'assign' && <AssignForm projectId={id} onDone={done} onCancel={() => setOpen(null)} />}
          {open === 'progress' && <ProgressForm project={p} onDone={done} onCancel={() => setOpen(null)} />}
          {open === 'complete' && <CompleteForm projectId={id} onDone={done} onCancel={() => setOpen(null)} />}
          {open === 'verify' && <VerifyForm projectId={id} onDone={done} onCancel={() => setOpen(null)} />}
        </section>
      )}

      <div className="grid-2">
        <section className="card">
          <h2>Where</h2>
          {permit.data ? (
            <ShapesMap shapes={(permit.data.geometries ?? []).map((g) => ({ geometry: g.geometry, color: '#1d4ed8' }))} />
          ) : (
            <Loading />
          )}
        </section>
        <section className="card">
          <h2>Progress reports</h2>
          {p.progressUpdates && p.progressUpdates.length > 0 ? (
            <ol className="timeline">
              {p.progressUpdates.map((u, i) => (
                <li key={i}>
                  <strong>{u.progressPercent}%</strong>{' '}
                  <span className="muted">
                    by {u.author.name}, {formatDateTime(u.createdAt)}
                  </span>
                  {u.note && <div className="quote">“{u.note}”</div>}
                </li>
              ))}
            </ol>
          ) : (
            <p className="muted">No reports yet.</p>
          )}
        </section>
      </div>
    </>
  );
}

interface FormProps {
  onDone: (message: string) => void;
  onCancel: () => void;
}

function AssignForm({ projectId, onDone, onCancel }: FormProps & { projectId: string }) {
  const contractors = useLoad(() =>
    get<Paginated<Organization>>('/organizations?type=CONTRACTOR&isActive=true&limit=100&sortBy=name&sortOrder=asc'),
  );
  const [choice, setChoice] = useState('');
  return (
    <ActionForm
      title="Choose a contractor"
      explanation="The contractor will be told and can then start the work."
      submitLabel="Assign"
      onCancel={onCancel}
      onSubmit={async () => {
        await post(`/projects/${projectId}/assignments`, { contractorOrganizationId: choice });
        onDone('Contractor assigned. They have been notified.');
      }}
    >
      <Field label="Contractor company">
        <select required value={choice} onChange={(e) => setChoice(e.target.value)}>
          <option value="">Choose…</option>
          {contractors.data?.data.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </Field>
    </ActionForm>
  );
}

function ProgressForm({ project, onDone, onCancel }: FormProps & { project: Project }) {
  const [percent, setPercent] = useState(project.progressPercent);
  const [note, setNote] = useState('');
  const goingDown = percent < project.progressPercent;
  return (
    <ActionForm
      title="How far along is the work?"
      submitLabel="Save progress"
      onCancel={onCancel}
      onSubmit={async () => {
        await patch(`/projects/${project.id}/progress`, {
          progressPercent: percent,
          ...(note.trim() && { note: note.trim() }),
        });
        onDone(`Progress saved: ${percent}%.`);
      }}
    >
      <Field label={`Done: ${percent}%`}>
        <input type="range" min={0} max={100} step={5} value={percent} onChange={(e) => setPercent(Number(e.target.value))} />
      </Field>
      <Field label={goingDown ? 'Why is it lower than before? (required)' : 'What was done? (optional)'}>
        <textarea rows={2} required={goingDown} minLength={goingDown ? 3 : undefined} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
    </ActionForm>
  );
}

function CompleteForm({ projectId, onDone, onCancel }: FormProps & { projectId: string }) {
  const [restoredOn, setRestoredOn] = useState(todayIso());
  const [notes, setNotes] = useState('');
  return (
    <ActionForm
      title="Is the work finished and the road repaired?"
      explanation="After this, no more changes can be made. The city will check the road."
      submitLabel="🏁 Yes, the work is finished"
      onCancel={onCancel}
      onSubmit={async () => {
        await post(`/projects/${projectId}/complete`, {
          restorationCompletedAt: restoredOn,
          restorationNotes: notes.trim(),
        });
        onDone('Work marked as finished. The city will check the road.');
      }}
    >
      <Field label="When was the road surface repaired?">
        <input type="date" required max={todayIso()} value={restoredOn} onChange={(e) => setRestoredOn(e.target.value)} />
      </Field>
      <Field label="How was the road repaired?" hint="For example: “Trench filled, compacted and asphalt relaid to full width.”">
        <textarea rows={3} required minLength={10} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </Field>
    </ActionForm>
  );
}

function VerifyForm({ projectId, onDone, onCancel }: FormProps & { projectId: string }) {
  const [notes, setNotes] = useState('');
  return (
    <ActionForm
      title="Confirm the road is properly restored"
      explanation="Only confirm after the road has been inspected."
      submitLabel="Confirm"
      onCancel={onCancel}
      onSubmit={async () => {
        await post(`/projects/${projectId}/verify-restoration`, notes.trim() ? { notes: notes.trim() } : {});
        onDone('Restoration confirmed.');
      }}
    >
      <Field label="Inspection notes (optional)">
        <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </Field>
    </ActionForm>
  );
}
