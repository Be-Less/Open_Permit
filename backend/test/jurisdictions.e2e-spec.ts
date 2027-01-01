import {
  JurisdictionLevel,
  OrganizationType,
  PermitStatus,
} from '../src/generated/prisma/client';
import { NO_AUTHORITY_MESSAGE } from '../src/jurisdictions/jurisdictions.service';
import {
  addMembership,
  createAdmin,
  createOrganization,
  createPermitRecord,
  createUser,
} from './setup/factories';
import { createTestApp, TestApp } from './setup/test-app';
import { truncateAll } from './setup/test-prisma';

/*
 * The real-world question: Khanepani (the water utility) wants to lay a pipe
 * in Budhanilkantha. Who approves? The municipality whose roads they dig up;
 * the ward is told; a municipality elsewhere has no say; if the pipe crosses
 * into Tokha, both municipalities must approve.
 *
 * Boundaries are simple boxes (degrees): Tokha lies west of Budhanilkantha,
 * the two meeting at longitude 85.345.
 */
const box = (w: number, s: number, e: number, n: number) =>
  `POLYGON((${w} ${s}, ${e} ${s}, ${e} ${n}, ${w} ${n}, ${w} ${s}))`;
const BUDHANILKANTHA = box(85.345, 27.755, 85.395, 27.8);
const WARD_3 = box(85.355, 27.765, 85.375, 27.78);
const TOKHA = box(85.3, 27.755, 85.345, 27.8);
const LALITPUR = box(85.3, 27.64, 85.35, 27.68);

const line = (...points: [number, number][]) => ({
  type: 'LineString',
  coordinates: points,
});
const IN_WARD_3 = line([85.358, 27.77], [85.368, 27.77]);
const ACROSS_BOUNDARY = line([85.338, 27.785], [85.352, 27.785]); // Tokha -> Budhanilkantha
const NOWHERE = line([85.6, 27.9], [85.61, 27.9]); // no registered municipality

describe('Jurisdictions: who approves what (e2e)', () => {
  let t: TestApp;
  let adminId: string;
  let water: { userId: string; orgId: string };
  let telecom: { userId: string; orgId: string };
  let budhanilkantha: { userId: string; orgId: string };
  let ward3: { userId: string; orgId: string };
  let tokha: { userId: string; orgId: string };
  let lalitpur: { userId: string; orgId: string };

  async function member(
    type: OrganizationType,
    name: string,
    jurisdiction?: NonNullable<
      Parameters<typeof createOrganization>[2]
    >['jurisdiction'],
  ) {
    const org = await createOrganization(t.prisma, type, {
      name,
      jurisdiction,
    });
    const user = await createUser(t.prisma, { name: `${name} staff` });
    await addMembership(t.prisma, user.id, org.id, { isPrimary: true });
    return { userId: user.id, orgId: org.id };
  }

  beforeAll(async () => {
    t = await createTestApp({ today: '2027-02-15' });
  });

  afterAll(async () => {
    await t.app.close();
  });

  beforeEach(async () => {
    await truncateAll(t.prisma);
    adminId = (await createAdmin(t.prisma)).user.id;
    water = await member(OrganizationType.UTILITY_PROVIDER, 'Khanepani');
    telecom = await member(OrganizationType.UTILITY_PROVIDER, 'Nepal Telecom');
    budhanilkantha = await member(
      OrganizationType.AUTHORITY,
      'Budhanilkantha Municipality',
      {
        level: JurisdictionLevel.MUNICIPALITY,
        areaWkt: BUDHANILKANTHA,
      },
    );
    ward3 = await member(
      OrganizationType.AUTHORITY,
      'Budhanilkantha Ward No. 3',
      {
        level: JurisdictionLevel.WARD,
        areaWkt: WARD_3,
        parentOrganizationId: budhanilkantha.orgId,
      },
    );
    tokha = await member(OrganizationType.AUTHORITY, 'Tokha Municipality', {
      level: JurisdictionLevel.MUNICIPALITY,
      areaWkt: TOKHA,
    });
    lalitpur = await member(
      OrganizationType.AUTHORITY,
      'Lalitpur Metropolitan City',
      {
        level: JurisdictionLevel.MUNICIPALITY,
        areaWkt: LALITPUR,
      },
    );
  });

  async function draft(geometry: object, userId = water.userId) {
    const res = await t
      .as(userId)
      .post('/api/v1/permits')
      .send({
        projectName: 'Drinking water pipeline',
        workType: 'WATER_SUPPLY',
        roadName: 'Budhanilkantha Road',
        startDate: '2027-03-01',
        endDate: '2027-03-15',
        geometries: [{ geometry }],
      })
      .expect(201);
    return res.body as { id: string; permitNumber: string };
  }
  const act = (userId: string, id: string, action: string, body: object = {}) =>
    t.as(userId).post(`/api/v1/permits/${id}/${action}`).send(body);
  const decisions = async (id: string) =>
    (
      await t.as(adminId).get(`/api/v1/permits/${id}`).expect(200)
    ).body.authorities.map(
      (a: { name: string; responsibility: string; decision: string }) =>
        `${a.name}: ${a.responsibility} ${a.decision}`,
    );
  const inbox = async (userId: string) =>
    (await t.prisma.notification.findMany({ where: { userId } })).map(
      (n) => n.title,
    );

  describe('before applying: who would approve?', () => {
    const lookup = async (geometry: object) =>
      (
        await t
          .as(water.userId)
          .post('/api/v1/jurisdictions/lookup')
          .send({ geometries: [{ geometry }] })
          .expect(200)
      ).body;

    it('work in Budhanilkantha ward 3: the municipality approves, the ward is informed', async () => {
      const result = await lookup(IN_WARD_3);
      expect(result.approvers.map((a: { name: string }) => a.name)).toEqual([
        'Budhanilkantha Municipality',
      ]);
      expect(result.informed.map((a: { name: string }) => a.name)).toEqual([
        'Budhanilkantha Ward No. 3',
      ]);
    });

    it('work crossing into Tokha: both municipalities approve', async () => {
      const result = await lookup(ACROSS_BOUNDARY);
      expect(
        result.approvers.map((a: { name: string }) => a.name).sort(),
      ).toEqual(['Budhanilkantha Municipality', 'Tokha Municipality']);
    });

    it('work outside every registered municipality: nobody', async () => {
      expect(await lookup(NOWHERE)).toEqual({ approvers: [], informed: [] });
    });
  });

  describe('submitting routes the application by location', () => {
    it('refuses to submit work no municipality covers (the permit stays a draft)', async () => {
      const permit = await draft(NOWHERE);
      const res = await act(water.userId, permit.id, 'submit').expect(400);
      expect(res.body.message).toBe(NO_AUTHORITY_MESSAGE);
      expect(
        (await t.prisma.permit.findUniqueOrThrow({ where: { id: permit.id } }))
          .status,
      ).toBe('DRAFT');
    });

    it('goes to Budhanilkantha for approval and informs ward 3; no one else', async () => {
      const permit = await draft(IN_WARD_3);
      await act(water.userId, permit.id, 'submit').expect(200);

      expect(await decisions(permit.id)).toEqual([
        'Budhanilkantha Municipality: APPROVAL PENDING',
        'Budhanilkantha Ward No. 3: NOTIFICATION PENDING',
      ]);
      expect(await inbox(budhanilkantha.userId)).toEqual([
        `Permit ${permit.permitNumber} needs your approval`,
      ]);
      expect(await inbox(ward3.userId)).toEqual([
        `Road work planned in your area: permit ${permit.permitNumber}`,
      ]);
      expect(await inbox(tokha.userId)).toEqual([]);
      expect(await inbox(lalitpur.userId)).toEqual([]);
    });

    it('a municipality elsewhere cannot see or decide it; the ward can see but not decide', async () => {
      const permit = await draft(IN_WARD_3);
      await act(water.userId, permit.id, 'submit').expect(200);

      await t
        .as(lalitpur.userId)
        .get(`/api/v1/permits/${permit.id}`)
        .expect(404);
      await act(lalitpur.userId, permit.id, 'start-review').expect(404);
      const lalitpurList = await t
        .as(lalitpur.userId)
        .get('/api/v1/permits')
        .expect(200);
      expect(lalitpurList.body.meta.total).toBe(0);

      const wardView = await t
        .as(ward3.userId)
        .get(`/api/v1/permits/${permit.id}`)
        .expect(200);
      expect(wardView.body.availableActions).toEqual([]);
      await act(ward3.userId, permit.id, 'start-review').expect(403);

      const reviewer = await t
        .as(budhanilkantha.userId)
        .get(`/api/v1/permits/${permit.id}`)
        .expect(200);
      expect(reviewer.body.availableActions).toEqual(['startReview']);
    });
  });

  describe('joint approval across a boundary', () => {
    let permitId: string;

    beforeEach(async () => {
      permitId = (await draft(ACROSS_BOUNDARY)).id;
      await act(water.userId, permitId, 'submit').expect(200);
      await act(budhanilkantha.userId, permitId, 'start-review').expect(200);
    });

    it('approved only when both municipalities have approved', async () => {
      await act(budhanilkantha.userId, permitId, 'approve').expect(200);
      let permit = (await t.as(water.userId).get(`/api/v1/permits/${permitId}`))
        .body;
      expect(permit.status).toBe('UNDER_REVIEW');
      expect(await decisions(permitId)).toEqual(
        expect.arrayContaining([
          'Budhanilkantha Municipality: APPROVAL APPROVED',
          'Tokha Municipality: APPROVAL PENDING',
        ]),
      );
      expect((await inbox(water.userId)).at(-1)).toMatch(
        /approved by Budhanilkantha Municipality$/,
      );
      const [note] = await t.prisma.notification.findMany({
        where: {
          userId: water.userId,
          title: { contains: 'approved by Budhanilkantha' },
        },
      });
      expect(note.body).toContain('Still waiting for: Tokha Municipality');

      // Budhanilkantha cannot approve twice; Tokha completes the approval.
      await act(budhanilkantha.userId, permitId, 'approve').expect(409);
      await act(tokha.userId, permitId, 'approve').expect(200);
      permit = (await t.as(water.userId).get(`/api/v1/permits/${permitId}`))
        .body;
      expect(permit.status).toBe('APPROVED');
      await expect(
        t.prisma.project.count({ where: { permitId } }),
      ).resolves.toBe(1);
    });

    it('one municipality rejecting is enough', async () => {
      await act(budhanilkantha.userId, permitId, 'approve').expect(200);
      await act(tokha.userId, permitId, 'reject', {
        comments: 'Road under reconstruction until June.',
      }).expect(200);

      const permit = (
        await t.as(water.userId).get(`/api/v1/permits/${permitId}`)
      ).body;
      expect(permit.status).toBe('REJECTED');
      expect(await decisions(permitId)).toEqual(
        expect.arrayContaining(['Tokha Municipality: APPROVAL REJECTED']),
      );
    });

    it('resubmitting after changes re-routes and resets the decisions', async () => {
      await act(budhanilkantha.userId, permitId, 'approve').expect(200);
      await act(tokha.userId, permitId, 'request-modification', {
        comments: 'Keep the trench out of Tokha.',
      }).expect(200);

      const current = (
        await t.as(water.userId).get(`/api/v1/permits/${permitId}`)
      ).body;
      await t
        .as(water.userId)
        .patch(`/api/v1/permits/${permitId}`)
        .send({
          version: current.version,
          geometries: [{ geometry: IN_WARD_3 }],
        })
        .expect(200);
      await act(water.userId, permitId, 'submit').expect(200);

      expect(await decisions(permitId)).toEqual([
        'Budhanilkantha Municipality: APPROVAL PENDING',
        'Budhanilkantha Ward No. 3: NOTIFICATION PENDING',
      ]);
    });

    it('both offices approving at the same moment still approves exactly once', async () => {
      const results = await Promise.all([
        act(budhanilkantha.userId, permitId, 'approve'),
        act(tokha.userId, permitId, 'approve'),
      ]);
      expect(results.map((r) => r.status)).toEqual([200, 200]);
      expect(
        (await t.prisma.permit.findUniqueOrThrow({ where: { id: permitId } }))
          .status,
      ).toBe('APPROVED');
      await expect(
        t.prisma.project.count({ where: { permitId } }),
      ).resolves.toBe(1);
    });
  });

  describe('another department working at the same spot', () => {
    let waterPermit: { id: string; permitNumber: string };

    beforeEach(async () => {
      // Nepal Telecom already has fibre approved across the same road, same weeks.
      await createPermitRecord(t.prisma, {
        applicantOrganizationId: telecom.orgId,
        createdById: telecom.userId,
        status: PermitStatus.APPROVED,
        wkt: 'LINESTRING(85.363 27.768, 85.363 27.772)',
        startDate: '2027-03-05',
        endDate: '2027-03-20',
      });
      waterPermit = await draft(IN_WARD_3);
      await act(water.userId, waterPermit.id, 'submit').expect(200);
    });

    it('is told about the clash and can respond, without seeing the permit itself', async () => {
      expect(
        (await inbox(telecom.userId)).some((title) =>
          title.includes('CRITICAL conflict'),
        ),
      ).toBe(true);
      await t
        .as(telecom.userId)
        .get(`/api/v1/permits/${waterPermit.id}`)
        .expect(404);

      await t
        .as(telecom.userId)
        .post(`/api/v1/permits/${waterPermit.id}/comments`)
        .send({ body: 'We can lay our duct in your trench on 10-12 March.' })
        .expect(201);

      // The applicant, the municipality and the ward all see the note.
      for (const userId of [
        water.userId,
        budhanilkantha.userId,
        ward3.userId,
      ]) {
        const notes = await t
          .as(userId)
          .get(`/api/v1/permits/${waterPermit.id}/comments`)
          .expect(200);
        expect(notes.body).toEqual([
          expect.objectContaining({
            body: 'We can lay our duct in your trench on 10-12 March.',
            organization: { id: telecom.orgId, name: 'Nepal Telecom' },
          }),
        ]);
      }
      expect((await inbox(water.userId)).at(-1)).toBe(
        `New note on permit ${waterPermit.permitNumber} from Nepal Telecom`,
      );
    });

    it('the ward can respond too; unrelated organizations cannot', async () => {
      await t
        .as(ward3.userId)
        .post(`/api/v1/permits/${waterPermit.id}/comments`)
        .send({ body: 'Please keep the school entrance open in the mornings.' })
        .expect(201);

      const stranger = await member(
        OrganizationType.UTILITY_PROVIDER,
        'Gas Company',
      );
      await t
        .as(stranger.userId)
        .get(`/api/v1/permits/${waterPermit.id}/comments`)
        .expect(404);
      await t
        .as(lalitpur.userId)
        .post(`/api/v1/permits/${waterPermit.id}/comments`)
        .send({ body: 'Hello' })
        .expect(404);
    });

    it('only the approving municipality handles the clash; the ward may only look', async () => {
      const [conflict] = (
        await t
          .as(budhanilkantha.userId)
          .get(`/api/v1/permits/${waterPermit.id}/conflicts`)
          .expect(200)
      ).body;

      await t
        .as(ward3.userId)
        .get(`/api/v1/conflicts/${conflict.id}`)
        .expect(200);
      await t
        .as(ward3.userId)
        .patch(`/api/v1/conflicts/${conflict.id}`)
        .send({ status: 'ACKNOWLEDGED' })
        .expect(403);
      await t
        .as(lalitpur.userId)
        .patch(`/api/v1/conflicts/${conflict.id}`)
        .send({ status: 'ACKNOWLEDGED' })
        .expect(404);
      await t
        .as(budhanilkantha.userId)
        .patch(`/api/v1/conflicts/${conflict.id}`)
        .send({ status: 'ACKNOWLEDGED' })
        .expect(200);
    });
  });

  describe('administrators set boundaries (PUT /organizations/:id/jurisdiction)', () => {
    const area = {
      type: 'Polygon',
      coordinates: [
        [
          [85.4, 27.7],
          [85.45, 27.7],
          [85.45, 27.75],
          [85.4, 27.7],
        ],
      ],
    };
    const setJurisdiction = (userId: string, orgId: string, body: object) =>
      t
        .as(userId)
        .put(`/api/v1/organizations/${orgId}/jurisdiction`)
        .send(body);

    it('sets a municipality boundary, which then routes applications', async () => {
      const kageshwori = await member(
        OrganizationType.AUTHORITY,
        'Kageshwori Manohara Municipality',
        null,
      );
      const res = await setJurisdiction(adminId, kageshwori.orgId, {
        level: 'MUNICIPALITY',
        area,
      }).expect(200);
      expect(res.body).toMatchObject({
        level: 'MUNICIPALITY',
        area: { type: 'MultiPolygon' },
      });

      const listed = await t
        .as(water.userId)
        .get('/api/v1/jurisdictions')
        .expect(200);
      expect(listed.body.map((j: { name: string }) => j.name)).toContain(
        'Kageshwori Manohara Municipality',
      );
      const lookup = await t
        .as(water.userId)
        .post('/api/v1/jurisdictions/lookup')
        .send({
          geometries: [{ geometry: line([85.42, 27.71], [85.43, 27.71]) }],
        })
        .expect(200);
      expect(
        lookup.body.approvers.map((a: { name: string }) => a.name),
      ).toEqual(['Kageshwori Manohara Municipality']);
    });

    it('validates what is being set', async () => {
      await setJurisdiction(adminId, water.orgId, {
        level: 'MUNICIPALITY',
        area,
      }).expect(400); // not an authority
      await setJurisdiction(adminId, ward3.orgId, {
        level: 'WARD',
        area,
      }).expect(400); // ward needs its municipality
      await setJurisdiction(adminId, ward3.orgId, {
        level: 'WARD',
        area,
        parentOrganizationId: ward3.orgId,
      }).expect(400);
      await setJurisdiction(adminId, tokha.orgId, {
        level: 'MUNICIPALITY',
        area: line([85, 27], [86, 27]),
      }).expect(400);
      const bowtie = {
        type: 'Polygon',
        coordinates: [
          [
            [85.4, 27.7],
            [85.45, 27.75],
            [85.45, 27.7],
            [85.4, 27.75],
            [85.4, 27.7],
          ],
        ],
      };
      const res = await setJurisdiction(adminId, tokha.orgId, {
        level: 'MUNICIPALITY',
        area: bowtie,
      }).expect(400);
      expect(res.body.message.join()).toMatch(/Self-intersection/);
    });

    it('is admin-only', async () => {
      await setJurisdiction(budhanilkantha.userId, tokha.orgId, {
        level: 'MUNICIPALITY',
        area,
      }).expect(403);
    });
  });
});
