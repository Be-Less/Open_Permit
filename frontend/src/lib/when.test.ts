import { describe, expect, it } from 'vitest';
import { scheduleNote } from './when';

describe('scheduleNote', () => {
  const start = '2027-01-10';
  const end = '2027-01-14';

  it('counts down to the start', () => {
    expect(scheduleNote(start, end, '2027-01-03')).toBe('Starts in 7 days');
    expect(scheduleNote(start, end, '2027-01-09')).toBe('Starts tomorrow');
    expect(scheduleNote(start, end, '2027-01-10')).toBe('Starts today');
  });

  it('counts the days left while under way', () => {
    expect(scheduleNote(start, end, '2027-01-11')).toBe('3 days left');
    expect(scheduleNote(start, end, '2027-01-13')).toBe('1 day left');
    expect(scheduleNote(start, end, '2027-01-14')).toBe('Ends today');
  });

  it('says how long ago it ended', () => {
    expect(scheduleNote(start, end, '2027-01-15')).toBe('Ended yesterday');
    expect(scheduleNote(start, end, '2027-01-20')).toBe('Ended 6 days ago');
  });

  it('crosses month and year ends correctly', () => {
    expect(scheduleNote('2027-01-02', '2027-01-05', '2026-12-31')).toBe('Starts in 2 days');
  });
});
