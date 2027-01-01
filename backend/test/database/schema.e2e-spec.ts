import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { PrismaClient } from '../../src/generated/prisma/client';
import {
  createTestPrisma,
  expectDbError,
  truncateAll,
} from '../setup/test-prisma';

/**
 * Verifies the database-level guarantees of the initial migration: the rules
 * that must hold even if application code has a bug.
 */
describe('Database schema (PostGIS)', () => {
  let prisma: PrismaClient;

  beforeAll(() => {
    prisma = createTestPrisma();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    await truncateAll(prisma);
  });

  // --- fixtures -------------------------------------------------------------

  async function createOrgAndUser() {
    const organization = await prisma.organization.create({
      data: {
        name: 'Kathmandu Water Utility',
        code: 'KWU',
        type: 'UTILITY_PROVIDER',
      },
    });
    const user = await prisma.user.create({
      data: {
        email: 'engineer@kwu.example',
        name: 'Engineer',
        passwordHash: 'x',
      },
    });
    return { organization, user };
  }

  async function createPermit(
    overrides: { startDate?: Date; endDate?: Date } = {},
  ) {
    const { organization, user } = await createOrgAndUser();
    return prisma.permit.create({
      data: {
        applicantOrganizationId: organization.id,
        createdById: user.id,
        projectName: 'Water main replacement',
        workType: 'WATER_SUPPLY',
        roadName: 'Ring Road',
        startDate: overrides.startDate ?? new Date('2027-02-01'),
        endDate: overrides.endDate ?? new Date('2027-02-15'),
      },
    });
  }

  function insertGeometry(
    permitId: string,
    wkt: string,
    srid = 4326,
    width?: number,
  ) {
    return prisma.$executeRaw`
      INSERT INTO permit_geometries (permit_id, position, geom, work_width_meters)
      VALUES (${permitId}::uuid, 0, ST_GeomFromText(${wkt}, ${srid}::int), ${width ?? null}::numeric)
    `;
  }

  // --- migration state ------------------------------------------------------

  it('applies cleanly with no drift from the Prisma schema', () => {
    const backendRoot = resolve(__dirname, '../..');
    // Exit code 2 (non-empty diff) makes execFileSync throw.
    const output = execFileSync(
      resolve(backendRoot, 'node_modules/.bin/prisma'),
      [
        'migrate',
        'diff',
        '--from-config-datasource',
        '--to-schema',
        'prisma/schema.prisma',
        '--script',
        '--exit-code',
      ],
      { cwd: backendRoot, env: process.env, stdio: 'pipe' },
    ).toString();

    expect(output).toContain('empty migration');
  });

  it('has the spatial indexes, including the geography expression index', async () => {
    const indexes = await prisma.$queryRaw<
      { indexname: string; indexdef: string }[]
    >`
      SELECT indexname, indexdef FROM pg_indexes
      WHERE schemaname = 'public' AND indexdef ILIKE '%USING gist%'
      ORDER BY indexname
    `;

    expect(indexes.map((i) => i.indexname)).toEqual([
      'conflicts_intersection_geom_gist',
      'organizations_jurisdiction_geom_gist',
      'permit_geometries_geog_gist',
      'permit_geometries_geom_gist',
    ]);
    expect(
      indexes.find((i) => i.indexname === 'permit_geometries_geog_gist')
        ?.indexdef,
    ).toMatch(/\(geom\)::geography/);
  });

  // --- permits --------------------------------------------------------------

  describe('permits', () => {
    it('generates sequential human-readable permit numbers', async () => {
      const first = await createPermit();
      const second = await prisma.permit.create({
        data: {
          applicantOrganizationId: first.applicantOrganizationId,
          createdById: first.createdById,
          projectName: 'Second',
          workType: 'TELECOM',
          roadName: 'Ring Road',
          startDate: new Date('2027-03-01'),
          endDate: new Date('2027-03-02'),
        },
      });

      expect(first.permitNumber).toMatch(/^OP-\d{4}-\d{6}$/);
      expect(second.permitNumber).toMatch(/^OP-\d{4}-\d{6}$/);
      const seq = (n: string) => Number(n.split('-')[2]);
      expect(seq(second.permitNumber)).toBe(seq(first.permitNumber) + 1);
    });

    it('defaults to DRAFT, version 1', async () => {
      const permit = await createPermit();
      expect(permit.status).toBe('DRAFT');
      expect(permit.version).toBe(1);
    });

    it('allows a single-day permit (inclusive dates)', async () => {
      const day = new Date('2027-02-01');
      await expect(
        createPermit({ startDate: day, endDate: day }),
      ).resolves.toBeDefined();
    });

    it('rejects an end date before the start date', async () => {
      await expectDbError(
        createPermit({
          startDate: new Date('2027-02-10'),
          endDate: new Date('2027-02-09'),
        }),
        '23514',
        'permits_date_range_chk',
      );
    });
  });

  // --- permit geometries ----------------------------------------------------

  describe('permit_geometries', () => {
    let permitId: string;

    beforeEach(async () => {
      permitId = (await createPermit()).id;
    });

    it.each([
      ['LINESTRING', 'LINESTRING(85.3240 27.7172, 85.3250 27.7180)'],
      [
        'MULTILINESTRING',
        'MULTILINESTRING((85.32 27.71, 85.33 27.72), (85.34 27.71, 85.35 27.72))',
      ],
      [
        'POLYGON',
        'POLYGON((85.32 27.71, 85.33 27.71, 85.33 27.72, 85.32 27.71))',
      ],
    ])('accepts a valid %s', async (_type, wkt) => {
      await expect(insertGeometry(permitId, wkt)).resolves.toBe(1);
    });

    it('rejects points (work must be a line or an area)', async () => {
      await expectDbError(
        insertGeometry(permitId, 'POINT(85.324 27.717)'),
        '23514',
        'permit_geometries_type_chk',
      );
    });

    it('rejects self-intersecting polygons', async () => {
      const bowtie =
        'POLYGON((85.32 27.71, 85.33 27.72, 85.33 27.71, 85.32 27.72, 85.32 27.71))';
      await expectDbError(
        insertGeometry(permitId, bowtie),
        '23514',
        'permit_geometries_valid_chk',
      );
    });

    it('rejects empty geometries', async () => {
      await expectDbError(
        insertGeometry(permitId, 'LINESTRING EMPTY'),
        '23514',
        'permit_geometries_not_empty_chk',
      );
    });

    it('rejects geometries in another SRID', async () => {
      await expectDbError(
        insertGeometry(
          permitId,
          'LINESTRING(9498000 3212000, 9498100 3212100)',
          3857,
        ),
        '22023',
      );
    });

    it.each([0, 100.5])('rejects work width %d m', async (width) => {
      await expectDbError(
        insertGeometry(
          permitId,
          'LINESTRING(85.324 27.717, 85.325 27.718)',
          4326,
          width,
        ),
        '23514',
        'permit_geometries_work_width_chk',
      );
    });

    it('measures distances in metres through the geography cast', async () => {
      // Two parallel east-west lines ~4 m apart in Kathmandu (0.000036° latitude).
      const [row] = await prisma.$queryRaw<
        { distance: number; within5: boolean; within3: boolean }[]
      >`
        WITH a AS (SELECT ST_GeomFromText('LINESTRING(85.3240 27.717000, 85.3250 27.717000)', 4326) g),
             b AS (SELECT ST_GeomFromText('LINESTRING(85.3240 27.717036, 85.3250 27.717036)', 4326) g)
        SELECT ST_Distance(a.g::geography, b.g::geography) AS distance,
               ST_DWithin(a.g::geography, b.g::geography, 5) AS within5,
               ST_DWithin(a.g::geography, b.g::geography, 3) AS within3
        FROM a, b
      `;

      expect(row.distance).toBeGreaterThan(3.9);
      expect(row.distance).toBeLessThan(4.1);
      expect(row.within5).toBe(true);
      expect(row.within3).toBe(false);
    });
  });

  // --- users & memberships --------------------------------------------------

  describe('users and memberships', () => {
    it('rejects non-lowercase emails', async () => {
      await expectDbError(
        prisma.user.create({
          data: { email: 'Mixed@Case.example', name: 'x', passwordHash: 'x' },
        }),
        '23514',
        'users_email_lowercase_chk',
      );
    });

    it('allows many memberships but only one primary per user', async () => {
      const { organization, user } = await createOrgAndUser();
      const other = await prisma.organization.create({
        data: { name: 'Other', code: 'OTH', type: 'UTILITY_PROVIDER' },
      });
      const third = await prisma.organization.create({
        data: { name: 'Third', code: 'THD', type: 'UTILITY_PROVIDER' },
      });

      await prisma.organizationMembership.create({
        data: {
          userId: user.id,
          organizationId: organization.id,
          role: 'UTILITY_PROVIDER',
          isPrimary: true,
        },
      });
      await prisma.organizationMembership.create({
        data: {
          userId: user.id,
          organizationId: other.id,
          role: 'UTILITY_PROVIDER',
        },
      });

      await expectDbError(
        prisma.organizationMembership.create({
          data: {
            userId: user.id,
            organizationId: third.id,
            role: 'UTILITY_PROVIDER',
            isPrimary: true,
          },
        }),
        '23505',
        'organization_memberships_one_primary_per_user',
      );
    });
  });

  // --- conflicts ------------------------------------------------------------

  describe('conflicts', () => {
    let lowId: string;
    let highId: string;

    beforeEach(async () => {
      const a = await createPermit();
      const b = await prisma.permit.create({
        data: {
          applicantOrganizationId: a.applicantOrganizationId,
          createdById: a.createdById,
          projectName: 'Fibre duct',
          workType: 'TELECOM',
          roadName: 'Ring Road',
          startDate: new Date('2027-02-10'),
          endDate: new Date('2027-02-20'),
        },
      });
      [lowId, highId] = [a.id, b.id].sort();
    });

    const overlapConflict = (permitAId: string, permitBId: string) => ({
      permitAId,
      permitBId,
      spatialRelation: 'OVERLAP' as const,
      intersectionKind: 'LINEAR' as const,
      temporalRelation: 'OVERLAP' as const,
      overlapStartDate: new Date('2027-02-10'),
      overlapEndDate: new Date('2027-02-15'),
      overlapDays: 6,
      distanceMeters: 0,
      severity: 'CRITICAL' as const,
    });

    it('stores a canonical (a < b) pair', async () => {
      await expect(
        prisma.conflict.create({ data: overlapConflict(lowId, highId) }),
      ).resolves.toMatchObject({ status: 'OPEN' });
    });

    it('rejects reversed and self pairs', async () => {
      await expectDbError(
        prisma.conflict.create({ data: overlapConflict(highId, lowId) }),
        '23514',
        'conflicts_pair_order_chk',
      );
      await expectDbError(
        prisma.conflict.create({ data: overlapConflict(lowId, lowId) }),
        '23514',
        'conflicts_pair_order_chk',
      );
    });

    it('requires an intersection kind exactly for OVERLAP', async () => {
      await expectDbError(
        prisma.conflict.create({
          data: {
            ...overlapConflict(lowId, highId),
            spatialRelation: 'PROXIMITY',
            distanceMeters: 3.2,
          },
        }),
        '23514',
        'conflicts_intersection_kind_chk',
      );
    });

    it('requires overlap dates for temporal OVERLAP and a gap for WITHIN_WINDOW', async () => {
      await expectDbError(
        prisma.conflict.create({
          data: {
            ...overlapConflict(lowId, highId),
            overlapStartDate: null,
            overlapEndDate: null,
          },
        }),
        '23514',
        'conflicts_temporal_fields_chk',
      );
      await expectDbError(
        prisma.conflict.create({
          data: {
            ...overlapConflict(lowId, highId),
            temporalRelation: 'WITHIN_WINDOW',
            severity: 'COORDINATION',
          },
        }),
        '23514',
        'conflicts_temporal_fields_chk',
      );
    });
  });

  // --- audit logs -----------------------------------------------------------

  describe('audit_logs', () => {
    it('is append-only', async () => {
      const log = await prisma.auditLog.create({
        data: { action: 'permit.created', entityType: 'permit' },
      });

      await expectDbError(
        prisma.auditLog.update({
          where: { id: log.id },
          data: { action: 'tampered' },
        }),
        '42501',
      );
      await expectDbError(
        prisma.auditLog.delete({ where: { id: log.id } }),
        '42501',
      );

      await expect(prisma.auditLog.count()).resolves.toBe(1);
    });
  });
});
