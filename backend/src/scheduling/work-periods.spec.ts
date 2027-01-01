import {
  addDays,
  compareWorkPeriods,
  daysBetween,
  searchWindow,
} from './work-periods';

const period = (startDate: string, endDate: string) => ({ startDate, endDate });

describe('work periods', () => {
  it('the example from the specification: Jan 5-15 vs Jan 10-20 overlap on Jan 10-15', () => {
    expect(
      compareWorkPeriods(
        period('2027-01-05', '2027-01-15'),
        period('2027-01-10', '2027-01-20'),
        90,
      ),
    ).toEqual({
      relation: 'OVERLAP',
      overlapStartDate: '2027-01-10',
      overlapEndDate: '2027-01-15',
      overlapDays: 6,
    });
  });

  it('is symmetric', () => {
    const a = period('2027-01-05', '2027-01-15');
    const b = period('2027-01-10', '2027-01-20');
    expect(compareWorkPeriods(a, b, 90)).toEqual(compareWorkPeriods(b, a, 90));
  });

  it.each([
    [
      'sharing one day (inclusive end)',
      period('2027-01-01', '2027-01-10'),
      period('2027-01-10', '2027-01-20'),
      1,
    ],
    [
      'one inside the other',
      period('2027-01-01', '2027-01-31'),
      period('2027-01-10', '2027-01-12'),
      3,
    ],
    [
      'identical single days',
      period('2027-01-10', '2027-01-10'),
      period('2027-01-10', '2027-01-10'),
      1,
    ],
    [
      'across a leap day',
      period('2028-02-27', '2028-03-02'),
      period('2028-02-28', '2028-03-10'),
      4,
    ],
  ])('overlap: %s', (_name, a, b, days) => {
    expect(compareWorkPeriods(a, b, 0)).toMatchObject({
      relation: 'OVERLAP',
      overlapDays: days,
    });
  });

  it('consecutive periods do not overlap; their gap is 1 day', () => {
    expect(
      compareWorkPeriods(
        period('2027-01-01', '2027-01-15'),
        period('2027-01-16', '2027-01-20'),
        90,
      ),
    ).toEqual({ relation: 'WITHIN_WINDOW', gapDays: 1 });
  });

  it('applies the coordination window inclusively', () => {
    const first = period('2027-01-01', '2027-01-10');
    expect(
      compareWorkPeriods(first, period('2027-04-10', '2027-04-20'), 90),
    ).toEqual({
      relation: 'WITHIN_WINDOW',
      gapDays: 90,
    });
    expect(
      compareWorkPeriods(first, period('2027-04-11', '2027-04-20'), 90),
    ).toBeNull();
  });

  it('a window of 0 reports only overlaps', () => {
    expect(
      compareWorkPeriods(
        period('2027-01-01', '2027-01-15'),
        period('2027-01-16', '2027-01-20'),
        0,
      ),
    ).toBeNull();
  });

  it('date arithmetic', () => {
    expect(daysBetween('2027-01-01', '2027-03-01')).toBe(59);
    expect(daysBetween('2028-01-01', '2028-03-01')).toBe(60);
    expect(addDays('2027-12-30', 3)).toBe('2028-01-02');
    expect(addDays('2027-01-01', -1)).toBe('2026-12-31');
    expect(searchWindow(period('2027-03-01', '2027-03-15'), 90)).toEqual(
      period('2026-12-01', '2027-06-13'),
    );
  });
});
