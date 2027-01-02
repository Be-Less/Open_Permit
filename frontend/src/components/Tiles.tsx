import type { ReactNode } from 'react';
import { Link } from 'react-router';

export type Glyph = 'apply' | 'document' | 'person' | 'people' | 'check' | 'bell' | 'map' | 'work' | 'question';

/** The line drawing inside each shield. */
const GLYPHS: Record<Glyph, ReactNode> = {
  apply: (
    <>
      <rect x="34" y="38" width="28" height="36" rx="3" />
      <path d="M39 48h18M39 55h18M39 62h10" />
      <circle cx="63" cy="72" r="9" />
      <path d="M63 67v10M58 72h10" />
    </>
  ),
  document: (
    <>
      <rect x="34" y="38" width="28" height="36" rx="3" />
      <path d="M39 48h18M39 55h18M39 62h10" />
      <circle cx="63" cy="72" r="9" />
      <path d="M59 72l3 3 5-6" />
    </>
  ),
  person: (
    <>
      <circle cx="50" cy="50" r="9" />
      <path d="M33 80c0-11 8-17 17-17s17 6 17 17z" />
    </>
  ),
  people: (
    <>
      <circle cx="42" cy="50" r="7" />
      <circle cx="60" cy="52" r="6" />
      <path d="M28 78c0-9 6-14 14-14s14 5 14 14zM56 78c0-7 3-12 10-12 5 0 8 3 9 8" />
    </>
  ),
  check: (
    <>
      <circle cx="50" cy="60" r="18" />
      <path d="M41 60l6 6 12-13" />
    </>
  ),
  bell: (
    <>
      <path d="M37 71h26l-4-6V55a9 9 0 0 0-18 0v10z" />
      <path d="M46 75a4 4 0 0 0 8 0" />
    </>
  ),
  map: (
    <>
      <path d="M31 44l12-4 14 5 12-4v35l-12 4-14-5-12 4z" />
      <path d="M43 40v35M57 45v35" />
    </>
  ),
  work: (
    <>
      <path d="M50 40l12 36H38z" />
      <path d="M44 58h12M41 67h18M32 78h36" />
    </>
  ),
  question: (
    <>
      <circle cx="50" cy="60" r="18" />
      <path d="M44 55a6 6 0 1 1 8 6c-2 1-2 2-2 4" />
      <path d="M50 71v1" />
    </>
  ),
};

/** A shield outline with a simple drawing, after public-service portals. */
export function ShieldIcon({ glyph }: { glyph: Glyph }) {
  return (
    <svg className="shield" viewBox="0 0 100 120" aria-hidden="true">
      <path d="M50 6l40 14v38c0 28-18 46-40 56C28 104 10 86 10 58V20z" />
      <path d="M50 6v10M50 104v10" />
      {GLYPHS[glyph]}
    </svg>
  );
}

/** A large choice on a landing page: a shield icon with an English and a Nepali label. */
export function Tile({
  to,
  href,
  title,
  nepali,
  glyph,
  main = false,
  badge,
  count,
}: {
  to?: string;
  href?: string;
  title: string;
  nepali?: string;
  glyph: Glyph;
  main?: boolean;
  badge?: string;
  count?: number;
}) {
  const body = (
    <>
      {badge && <span className="tile-badge">{badge}</span>}
      <ShieldIcon glyph={glyph} />
      <span className="tile-text">
        <span className="tile-title">
          {title}
          {count ? <span className="tile-count">{count}</span> : null}
        </span>
        {nepali && (
          <span className="tile-ne" lang="ne">
            {nepali}
          </span>
        )}
      </span>
    </>
  );
  const className = `tile${main ? ' tile-main' : ''}`;
  return to ? (
    <Link to={to} className={className}>
      {body}
    </Link>
  ) : (
    <a href={href} className={className}>
      {body}
    </a>
  );
}

export function Tiles({ children }: { children: ReactNode }) {
  return <div className="tiles">{children}</div>;
}

/** The light box listing what something lets you do, each item with a tick. */
export function Benefits({ title, items }: { title: string; items: string[] }) {
  return (
    <section className="benefits">
      <h2>{title}</h2>
      <ul>
        {items.map((item) => (
          <li key={item}>
            <span aria-hidden="true">✓</span> {item}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The dark banner with the page's title in English and Nepali. */
export function Hero({
  title,
  nepali,
  children,
  inset = false,
}: {
  title: string;
  nepali?: string;
  children?: ReactNode;
  inset?: boolean;
}) {
  return (
    <section className={`hero${inset ? ' hero-inset' : ''}`}>
      <div className="hero-inner">
        <h1>{title}</h1>
        {nepali && (
          <p className="hero-ne" lang="ne">
            {nepali}
          </p>
        )}
        {children}
      </div>
    </section>
  );
}
