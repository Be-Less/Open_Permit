import {
  ConflictSeverity,
  ConflictStatus,
  IntersectionKind,
  PermitStatus,
  SpatialRelation,
  TemporalRelation,
} from '../generated/prisma/client';

/**
 * Permits whose work is planned or happening. Drafts have not been
 * submitted; rejected, cancelled and completed permits no longer occupy the
 * road, so they are never conflict counterparts.
 */
export const ACTIVE_PERMIT_STATUSES: readonly PermitStatus[] = [
  PermitStatus.SUBMITTED,
  PermitStatus.UNDER_REVIEW,
  PermitStatus.REQUESTED_MODIFICATION,
  PermitStatus.APPROVED,
  PermitStatus.IN_PROGRESS,
];

/**
 * Severity from where and when. Direct overlap is not automatically
 * critical, and nearby work is not automatically a conflict:
 *
 *                     dates overlap   within coordination window
 *   spatial overlap   CRITICAL        COORDINATION (dig once together)
 *   proximity         WARNING         INFO
 */
export function severityFor(
  spatial: SpatialRelation,
  temporal: TemporalRelation,
): ConflictSeverity {
  if (temporal === TemporalRelation.OVERLAP) {
    return spatial === SpatialRelation.OVERLAP
      ? ConflictSeverity.CRITICAL
      : ConflictSeverity.WARNING;
  }
  return spatial === SpatialRelation.OVERLAP
    ? ConflictSeverity.COORDINATION
    : ConflictSeverity.INFO;
}

/**
 * Kind of overlap from the topological dimension of the intersection
 * (PostGIS ST_Dimension): 0 = point (e.g. trenches crossing), 1 = line
 * (shared alignment), 2 = area (overlapping excavations).
 */
export function intersectionKindFor(dimension: number): IntersectionKind {
  if (dimension >= 2) return IntersectionKind.AREAL;
  if (dimension === 1) return IntersectionKind.LINEAR;
  return IntersectionKind.POINT;
}

/** Statuses a reviewer may set, and whether a note is mandatory. */
export const NOTE_REQUIRED_STATUSES: readonly ConflictStatus[] = [
  ConflictStatus.RESOLVED,
  ConflictStatus.DISMISSED,
];

/** Lower = more urgent. Used for sorting and reopening decisions. */
export const SEVERITY_RANK: Readonly<Record<ConflictSeverity, number>> = {
  [ConflictSeverity.CRITICAL]: 0,
  [ConflictSeverity.WARNING]: 1,
  [ConflictSeverity.COORDINATION]: 2,
  [ConflictSeverity.INFO]: 3,
};

/**
 * When re-detection finds an already-reviewed conflict, reopen it only if it
 * got more severe: the reviewer's earlier decision did not cover that.
 */
export function shouldReopen(
  status: ConflictStatus,
  previous: ConflictSeverity,
  current: ConflictSeverity,
): boolean {
  return (
    status !== ConflictStatus.OPEN &&
    SEVERITY_RANK[current] < SEVERITY_RANK[previous]
  );
}
