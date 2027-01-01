/**
 * Temporal conflict logic for work periods. Periods are inclusive calendar
 * date ranges ("YYYY-MM-DD"): a permit from 2027-01-05 to 2027-01-15 occupies
 * the road on both of those days.
 */

export interface WorkPeriod {
  startDate: string;
  endDate: string;
}

export type TemporalFinding =
  | {
      relation: 'OVERLAP';
      overlapStartDate: string;
      overlapEndDate: string;
      /** Days both permits occupy the road (inclusive, >= 1). */
      overlapDays: number;
    }
  | {
      relation: 'WITHIN_WINDOW';
      /**
       * Later start minus earlier end, in days (>= 1). Consecutive periods
       * (one ends on the 15th, the next starts on the 16th) have a gap of 1.
       */
      gapDays: number;
    };

const MS_PER_DAY = 86_400_000;

/** Whole days from a to b (b - a). Dates are parsed as UTC midnights. */
export function daysBetween(a: string, b: string): number {
  return Math.round(
    (Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / MS_PER_DAY,
  );
}

/** "YYYY-MM-DD" shifted by a number of days. */
export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * MS_PER_DAY)
    .toISOString()
    .slice(0, 10);
}

/**
 * How two work periods relate in time:
 *   - OVERLAP: they share at least one day;
 *   - WITHIN_WINDOW: they do not overlap, but the gap is at most
 *     `windowDays` (a chance to coordinate: dig once, restore once);
 *   - null: too far apart to matter.
 */
export function compareWorkPeriods(
  a: WorkPeriod,
  b: WorkPeriod,
  windowDays: number,
): TemporalFinding | null {
  // ISO dates compare correctly as strings.
  const overlapStartDate =
    a.startDate > b.startDate ? a.startDate : b.startDate;
  const overlapEndDate = a.endDate < b.endDate ? a.endDate : b.endDate;

  if (overlapStartDate <= overlapEndDate) {
    return {
      relation: 'OVERLAP',
      overlapStartDate,
      overlapEndDate,
      overlapDays: daysBetween(overlapStartDate, overlapEndDate) + 1,
    };
  }

  // Here overlapStartDate is the later start and overlapEndDate the earlier end.
  const gapDays = daysBetween(overlapEndDate, overlapStartDate);
  return gapDays <= windowDays ? { relation: 'WITHIN_WINDOW', gapDays } : null;
}

/** The date range in which a permit's work period could interact with others. */
export function searchWindow(
  period: WorkPeriod,
  windowDays: number,
): WorkPeriod {
  return {
    startDate: addDays(period.startDate, -windowDays),
    endDate: addDays(period.endDate, windowDays),
  };
}
