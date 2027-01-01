import { MembershipRole, OrganizationType } from '../generated/prisma/client';
import { AuthUser, hasRole, isAdmin, isMemberOf } from './auth-user';

const ORG_A = '00000000-0000-4000-8000-00000000000a';
const ORG_B = '00000000-0000-4000-8000-00000000000b';

function user(...memberships: [string, MembershipRole][]): AuthUser {
  return {
    id: 'u1',
    email: 'u1@example.com',
    name: 'U1',
    memberships: memberships.map(([organizationId, role], i) => ({
      membershipId: `m${i}`,
      organizationId,
      organizationType: OrganizationType.UTILITY_PROVIDER,
      role,
      isPrimary: i === 0,
    })),
  };
}

describe('AuthUser helpers', () => {
  it('hasRole matches any of the given roles', () => {
    const u = user([ORG_A, MembershipRole.UTILITY_PROVIDER]);

    expect(hasRole(u, MembershipRole.UTILITY_PROVIDER)).toBe(true);
    expect(
      hasRole(u, MembershipRole.ADMIN, MembershipRole.UTILITY_PROVIDER),
    ).toBe(true);
    expect(hasRole(u, MembershipRole.AUTHORITY)).toBe(false);
  });

  it('a user without memberships has no roles', () => {
    expect(hasRole(user(), MembershipRole.CONTRACTOR)).toBe(false);
    expect(isAdmin(user())).toBe(false);
  });

  it('isAdmin requires an ADMIN membership', () => {
    expect(isAdmin(user([ORG_A, MembershipRole.ADMIN]))).toBe(true);
    expect(isAdmin(user([ORG_A, MembershipRole.AUTHORITY]))).toBe(false);
  });

  it('isMemberOf is scoped to the organization and optional roles', () => {
    const u = user([ORG_A, MembershipRole.UTILITY_PROVIDER]);

    expect(isMemberOf(u, ORG_A)).toBe(true);
    expect(isMemberOf(u, ORG_B)).toBe(false);
    expect(isMemberOf(u, ORG_A, MembershipRole.UTILITY_PROVIDER)).toBe(true);
    expect(isMemberOf(u, ORG_A, MembershipRole.AUTHORITY)).toBe(false);
  });
});
