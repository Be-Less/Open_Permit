import {
  MembershipRole,
  PermitStatus,
  Prisma,
} from '../generated/prisma/client';
import { AuthUser, hasRole, isAdmin, isMemberOf } from '../auth/auth-user';
import type { WorkflowActor } from './permit-workflow';

/** The only states in which the applicant may change a permit. */
export const EDITABLE_PERMIT_STATUSES: readonly PermitStatus[] = [
  PermitStatus.DRAFT,
  PermitStatus.REQUESTED_MODIFICATION,
];

export interface PermitAccessInfo {
  status: PermitStatus;
  applicantOrganizationId: string;
  /** Contractor organizations assigned to the permit's project (phase 8). */
  contractorOrganizationIds: readonly string[];
}

const orgIdsWithRole = (user: AuthUser, role: MembershipRole) =>
  user.memberships.filter((m) => m.role === role).map((m) => m.organizationId);

/** A UTILITY_PROVIDER member of the applicant organization. */
export function isApplicant(
  user: AuthUser,
  applicantOrganizationId: string,
): boolean {
  return isMemberOf(
    user,
    applicantOrganizationId,
    MembershipRole.UTILITY_PROVIDER,
  );
}

/**
 * Who can see a permit:
 *   - ADMIN: everything
 *   - the applicant organization's members: all of their permits, drafts included
 *   - AUTHORITY: everything except drafts (a draft has not been submitted)
 *   - CONTRACTOR: permits whose project is assigned to their organization
 */
export function canViewPermit(
  user: AuthUser,
  permit: PermitAccessInfo,
): boolean {
  if (isAdmin(user) || isApplicant(user, permit.applicantOrganizationId)) {
    return true;
  }
  if (
    permit.status !== PermitStatus.DRAFT &&
    user.memberships.some((m) => m.role === MembershipRole.AUTHORITY)
  ) {
    return true;
  }
  const contractorOrgs = orgIdsWithRole(user, MembershipRole.CONTRACTOR);
  return permit.contractorOrganizationIds.some((id) =>
    contractorOrgs.includes(id),
  );
}

/** The same rules as canViewPermit, as a Prisma filter for list queries. */
export function permitVisibilityWhere(user: AuthUser): Prisma.PermitWhereInput {
  if (isAdmin(user)) {
    return {};
  }

  const visible: Prisma.PermitWhereInput[] = [];
  const applicantOrgs = orgIdsWithRole(user, MembershipRole.UTILITY_PROVIDER);
  if (applicantOrgs.length > 0) {
    visible.push({ applicantOrganizationId: { in: applicantOrgs } });
  }
  if (orgIdsWithRole(user, MembershipRole.AUTHORITY).length > 0) {
    visible.push({ status: { not: PermitStatus.DRAFT } });
  }
  const contractorOrgs = orgIdsWithRole(user, MembershipRole.CONTRACTOR);
  if (contractorOrgs.length > 0) {
    visible.push({
      project: {
        assignments: {
          some: { contractorOrganizationId: { in: contractorOrgs } },
        },
      },
    });
  }

  // No qualifying membership: match nothing.
  return visible.length > 0 ? { OR: visible } : { id: { in: [] } };
}

/** The capacities in which a user may act on a permit (for the workflow). */
export function workflowActorsFor(
  user: AuthUser,
  permit: PermitAccessInfo,
): WorkflowActor[] {
  const actors: WorkflowActor[] = [];
  if (isApplicant(user, permit.applicantOrganizationId))
    actors.push('APPLICANT');
  if (hasRole(user, MembershipRole.AUTHORITY)) actors.push('REVIEWER');
  if (isAdmin(user)) actors.push('ADMIN');
  const contractorOrgs = orgIdsWithRole(user, MembershipRole.CONTRACTOR);
  if (
    permit.contractorOrganizationIds.some((id) => contractorOrgs.includes(id))
  ) {
    actors.push('CONTRACTOR');
  }
  return actors;
}
