import { MembershipRole, OrganizationType } from '../generated/prisma/client';

/** An ACTIVE membership in an active organization. */
export interface AuthMembership {
  membershipId: string;
  organizationId: string;
  organizationType: OrganizationType;
  role: MembershipRole;
  isPrimary: boolean;
}

/**
 * The authenticated caller, attached to the request by the authentication
 * guard. Memberships are loaded fresh on every request so that revoking a
 * membership or suspending a user takes effect immediately.
 */
export interface AuthUser {
  id: string;
  email: string;
  name: string;
  memberships: AuthMembership[];
}

export function hasRole(user: AuthUser, ...roles: MembershipRole[]): boolean {
  return user.memberships.some((m) => roles.includes(m.role));
}

export function isAdmin(user: AuthUser): boolean {
  return hasRole(user, MembershipRole.ADMIN);
}

/** Whether the user holds an active membership (optionally a given role) in the organization. */
export function isMemberOf(
  user: AuthUser,
  organizationId: string,
  ...roles: MembershipRole[]
): boolean {
  return user.memberships.some(
    (m) =>
      m.organizationId === organizationId &&
      (roles.length === 0 || roles.includes(m.role)),
  );
}
