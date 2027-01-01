import { useState, type FormEvent, type ReactNode } from 'react';
import type { PermitStatus, Severity } from '../api/types';
import { SEVERITY, STATUS, type Tone } from '../lib/labels';

export function Badge({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <span className={`badge badge-${tone}`}>{children}</span>;
}

export function StatusBadge({ status }: { status: PermitStatus }) {
  return <Badge tone={STATUS[status].tone}>{STATUS[status].label}</Badge>;
}

export function SeverityBadge({ severity }: { severity: Severity }) {
  const s = SEVERITY[severity];
  return (
    <Badge tone={s.tone}>
      {s.icon} {s.label}
    </Badge>
  );
}

export function ErrorBox({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div className="alert alert-error" role="alert">
      {message.split('\n').map((line) => (
        <div key={line}>{line}</div>
      ))}
    </div>
  );
}

export function Notice({ tone = 'info', children }: { tone?: 'info' | 'success' | 'warning'; children: ReactNode }) {
  return <div className={`alert alert-${tone}`}>{children}</div>;
}

export function Loading({ what = 'Loading' }: { what?: string }) {
  return <p className="muted">{what}…</p>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}

export function ProgressBar({ percent }: { percent: number }) {
  return (
    <div className="progress" aria-label={`${percent}% complete`}>
      <div className="progress-fill" style={{ width: `${percent}%` }} />
      <span>{percent}%</span>
    </div>
  );
}

/**
 * A small form shown when an action needs more information (a reason, a
 * comment). Keeps its own busy/error state so callers stay simple.
 */
export function ActionForm({
  title,
  explanation,
  submitLabel,
  danger,
  onCancel,
  onSubmit,
  children,
}: {
  title: string;
  explanation?: ReactNode;
  submitLabel: string;
  danger?: boolean;
  onCancel: () => void;
  onSubmit: () => Promise<void>;
  children?: ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handle(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onSubmit();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <form className="card action-form" onSubmit={handle}>
      <h3>{title}</h3>
      {explanation && <p className="muted">{explanation}</p>}
      {children}
      <ErrorBox message={error} />
      <div className="row">
        <button type="submit" className={danger ? 'btn btn-danger' : 'btn btn-primary'} disabled={busy}>
          {busy ? 'Please wait…' : submitLabel}
        </button>
        <button type="button" className="btn btn-ghost" onClick={onCancel} disabled={busy}>
          Go back
        </button>
      </div>
    </form>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}
