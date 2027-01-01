import { OrganizationType, PermitStatus } from '../src/generated/prisma/client';
import {
  createAdmin,
  createMember,
  createPermitRecord,
} from './setup/factories';
import { createTestApp, TestApp } from './setup/test-app';
import { truncateAll } from './setup/test-prisma';
import { DETECTION_LOCK_KEY } from '../src/conflicts/conflicts.service';

/*
 * Scenario geometry: everything is placed relative to an origin on a street
 * in Kathmandu, with offsets in metres converted to degrees at that latitude
 * (1 m north = 1/110,815 degrees; 1 m east = 1/98,616 degrees). Tests then
 * assert on distances measured by PostGIS, so the conversion only has to be
 * close, not exact.
 */
const ORIGIN = { lon: 85.324, lat: 27.7172 };
const M_PER_DEG_LAT = 110_815;
const M_PER_DEG_LON = 98_616;

const at = (eastM: number, northM: number) =>
  `${(ORIGIN.lon + eastM / M_PER_DEG_LON).toFixed(9)} ${(ORIGIN.lat + northM / M_PER_DEG_LAT).toFixed(9)}`;
const lineWkt = (...points: [number, number][]) =>
  `LINESTRING(${points.map(([e, n]) => at(e, n)).join(', ')})`;
const boxWkt = (e1: number, n1: number, e2: number, n2: number) =>
  `POLYGON((${[
    [e1, n1],
    [e2, n1],
    [e2, n2],
    [e1, n2],
    [e1, n1],
  ]
    .map(([e, n]) => at(e, n))
    .join(', ')}))`;
const lineGeoJson = (...points: [number, number][]) => ({
  type: 'LineString',
  coordinates: points.map(([e, n]) => [
    Number((ORIGIN.lon + e / M_PER_DEG_LON).toFixed(9)),
    Number((ORIGIN.lat + n / M_PER_DEG_LAT).toFixed(9)),
  ]),
});

/** Permit A's trench: 100 m east-west. */
const TRENCH_A = lineWkt([0, 0], [100, 0]);

describe('Conflict detection (e2e, PostGIS)', () => {
  let t: TestApp;
  let utilityA: Awaited<ReturnType<typeof createMember>>;
  let utilityB: Awaited<ReturnType<typeof createMember>>;
  let outsider: Awaited<ReturnType<typeof createMember>>;
  let authority: Awaited<ReturnType<typeof createMember>>;
  let contractor: Awaited<ReturnType<typeof createMember>>;
  let adminId: string;

  beforeAll(async () => {
    t = await createTestApp();
  });

  afterAll(async () => {
    await t.app.close();
  });

  beforeEach(async () => {
    await truncateAll(t.prisma);
    adminId = (await createAdmin(t.prisma)).user.id;
    utilityA = await createMember(t.prisma, OrganizationType.UTILITY_PROVIDER);
    utilityB = await createMember(t.prisma, OrganizationType.UTILITY_PROVIDER);
    outsider = await createMember(t.prisma, OrganizationType.UTILITY_PROVIDER);
    authority = await createMember(t.prisma, OrganizationType.AUTHORITY);
    contractor = await createMember(t.prisma, OrganizationType.CONTRACTOR);
  });

  /** Permit A (utility A): the trench, 1-15 March, SUBMITTED. */
  const permitA = (
    options: { wkt?: string; startDate?: string; endDate?: string } = {},
  ) =>
    createPermitRecord(t.prisma, {
      applicantOrganizationId: utilityA.organization.id,
      createdById: utilityA.user.id,
      status: PermitStatus.SUBMITTED,
      projectName: 'Permit A (secret project name)',
      wkt: options.wkt ?? TRENCH_A,
      startDate: options.startDate ?? '2027-03-01',
      endDate: options.endDate ?? '2027-03-15',
    });

  /** Permit B (utility B), by default overlapping A's dates (10-20 March) and APPROVED. */
  const permitB = (
    wkt: string,
    options: {
      status?: PermitStatus;
      startDate?: string;
      endDate?: string;
    } = {},
  ) =>
    createPermitRecord(t.prisma, {
      applicantOrganizationId: utilityB.organization.id,
      createdById: utilityB.user.id,
      status: options.status ?? PermitStatus.APPROVED,
      projectName: 'Permit B (secret project name)',
      wkt,
      startDate: options.startDate ?? '2027-03-10',
      endDate: options.endDate ?? '2027-03-20',
    });

  const detect = (permitId: string, userId = authority.user.id) =>
    t.as(userId).post(`/api/v1/permits/${permitId}/conflicts/detect`);

  /** Detect for A and return its stored conflicts. */
  async function conflictsOfA(aId: string) {
    const res = await detect(aId).expect(200);
    return res.body.conflicts as Array<Record<string, any>>;
  }

  describe('spatial classification', () => {
    it('crossing trenches: OVERLAP at a POINT, CRITICAL, ~2x buffer of shared corridor', async () => {
      const a = await permitA();
      const b = await permitB(lineWkt([50, -20], [50, 20]));

      const [conflict] = await conflictsOfA(a.id);
      expect(conflict).toMatchObject({
        severity: 'CRITICAL',
        spatialRelation: 'OVERLAP',
        intersectionKind: 'POINT',
        temporalRelation: 'OVERLAP',
        overlapStartDate: '2027-03-10',
        overlapEndDate: '2027-03-15',
        overlapDays: 6,
        gapDays: null,
        distanceMeters: 0,
        otherPermit: { id: b.id },
        location: { type: 'Point' },
      });
      expect(conflict.sharedLengthMeters).toBeGreaterThan(9.5);
      expect(conflict.sharedLengthMeters).toBeLessThan(10.5);
    });

    it('shared alignment: OVERLAP along a LINE, with the shared length', async () => {
      const a = await permitA();
      // B runs along the same line from 60 m to 160 m: 40 m exactly shared.
      await permitB(lineWkt([60, 0], [160, 0]));

      const [conflict] = await conflictsOfA(a.id);
      expect(conflict).toMatchObject({
        severity: 'CRITICAL',
        spatialRelation: 'OVERLAP',
        intersectionKind: 'LINEAR',
        location: { type: 'LineString' },
      });
      // 40 m shared plus up to 5 m of approach within the buffer.
      expect(conflict.sharedLengthMeters).toBeGreaterThan(44);
      expect(conflict.sharedLengthMeters).toBeLessThan(46);
    });

    it('parallel 4 m away: PROXIMITY (not a confirmed overlap), WARNING', async () => {
      const a = await permitA();
      await permitB(lineWkt([0, 4], [100, 4]));

      const [conflict] = await conflictsOfA(a.id);
      expect(conflict).toMatchObject({
        severity: 'WARNING',
        spatialRelation: 'PROXIMITY',
        intersectionKind: null,
        location: { type: 'LineString' }, // shortest line between the trenches
      });
      expect(conflict.distanceMeters).toBeGreaterThan(3.9);
      expect(conflict.distanceMeters).toBeLessThan(4.1);
      // The whole 100 m runs within 5 m of the other trench.
      expect(conflict.sharedLengthMeters).toBeGreaterThan(99);
    });

    it('parallel 6 m away: no conflict', async () => {
      const a = await permitA();
      await permitB(lineWkt([0, 6], [100, 6]));

      expect(await conflictsOfA(a.id)).toEqual([]);
    });

    it('respects the 5 m buffer precisely (4.9 m yes, 5.1 m no)', async () => {
      const a = await permitA();
      const near = await permitB(lineWkt([0, 4.9], [100, 4.9]));
      await permitB(lineWkt([0, -5.1], [100, -5.1]));

      const conflicts = await conflictsOfA(a.id);
      expect(conflicts.map((c) => c.otherPermit.id)).toEqual([near.id]);
      expect(conflicts[0].distanceMeters).toBeCloseTo(4.9, 1);
    });

    it('overlapping excavation areas: AREAL with the shared area', async () => {
      const a = await permitA({ wkt: boxWkt(0, 0, 20, 20) });
      await permitB(boxWkt(10, 0, 30, 20)); // overlaps 10 m x 20 m

      const [conflict] = await conflictsOfA(a.id);
      expect(conflict).toMatchObject({
        severity: 'CRITICAL',
        spatialRelation: 'OVERLAP',
        intersectionKind: 'AREAL',
        location: { type: 'Polygon' },
      });
      expect(conflict.sharedAreaSqMeters).toBeGreaterThan(190);
      expect(conflict.sharedAreaSqMeters).toBeLessThan(210);
    });

    it('reports one conflict per pair of permits, even with several touching work sites', async () => {
      const a = await permitA();
      const b = await permitB(lineWkt([20, -10], [20, 10]));
      await t.prisma.$executeRaw`
        INSERT INTO permit_geometries (permit_id, position, geom)
        VALUES (${b.id}::uuid, 1, ST_GeomFromText(${lineWkt([80, -10], [80, 10])}, 4326))
      `;

      const conflicts = await conflictsOfA(a.id);
      expect(conflicts).toHaveLength(1);
      expect(conflicts[0].location.type).toBe('MultiPoint'); // both crossings
    });
  });

  describe('temporal classification', () => {
    const crossing = lineWkt([50, -20], [50, 20]);
    const parallel = lineWkt([0, 4], [100, 4]);

    it('same place, 30 days apart: COORDINATION (dig once), with the gap', async () => {
      const a = await permitA(); // ends 15 March
      await permitB(crossing, {
        startDate: '2027-04-14',
        endDate: '2027-04-30',
      });

      const [conflict] = await conflictsOfA(a.id);
      expect(conflict).toMatchObject({
        severity: 'COORDINATION',
        temporalRelation: 'WITHIN_WINDOW',
        gapDays: 30,
        overlapDays: null,
        overlapStartDate: null,
      });
    });

    it('nearby, 30 days apart: INFO', async () => {
      const a = await permitA();
      await permitB(parallel, {
        startDate: '2027-04-14',
        endDate: '2027-04-30',
      });

      const [conflict] = await conflictsOfA(a.id);
      expect(conflict).toMatchObject({
        severity: 'INFO',
        spatialRelation: 'PROXIMITY',
      });
    });

    it('same place, beyond the 90-day window: no conflict', async () => {
      const a = await permitA();
      await permitB(crossing, {
        startDate: '2027-06-14',
        endDate: '2027-06-30',
      }); // 91 days

      expect(await conflictsOfA(a.id)).toEqual([]);
    });
  });

  it('only active permits are counterparts', async () => {
    const a = await permitA();
    const crossing = lineWkt([50, -20], [50, 20]);
    const active = [
      PermitStatus.SUBMITTED,
      PermitStatus.UNDER_REVIEW,
      PermitStatus.REQUESTED_MODIFICATION,
      PermitStatus.APPROVED,
      PermitStatus.IN_PROGRESS,
    ];
    const inactive = [
      PermitStatus.DRAFT,
      PermitStatus.REJECTED,
      PermitStatus.CANCELLED,
      PermitStatus.COMPLETED,
    ];
    const activeIds: string[] = [];
    for (const status of active)
      activeIds.push((await permitB(crossing, { status })).id);
    for (const status of inactive) await permitB(crossing, { status });

    const byId = (x: string, y: string) => x.localeCompare(y);
    const found: string[] = (await conflictsOfA(a.id)).map(
      (c) => c.otherPermit.id as string,
    );
    expect(found.sort(byId)).toEqual(activeIds.sort(byId));
  });

  describe('storage and re-detection', () => {
    it('stores one canonical row per pair, whichever side runs detection', async () => {
      const a = await permitA();
      const b = await permitB(lineWkt([50, -20], [50, 20]));

      const first = await detect(a.id).expect(200);
      expect(first.body).toMatchObject({ created: 1, updated: 0, cleared: 0 });
      const again = await detect(a.id).expect(200);
      expect(again.body).toMatchObject({ created: 0, updated: 1 });
      await detect(b.id).expect(200);

      const rows = await t.prisma.conflict.findMany();
      expect(rows).toHaveLength(1);
      expect(rows[0].permitAId < rows[0].permitBId).toBe(true);
      expect([rows[0].permitAId, rows[0].permitBId].sort()).toEqual(
        [a.id, b.id].sort(),
      );
    });

    it('clears open conflicts that no longer apply, but keeps reviewed ones as history', async () => {
      const a = await permitA();
      const b = await permitB(lineWkt([50, -20], [50, 20]));
      const c = await permitB(lineWkt([20, -20], [20, 20]));
      await detect(a.id).expect(200);

      // A reviewer resolves the A-C conflict; then both B and C are cancelled.
      const conflictAC = await t.prisma.conflict.findFirstOrThrow({
        where: { OR: [{ permitAId: c.id }, { permitBId: c.id }] },
      });
      await t
        .as(authority.user.id)
        .patch(`/api/v1/conflicts/${conflictAC.id}`)
        .send({
          status: 'RESOLVED',
          resolutionNotes: 'Shared trench agreed on site.',
        })
        .expect(200);
      await t.prisma.permit.updateMany({
        where: { id: { in: [b.id, c.id] } },
        data: { status: PermitStatus.CANCELLED },
      });

      const res = await detect(a.id).expect(200);
      expect(res.body).toMatchObject({ created: 0, cleared: 1 });
      const remaining = await t.prisma.conflict.findMany();
      expect(remaining.map((r) => r.id)).toEqual([conflictAC.id]);
      expect(remaining[0].status).toBe('RESOLVED');
    });

    it('reopens a reviewed conflict that became more severe', async () => {
      const a = await permitA();
      const b = await permitB(lineWkt([0, 4], [100, 4])); // WARNING
      await detect(a.id).expect(200);
      const conflict = await t.prisma.conflict.findFirstOrThrow();
      await t
        .as(authority.user.id)
        .patch(`/api/v1/conflicts/${conflict.id}`)
        .send({
          status: 'DISMISSED',
          resolutionNotes: 'Opposite side of the road.',
        })
        .expect(200);

      // B's route is changed to cross A.
      await t.prisma.$executeRaw`
        UPDATE permit_geometries SET geom = ST_GeomFromText(${lineWkt([50, -20], [50, 20])}, 4326)
        WHERE permit_id = ${b.id}::uuid
      `;
      const res = await detect(a.id).expect(200);

      expect(res.body).toMatchObject({ reopened: 1 });
      expect(res.body.conflicts[0]).toMatchObject({
        severity: 'CRITICAL',
        status: 'OPEN',
        resolvedBy: null,
      });
      const actions = await t.prisma.auditLog.findMany({
        where: { entityId: conflict.id },
        orderBy: { id: 'asc' },
      });
      expect(actions.map((l) => l.action)).toEqual([
        'conflict.detected',
        'conflict.status_changed',
        'conflict.reopened',
      ]);
    });

    it('does not miss a conflict with a permit being submitted at the same moment', async () => {
      // Deterministic race: a transaction holds the detection lock while it
      // makes permit A active (as submitting A will, in phase 7) but has not
      // committed yet. Detection for B must wait for it and then see A.
      // Without the lock, B's detection would read the committed state, see
      // A as a DRAFT, and miss the conflict entirely.
      const a = await createPermitRecord(t.prisma, {
        applicantOrganizationId: utilityA.organization.id,
        createdById: utilityA.user.id,
        status: PermitStatus.DRAFT,
        wkt: TRENCH_A,
      });
      const b = await permitB(lineWkt([50, -20], [50, 20]));

      let markLocked!: () => void;
      let release!: () => void;
      const locked = new Promise<void>((resolve) => (markLocked = resolve));
      const released = new Promise<void>((resolve) => (release = resolve));
      const submitA = t.prisma.$transaction(
        async (tx) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${DETECTION_LOCK_KEY}))`;
          await tx.permit.update({
            where: { id: a.id },
            data: { status: PermitStatus.SUBMITTED },
          });
          markLocked();
          await released;
        },
        { timeout: 20_000 },
      );
      await locked;

      const detectB = detect(b.id).then((res) => res);
      await new Promise((resolve) => setTimeout(resolve, 500));
      release();
      await submitA;

      const res = await detectB;
      expect(res.status).toBe(200);
      expect(res.body.created).toBe(1);
      expect(res.body.conflicts[0].otherPermit.id).toBe(a.id);
    });

    it('only detects for active permits, and only for reviewers', async () => {
      const draft = await createPermitRecord(t.prisma, {
        applicantOrganizationId: utilityA.organization.id,
        createdById: utilityA.user.id,
        status: PermitStatus.DRAFT,
      });
      await detect(draft.id, adminId).expect(409);

      const a = await permitA();
      await detect(a.id, utilityA.user.id).expect(403);
    });
  });

  describe('POST /conflicts/check (preview)', () => {
    it('reports conflicts for a planned route without storing anything', async () => {
      const b = await permitB(lineWkt([50, -20], [50, 20]));

      const res = await t
        .as(utilityA.user.id)
        .post('/api/v1/conflicts/check')
        .send({
          startDate: '2027-03-01',
          endDate: '2027-03-15',
          geometries: [{ geometry: lineGeoJson([0, 0], [100, 0]) }],
        })
        .expect(200);

      expect(res.body.conflictCount).toBe(1);
      expect(res.body.conflicts[0]).toMatchObject({
        severity: 'CRITICAL',
        intersectionKind: 'POINT',
        otherPermit: {
          id: b.id,
          permitNumber: expect.stringMatching(/^OP-/),
          workType: 'WATER_SUPPLY',
          startDate: '2027-03-10',
          applicantOrganization: {
            id: utilityB.organization.id,
            name: expect.any(String),
          },
        },
      });
      // Another organization's project details are not disclosed.
      expect(JSON.stringify(res.body)).not.toMatch(/secret project name/);
      await expect(t.prisma.conflict.count()).resolves.toBe(0);
    });

    it('can exclude the permit being edited', async () => {
      const b = await permitB(lineWkt([50, -20], [50, 20]));
      const res = await t
        .as(utilityB.user.id)
        .post('/api/v1/conflicts/check')
        .send({
          startDate: '2027-03-10',
          endDate: '2027-03-20',
          geometries: [{ geometry: lineGeoJson([50, -20], [50, 20]) }],
          excludePermitId: b.id,
        })
        .expect(200);
      expect(res.body.conflictCount).toBe(0);
    });

    it('validates input and role', async () => {
      const body = {
        startDate: '2027-03-15',
        endDate: '2027-03-01',
        geometries: [{ geometry: lineGeoJson([0, 0], [100, 0]) }],
      };
      await t
        .as(utilityA.user.id)
        .post('/api/v1/conflicts/check')
        .send(body)
        .expect(400);
      await t
        .as(contractor.user.id)
        .post('/api/v1/conflicts/check')
        .send({ ...body, startDate: '2027-03-01', endDate: '2027-03-15' })
        .expect(403);
    });
  });

  describe('reading conflicts', () => {
    let a: { id: string };
    let b: { id: string };

    beforeEach(async () => {
      a = await permitA();
      b = await permitB(lineWkt([50, -20], [50, 20])); // CRITICAL with A
      await permitB(lineWkt([0, 4], [100, 4])); // WARNING with A
      await detect(a.id).expect(200);
    });

    it("GET /permits/:id/conflicts: from that permit's perspective, most severe first", async () => {
      const res = await t
        .as(utilityA.user.id)
        .get(`/api/v1/permits/${a.id}/conflicts`)
        .expect(200);

      expect(res.body.map((c: { severity: string }) => c.severity)).toEqual([
        'CRITICAL',
        'WARNING',
      ]);
      expect(res.body[0].otherPermit.id).toBe(b.id);
      expect(JSON.stringify(res.body)).not.toMatch(/secret project name/);
    });

    it('permit conflicts follow permit visibility', async () => {
      await t
        .as(utilityB.user.id)
        .get(`/api/v1/permits/${b.id}/conflicts`)
        .expect(200);
      await t
        .as(authority.user.id)
        .get(`/api/v1/permits/${a.id}/conflicts`)
        .expect(200);
      await t
        .as(outsider.user.id)
        .get(`/api/v1/permits/${a.id}/conflicts`)
        .expect(404);
    });

    it('GET /conflicts is scoped to what each caller may see', async () => {
      const count = async (userId: string) =>
        (await t.as(userId).get('/api/v1/conflicts').expect(200)).body.meta
          .total;

      expect(await count(authority.user.id)).toBe(2);
      expect(await count(adminId)).toBe(2);
      expect(await count(utilityA.user.id)).toBe(2); // both involve A
      expect(await count(utilityB.user.id)).toBe(2); // both involve B's organization
      expect(await count(outsider.user.id)).toBe(0);
      expect(await count(contractor.user.id)).toBe(0);
    });

    it('GET /conflicts sorts by severity and filters', async () => {
      const all = await t
        .as(authority.user.id)
        .get('/api/v1/conflicts')
        .expect(200);
      expect(
        all.body.data.map((c: { severity: string }) => c.severity),
      ).toEqual(['CRITICAL', 'WARNING']);

      const critical = await t
        .as(authority.user.id)
        .get('/api/v1/conflicts?severity=CRITICAL')
        .expect(200);
      expect(critical.body.meta.total).toBe(1);
      const proximity = await t
        .as(authority.user.id)
        .get('/api/v1/conflicts?spatialRelation=PROXIMITY')
        .expect(200);
      expect(proximity.body.data[0].severity).toBe('WARNING');
      const byPermit = await t
        .as(authority.user.id)
        .get(`/api/v1/conflicts?permitId=${b.id}`)
        .expect(200);
      expect(byPermit.body.meta.total).toBe(1);
    });
  });

  describe('PATCH /conflicts/:id', () => {
    let conflictId: string;

    beforeEach(async () => {
      const a = await permitA();
      await permitB(lineWkt([50, -20], [50, 20]));
      await detect(a.id).expect(200);
      conflictId = (await t.prisma.conflict.findFirstOrThrow()).id;
    });

    const patch = (userId: string, body: object) =>
      t.as(userId).patch(`/api/v1/conflicts/${conflictId}`).send(body);

    it('authorities acknowledge, then resolve with notes (audited)', async () => {
      await patch(authority.user.id, { status: 'ACKNOWLEDGED' }).expect(200);
      const res = await patch(authority.user.id, {
        status: 'RESOLVED',
        resolutionNotes: 'Telecom duct will share the water trench.',
      }).expect(200);

      expect(res.body).toMatchObject({
        status: 'RESOLVED',
        resolutionNotes: 'Telecom duct will share the water trench.',
        resolvedBy: { id: authority.user.id },
      });
      const log = await t.prisma.auditLog.findFirstOrThrow({
        where: {
          entityId: conflictId,
          action: 'conflict.status_changed',
          after: { path: ['status'], equals: 'RESOLVED' },
        },
      });
      expect(log.before).toMatchObject({ status: 'ACKNOWLEDGED' });
    });

    it('requires notes to resolve or dismiss, and a different status', async () => {
      await patch(authority.user.id, { status: 'RESOLVED' }).expect(400);
      await patch(authority.user.id, { status: 'DISMISSED' }).expect(400);
      await patch(authority.user.id, { status: 'OPEN' }).expect(400);
    });

    it('reopening clears the resolver', async () => {
      await patch(authority.user.id, {
        status: 'DISMISSED',
        resolutionNotes: 'Not a real clash.',
      }).expect(200);
      const res = await patch(adminId, { status: 'OPEN' }).expect(200);
      expect(res.body).toMatchObject({
        status: 'OPEN',
        resolvedBy: null,
        resolvedAt: null,
      });
    });

    it('applicants can view but not change conflict status', async () => {
      await t
        .as(utilityA.user.id)
        .get(`/api/v1/conflicts/${conflictId}`)
        .expect(200);
      await patch(utilityA.user.id, { status: 'ACKNOWLEDGED' }).expect(403);
    });
  });
});
