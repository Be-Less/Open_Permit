import { PermitStatus } from '../generated/prisma/client';
import { calendarDateIn } from '../common/clock/calendar-today';
import {
  availableActions,
  checkTransition,
  FINAL_PERMIT_STATUSES,
  PERMIT_TRANSITIONS,
  WORKFLOW_ACTIONS,
  WorkflowActor,
} from './permit-workflow';

const ALL_STATUSES = Object.values(PermitStatus);

describe('permit workflow', () => {
  // The complete rule table: every (action, status) pair not listed is invalid.
  const VALID: Record<string, PermitStatus[]> = {
    submit: ['DRAFT', 'REQUESTED_MODIFICATION'],
    startReview: ['SUBMITTED'],
    approve: ['UNDER_REVIEW'],
    reject: ['UNDER_REVIEW'],
    requestModification: ['UNDER_REVIEW'],
    cancel: [
      'DRAFT',
      'SUBMITTED',
      'UNDER_REVIEW',
      'REQUESTED_MODIFICATION',
      'APPROVED',
    ],
    startWork: ['APPROVED'],
    complete: ['IN_PROGRESS'],
  };

  for (const action of WORKFLOW_ACTIONS) {
    const actor = PERMIT_TRANSITIONS[action].actors[0];
    it.each(ALL_STATUSES)(`${action} from %s`, (status) => {
      const result = checkTransition(action, status, [actor]);
      expect(result.allowed).toBe(VALID[action].includes(status));
    });
  }

  it.each([
    ['submit', ['APPLICANT'], ['REVIEWER', 'ADMIN', 'CONTRACTOR']],
    ['startReview', ['REVIEWER', 'ADMIN'], ['APPLICANT', 'CONTRACTOR']],
    ['approve', ['REVIEWER', 'ADMIN'], ['APPLICANT', 'CONTRACTOR']],
    ['reject', ['REVIEWER', 'ADMIN'], ['APPLICANT', 'CONTRACTOR']],
    ['requestModification', ['REVIEWER', 'ADMIN'], ['APPLICANT', 'CONTRACTOR']],
    ['cancel', ['APPLICANT', 'ADMIN'], ['REVIEWER', 'CONTRACTOR']],
    ['startWork', ['APPLICANT', 'CONTRACTOR'], ['REVIEWER', 'ADMIN']],
    ['complete', ['CONTRACTOR'], ['APPLICANT', 'REVIEWER', 'ADMIN']],
  ] as const)('%s: allowed for %j, not for %j', (action, allowed, denied) => {
    const status = VALID[action][0];
    for (const actor of allowed) {
      expect(checkTransition(action, status, [actor]).allowed).toBe(true);
    }
    for (const actor of denied) {
      expect(checkTransition(action, status, [actor])).toEqual({
        allowed: false,
        reason: 'not_permitted',
      });
    }
  });

  it('checks the role before the status (no state leaked to the wrong role)', () => {
    expect(checkTransition('approve', 'DRAFT', ['APPLICANT'])).toEqual({
      allowed: false,
      reason: 'not_permitted',
    });
    expect(checkTransition('approve', 'DRAFT', ['REVIEWER'])).toEqual({
      allowed: false,
      reason: 'invalid_status',
    });
  });

  it('final states allow nothing', () => {
    const everyone: WorkflowActor[] = [
      'APPLICANT',
      'REVIEWER',
      'ADMIN',
      'CONTRACTOR',
    ];
    for (const status of FINAL_PERMIT_STATUSES) {
      expect(availableActions(status, everyone)).toEqual([]);
    }
  });

  it('lists available actions per actor', () => {
    expect(availableActions('DRAFT', ['APPLICANT'])).toEqual([
      'submit',
      'cancel',
    ]);
    expect(availableActions('SUBMITTED', ['REVIEWER'])).toEqual([
      'startReview',
    ]);
    expect(availableActions('UNDER_REVIEW', ['REVIEWER'])).toEqual([
      'approve',
      'reject',
      'requestModification',
    ]);
    expect(availableActions('UNDER_REVIEW', ['APPLICANT'])).toEqual(['cancel']);
    expect(availableActions('SUBMITTED', [])).toEqual([]);
  });
});

describe('calendarDateIn', () => {
  it('uses the configured time zone, not UTC', () => {
    const lateEveningUtc = new Date('2027-01-01T20:00:00Z');
    expect(calendarDateIn(lateEveningUtc, 'UTC')).toBe('2027-01-01');
    expect(calendarDateIn(lateEveningUtc, 'Asia/Kathmandu')).toBe('2027-01-02'); // UTC+5:45
    expect(calendarDateIn(lateEveningUtc, 'America/New_York')).toBe(
      '2027-01-01',
    );
  });
});
