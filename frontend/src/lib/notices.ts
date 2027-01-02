import type { AppNotification } from '../api/types';

/** Where a notification should take the user, from the ids it carries. */
export function linkFor(n: AppNotification): string | null {
  const p = n.payload ?? {};
  if (p.projectId) return `/projects/${p.projectId}`;
  if (p.permitId) return `/permits/${p.permitId}`;
  if (p.permitAId) return `/permits/${p.permitAId}`;
  if (n.type === 'MEMBERSHIP_REQUESTED') return '/admin';
  if (n.type === 'ORGANIZATION_REQUESTED') return '/admin#requests';
  return null;
}
