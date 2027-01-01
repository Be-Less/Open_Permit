import {
  MembershipRole,
  OrganizationType,
  PermitStatus,
} from '../generated/prisma/client';
import { AuthUser } from '../auth/auth-user';
import {
  canViewPermit,
  isApplicant,
  PermitAccessInfo,
  permitVisibilityWhere,
} from './permit-access';

const APPLICANT_ORG = 'org-applicant';
const OTHER_UTILITY_ORG = 'org-other-utility';
const CONTRACTOR_ORG = 'org-contractor';

const TYPE_FOR_ROLE: Record<MembershipRole, OrganizationType> = {
  ADMIN: OrganizationType.PLATFORM,
  UTILITY_PROVIDER: OrganizationType.UTILITY_PROVIDER,
  AUTHORITY: OrganizationType.AUTHORITY,
  CONTRACTOR: OrganizationType.CONTRACTOR,
};

function user(role?: MembershipRole, organizationId = 'org-x'): AuthUser {
  return {
    id: 'u',
    email: 'u@example.test',
    name: 'U',
    memberships: role
      ? [
          {
            membershipId: 'm',
            organizationId,
            organizationType: TYPE_FOR_ROLE[role],
            role,
            isPrimary: true,
          },
        ]
      : [],
  };
}

const permit = (
  status: PermitStatus,
  contractorOrganizationIds: string[] = [],
): PermitAccessInfo => ({
  status,
  applicantOrganizationId: APPLICANT_ORG,
  contractorOrganizationIds,
});

const users = {
  admin: user(MembershipRole.ADMIN),
  applicant: user(MembershipRole.UTILITY_PROVIDER, APPLICANT_ORG),
  otherUtility: user(MembershipRole.UTILITY_PROVIDER, OTHER_UTILITY_ORG),
  authority: user(MembershipRole.AUTHORITY),
  contractor: user(MembershipRole.CONTRACTOR, CONTRACTOR_ORG),
  noMemberships: user(),
};

describe('permit access', () => {
  // [viewer, DRAFT visible, SUBMITTED visible]
  it.each([
    ['admin', true, true],
    ['applicant', true, true],
    ['otherUtility', false, false],
    ['authority', false, true],
    ['contractor', false, false],
    ['noMemberships', false, false],
  ] as const)(
    '%s: sees DRAFT %s, sees SUBMITTED %s',
    (who, draft, submitted) => {
      expect(canViewPermit(users[who], permit(PermitStatus.DRAFT))).toBe(draft);
      expect(canViewPermit(users[who], permit(PermitStatus.SUBMITTED))).toBe(
        submitted,
      );
    },
  );

  it('contractors see permits whose project is assigned to their organization', () => {
    expect(
      canViewPermit(
        users.contractor,
        permit(PermitStatus.IN_PROGRESS, [CONTRACTOR_ORG]),
      ),
    ).toBe(true);
    expect(
      canViewPermit(
        users.contractor,
        permit(PermitStatus.IN_PROGRESS, ['someone-else']),
      ),
    ).toBe(false);
  });

  it('only UTILITY_PROVIDER members of the applicant organization are the applicant', () => {
    expect(isApplicant(users.applicant, APPLICANT_ORG)).toBe(true);
    expect(isApplicant(users.otherUtility, APPLICANT_ORG)).toBe(false);
    // An authority member of the same org id does not count as applicant.
    expect(
      isApplicant(user(MembershipRole.AUTHORITY, APPLICANT_ORG), APPLICANT_ORG),
    ).toBe(false);
  });

  describe('permitVisibilityWhere (list filter mirrors canViewPermit)', () => {
    it('admins are unrestricted', () => {
      expect(permitVisibilityWhere(users.admin)).toEqual({});
    });

    it('applicants see their organizations', () => {
      expect(permitVisibilityWhere(users.applicant)).toEqual({
        OR: [{ applicantOrganizationId: { in: [APPLICANT_ORG] } }],
      });
    });

    it('authorities see everything but drafts', () => {
      expect(permitVisibilityWhere(users.authority)).toEqual({
        OR: [{ status: { not: PermitStatus.DRAFT } }],
      });
    });

    it('users without a qualifying membership see nothing', () => {
      expect(permitVisibilityWhere(users.noMemberships)).toEqual({
        id: { in: [] },
      });
    });
  });
});
