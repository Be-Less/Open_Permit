import {
  MembershipStatus,
  OrganizationType,
  PrismaClient,
  UserStatus,
} from '../../src/generated/prisma/client';
import { roleForOrganizationType } from '../../src/memberships/membership-rules';

let counter = 0;
const next = () => ++counter;

export function createOrganization(
  prisma: PrismaClient,
  type: OrganizationType,
  overrides: { name?: string; code?: string; isActive?: boolean } = {},
) {
  const n = next();
  return prisma.organization.create({
    data: {
      name: overrides.name ?? `${type} Org ${n}`,
      code: overrides.code ?? `${type.slice(0, 4)}-${n}`,
      type,
      isActive: overrides.isActive ?? true,
    },
  });
}

export function createUser(
  prisma: PrismaClient,
  overrides: { status?: UserStatus; name?: string; email?: string } = {},
) {
  const n = next();
  return prisma.user.create({
    data: {
      email: overrides.email ?? `user${n}@example.test`,
      name: overrides.name ?? `User ${n}`,
      passwordHash: 'not-a-real-hash',
      status: overrides.status ?? UserStatus.ACTIVE,
    },
  });
}

export async function addMembership(
  prisma: PrismaClient,
  userId: string,
  organizationId: string,
  overrides: { status?: MembershipStatus; isPrimary?: boolean } = {},
) {
  const organization = await prisma.organization.findUniqueOrThrow({
    where: { id: organizationId },
  });
  return prisma.organizationMembership.create({
    data: {
      userId,
      organizationId,
      role: roleForOrganizationType(organization.type),
      status: overrides.status ?? MembershipStatus.ACTIVE,
      isPrimary: overrides.isPrimary ?? false,
    },
  });
}

/** An active user with an active membership in a new organization of the given type. */
export async function createMember(
  prisma: PrismaClient,
  type: OrganizationType,
) {
  const organization = await createOrganization(prisma, type);
  const user = await createUser(prisma);
  const membership = await addMembership(prisma, user.id, organization.id, {
    isPrimary: true,
  });
  return { organization, user, membership };
}

export const createAdmin = (prisma: PrismaClient) =>
  createMember(prisma, OrganizationType.PLATFORM);
