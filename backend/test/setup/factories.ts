import {
  JurisdictionLevel,
  MembershipStatus,
  OrganizationType,
  PermitStatus,
  PrismaClient,
  UserStatus,
} from '../../src/generated/prisma/client';
import { roleForOrganizationType } from '../../src/memberships/membership-rules';

let counter = 0;
const next = () => ++counter;

/**
 * A box around the whole test area (Kathmandu Valley and beyond). Test
 * authorities cover it by default, so permits anywhere in the tests are
 * routed to them unless a test gives authorities specific boundaries.
 */
export const TEST_AREA_WKT =
  'POLYGON((84.0 26.5, 87.0 26.5, 87.0 28.5, 84.0 28.5, 84.0 26.5))';

export async function createOrganization(
  prisma: PrismaClient,
  type: OrganizationType,
  overrides: {
    name?: string;
    code?: string;
    isActive?: boolean;
    /** AUTHORITY only: defaults to a MUNICIPALITY covering TEST_AREA_WKT. */
    jurisdiction?: {
      level: JurisdictionLevel;
      areaWkt?: string;
      parentOrganizationId?: string;
    } | null;
  } = {},
) {
  const n = next();
  const jurisdiction =
    type === OrganizationType.AUTHORITY && overrides.jurisdiction !== null
      ? (overrides.jurisdiction ?? { level: JurisdictionLevel.MUNICIPALITY })
      : null;
  const organization = await prisma.organization.create({
    data: {
      name: overrides.name ?? `${type} Org ${n}`,
      code: overrides.code ?? `${type.slice(0, 4)}-${n}`,
      type,
      isActive: overrides.isActive ?? true,
      jurisdictionLevel: jurisdiction?.level,
      parentOrganizationId: jurisdiction?.parentOrganizationId,
    },
  });
  if (jurisdiction) {
    await prisma.$executeRaw`
      UPDATE organizations
      SET jurisdiction_geom = ST_Multi(ST_GeomFromText(${jurisdiction.areaWkt ?? TEST_AREA_WKT}, 4326))
      WHERE id = ${organization.id}::uuid
    `;
  }
  return organization;
}

/**
 * Routes a permit created directly in the database the way submission
 * would: every authority whose boundary covers its work is attached
 * (municipalities / road agencies must approve, wards are informed). For
 * permits already past review, the approvals are recorded as given.
 */
export async function routePermit(
  prisma: PrismaClient,
  permitId: string,
  status: PermitStatus,
) {
  const approved: PermitStatus[] = [
    PermitStatus.APPROVED,
    PermitStatus.IN_PROGRESS,
    PermitStatus.COMPLETED,
  ];
  const decided = approved.includes(status);
  await prisma.$executeRaw`
    INSERT INTO permit_authorities (permit_id, organization_id, responsibility, decision, decided_at, updated_at)
    SELECT ${permitId}::uuid,
           o.id,
           CASE WHEN o.jurisdiction_level = 'WARD' THEN 'NOTIFICATION' ELSE 'APPROVAL' END::authority_responsibility,
           CASE WHEN ${decided}::boolean AND o.jurisdiction_level <> 'WARD' THEN 'APPROVED' ELSE 'PENDING' END::authority_decision,
           CASE WHEN ${decided}::boolean AND o.jurisdiction_level <> 'WARD' THEN now() END,
           now()
    FROM organizations o
    WHERE o.type = 'AUTHORITY' AND o.is_active AND o.jurisdiction_geom IS NOT NULL
      AND ST_Intersects(o.jurisdiction_geom,
            (SELECT ST_Union(geom) FROM permit_geometries WHERE permit_id = ${permitId}::uuid))
  `;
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
  if (permit.status !== PermitStatus.DRAFT) {
    await routePermit(prisma, permit.id, permit.status);
  }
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
