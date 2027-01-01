import { useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { get, patch, post } from '../api/client';
import type {
  Conflict,
  ConflictStatus,
  Paginated,
  Permit,
  PermitHistory,
  Project,
  WorkflowAction,
} from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { approvers, myPendingOffices, NotesSection, OfficesPanel, waitingFor } from '../components/Approvals';
import { ShapesMap } from '../components/Maps';
import {
  ActionForm,
  Badge,
  ErrorBox,
  Field,
  Loading,
  Notice,
  SeverityBadge,
  StatusBadge,
} from '../components/ui';
import {
  ACTION,
  CONFLICT_STATUS,
  explainConflict,
  formatDate,
  formatDateTime,
  formatMeters,
  STATUS,
  WORK_TYPE,
} from '../lib/labels';
import { useLoad } from '../lib/useLoad';

/** Actions that need more information first, and what to ask for. */
const NEEDS_FORM: Partial<Record<WorkflowAction, { field: 'comments' | 'reason'; label: string; hint: string }>> = {
  reject: { field: 'comments', label: 'Why is it rejected?', hint: 'The applicant will see this.' },
  requestModification: { field: 'comments', label: 'What needs to change?', hint: 'Be specific, the applicant will see this.' },
  cancel: { field: 'reason', label: 'Why are you cancelling?', hint: 'For the record.' },
};

const ROUTE_FOR: Partial<Record<WorkflowAction, string>> = {
  submit: 'submit',
  startReview: 'start-review',
  approve: 'approve',
  reject: 'reject',
  requestModification: 'request-modification',
  cancel: 'cancel',
};

export function PermitDetailPage() {
  const { id } = useParams() as { id: string };
  const { has, activeMemberships } = useAuth();
  const navigate = useNavigate();
  const flash = (useLocation().state as { message?: string } | null)?.message;

  const permit = useLoad(() => get<Permit>(`/permits/${id}`), [id]);
  const conflicts = useLoad(() => get<Conflict[]>(`/permits/${id}/conflicts`), [id]);
  const history = useLoad(() => get<PermitHistory>(`/permits/${id}/history`), [id]);
  const project = useLoad(
    () =>
      permit.data && ['APPROVED', 'IN_PROGRESS', 'COMPLETED'].includes(permit.data.status)
        ? get<Paginated<Project>>(`/projects?search=${permit.data.permitNumber}`).then((r) => r.data[0] ?? null)
        : Promise.resolve(null),
    [permit.data?.status],
  );

  const [openAction, setOpenAction] = useState<WorkflowAction | null>(null);
  const [text, setText] = useState('');
  const [conditions, setConditions] = useState('');
  const [override, setOverride] = useState('');
  const [message, setMessage] = useState<string | null>(flash ?? null);

  function reloadAll(note?: string) {
    setOpenAction(null);
    setText('');
    if (note) setMessage(note);
    void permit.reload();
    void conflicts.reload();
    void history.reload();
  }

  if (permit.loading && !permit.data) return <Loading />;
  if (!permit.data) return <ErrorBox message={permit.error ?? 'Permit not found'} />;
  const p = permit.data;

  const openCritical = (conflicts.data ?? []).filter((c) => c.severity === 'CRITICAL' && c.status === 'OPEN');
  const available = (p.availableActions ?? []).filter((a) => ROUTE_FOR[a]);
  const canEdit = available.includes('submit');
  const waiting = waitingFor(p);
  const isReviewer = available.includes('startReview') || available.includes('approve');
  const myOfficesPending = myPendingOffices(p, activeMemberships);
  // Only the office(s) that approve this permit handle its clashes; a ward
  // office or an authority elsewhere may only look.
  const myAuthorityOffices = activeMemberships.filter((m) => m.role === 'AUTHORITY').map((m) => m.organizationId);
  const approvesThis = has('ADMIN') || approvers(p).some((a) => myAuthorityOffices.includes(a.organizationId));
  // Reviewers decide directly: "start reviewing" happens automatically first.
  // Once their office has decided, they have nothing more to do here.
  const REVIEW_DECISIONS: WorkflowAction[] = ['approve', 'requestModification', 'reject'];
  const actions: WorkflowAction[] = isReviewer
    ? myOfficesPending.length > 0 || has('ADMIN')
      ? [...REVIEW_DECISIONS, ...available.filter((a) => a === 'cancel')]
      : available.filter((a) => a === 'cancel')
    : available;

  async function run(action: WorkflowAction, body: object = {}) {
    if (REVIEW_DECISIONS.includes(action) && p.status === 'SUBMITTED') {
      await post(`/permits/${id}/start-review`);
    }
    await post(`/permits/${id}/${ROUTE_FOR[action]}`, body);
    reloadAll(`Done: ${ACTION[action].toLowerCase()}.`);
  }

  // Plain words on what the application is waiting for.
  const statusHelp =
    (p.status === 'SUBMITTED' || p.status === 'UNDER_REVIEW') && waiting.length > 0
      ? approvers(p).some((a) => a.decision === 'APPROVED')
        ? `Approved by ${approvers(p).filter((a) => a.decision === 'APPROVED').map((a) => a.name).join(', ')}. Still waiting for ${waiting.join(' and ')}.`
        : `Waiting for ${waiting.join(' and ')} to review it.`
      : STATUS[p.status].help;

  return (
    <>
      <p className="breadcrumb">
        <Link to="/">Home</Link> › <Link to="/permits">Applications</Link> › {p.permitNumber}
      </p>
      {message && <Notice tone="success">{message}</Notice>}

      <div className="page-head">
        <div>
          <h1>{p.projectName}</h1>
          <p className="muted">
            Permit {p.permitNumber} · {p.applicantOrganization.name}
          </p>
        </div>
        <StatusBadge status={p.status} />
      </div>
      <Notice>{statusHelp}</Notice>
      {isReviewer && myOfficesPending.length === 0 && !has('ADMIN') && waiting.length > 0 && (
        <Notice tone="success">Your office has recorded its decision. Still waiting for {waiting.join(' and ')}.</Notice>
      )}

      {(actions.length > 0 || canEdit || project.data) && (
        <section className="card">
          <h2>What can you do now?</h2>
          {!openAction && (
            <div className="row wrap">
              {canEdit && (
                <Link to={`/permits/${id}/edit`} className="btn btn-secondary">
                  ✏️ Edit application
                </Link>
              )}
              {actions.map((action) => (
                <button
                  key={action}
                  className={`btn ${action === 'cancel' || action === 'reject' ? 'btn-danger-outline' : 'btn-primary'}`}
                  onClick={() => setOpenAction(action)}
                >
                  {ACTION[action]}
                </button>
              ))}
              {project.data && (
                <Link to={`/projects/${project.data.id}`} className="btn btn-secondary">
                  🚧 Go to the road work page
                </Link>
              )}
            </div>
          )}

          {openAction && NEEDS_FORM[openAction] && (
            <ActionForm
              title={ACTION[openAction]}
              submitLabel={ACTION[openAction]}
              danger={openAction !== 'requestModification'}
              onCancel={() => setOpenAction(null)}
              onSubmit={() => run(openAction, { [NEEDS_FORM[openAction]!.field]: text })}
            >
              <Field label={NEEDS_FORM[openAction]!.label} hint={NEEDS_FORM[openAction]!.hint}>
                <textarea rows={3} required minLength={10} value={text} onChange={(e) => setText(e.target.value)} />
              </Field>
            </ActionForm>
          )}

          {openAction === 'approve' && (
            <ActionForm
              title="Approve this permit"
              explanation="Approving lets the applicant start work once they assign a contractor."
              submitLabel="✅ Approve"
              onCancel={() => setOpenAction(null)}
              onSubmit={() =>
                run('approve', {
                  ...(conditions.trim() && { conditions: conditions.trim() }),
                  ...(override.trim() && { conflictOverrideReason: override.trim() }),
                })
              }
            >
              <Field label="Conditions (optional)" hint="For example: “Night work only. Restore within 7 days.”">
                <textarea rows={2} value={conditions} onChange={(e) => setConditions(e.target.value)} />
              </Field>
              {openCritical.length > 0 && (
                <>
                  <Notice tone="warning">
                    ⛔ There {openCritical.length === 1 ? 'is' : 'are'} {openCritical.length} serious clash
                    {openCritical.length === 1 ? '' : 'es'} not handled yet (see below). Either mark them as
                    handled first, or explain here why approving anyway is justified.
                  </Notice>
                  <Field label="Why approve anyway? (at least 20 characters)">
                    <textarea rows={2} value={override} onChange={(e) => setOverride(e.target.value)} />
                  </Field>
                </>
              )}
            </ActionForm>
          )}

          {openAction && !NEEDS_FORM[openAction] && openAction !== 'approve' && (
            <ActionForm
              title={`${ACTION[openAction]}?`}
              explanation={
                openAction === 'submit'
                  ? 'The city will be told and the application can no longer be changed while it is reviewed.'
                  : undefined
              }
              submitLabel={`Yes, ${ACTION[openAction].toLowerCase()}`}
              onCancel={() => setOpenAction(null)}
              onSubmit={() => run(openAction)}
            />
          )}
        </section>
      )}

      <div className="grid-2">
        <section className="card">
          <h2>Where</h2>
          <ShapesMap
            shapes={(p.geometries ?? []).map((g) => ({ geometry: g.geometry, color: '#1d4ed8', label: g.label ?? p.roadName }))}
            markers={(conflicts.data ?? [])
              .filter((c) => c.location)
              .map((c) => ({ geometry: c.location!, label: `Clash with ${c.otherPermit?.permitNumber}` }))}
          />
          <p className="muted small">Blue: this work. Red circles: places where it clashes with other work.</p>
        </section>
        <section className="card">
          <h2>Details</h2>
          <dl className="facts">
            <dt>Type of work</dt>
            <dd>{WORK_TYPE[p.workType]}</dd>
            <dt>Road</dt>
            <dd>{p.roadName}</dd>
            <dt>Dates</dt>
            <dd>
              {formatDate(p.startDate)} – {formatDate(p.endDate)}
            </dd>
            {p.totalLengthMeters ? (
              <>
                <dt>Length</dt>
                <dd>{formatMeters(p.totalLengthMeters)}</dd>
              </>
            ) : null}
            <dt>Applied by</dt>
            <dd>
              {p.createdBy.name}, {p.applicantOrganization.name}
            </dd>
            {p.submittedAt && (
              <>
                <dt>Sent on</dt>
                <dd>{formatDateTime(p.submittedAt)}</dd>
              </>
            )}
            {p.description && (
              <>
                <dt>Notes</dt>
                <dd>{p.description}</dd>
              </>
            )}
          </dl>
        </section>
      </div>

      <section className="card">
        <h2>Who decides</h2>
        <OfficesPanel permit={p} />
      </section>

      <ConflictsSection
        conflicts={conflicts.data ?? []}
        canManage={approvesThis}
        onChanged={() => reloadAll('Clash updated.')}
        onOpenPermit={(otherId) => navigate(`/permits/${otherId}`)}
      />

      {p.status !== 'DRAFT' && <NotesSection permitId={id} />}

      <section className="card">
        <h2>History</h2>
        {history.data ? (
          <ol className="timeline">
            {history.data.statusHistory.map((h, i) => (
              <li key={i}>
                <strong>{h.fromStatus ? STATUS[h.toStatus].label : 'Created'}</strong>{' '}
                <span className="muted">
                  by {h.actor.name}, {formatDateTime(h.createdAt)}
                </span>
                {h.reason && <div className="quote">“{h.reason}”</div>}
              </li>
            ))}
          </ol>
        ) : (
          <Loading />
        )}
        {history.data?.reviews.some((r) => r.conditions) && (
          <Notice>
            <strong>Conditions of approval:</strong>{' '}
            {history.data.reviews.filter((r) => r.conditions).map((r) => r.conditions).join(' ')}
          </Notice>
        )}
      </section>
    </>
  );
}

function ConflictsSection({
  conflicts,
  canManage,
  onChanged,
  onOpenPermit,
}: {
  conflicts: Conflict[];
  canManage: boolean;
  onChanged: () => void;
  onOpenPermit: (id: string) => void;
}) {
  const [editing, setEditing] = useState<{ id: string; status: ConflictStatus } | null>(null);
  const [talkingTo, setTalkingTo] = useState<string | null>(null);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);

  async function update(id: string, status: ConflictStatus, resolutionNotes?: string) {
    setError(null);
    try {
      await patch(`/conflicts/${id}`, { status, ...(resolutionNotes && { resolutionNotes }) });
      setEditing(null);
      setNotes('');
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <section className="card">
      <h2>Clashes with other work ({conflicts.length})</h2>
      {conflicts.length === 0 ? (
        <p className="muted">✅ No other work clashes with this one.</p>
      ) : (
        <>
          <p className="muted small">
            Other work planned at or near the same place. Coordinating, for example sharing one trench,
            means the road is dug up only once.
          </p>
          <ErrorBox message={error} />
          <ul className="list">
            {conflicts.map((c) => (
              <li key={c.id} className="list-item static conflict">
                <div className="grow">
                  <div className="row wrap">
                    <SeverityBadge severity={c.severity} />
                    <Badge tone={c.status === 'OPEN' ? 'amber' : 'grey'}>{CONFLICT_STATUS[c.status]}</Badge>
                  </div>
                  <p>{explainConflict(c)}</p>
                  {c.otherPermit && (
                    <p className="muted small">
                      Other work: permit{' '}
                      {canManage ? (
                        <button className="link" onClick={() => onOpenPermit(c.otherPermit!.id)}>
                          {c.otherPermit.permitNumber}
                        </button>
                      ) : (
                        c.otherPermit.permitNumber
                      )}{' '}
                      by {c.otherPermit.applicantOrganization.name} ({WORK_TYPE[c.otherPermit.workType]},{' '}
                      {formatDate(c.otherPermit.startDate)} – {formatDate(c.otherPermit.endDate)})
                    </p>
                  )}
                  {c.resolutionNotes && (
                    <div className="quote">
                      “{c.resolutionNotes}” {c.resolvedBy && <span className="muted">– {c.resolvedBy.name}</span>}
                    </div>
                  )}

                  {canManage && editing?.id === c.id && (
                    <form
                      className="inline-form"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void update(c.id, editing.status, notes);
                      }}
                    >
                      <Field label={editing.status === 'RESOLVED' ? 'How was it resolved?' : 'Why is it not a real problem?'}>
                        <textarea rows={2} required minLength={5} value={notes} onChange={(e) => setNotes(e.target.value)} />
                      </Field>
                      <div className="row">
                        <button className="btn btn-primary btn-small">Save</button>
                        <button type="button" className="btn btn-ghost btn-small" onClick={() => setEditing(null)}>
                          Go back
                        </button>
                      </div>
                    </form>
                  )}

                  {!canManage && c.otherPermit && (
                    <div className="row wrap">
                      <button
                        className="btn btn-secondary btn-small"
                        onClick={() => setTalkingTo(talkingTo === c.id ? null : c.id)}
                      >
                        💬 {talkingTo === c.id ? 'Hide notes' : `Write to ${c.otherPermit.applicantOrganization.name}`}
                      </button>
                    </div>
                  )}
                  {talkingTo === c.id && c.otherPermit && (
                    <NotesSection
                      permitId={c.otherPermit.id}
                      title={`Notes with ${c.otherPermit.applicantOrganization.name} (permit ${c.otherPermit.permitNumber})`}
                      intro="Agree how to coordinate, for example sharing one trench or changing dates. The municipality sees these notes."
                    />
                  )}

                  {canManage && editing?.id !== c.id && (
                    <div className="row wrap">
                      {c.status === 'OPEN' && (
                        <button className="btn btn-secondary btn-small" onClick={() => update(c.id, 'ACKNOWLEDGED')}>
                          I'm handling it
                        </button>
                      )}
                      {c.status !== 'RESOLVED' && (
                        <button className="btn btn-secondary btn-small" onClick={() => setEditing({ id: c.id, status: 'RESOLVED' })}>
                          Mark as resolved
                        </button>
                      )}
                      {c.status !== 'DISMISSED' && (
                        <button className="btn btn-ghost btn-small" onClick={() => setEditing({ id: c.id, status: 'DISMISSED' })}>
                          Not a real problem
                        </button>
                      )}
                      {c.status !== 'OPEN' && (
                        <button className="btn btn-ghost btn-small" onClick={() => update(c.id, 'OPEN')}>
                          Reopen
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
