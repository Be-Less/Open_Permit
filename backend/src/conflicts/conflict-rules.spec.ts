import {
  ConflictSeverity,
  ConflictStatus,
  IntersectionKind,
  SpatialRelation,
  TemporalRelation,
} from '../generated/prisma/client';
import {
  intersectionKindFor,
  severityFor,
  shouldReopen,
} from './conflict-rules';

describe('conflict rules', () => {
  it.each([
    [
      SpatialRelation.OVERLAP,
      TemporalRelation.OVERLAP,
      ConflictSeverity.CRITICAL,
    ],
    [
      SpatialRelation.PROXIMITY,
      TemporalRelation.OVERLAP,
      ConflictSeverity.WARNING,
    ],
    [
      SpatialRelation.OVERLAP,
      TemporalRelation.WITHIN_WINDOW,
      ConflictSeverity.COORDINATION,
    ],
    [
      SpatialRelation.PROXIMITY,
      TemporalRelation.WITHIN_WINDOW,
      ConflictSeverity.INFO,
    ],
  ])('%s in space + %s in time = %s', (spatial, temporal, severity) => {
    expect(severityFor(spatial, temporal)).toBe(severity);
  });

  it.each([
    [0, IntersectionKind.POINT],
    [1, IntersectionKind.LINEAR],
    [2, IntersectionKind.AREAL],
  ])('dimension %i is %s', (dimension, kind) => {
    expect(intersectionKindFor(dimension)).toBe(kind);
  });

  describe('shouldReopen', () => {
    it('reopens a reviewed conflict that became more severe', () => {
      expect(
        shouldReopen(
          ConflictStatus.RESOLVED,
          ConflictSeverity.WARNING,
          ConflictSeverity.CRITICAL,
        ),
      ).toBe(true);
      expect(
        shouldReopen(
          ConflictStatus.DISMISSED,
          ConflictSeverity.INFO,
          ConflictSeverity.COORDINATION,
        ),
      ).toBe(true);
      expect(
        shouldReopen(
          ConflictStatus.ACKNOWLEDGED,
          ConflictSeverity.COORDINATION,
          ConflictSeverity.WARNING,
        ),
      ).toBe(true);
    });

    it('keeps the decision when severity is unchanged or lower', () => {
      expect(
        shouldReopen(
          ConflictStatus.RESOLVED,
          ConflictSeverity.CRITICAL,
          ConflictSeverity.CRITICAL,
        ),
      ).toBe(false);
      expect(
        shouldReopen(
          ConflictStatus.RESOLVED,
          ConflictSeverity.CRITICAL,
          ConflictSeverity.INFO,
        ),
      ).toBe(false);
    });

    it('never applies to conflicts that are already open', () => {
      expect(
        shouldReopen(
          ConflictStatus.OPEN,
          ConflictSeverity.INFO,
          ConflictSeverity.CRITICAL,
        ),
      ).toBe(false);
    });
  });
});
