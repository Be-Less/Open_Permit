import type { PermitStatus } from '../api/types';

/** The stages every permit goes through, as shown on the progress tracker. */
export const TRACK_STEPS = ['Application', 'Municipality decides', 'Approved', 'Work under way', 'Finished'] as const;

export type StepState = 'done' | 'current' | 'todo' | 'attention' | 'stopped';

const stages = (done: number, at?: StepState): StepState[] =>
  TRACK_STEPS.map((_, i) => (i < done ? 'done' : i === done && at ? at : 'todo'));

/** Where a permit stands on the tracker, with a short note when it needs one. */
export function trackerFor(status: PermitStatus): { states: StepState[]; note?: string } {
  switch (status) {
    case 'DRAFT':
      return { states: stages(0, 'current'), note: 'Not sent yet' };
    case 'SUBMITTED':
    case 'UNDER_REVIEW':
      return { states: stages(1, 'current') };
    case 'REQUESTED_MODIFICATION':
      return { states: stages(1, 'attention'), note: 'Changes asked for' };
    case 'APPROVED':
      return { states: stages(3) };
    case 'IN_PROGRESS':
      return { states: stages(3, 'current') };
    case 'COMPLETED':
      return { states: stages(5) };
    case 'REJECTED':
      return { states: stages(1, 'stopped'), note: 'Rejected' };
    case 'CANCELLED':
      return { states: stages(1, 'stopped'), note: 'Withdrawn' };
  }
}
