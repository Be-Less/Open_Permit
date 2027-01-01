import { fromDbDate, isCalendarDate, toDbDate } from './calendar-date';

describe('calendar dates', () => {
  it.each(['2027-01-05', '2028-02-29', '2027-12-31'])('accepts %s', (value) => {
    expect(isCalendarDate(value)).toBe(true);
  });

  it.each([
    '2027-02-29', // not a leap year
    '2027-02-30',
    '2027-13-01',
    '2027-00-10',
    '2027-1-5',
    '2027-01-05T00:00:00Z', // a timestamp, not a date
    '05/01/2027',
    '',
    20270105,
    null,
  ])('rejects %p', (value) => {
    expect(isCalendarDate(value)).toBe(false);
  });

  it('round-trips through the database representation without shifting', () => {
    const stored = toDbDate('2027-01-05');
    expect(stored.toISOString()).toBe('2027-01-05T00:00:00.000Z');
    expect(fromDbDate(stored)).toBe('2027-01-05');
  });
});
