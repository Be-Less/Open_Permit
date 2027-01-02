import type { PermitStatus } from '../api/types';
import { TRACK_STEPS, trackerFor } from '../lib/tracker';

const MARK = { done: '✓', stopped: '✕', attention: '!' } as const;

/**
 * Parcel-tracking style progress of a permit. The compact form (for lists)
 * shows only the dots; the names stay available to screen readers.
 */
export function Tracker({ status, compact = false }: { status: PermitStatus; compact?: boolean }) {
  const { states, note } = trackerFor(status);
  return (
    <div className={`tracker${compact ? ' tracker-compact' : ''}`}>
      <ol aria-label="Progress">
        {TRACK_STEPS.map((label, i) => (
          <li key={label} className={`step-${states[i]}`} title={label}>
            <span className="dot" aria-hidden="true">
              {states[i] in MARK ? MARK[states[i] as keyof typeof MARK] : compact ? '' : i + 1}
            </span>
            <span className={compact ? 'sr-only' : 'step-label'}>
              {label}
              {states[i] === 'current' && <span className="sr-only"> (now)</span>}
            </span>
          </li>
        ))}
      </ol>
      {note && !compact && <p className={`tracker-note step-${states.find((s) => s !== 'done') ?? 'done'}`}>{note}</p>}
    </div>
  );
}
