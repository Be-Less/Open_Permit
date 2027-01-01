import { PermitStatus, RestorationStatus } from '../generated/prisma/client';
import { WorkflowActor } from '../permits/permit-workflow';
import {
  availableProjectActions,
  checkProjectAction,
  ProjectState,
} from './project-rules';

const state = (
  permitStatus: PermitStatus,
  contractorCount = 1,
  restorationStatus: RestorationStatus = RestorationStatus.NOT_STARTED,
): ProjectState => ({ permitStatus, contractorCount, restorationStatus });

const actions = (s: ProjectState, ...actors: WorkflowActor[]) =>
  availableProjectActions(s, actors);

describe('project rules', () => {
  describe('available actions through the project life', () => {
    it('approved, no contractor yet', () => {
      const s = state('APPROVED', 0);
      expect(actions(s, 'APPLICANT')).toEqual(['assignContractor']);
      expect(actions(s, 'REVIEWER')).toEqual([]);
    });

    it('approved, contractor assigned', () => {
      const s = state('APPROVED', 1);
      expect(actions(s, 'APPLICANT')).toEqual([
        'assignContractor',
        'removeContractor',
        'startWork',
      ]);
      expect(actions(s, 'CONTRACTOR')).toEqual(['startWork']);
    });

    it('in progress', () => {
      expect(actions(state('IN_PROGRESS', 1), 'CONTRACTOR')).toEqual([
        'updateProgress',
        'complete',
      ]);
      // The last contractor cannot be removed mid-work.
      expect(actions(state('IN_PROGRESS', 1), 'APPLICANT')).toEqual([
        'assignContractor',
      ]);
      expect(actions(state('IN_PROGRESS', 2), 'APPLICANT')).toEqual([
        'assignContractor',
        'removeContractor',
      ]);
    });

    it('completed', () => {
      const reported = state('COMPLETED', 1, RestorationStatus.COMPLETED);
      expect(actions(reported, 'REVIEWER')).toEqual(['verifyRestoration']);
      expect(actions(reported, 'CONTRACTOR')).toEqual([]);
      expect(actions(reported, 'APPLICANT')).toEqual([]);

      const verified = state('COMPLETED', 1, RestorationStatus.VERIFIED);
      expect(
        actions(verified, 'REVIEWER', 'ADMIN', 'APPLICANT', 'CONTRACTOR'),
      ).toEqual([]);
    });

    it('cancelled', () => {
      expect(
        actions(state('CANCELLED', 1), 'APPLICANT', 'ADMIN', 'CONTRACTOR'),
      ).toEqual([]);
    });
  });

  it('explains refusals (role before state)', () => {
    expect(
      checkProjectAction('updateProgress', state('APPROVED'), ['APPLICANT']),
    ).toMatchObject({
      allowed: false,
      reason: 'not_permitted',
    });
    expect(
      checkProjectAction('updateProgress', state('APPROVED'), ['CONTRACTOR']),
    ).toMatchObject({
      allowed: false,
      reason: 'invalid_state',
      message: expect.stringMatching(
        /only be reported while work is IN_PROGRESS/,
      ),
    });
    expect(
      checkProjectAction('startWork', state('APPROVED', 0), ['APPLICANT']),
    ).toMatchObject({
      allowed: false,
      message: 'Assign a contractor before starting work',
    });
    expect(
      checkProjectAction('complete', state('IN_PROGRESS'), ['APPLICANT']),
    ).toMatchObject({
      allowed: false,
      reason: 'not_permitted',
    });
  });
});
