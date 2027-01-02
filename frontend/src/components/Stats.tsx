import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Icon, type IconName } from './Icon';

/**
 * A headline number with its label. The icon's colour matches the same status
 * on maps; the number and label stay in text colours so they read on their own.
 */
export function StatCard({
  label,
  value,
  icon,
  color,
  to,
  hint,
}: {
  label: string;
  value: number | null;
  icon: IconName;
  color: string;
  to?: string;
  hint?: string;
}) {
  const body = (
    <>
      <span className="stat-icon" style={{ color, background: `${color}1f` }}>
        <Icon name={icon} size={22} />
      </span>
      <span className="stat-text">
        <span className="stat-value">{value ?? '–'}</span>
        <span className="stat-label">{label}</span>
        {hint && <span className="stat-hint">{hint}</span>}
      </span>
      {to && <Icon name="arrowRight" className="stat-go" />}
    </>
  );
  if (!to) return <div className="stat">{body}</div>;
  return to.startsWith('#') ? (
    <a href={to} className="stat stat-link">
      {body}
    </a>
  ) : (
    <Link to={to} className="stat stat-link">
      {body}
    </Link>
  );
}

export function Stats({ children }: { children: ReactNode }) {
  return <div className="stats">{children}</div>;
}

/** Neutral colour for counts that are not a map status (drafts, people...). */
export const NEUTRAL = '#52606d';
/** Reserved for serious problems; always shown with the stop icon and words. */
export const CRITICAL = '#d03b3b';
