import { describe, expect, it } from 'vitest';
import { trackerFor } from './tracker';

describe('trackerFor', () => {
  it('a draft is at the first step', () => {
    expect(trackerFor('DRAFT')).toEqual({ states: ['current', 'todo', 'todo', 'todo', 'todo'], note: 'Not sent yet' });
  });

  it('both waiting statuses sit at "Municipality decides"', () => {
    expect(trackerFor('SUBMITTED').states).toEqual(['done', 'current', 'todo', 'todo', 'todo']);
    expect(trackerFor('UNDER_REVIEW').states).toEqual(trackerFor('SUBMITTED').states);
  });

  it('asked-for changes need attention at the decision step', () => {
    expect(trackerFor('REQUESTED_MODIFICATION')).toEqual({
      states: ['done', 'attention', 'todo', 'todo', 'todo'],
      note: 'Changes asked for',
    });
  });

  it('approved, in progress and finished fill the track in order', () => {
    expect(trackerFor('APPROVED').states).toEqual(['done', 'done', 'done', 'todo', 'todo']);
    expect(trackerFor('IN_PROGRESS').states).toEqual(['done', 'done', 'done', 'current', 'todo']);
    expect(trackerFor('COMPLETED').states).toEqual(['done', 'done', 'done', 'done', 'done']);
  });

  it('rejected and withdrawn stop the track', () => {
    expect(trackerFor('REJECTED')).toEqual({ states: ['done', 'stopped', 'todo', 'todo', 'todo'], note: 'Rejected' });
    expect(trackerFor('CANCELLED').note).toBe('Withdrawn');
  });
});
