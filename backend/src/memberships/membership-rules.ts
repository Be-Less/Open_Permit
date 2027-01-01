import {
  MembershipRole,
  MembershipStatus,
  OrganizationType,
} from '../generated/prisma/client';

/**
 * Each organization type grants exactly one role, so a membership's role is
 * derived from its organization rather than chosen (a utility provider can
 * never hold AUTHORITY rights). Organization types are immutable, so a
 * membership's role never changes either.
 */
export const ROLE_FOR_ORGANIZATION_TYPE: Readonly<
  Record<OrganizationType, MembershipRole>
> = {
  [OrganizationType.PLATFORM]: MembershipRole.ADMIN,
  [OrganizationType.UTILITY_PROVIDER]: MembershipRole.UTILITY_PROVIDER,
  [OrganizationType.AUTHORITY]: MembershipRole.AUTHORITY,
  [OrganizationType.CONTRACTOR]: MembershipRole.CONTRACTOR,
};

export function roleForOrganizationType(
  type: OrganizationType,
): MembershipRole {
  return ROLE_FOR_ORGANIZATION_TYPE[type];
}

/**
 * Allowed membership status changes:
 *   PENDING -> ACTIVE   (approve a join request)
 *   PENDING -> REVOKED  (reject a join request)
 *   ACTIVE  -> REVOKED  (remove a member)
 *   REVOKED -> ACTIVE   (reinstate a member)
 * Nothing returns to PENDING: that state only comes from registration.
 */
const MEMBERSHIP_TRANSITIONS: Readonly<
  Record<MembershipStatus, readonly MembershipStatus[]>
> = {
  [MembershipStatus.PENDING]: [
    MembershipStatus.ACTIVE,
    MembershipStatus.REVOKED,
  ],
  [MembershipStatus.ACTIVE]: [MembershipStatus.REVOKED],
  [MembershipStatus.REVOKED]: [MembershipStatus.ACTIVE],
};

export function canTransitionMembership(
  from: MembershipStatus,
  to: MembershipStatus,
): boolean {
  return MEMBERSHIP_TRANSITIONS[from].includes(to);
}
