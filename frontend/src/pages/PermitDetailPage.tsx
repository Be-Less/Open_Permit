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
import { Icon } from '../components/Icon';
import { ShapesMap } from '../components/Maps';
import { useToast } from '../components/Toasts';
import { Tracker } from '../components/Tracker';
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
  HISTORY_EVENT,
  STATUS,
  WORK_TYPE,
} from '../lib/labels';
import { usePageTitle } from '../lib/usePageTitle';
import { useLoad } from '../lib/useLoad';
import { scheduleNote } from '../lib/when';
import { WORK_ICON } from '../lib/workTypes';

/** Actions that need more information first, and what to ask for. */
const NEEDS_FORM: Partial<Record<WorkflowAction, { field: 'comments' | 'reason'; label: string; hint: string }>> = {
  reject: { field: 'comments', label: 'Why is it rejected?', hint: 'The applicant will see this.' },
  requestModification: { field: 'comments', label: 'What needs to change?', hint: 'Be specific, the applicant will see this.' },
  cancel: { field: 'reason', label: 'Why are you cancelling?', hint: 'For the record.' },
};

/** What the pop-up says after each action. */
const DONE: Partial<Record<WorkflowAction, string>> = {
  submit: 'Sent to the municipality',
  approve: 'Approved. The applicant has been told.',
  reject: 'Rejected. The applicant has been told.',
  requestModification: 'Changes asked for. The applicant has been told.',
  cancel: 'Application withdrawn',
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
  const [message] = useState<string | null>(flash ?? null);
  const toast = useToast();

  function reloadAll(note?: string) {
    setOpenAction(null);
    setText('');
    if (note) toast({ title: note });
    void permit.reload();
    void conflicts.reload();
    void history.reload();
  }

  usePageTitle(permit.data ? `${permit.data.projectName} (${permit.data.permitNumber})` : 'Application');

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
    reloadAll(`✓ ${DONE[action] ?? `Done: ${ACTION[action].toLowerCase()}`}`);
  }

  // Plain words on where the application stands, from the reader's side.
  const approvedBy = approvers(p).filter((a) => a.decision === 'APPROVED').map((a) => a.name);
  const decides = myOfficesPending.length > 0 || (has('ADMIN') && isReviewer);
  const headline =
    (p.status === 'SUBMITTED' || p.status === 'UNDER_REVIEW') && waiting.length > 0
      ? decides
        ? 'Your office’s decision is needed.'
        : `Waiting for ${waiting.join(' and ')} to decide.${approvedBy.length ? ` Already approved by ${approvedBy.join(', ')}.` : ''}`
      : STATUS[p.status].help;

  return (
    <>
      <p className="breadcrumb">
        <Link to="/">Home</Link> › <Link to="/permits">Applications</Link> › {p.permitNumber}
      </p>
      {message && <Notice tone="success">{message}</Notice>}

      <header className="card permit-head">
        <div className="permit-head-top">
          <span className="work-avatar work-avatar-lg" title={WORK_TYPE[p.workType]}>
            <Icon name={WORK_ICON[p.workType]} size={28} />
          </span>
          <div className="grow">
            <h1>{p.projectName}</h1>
            <p className="muted">Permit {p.permitNumber}</p>
          </div>
          <StatusBadge status={p.status} />
        </div>
        <ul className="fact-chips">
          <li>
            <Icon name="calendar" size={17} /> {formatDate(p.startDate)} – {formatDate(p.endDate)}
            {!['COMPLETED', 'REJECTED', 'CANCELLED'].includes(p.status) && (
              <strong> · {scheduleNote(p.startDate, p.endDate)}</strong>
            )}
          </li>
          {p.totalLengthMeters ? (
            <li>
              <Icon name="ruler" size={17} /> {formatMeters(p.totalLengthMeters)}
            </li>
          ) : null}
          <li>
            <Icon name={WORK_ICON[p.workType]} size={17} /> {WORK_TYPE[p.workType]}
          </li>
          <li>
            <Icon name="mapPin" size={17} /> {p.roadName}
          </li>
          <li>
            <Icon name="building" size={17} /> {p.applicantOrganization.name} ({p.createdBy.name})
          </li>
          {p.submittedAt && (
            <li>
              <Icon name="clock" size={17} /> Sent {formatDateTime(p.submittedAt)}
            </li>
          )}
        </ul>
        {p.description && <p className="permit-notes">“{p.description}”</p>}
        <Tracker status={p.status} />
      </header>
      <section className="card status-card">
        <p className="lead">{headline}</p>
        {p.authorities.length > 0 && <OfficesPanel permit={p} />}
      </section>

      {(actions.length > 0 || canEdit || project.data) && (
        <section className={`card ${decides ? 'decide-card' : ''}`}>
          <h2>{decides ? 'Your decision' : 'What you can do'}</h2>
          {decides && openCritical.length > 0 && !openAction && (
            <Notice tone="warning">
              <strong>First settle the clash below.</strong> This work is planned at the same place and time
              as {[...new Set(openCritical.map((c) => c.otherPermit?.applicantOrganization.name).filter(Boolean))].join(' and ')}.
              Agree how they share the road (for example one trench), mark it <em>Settled</em>, then approve.{' '}
              <a href="#clashes">Go to the clash ↓</a>
            </Notice>
          )}
          {!openAction && (
            <div className="row wrap">
              {canEdit && (
                <Link to={`/permits/${id}/edit`} className="btn btn-secondary">
                  <Icon name="pencil" size={18} /> Edit application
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
                  <Icon name="cone" size={18} /> Go to the road work page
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
              submitLabel="Approve"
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
                    {openCritical.length === 1 ? 'A clash is' : `${openCritical.length} clashes are`} not settled
                    yet. Settle {openCritical.length === 1 ? 'it' : 'them'} first, or explain here why the work
                    should be approved anyway (this is recorded).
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
                  ? 'The municipality will be told. You cannot change the application while it decides.'
                  : undefined
              }
              submitLabel={`Yes, ${ACTION[openAction].toLowerCase()}`}
              onCancel={() => setOpenAction(null)}
              onSubmit={() => run(openAction)}
            />
          )}
        </section>
      )}

      {(conflicts.data ?? []).length > 0 && (
        <ConflictsSection
          conflicts={conflicts.data ?? []}
          canManage={approvesThis}
          onChanged={() => reloadAll('✓ Clash updated')}
          onOpenPermit={(otherId) => navigate(`/permits/${otherId}`)}
        />
      )}

      <section className="card">
        <h2>Where</h2>
        <ShapesMap
          height={420}
          shapes={(p.geometries ?? []).map((g) => ({ geometry: g.geometry, color: '#1d4ed8', label: g.label ?? p.roadName }))}
          markers={(conflicts.data ?? [])
            .filter((c) => c.location)
            .map((c) => ({ geometry: c.location!, label: `Clash with ${c.otherPermit?.permitNumber}` }))}
        />
        <p className="muted small">Blue: this work. Red circles: places where it clashes with other work.</p>
      </section>

      {p.status !== 'DRAFT' && <NotesSection permitId={id} />}

      <section className="card">
        <h2>History</h2>
        {history.data ? (
          <ol className="timeline">
            {history.data.statusHistory.map((h, i) => (
              <li key={i}>
                <strong>{h.fromStatus ? HISTORY_EVENT[h.toStatus] : 'Created'}</strong>{' '}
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
    <section className="card" id="clashes">
      <h2>Other work at the same place ({conflicts.length})</h2>
      {conflicts.length === 0 ? (
        <p className="muted">No other work clashes with this one.</p>
      ) : (
        <>
          <p className="muted small">
            {canManage
              ? 'Before approving, agree with the departments how they share the road (for example one trench, or different dates), then mark the clash as settled.'
              : 'The municipality will coordinate this. You can write to the other department to agree, for example, on sharing one trench.'}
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
                      <Field
                        label={editing.status === 'RESOLVED' ? 'How was it settled?' : 'Why is it not a problem?'}
                        hint={editing.status === 'RESOLVED' ? 'For example: “Telecom lays its duct in the water trench, same dates.”' : 'For example: “The other work is on the far side of the road.”'}
                      >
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
                        <Icon name="message" size={18} /> {talkingTo === c.id ? 'Hide notes' : `Write to ${c.otherPermit.applicantOrganization.name}`}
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
                      {c.status !== 'RESOLVED' && c.status !== 'DISMISSED' && (
                        <>
                          <button className="btn btn-primary btn-small" onClick={() => setEditing({ id: c.id, status: 'RESOLVED' })}>
                            ✓ Settled
                          </button>
                          <button className="btn btn-ghost btn-small" onClick={() => setEditing({ id: c.id, status: 'DISMISSED' })}>
                            Not a problem
                          </button>
                        </>
                      )}
                      {(c.status === 'RESOLVED' || c.status === 'DISMISSED') && (
                        <button className="btn btn-ghost btn-small" onClick={() => update(c.id, 'OPEN')}>
                          Undo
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
