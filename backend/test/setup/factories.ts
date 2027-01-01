import {
  MembershipStatus,
  OrganizationType,
  PermitStatus,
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

/**
 * A permit row in any status (the API only creates drafts), with one work
 * site given as WKT in WGS 84.
 */
export async function createPermitRecord(
  prisma: PrismaClient,
  options: {
    applicantOrganizationId: string;
    createdById: string;
    status?: PermitStatus;
    projectName?: string;
    startDate?: string;
    endDate?: string;
    wkt?: string;
  },
) {
  const permit = await prisma.permit.create({
    data: {
      applicantOrganizationId: options.applicantOrganizationId,
      createdById: options.createdById,
      status: options.status ?? PermitStatus.DRAFT,
      projectName: options.projectName ?? `Permit ${next()}`,
      workType: 'WATER_SUPPLY',
      roadName: 'Ring Road',
      startDate: new Date(`${options.startDate ?? '2027-03-01'}T00:00:00Z`),
      endDate: new Date(`${options.endDate ?? '2027-03-15'}T00:00:00Z`),
    },
  });
  await prisma.$executeRaw`
    INSERT INTO permit_geometries (permit_id, position, geom)
    VALUES (${permit.id}::uuid, 0, ST_GeomFromText(${options.wkt ?? 'LINESTRING(85.324 27.7172, 85.325 27.7172)'}, 4326))
  `;
  return permit;
}

/** An APPROVED permit with its project, as the approval workflow leaves it. */
export async function createApprovedProject(
  prisma: PrismaClient,
  options: {
    applicantOrganizationId: string;
    createdById: string;
    startDate?: string;
    endDate?: string;
    wkt?: string;
  },
) {
  const permit = await createPermitRecord(prisma, {
    ...options,
    status: PermitStatus.APPROVED,
  });
  const project = await prisma.project.create({
    data: { permitId: permit.id },
  });
  return { permit, project };
}
