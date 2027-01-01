import {
  MembershipRole,
  MembershipStatus,
  OrganizationType,
} from '../generated/prisma/client';
import {
  canTransitionMembership,
  roleForOrganizationType,
} from './membership-rules';

describe('membership rules', () => {
  it.each([
    [OrganizationType.PLATFORM, MembershipRole.ADMIN],
    [OrganizationType.UTILITY_PROVIDER, MembershipRole.UTILITY_PROVIDER],
    [OrganizationType.AUTHORITY, MembershipRole.AUTHORITY],
    [OrganizationType.CONTRACTOR, MembershipRole.CONTRACTOR],
  ])('a %s organization grants the %s role', (type, role) => {
    expect(roleForOrganizationType(type)).toBe(role);
  });

  it('maps every organization type to a distinct role', () => {
    const roles = Object.values(OrganizationType).map(roleForOrganizationType);
    expect(new Set(roles).size).toBe(roles.length);
  });

  const { PENDING, ACTIVE, REVOKED } = MembershipStatus;

  // Exhaustive: every (from, to) pair is listed exactly once.
  it.each([
    [PENDING, PENDING, false],
    [PENDING, ACTIVE, true],
    [PENDING, REVOKED, true],
    [ACTIVE, PENDING, false],
    [ACTIVE, ACTIVE, false],
    [ACTIVE, REVOKED, true],
    [REVOKED, PENDING, false],
    [REVOKED, ACTIVE, true],
    [REVOKED, REVOKED, false],
  ])('%s -> %s allowed: %s', (from, to, allowed) => {
    expect(canTransitionMembership(from, to)).toBe(allowed);
  });
});
