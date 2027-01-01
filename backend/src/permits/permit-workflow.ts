import { PermitStatus } from '../generated/prisma/client';

/** The capacity in which a user acts on a particular permit. */
export type WorkflowActor =
  | 'APPLICANT' // UTILITY_PROVIDER member of the applicant organization
  | 'REVIEWER' // AUTHORITY
  | 'ADMIN'
  | 'CONTRACTOR'; // assigned to the permit's project

export const WORKFLOW_ACTIONS = [
  'submit',
  'startReview',
  'approve',
  'reject',
  'requestModification',
  'cancel',
  'startWork',
  'complete',
] as const;
export type WorkflowAction = (typeof WORKFLOW_ACTIONS)[number];

interface Transition {
  from: readonly PermitStatus[];
  to: PermitStatus;
  actors: readonly WorkflowActor[];
}

const {
  DRAFT,
  SUBMITTED,
  UNDER_REVIEW,
  REQUESTED_MODIFICATION,
  APPROVED,
  REJECTED,
  IN_PROGRESS,
  COMPLETED,
  CANCELLED,
} = PermitStatus;

/**
 * The permit lifecycle:
 *
 *   DRAFT -> SUBMITTED -> UNDER_REVIEW -> APPROVED -> IN_PROGRESS -> COMPLETED
 *                ^              |  \
 *                |              |   -> REJECTED
 *                +---- REQUESTED_MODIFICATION
 *
 *   ...and CANCELLED from any state before work starts.
 *
 * REJECTED, COMPLETED and CANCELLED are final.
 */
export const PERMIT_TRANSITIONS: Readonly<Record<WorkflowAction, Transition>> =
  {
    submit: {
      from: [DRAFT, REQUESTED_MODIFICATION],
      to: SUBMITTED,
      actors: ['APPLICANT'],
    },
    startReview: {
      from: [SUBMITTED],
      to: UNDER_REVIEW,
      actors: ['REVIEWER', 'ADMIN'],
    },
    approve: {
      from: [UNDER_REVIEW],
      to: APPROVED,
      actors: ['REVIEWER', 'ADMIN'],
    },
    reject: {
      from: [UNDER_REVIEW],
      to: REJECTED,
      actors: ['REVIEWER', 'ADMIN'],
    },
    requestModification: {
      from: [UNDER_REVIEW],
      to: REQUESTED_MODIFICATION,
      actors: ['REVIEWER', 'ADMIN'],
    },
    cancel: {
      from: [DRAFT, SUBMITTED, UNDER_REVIEW, REQUESTED_MODIFICATION, APPROVED],
      to: CANCELLED,
      actors: ['APPLICANT', 'ADMIN'],
    },
    // Execution (projects module).
    startWork: {
      from: [APPROVED],
      to: IN_PROGRESS,
      actors: ['APPLICANT', 'CONTRACTOR'],
    },
    complete: { from: [IN_PROGRESS], to: COMPLETED, actors: ['CONTRACTOR'] },
  };

export const FINAL_PERMIT_STATUSES: readonly PermitStatus[] = [
  REJECTED,
  COMPLETED,
  CANCELLED,
];

export type TransitionCheck =
  | { allowed: true; to: PermitStatus }
  | { allowed: false; reason: 'not_permitted' | 'invalid_status' };

/**
 * Whether someone acting in the given capacities may perform the action on
 * a permit in the given status. Role is checked before status, so a caller
 * who could never perform the action learns nothing about the state.
 */
export function checkTransition(
  action: WorkflowAction,
  status: PermitStatus,
  actors: readonly WorkflowActor[],
): TransitionCheck {
  const transition = PERMIT_TRANSITIONS[action];
  if (!transition.actors.some((actor) => actors.includes(actor))) {
    return { allowed: false, reason: 'not_permitted' };
  }
  if (!transition.from.includes(status)) {
    return { allowed: false, reason: 'invalid_status' };
  }
  return { allowed: true, to: transition.to };
}

/** The actions available now, e.g. to decide which buttons a client shows. */
export function availableActions(
  status: PermitStatus,
  actors: readonly WorkflowActor[],
): WorkflowAction[] {
  return WORKFLOW_ACTIONS.filter(
    (action) => checkTransition(action, status, actors).allowed,
  );
}
