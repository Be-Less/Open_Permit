// Everyday wording for everything the API names in code. The UI never shows
// raw values like REQUESTED_MODIFICATION to people.

import type { IconName } from '../components/Icon';
import type {
  AuthorityDecision,
  ConflictFinding,
  JurisdictionLevel,
  ConflictStatus,
  PermitStatus,
  ProjectAction,
  Role,
  Severity,
  WorkflowAction,
  WorkType,
} from '../api/types';

export type Tone = 'grey' | 'blue' | 'amber' | 'green' | 'red';

export const STATUS: Record<PermitStatus, { label: string; tone: Tone; help: string }> = {
  DRAFT: {
    label: 'Not sent yet',
    tone: 'grey',
    help: 'Only your organization can see this. Send it for review when it is ready.',
  },
  SUBMITTED: {
    label: 'Waiting for approval',
    tone: 'blue',
    help: 'Waiting for the municipality to review it.',
  },
  UNDER_REVIEW: {
    label: 'Waiting for approval',
    tone: 'blue',
    help: 'The municipality is reviewing it.',
  },
  REQUESTED_MODIFICATION: {
    label: 'Changes requested',
    tone: 'amber',
    help: 'The reviewer asked for changes. Edit the application and send it again.',
  },
  APPROVED: {
    label: 'Approved',
    tone: 'green',
    help: 'Work may start once a contractor is assigned.',
  },
  REJECTED: { label: 'Rejected', tone: 'red', help: 'This application was turned down.' },
  IN_PROGRESS: { label: 'Work in progress', tone: 'amber', help: 'The road work is under way.' },
  COMPLETED: { label: 'Finished', tone: 'green', help: 'The work is done and the road restored.' },
  CANCELLED: { label: 'Cancelled', tone: 'grey', help: 'This permit was cancelled.' },
};

export const WORK_TYPE: Record<WorkType, string> = {
  WATER_SUPPLY: 'Water supply',
  SEWERAGE: 'Sewerage',
  DRAINAGE: 'Drainage',
  ELECTRICITY: 'Electricity',
  TELECOM: 'Telephone / internet',
  GAS: 'Gas',
  ROAD_WORKS: 'Road works',
  OTHER: 'Other',
};

export const ROLE: Record<Role, string> = {
  ADMIN: 'Administrator',
  UTILITY_PROVIDER: 'Utility company',
  AUTHORITY: 'Municipality / ward office',
  CONTRACTOR: 'Contractor',
};

export const ORG_TYPE: Record<string, string> = {
  PLATFORM: 'Platform',
  UTILITY_PROVIDER: 'Utility / service provider',
  AUTHORITY: 'Government office',
  CONTRACTOR: 'Contractor',
};

export const LEVEL: Record<JurisdictionLevel, string> = {
  MUNICIPALITY: 'Municipality',
  ROAD_AGENCY: 'Road authority',
  WARD: 'Ward office',
};

export const DECISION: Record<AuthorityDecision, { label: string; tone: Tone }> = {
  PENDING: { label: 'Waiting for decision', tone: 'amber' },
  APPROVED: { label: 'Approved', tone: 'green' },
  REJECTED: { label: 'Rejected', tone: 'red' },
  MODIFICATION_REQUESTED: { label: 'Asked for changes', tone: 'amber' },
};

export const SEVERITY: Record<Severity, { label: string; tone: Tone; icon: IconName }> = {
  CRITICAL: { label: 'Same place, same time', tone: 'red', icon: 'stop' },
  WARNING: { label: 'Very close, same time', tone: 'amber', icon: 'alert' },
  COORDINATION: { label: 'Same place, different time: a chance to dig once', tone: 'blue', icon: 'link' },
  INFO: { label: 'Nearby, different time', tone: 'grey', icon: 'info' },
};

/** How each step reads in a permit's history ("… by Hari Karki"). */
export const HISTORY_EVENT: Record<PermitStatus, string> = {
  DRAFT: 'Created',
  SUBMITTED: 'Sent to the municipality',
  UNDER_REVIEW: 'Opened by the municipality',
  REQUESTED_MODIFICATION: 'Changes asked for',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
  IN_PROGRESS: 'Work started',
  COMPLETED: 'Work finished',
  CANCELLED: 'Withdrawn',
};

export const CONFLICT_STATUS: Record<ConflictStatus, string> = {
  OPEN: 'Needs settling',
  ACKNOWLEDGED: 'Being settled',
  RESOLVED: 'Settled',
  DISMISSED: 'Not a problem',
};

export const ACTION: Record<WorkflowAction, string> = {
  submit: 'Send for review',
  startReview: 'Start reviewing',
  approve: 'Approve',
  reject: 'Reject',
  requestModification: 'Ask for changes',
  cancel: 'Withdraw application',
  startWork: 'Start work',
  complete: 'Mark as finished',
};

export const PROJECT_ACTION: Record<ProjectAction, string> = {
  assignContractor: 'Choose a contractor',
  removeContractor: 'Remove contractor',
  startWork: 'Start work',
  updateProgress: 'Report progress',
  complete: 'Mark work as finished',
  verifyRestoration: 'Confirm the road is restored',
};

export const RESTORATION: Record<string, string> = {
  NOT_STARTED: 'Not started',
  IN_PROGRESS: 'In progress',
  COMPLETED: 'Done (waiting for the city to check)',
  VERIFIED: 'Checked and approved by the city',
};

/** "12 Mar 2027" */
export function formatDate(value: string | null | undefined): string {
  if (!value) return '—';
  const date = new Date(value.length === 10 ? `${value}T00:00:00` : value);
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

export function formatDateTime(value: string): string {
  return new Date(value).toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatMeters(meters: number): string {
  return meters >= 1000 ? `${(meters / 1000).toFixed(1)} km` : `${Math.round(meters)} m`;
}

/** One sentence explaining a conflict in plain words. */
export function explainConflict(c: Pick<ConflictFinding, 'spatialRelation' | 'distanceMeters' | 'temporalRelation' | 'overlapStartDate' | 'overlapEndDate' | 'gapDays'>): string {
  const where =
    c.spatialRelation === 'OVERLAP'
      ? 'Both jobs dig in the same place'
      : `The two jobs are only ${c.distanceMeters.toFixed(1)} m apart`;
  const when =
    c.temporalRelation === 'OVERLAP'
      ? `at the same time (${formatDate(c.overlapStartDate)} – ${formatDate(c.overlapEndDate)})`
      : `${c.gapDays} day${c.gapDays === 1 ? '' : 's'} apart`;
  return `${where}, ${when}.`;
}
