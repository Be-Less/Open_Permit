import { OrganizationType, PermitStatus } from '../src/generated/prisma/client';
import {
  addMembership,
  createAdmin,
  createMember,
  createOrganization,
  createPermitRecord,
  routePermit,
} from './setup/factories';
import { createTestApp, TestApp } from './setup/test-app';
import { truncateAll } from './setup/test-prisma';

// ~98.6 m east-west line in Kathmandu (0.001 degrees of longitude at 27.72 N).
const LINE = {
  type: 'LineString',
  coordinates: [
    [85.324, 27.7172],
    [85.325, 27.7172],
  ],
};
// ~20 m x 20 m excavation area.
const AREA = {
  type: 'Polygon',
  coordinates: [
    [
      [85.33, 27.71],
      [85.3302, 27.71],
      [85.3302, 27.7102],
      [85.33, 27.7102],
      [85.33, 27.71],
    ],
  ],
};

describe('Permits (e2e)', () => {
  let t: TestApp;
  let applicant: Awaited<ReturnType<typeof createMember>>;
  let colleagueId: string;
  let otherUtility: Awaited<ReturnType<typeof createMember>>;
  let authority: Awaited<ReturnType<typeof createMember>>;
  let contractor: Awaited<ReturnType<typeof createMember>>;
  let adminId: string;

  const validPermit = () => ({
    projectName: 'Ring Road water main replacement',
    workType: 'WATER_SUPPLY',
    roadName: 'Ring Road',
    municipality: 'Kathmandu Metropolitan City',
    ward: '32',
    startDate: '2027-03-01',
    endDate: '2027-03-15',
    geometries: [
      { label: 'Trench', workWidthMeters: 1.5, geometry: LINE },
      { label: 'Valve pit', geometry: AREA },
    ],
  });

  beforeAll(async () => {
    t = await createTestApp();
  });

  afterAll(async () => {
    await t.app.close();
  });

  beforeEach(async () => {
    await truncateAll(t.prisma);
    adminId = (await createAdmin(t.prisma)).user.id;
    applicant = await createMember(t.prisma, OrganizationType.UTILITY_PROVIDER);
    const colleague = await createMember(
      t.prisma,
      OrganizationType.UTILITY_PROVIDER,
    );
    await addMembership(t.prisma, colleague.user.id, applicant.organization.id);
    colleagueId = colleague.user.id;
    otherUtility = await createMember(
      t.prisma,
      OrganizationType.UTILITY_PROVIDER,
    );
    authority = await createMember(t.prisma, OrganizationType.AUTHORITY);
    contractor = await createMember(t.prisma, OrganizationType.CONTRACTOR);
  });

  const create = (userId: string, body: object = validPermit()) =>
    t.as(userId).post('/api/v1/permits').send(body);

  describe('POST /permits', () => {
    it('creates a DRAFT with a permit number, geometries and geodesic measurements', async () => {
      const res = await create(applicant.user.id).expect(201);

      expect(res.body).toMatchObject({
        permitNumber: expect.stringMatching(/^OP-\d{4}-\d{6}$/),
        status: 'DRAFT',
        version: 1,
        projectName: 'Ring Road water main replacement',
        startDate: '2027-03-01',
        endDate: '2027-03-15',
        submittedAt: null,
        applicantOrganization: { id: applicant.organization.id },
        createdBy: { id: applicant.user.id },
      });
      expect(res.body.geometries).toHaveLength(2);
      const [trench, pit] = res.body.geometries;
      expect(trench).toMatchObject({
        label: 'Trench',
        workWidthMeters: 1.5,
        geometry: LINE,
      });
      // Metres, not degrees: 0.001 degrees of longitude at 27.72 N is ~98.6 m.
      expect(trench.lengthMeters).toBeGreaterThan(98);
      expect(trench.lengthMeters).toBeLessThan(99.2);
      // ~19.7 m x ~22.1 m
      expect(pit.areaSqMeters).toBeGreaterThan(400);
      expect(pit.areaSqMeters).toBeLessThan(470);
      expect(res.body.totalLengthMeters).toBeCloseTo(
        trench.lengthMeters + pit.lengthMeters,
        6,
      );
    });

    it('defaults the applicant organization; rejects organizations you do not belong to', async () => {
      await create(applicant.user.id).expect(201);
      await create(applicant.user.id, {
        ...validPermit(),
        applicantOrganizationId: otherUtility.organization.id,
      }).expect(403);
    });

    it('requires an explicit organization when it is ambiguous', async () => {
      // The colleague belongs to two utility organizations, primary is the first.
      await t.prisma.organizationMembership.updateMany({
        where: { userId: colleagueId },
        data: { isPrimary: false },
      });
      const res = await create(colleagueId).expect(400);
      expect(res.body.message).toMatch(/applicantOrganizationId is required/);

      await create(colleagueId, {
        ...validPermit(),
        applicantOrganizationId: applicant.organization.id,
      }).expect(201);
    });

    it('is only available to utility providers', async () => {
      await create(authority.user.id).expect(403);
      await create(contractor.user.id).expect(403);
      await create(adminId).expect(403);
    });

    it('accepts the largest allowed work site (5000 points, >100 KB of JSON)', async () => {
      // 7 decimal places, as GPS devices produce: ~110 KB of JSON.
      const coordinates = Array.from({ length: 5000 }, (_, i) => [
        Number((85.3000001 + i * 1.3e-7).toFixed(7)),
        Number((27.7172001 + i * 1.1e-7).toFixed(7)),
      ]);
      expect(JSON.stringify(coordinates).length).toBeGreaterThan(102_400);
      await create(applicant.user.id, {
        ...validPermit(),
        geometries: [{ geometry: { type: 'LineString', coordinates } }],
      }).expect(201);
    });

    it('answers 413 (not 500) when the request is larger than the limit', async () => {
      const res = await create(applicant.user.id, {
        ...validPermit(),
        description: 'x'.repeat(5 * 1024 * 1024),
      }).expect(413);
      expect(res.body).toMatchObject({
        statusCode: 413,
        error: 'Payload Too Large',
      });
    });

    it('explains geometries PostGIS considers invalid', async () => {
      const bowtie = {
        type: 'Polygon',
        coordinates: [
          [
            [85.32, 27.71],
            [85.33, 27.72],
            [85.33, 27.71],
            [85.32, 27.72],
            [85.32, 27.71],
          ],
        ],
      };
      const res = await create(applicant.user.id, {
        ...validPermit(),
        geometries: [{ geometry: LINE }, { geometry: bowtie }],
      }).expect(400);

      expect(res.body.message).toEqual([
        expect.stringMatching(/^geometries\[1\]\.geometry: Self-intersection/),
      ]);
    });

    it('rejects malformed GeoJSON before it reaches the database', async () => {
      const point = await create(applicant.user.id, {
        ...validPermit(),
        geometries: [
          { geometry: { type: 'Point', coordinates: [85.32, 27.71] } },
        ],
      }).expect(400);
      expect(point.body.message.join()).toMatch(/type must be one of/);

      await create(applicant.user.id, {
        ...validPermit(),
        geometries: [],
      }).expect(400);
      await create(applicant.user.id, {
        ...validPermit(),
        geometries: [
          {
            geometry: {
              type: 'LineString',
              coordinates: [
                [185, 27],
                [85, 27],
              ],
            },
          },
        ],
      }).expect(400);
    });

    it('validates dates', async () => {
      const reversed = await create(applicant.user.id, {
        ...validPermit(),
        startDate: '2027-03-15',
        endDate: '2027-03-01',
      }).expect(400);
      expect(reversed.body.message).toBe(
        'endDate must be on or after startDate',
      );

      await create(applicant.user.id, {
        ...validPermit(),
        endDate: '2027-02-30',
      }).expect(400);
      await create(applicant.user.id, {
        ...validPermit(),
        startDate: '2027-03-01T10:00:00Z',
      }).expect(400);
      // Single-day work is fine.
      await create(applicant.user.id, {
        ...validPermit(),
        endDate: '2027-03-01',
      }).expect(201);
    });

    it('rejects fields the applicant may not set', async () => {
      await create(applicant.user.id, {
        ...validPermit(),
        status: 'APPROVED',
      }).expect(400);
      await create(applicant.user.id, {
        ...validPermit(),
        permitNumber: 'OP-1',
      }).expect(400);
    });

    it('ignores non-geometry GeoJSON members such as a legacy "crs"', async () => {
      const res = await create(applicant.user.id, {
        ...validPermit(),
        geometries: [
          {
            geometry: {
              ...LINE,
              crs: { type: 'name', properties: { name: 'EPSG:3857' } },
            },
          },
        ],
      }).expect(201);
      expect(res.body.geometries[0].geometry).toEqual(LINE);
    });
  });

  describe('visibility', () => {
    let draftId: string;
    let submittedId: string;

    beforeEach(async () => {
      draftId = (await create(applicant.user.id).expect(201)).body.id;
      submittedId = (
        await createPermitRecord(t.prisma, {
          applicantOrganizationId: applicant.organization.id,
          createdById: applicant.user.id,
          status: PermitStatus.SUBMITTED,
        })
      ).id;
    });

    it.each([
      ['applicant', true, true],
      ['colleague', true, true],
      ['admin', true, true],
      ['authority', false, true],
      ['otherUtility', false, false],
      ['contractor', false, false],
    ])(
      '%s: draft visible %s, submitted visible %s',
      async (who, seesDraft, seesSubmitted) => {
        const userId = {
          applicant: applicant.user.id,
          colleague: colleagueId,
          admin: adminId,
          authority: authority.user.id,
          otherUtility: otherUtility.user.id,
          contractor: contractor.user.id,
        }[who]!;

        await t
          .as(userId)
          .get(`/api/v1/permits/${draftId}`)
          .expect(seesDraft ? 200 : 404);
        await t
          .as(userId)
          .get(`/api/v1/permits/${submittedId}`)
          .expect(seesSubmitted ? 200 : 404);

        const list = await t.as(userId).get('/api/v1/permits').expect(200);
        const ids = list.body.data.map((p: { id: string }) => p.id);
        expect(ids.includes(draftId)).toBe(seesDraft);
        expect(ids.includes(submittedId)).toBe(seesSubmitted);
      },
    );
  });

  describe('GET /permits filters', () => {
    beforeEach(async () => {
      const base = {
        applicantOrganizationId: applicant.organization.id,
        createdById: applicant.user.id,
      };
      await createPermitRecord(t.prisma, {
        ...base,
        projectName: 'March water',
        startDate: '2027-03-01',
        endDate: '2027-03-10',
      });
      await createPermitRecord(t.prisma, {
        ...base,
        projectName: 'April fibre',
        status: PermitStatus.SUBMITTED,
        startDate: '2027-04-01',
        endDate: '2027-04-20',
        wkt: 'LINESTRING(85.40 27.70, 85.41 27.70)', // ~8 km east of the others
      });
      await createPermitRecord(t.prisma, {
        ...base,
        projectName: 'Spanning',
        startDate: '2027-02-20',
        endDate: '2027-05-01',
      });
    });

    const names = async (query: string) => {
      const res = await t
        .as(applicant.user.id)
        .get(`/api/v1/permits?${query}`)
        .expect(200);
      return res.body.data
        .map((p: { projectName: string }) => p.projectName)
        .sort();
    };

    it('filters by status and search', async () => {
      expect(await names('status=SUBMITTED')).toEqual(['April fibre']);
      expect(await names('search=water')).toEqual(['March water']);
    });

    it('filters by overlapping work period (inclusive)', async () => {
      expect(await names('from=2027-03-10&to=2027-03-31')).toEqual([
        'March water',
        'Spanning',
      ]);
      expect(await names('from=2027-04-20')).toEqual([
        'April fibre',
        'Spanning',
      ]);
    });

    it('filters by map viewport and can include geometry', async () => {
      const res = await t
        .as(applicant.user.id)
        .get(
          '/api/v1/permits?bbox=85.395,27.69,85.42,27.71&includeGeometry=true',
        )
        .expect(200);

      expect(
        res.body.data.map((p: { projectName: string }) => p.projectName),
      ).toEqual(['April fibre']);
      expect(res.body.data[0].geometries[0].geometry.type).toBe('LineString');
      // Without includeGeometry the list stays light.
      const light = await t
        .as(applicant.user.id)
        .get('/api/v1/permits')
        .expect(200);
      expect(light.body.data[0]).not.toHaveProperty('geometries');
    });

    it('sorts and paginates', async () => {
      const res = await t
        .as(applicant.user.id)
        .get('/api/v1/permits?sortBy=startDate&sortOrder=asc&limit=2')
        .expect(200);
      expect(res.body.meta).toEqual({
        page: 1,
        limit: 2,
        total: 3,
        totalPages: 2,
      });
      expect(
        res.body.data.map((p: { projectName: string }) => p.projectName),
      ).toEqual(['Spanning', 'March water']);
    });

    it('validates filter values', async () => {
      await t
        .as(applicant.user.id)
        .get('/api/v1/permits?bbox=1,2,3')
        .expect(400);
      await t
        .as(applicant.user.id)
        .get('/api/v1/permits?from=March')
        .expect(400);
      await t
        .as(applicant.user.id)
        .get('/api/v1/permits?sortBy=description')
        .expect(400);
    });
  });

  describe('PATCH /permits/:id', () => {
    let permit: { id: string; version: number };

    beforeEach(async () => {
      permit = (await create(applicant.user.id).expect(201)).body;
    });

    const patch = (userId: string, body: object) =>
      t.as(userId).patch(`/api/v1/permits/${permit.id}`).send(body);

    it('updates fields, bumps the version, and replaces geometries when given', async () => {
      const res = await patch(colleagueId, {
        version: 1,
        projectName: 'Renamed project',
        endDate: '2027-03-20',
        geometries: [{ geometry: LINE }],
      }).expect(200);

      expect(res.body).toMatchObject({
        version: 2,
        projectName: 'Renamed project',
        endDate: '2027-03-20',
      });
      expect(res.body.geometries).toHaveLength(1);
    });

    it('rejects a stale version (someone else edited first)', async () => {
      await patch(applicant.user.id, {
        version: 1,
        projectName: 'First edit',
      }).expect(200);
      const res = await patch(colleagueId, {
        version: 1,
        projectName: 'Second edit',
      }).expect(409);

      expect(res.body.message).toMatch(/changed by someone else/);
      const current = await t
        .as(applicant.user.id)
        .get(`/api/v1/permits/${permit.id}`)
        .expect(200);
      expect(current.body.projectName).toBe('First edit');
    });

    it('lets exactly one of two simultaneous edits win', async () => {
      const results = await Promise.all([
        patch(applicant.user.id, { version: 1, projectName: 'Edit A' }),
        patch(colleagueId, { version: 1, projectName: 'Edit B' }),
      ]);
      expect(results.map((r) => r.status).sort((a, b) => a - b)).toEqual([
        200, 409,
      ]);
    });

    it('checks the merged date range', async () => {
      const res = await patch(applicant.user.id, {
        version: 1,
        endDate: '2027-02-01',
      }).expect(400);
      expect(res.body.message).toBe('endDate must be on or after startDate');
    });

    it('requires the version', async () => {
      await patch(applicant.user.id, { projectName: 'No version' }).expect(400);
    });

    it('only allows the applicant organization to edit', async () => {
      await patch(otherUtility.user.id, {
        version: 1,
        projectName: 'Hijacked name',
      }).expect(404);
      await patch(adminId, { version: 1, projectName: 'Hijacked name' }).expect(
        403,
      );
    });

    it('refuses edits outside DRAFT / REQUESTED_MODIFICATION', async () => {
      await t.prisma.permit.update({
        where: { id: permit.id },
        data: { status: PermitStatus.SUBMITTED },
      });
      // As submission would: route it to the authority covering the area.
      await routePermit(t.prisma, permit.id, PermitStatus.SUBMITTED);
      const res = await patch(applicant.user.id, {
        version: 1,
        projectName: 'Hijacked name',
      }).expect(409);
      expect(res.body.message).toMatch(/SUBMITTED permit cannot be edited/);
      // Visible to the authority now, but still not editable by them.
      await patch(authority.user.id, {
        version: 1,
        projectName: 'Hijacked name',
      }).expect(403);

      await t.prisma.permit.update({
        where: { id: permit.id },
        data: { status: PermitStatus.REQUESTED_MODIFICATION },
      });
      await patch(applicant.user.id, {
        version: 1,
        projectName: 'Revised',
      }).expect(200);
    });
  });

  describe('DELETE /permits/:id', () => {
    it('deletes drafts (and their geometries)', async () => {
      const { id } = (await create(applicant.user.id).expect(201)).body;

      await t.as(applicant.user.id).delete(`/api/v1/permits/${id}`).expect(200);

      await t.as(applicant.user.id).get(`/api/v1/permits/${id}`).expect(404);
      await expect(
        t.prisma.permitGeometry.count({ where: { permitId: id } }),
      ).resolves.toBe(0);
    });

    it("refuses to delete submitted permits or other organizations' permits", async () => {
      const { id } = (await create(applicant.user.id).expect(201)).body;
      await t
        .as(otherUtility.user.id)
        .delete(`/api/v1/permits/${id}`)
        .expect(404);

      await t.prisma.permit.update({
        where: { id },
        data: { status: PermitStatus.SUBMITTED },
      });
      const res = await t
        .as(applicant.user.id)
        .delete(`/api/v1/permits/${id}`)
        .expect(409);
      expect(res.body.message).toMatch(/must be cancelled instead/);
    });
  });

  it('audits create, update and delete', async () => {
    const { id } = (await create(applicant.user.id).expect(201)).body;
    await t
      .as(applicant.user.id)
      .patch(`/api/v1/permits/${id}`)
      .send({ version: 1, roadName: 'Arniko Highway' })
      .expect(200);
    await t.as(applicant.user.id).delete(`/api/v1/permits/${id}`).expect(200);

    const logs = await t.prisma.auditLog.findMany({
      where: { entityId: id },
      orderBy: { id: 'asc' },
    });
    expect(logs.map((l) => l.action)).toEqual([
      'permit.created',
      'permit.updated',
      'permit.deleted',
    ]);
    expect(logs[0]).toMatchObject({
      actorId: applicant.user.id,
      after: {
        projectName: 'Ring Road water main replacement',
        startDate: '2027-03-01',
        status: 'DRAFT',
      },
      metadata: { geometryCount: 2 },
    });
    expect(logs[1]).toMatchObject({
      before: { roadName: 'Ring Road' },
      after: { roadName: 'Arniko Highway' },
    });
  });

  it('organizations created by the admin can apply immediately', async () => {
    // Regression guard for the role-derivation rule: a membership added to a
    // new utility organization grants UTILITY_PROVIDER, which can create permits.
    const org = await createOrganization(
      t.prisma,
      OrganizationType.UTILITY_PROVIDER,
    );
    await addMembership(t.prisma, otherUtility.user.id, org.id);
    await create(otherUtility.user.id, {
      ...validPermit(),
      applicantOrganizationId: org.id,
    }).expect(201);
  });
});
