import { PermitStatus, RestorationStatus } from '../generated/prisma/client';
import { checkTransition, WorkflowActor } from '../permits/permit-workflow';
import { PROJECT_ACTIONS, ProjectAction } from './dto/project.dto';

export interface ProjectState {
  permitStatus: PermitStatus;
  restorationStatus: RestorationStatus;
  contractorCount: number;
}

export type ProjectActionCheck =
  | { allowed: true }
  | {
      allowed: false;
      reason: 'not_permitted' | 'invalid_state';
      message: string;
    };

const ok: ProjectActionCheck = { allowed: true };
const notPermitted = (message: string): ProjectActionCheck => ({
  allowed: false,
  reason: 'not_permitted',
  message,
});
const invalidState = (message: string): ProjectActionCheck => ({
  allowed: false,
  reason: 'invalid_state',
  message,
});

const can = (actors: readonly WorkflowActor[], ...allowed: WorkflowActor[]) =>
  actors.some((actor) => allowed.includes(actor));

/**
 * Rules for project (execution) actions. Starting and completing work are
 * permit transitions and defer to the permit workflow rule table; the rest
 * are project-specific. Role is checked before state.
 */
export function checkProjectAction(
  action: ProjectAction,
  state: ProjectState,
  actors: readonly WorkflowActor[],
): ProjectActionCheck {
  const { permitStatus, restorationStatus, contractorCount } = state;
  const executing =
    permitStatus === PermitStatus.APPROVED ||
    permitStatus === PermitStatus.IN_PROGRESS;

  switch (action) {
    case 'assignContractor':
    case 'removeContractor': {
      if (!can(actors, 'APPLICANT', 'ADMIN')) {
        return notPermitted(
          'Only the applicant organization or an administrator can manage contractors',
        );
      }
      if (!executing) {
        return invalidState(
          `Contractors cannot be changed on a ${permitStatus} permit`,
        );
      }
      if (
        action === 'removeContractor' &&
        permitStatus === PermitStatus.IN_PROGRESS &&
        contractorCount <= 1
      ) {
        return invalidState(
          'Work is in progress: assign another contractor before removing the last one',
        );
      }
      return ok;
    }

    case 'startWork':
    case 'complete': {
      const check = checkTransition(action, permitStatus, actors);
      if (!check.allowed) {
        return check.reason === 'not_permitted'
          ? notPermitted(
              action === 'startWork'
                ? 'Only the applicant or an assigned contractor can start work'
                : 'Only an assigned contractor can complete the work',
            )
          : invalidState(
              `Cannot ${action === 'startWork' ? 'start work on' : 'complete'} a ${permitStatus} permit`,
            );
      }
      if (action === 'startWork' && contractorCount === 0) {
        return invalidState('Assign a contractor before starting work');
      }
      return ok;
    }

    case 'updateProgress':
      if (!can(actors, 'CONTRACTOR')) {
        return notPermitted('Only an assigned contractor can report progress');
      }
      if (permitStatus !== PermitStatus.IN_PROGRESS) {
        return invalidState(
          `Progress can only be reported while work is IN_PROGRESS, not ${permitStatus}`,
        );
      }
      return ok;

    case 'verifyRestoration':
      if (!can(actors, 'REVIEWER', 'ADMIN')) {
        return notPermitted(
          'Only an authority or administrator can verify restoration',
        );
      }
      if (
        permitStatus !== PermitStatus.COMPLETED ||
        restorationStatus !== RestorationStatus.COMPLETED
      ) {
        return invalidState(
          'Restoration can be verified once the work is COMPLETED and restoration reported',
        );
      }
      return ok;
  }
}

export function availableProjectActions(
  state: ProjectState,
  actors: readonly WorkflowActor[],
): ProjectAction[] {
  return PROJECT_ACTIONS.filter((action) => {
    if (action === 'removeContractor' && state.contractorCount === 0)
      return false;
    return checkProjectAction(action, state, actors).allowed;
  });
}
