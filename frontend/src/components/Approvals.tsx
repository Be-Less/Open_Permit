import { useState, type FormEvent } from 'react';
import { get, post } from '../api/client';
import type { Comment, Membership, Permit, PermitAuthority } from '../api/types';
import { DECISION, formatDateTime, LEVEL } from '../lib/labels';
import { useLoad } from '../lib/useLoad';
import { useToast } from './Toasts';
import { Badge, ErrorBox, Field, Loading } from './ui';

export const approvers = (permit: Pick<Permit, 'authorities'>) =>
  permit.authorities.filter((a) => a.responsibility === 'APPROVAL');

/** Names of the approving offices that have not decided yet. */
export function waitingFor(permit: Pick<Permit, 'authorities'>): string[] {
  return approvers(permit)
    .filter((a) => a.decision === 'PENDING')
    .map((a) => a.name);
}

/** The caller's approving offices on this permit that still have to decide. */
export function myPendingOffices(
  permit: Pick<Permit, 'authorities'>,
  memberships: Membership[],
): PermitAuthority[] {
  const mine = memberships.filter((m) => m.role === 'AUTHORITY').map((m) => m.organizationId);
  return approvers(permit).filter((a) => a.decision === 'PENDING' && mine.includes(a.organizationId));
}

/** Who is responsible for this application and where each stands. */
export function OfficesPanel({ permit }: { permit: Pick<Permit, 'authorities' | 'status'> }) {
  if (permit.authorities.length === 0) {
    return (
      <p className="muted">
        Once the application is sent, the system finds the municipality (and ward) responsible for
        the place on the map.
      </p>
    );
  }
  const approving = approvers(permit);
  const informed = permit.authorities.filter((a) => a.responsibility === 'NOTIFICATION');
  return (
    <>
      <p className="muted small">
        {approving.length > 1
          ? `The work crosses ${approving.length} areas, so all of these offices must approve.`
          : 'This office must approve the work.'}
      </p>
      <ul className="offices">
        {approving.map((a) => (
          <li key={a.organizationId}>
            <div>
              <div className="office-name">{a.name}</div>
              <div className="muted small">
                {a.level ? LEVEL[a.level] : 'Office'} · must approve
                {a.decidedBy && ` · ${a.decidedBy.name}, ${formatDateTime(a.decidedAt!)}`}
              </div>
              {a.comments && <div className="quote">“{a.comments}”</div>}
            </div>
            <Badge tone={DECISION[a.decision].tone}>{DECISION[a.decision].label}</Badge>
          </li>
        ))}
        {informed.map((a) => (
          <li key={a.organizationId}>
            <div>
              <div className="office-name">{a.name}</div>
              <div className="muted small">{a.level ? LEVEL[a.level] : 'Office'} · informed, can respond</div>
            </div>
            <Badge tone="grey">Informed</Badge>
          </li>
        ))}
      </ul>
    </>
  );
}

/**
 * Coordination notes on a permit: the ward, departments with clashing work,
 * the municipality and the applicant writing to each other.
 */
export function NotesSection({
  permitId,
  title = 'Coordination notes',
  intro = 'Messages between the applicant, the municipality, the ward office and other departments working here.',
}: {
  permitId: string;
  title?: string;
  intro?: string;
}) {
  const notes = useLoad(() => get<Comment[]>(`/permits/${permitId}/comments`), [permitId]);
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();

  async function send(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await post(`/permits/${permitId}/comments`, { body: text.trim() });
      setText('');
      toast({ title: '✓ Note sent', body: 'Everyone involved has been told.' });
      await notes.reload();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card">
      <h2>{title}</h2>
      <p className="muted small">{intro}</p>
      {notes.loading && !notes.data ? (
        <Loading />
      ) : notes.data && notes.data.length > 0 ? (
        notes.data.map((n) => (
          <div key={n.id} className="note">
            <div>{n.body}</div>
            <div className="note-meta">
              {n.author.name}, <strong>{n.organization.name}</strong> · {formatDateTime(n.createdAt)}
            </div>
          </div>
        ))
      ) : (
        <p className="muted">No notes yet.</p>
      )}
      <form onSubmit={send}>
        <Field label="Write a note">
          <textarea
            rows={2}
            value={text}
            minLength={2}
            maxLength={2000}
            placeholder="For example: “We can lay our duct in your trench on the same days.”"
            onChange={(e) => setText(e.target.value)}
          />
        </Field>
        <ErrorBox message={error ?? notes.error} />
        <button className="btn btn-secondary" disabled={busy || text.trim().length < 2}>
          {busy ? 'Sending…' : 'Send note'}
        </button>
      </form>
    </section>
  );
}
