import {
  AuthorityResponsibility,
  MembershipRole,
  PermitStatus,
  Prisma,
} from '../generated/prisma/client';
import { AuthUser, isAdmin, isMemberOf } from '../auth/auth-user';
import type { WorkflowActor } from './permit-workflow';

/** The only states in which the applicant may change a permit. */
export const EDITABLE_PERMIT_STATUSES: readonly PermitStatus[] = [
  PermitStatus.DRAFT,
  PermitStatus.REQUESTED_MODIFICATION,
];

export interface PermitAccessInfo {
  status: PermitStatus;
  applicantOrganizationId: string;
  /** Contractor organizations assigned to the permit's project. */
  contractorOrganizationIds: readonly string[];
  /**
   * Public bodies the permit was routed to when submitted (by location):
   * APPROVAL = must approve (municipality, road agency); NOTIFICATION =
   * informed (ward).
   */
  authorities: readonly {
    organizationId: string;
    responsibility: AuthorityResponsibility;
  }[];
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

/** The user's authority organizations responsible for this permit (optionally only approvers). */
export function responsibleAuthorityIds(
  user: AuthUser,
  permit: Pick<PermitAccessInfo, 'authorities'>,
  responsibility?: AuthorityResponsibility,
): string[] {
  const mine = orgIdsWithRole(user, MembershipRole.AUTHORITY);
  return permit.authorities
    .filter(
      (a) =>
        mine.includes(a.organizationId) &&
        (!responsibility || a.responsibility === responsibility),
    )
    .map((a) => a.organizationId);
}

/**
 * Who can see a permit:
 *   - ADMIN: everything
 *   - the applicant organization: all of its permits, drafts included
 *   - AUTHORITY: submitted permits routed to their office (work inside their
 *     municipality / road network / ward); not other areas' permits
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
    responsibleAuthorityIds(user, permit).length > 0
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
  const authorityOrgs = orgIdsWithRole(user, MembershipRole.AUTHORITY);
  if (authorityOrgs.length > 0) {
    visible.push({
      status: { not: PermitStatus.DRAFT },
      authorities: { some: { organizationId: { in: authorityOrgs } } },
    });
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

/**
 * The capacities in which a user may act on a permit (for the workflow).
 * REVIEWER means: a member of an office that must approve this permit. A
 * ward, or an authority elsewhere, is not a reviewer of it.
 */
export function workflowActorsFor(
  user: AuthUser,
  permit: PermitAccessInfo,
): WorkflowActor[] {
  const actors: WorkflowActor[] = [];
  if (isApplicant(user, permit.applicantOrganizationId))
    actors.push('APPLICANT');
  if (
    responsibleAuthorityIds(user, permit, AuthorityResponsibility.APPROVAL)
      .length > 0
  ) {
    actors.push('REVIEWER');
  }
  if (isAdmin(user)) actors.push('ADMIN');
  const contractorOrgs = orgIdsWithRole(user, MembershipRole.CONTRACTOR);
  if (
    permit.contractorOrganizationIds.some((id) => contractorOrgs.includes(id))
  ) {
    actors.push('CONTRACTOR');
  }
  return actors;
}
