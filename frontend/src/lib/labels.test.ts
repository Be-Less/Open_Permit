import { describe, expect, it } from 'vitest';
import type { PermitStatus } from '../api/types';
import { explainConflict, formatMeters, STATUS } from './labels';

describe('plain-language labels', () => {
  it('has everyday wording and help for every permit status', () => {
    const statuses: PermitStatus[] = [
      'DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'REQUESTED_MODIFICATION', 'APPROVED',
      'REJECTED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED',
    ];
    for (const status of statuses) {
      expect(STATUS[status].label).not.toMatch(/_/);
      expect(STATUS[status].help.length).toBeGreaterThan(10);
    }
  });

  it('explains conflicts in one sentence', () => {
    expect(
      explainConflict({
        spatialRelation: 'OVERLAP',
        distanceMeters: 0,
        temporalRelation: 'OVERLAP',
        overlapStartDate: '2027-03-10',
        overlapEndDate: '2027-03-15',
        gapDays: null,
      }),
    ).toMatch(/^Both jobs dig in the same place, at the same time \(.+\)\.$/);
    expect(
      explainConflict({
        spatialRelation: 'PROXIMITY',
        distanceMeters: 3.04,
        temporalRelation: 'WITHIN_WINDOW',
        overlapStartDate: null,
        overlapEndDate: null,
        gapDays: 1,
      }),
    ).toBe('The two jobs are only 3.0 m apart, 1 day apart.');
  });

  it('formats distances', () => {
    expect(formatMeters(98.6)).toBe('99 m');
    expect(formatMeters(1530)).toBe('1.5 km');
  });
});
