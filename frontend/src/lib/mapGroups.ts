import type { PermitStatus } from '../api/types';

/**
 * How road work is coloured on maps. One fixed colour per group (validated
 * for colour-blind separation); a legend and labels always accompany them.
 * Drafts, rejected and withdrawn applications are not shown.
 */
export const MAP_GROUPS = [
  { key: 'waiting', label: 'Waiting for approval', color: '#eb6834', statuses: ['SUBMITTED', 'UNDER_REVIEW', 'REQUESTED_MODIFICATION'] },
  { key: 'approved', label: 'Approved, not started', color: '#2a78d6', statuses: ['APPROVED'] },
  { key: 'progress', label: 'Work under way', color: '#eda100', statuses: ['IN_PROGRESS'] },
  { key: 'finished', label: 'Finished', color: '#1baf7a', statuses: ['COMPLETED'] },
] as const satisfies readonly { key: string; label: string; color: string; statuses: readonly PermitStatus[] }[];

export type MapGroupKey = (typeof MAP_GROUPS)[number]['key'];
export type MapGroup = (typeof MAP_GROUPS)[number];

export function mapGroupOf(status: PermitStatus): MapGroup | null {
  return MAP_GROUPS.find((g) => (g.statuses as readonly PermitStatus[]).includes(status)) ?? null;
}
