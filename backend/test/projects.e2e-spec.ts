import { OrganizationType, PermitStatus } from '../src/generated/prisma/client';
import {
  addMembership,
  createAdmin,
  createApprovedProject,
  createMember,
  createOrganization,
  createPermitRecord,
} from './setup/factories';
import { lineWkt } from './setup/geometry';
import { createTestApp, TestApp } from './setup/test-app';
import { truncateAll } from './setup/test-prisma';

// Within the permitted period of the default permit (1-15 March).
const TODAY = '2027-03-05';

describe('Projects and contractors (e2e)', () => {
  let t: TestApp;
  let applicant: Awaited<ReturnType<typeof createMember>>;
  let otherUtility: Awaited<ReturnType<typeof createMember>>;
  let authority: Awaited<ReturnType<typeof createMember>>;
  let contractor: Awaited<ReturnType<typeof createMember>>;
  let otherContractor: Awaited<ReturnType<typeof createMember>>;
  let adminId: string;
  let projectId: string;
  let permitId: string;

  beforeAll(async () => {
    t = await createTestApp({ today: TODAY });
  });

  afterAll(async () => {
    await t.app.close();
  });

  beforeEach(async () => {
    await truncateAll(t.prisma);
    adminId = (await createAdmin(t.prisma)).user.id;
    applicant = await createMember(t.prisma, OrganizationType.UTILITY_PROVIDER);
    otherUtility = await createMember(
      t.prisma,
      OrganizationType.UTILITY_PROVIDER,
    );
    authority = await createMember(t.prisma, OrganizationType.AUTHORITY);
    contractor = await createMember(t.prisma, OrganizationType.CONTRACTOR);
    otherContractor = await createMember(t.prisma, OrganizationType.CONTRACTOR);

    const { permit, project } = await createApprovedProject(t.prisma, {
      applicantOrganizationId: applicant.organization.id,
      createdById: applicant.user.id,
      wkt: lineWkt([0, 0], [100, 0]),
    });
    permitId = permit.id;
    projectId = project.id;
  });

  const url = (suffix = '') => `/api/v1/projects/${projectId}${suffix}`;
  const assign = (userId: string, contractorOrganizationId: string) =>
    t.as(userId).post(url('/assignments')).send({ contractorOrganizationId });
  const start = (userId: string, body: object = {}) =>
    t.as(userId).post(url('/start')).send(body);
  const progress = (userId: string, body: object) =>
    t.as(userId).patch(url('/progress')).send(body);
  const complete = (userId: string, body: object) =>
    t.as(userId).post(url('/complete')).send(body);
  const restoration = {
    restorationCompletedAt: TODAY,
    restorationNotes:
      'Trench backfilled, compacted and asphalt relaid to full width.',
  };

  async function assignAndStart() {
    await assign(applicant.user.id, contractor.organization.id).expect(201);
    await start(contractor.user.id).expect(200);
  }

  describe('visibility', () => {
    it('applicant, authority and admin see the project; contractors only once assigned', async () => {
      for (const userId of [applicant.user.id, authority.user.id, adminId]) {
        await t.as(userId).get(url()).expect(200);
      }
      await t.as(otherUtility.user.id).get(url()).expect(404);
      await t.as(contractor.user.id).get(url()).expect(404);
      await t
        .as(contractor.user.id)
        .get(`/api/v1/permits/${permitId}`)
        .expect(404);

      await assign(applicant.user.id, contractor.organization.id).expect(201);

      // Assignment makes both the project and its permit visible to the contractor.
      await t.as(contractor.user.id).get(url()).expect(200);
      await t
        .as(contractor.user.id)
        .get(`/api/v1/permits/${permitId}`)
        .expect(200);
      const list = await t
        .as(contractor.user.id)
        .get('/api/v1/projects')
        .expect(200);
      expect(list.body.data.map((p: { id: string }) => p.id)).toEqual([
        projectId,
      ]);
      await t.as(otherContractor.user.id).get(url()).expect(404);
    });

    it('lists and filters projects', async () => {
      await createApprovedProject(t.prisma, {
        applicantOrganizationId: otherUtility.organization.id,
        createdById: otherUtility.user.id,
      });
      await assign(applicant.user.id, contractor.organization.id).expect(201);

      const all = await t
        .as(authority.user.id)
        .get('/api/v1/projects')
        .expect(200);
      expect(all.body.meta.total).toBe(2);
      const byContractor = await t
        .as(authority.user.id)
        .get(
          `/api/v1/projects?contractorOrganizationId=${contractor.organization.id}`,
        )
        .expect(200);
      expect(byContractor.body.data.map((p: { id: string }) => p.id)).toEqual([
        projectId,
      ]);
      const own = await t
        .as(applicant.user.id)
        .get('/api/v1/projects')
        .expect(200);
      expect(own.body.meta.total).toBe(1);
    });
  });

  describe('contractor assignment', () => {
    it('the applicant assigns a contractor', async () => {
      const res = await assign(
        applicant.user.id,
        contractor.organization.id,
      ).expect(201);
      expect(res.body.contractors).toEqual([
        expect.objectContaining({
          organizationId: contractor.organization.id,
          assignedBy: { id: applicant.user.id, name: expect.any(String) },
        }),
      ]);
      expect(res.body.availableActions).toEqual([
        'assignContractor',
        'removeContractor',
        'startWork',
      ]);
    });

    it('only active CONTRACTOR organizations can be assigned, once', async () => {
      await assign(applicant.user.id, otherUtility.organization.id).expect(400);
      const inactive = await createOrganization(
        t.prisma,
        OrganizationType.CONTRACTOR,
        { isActive: false },
      );
      await assign(applicant.user.id, inactive.id).expect(400);

      await assign(applicant.user.id, contractor.organization.id).expect(201);
      const dup = await assign(
        applicant.user.id,
        contractor.organization.id,
      ).expect(409);
      expect(dup.body.message).toMatch(/already assigned/);
    });

    it('only the applicant or an admin manage contractors', async () => {
      await assign(authority.user.id, contractor.organization.id).expect(403);
      await assign(adminId, contractor.organization.id).expect(201);
    });

    it('cannot remove the last contractor while work is in progress', async () => {
      await assignAndStart();
      const res = await t
        .as(applicant.user.id)
        .delete(url(`/assignments/${contractor.organization.id}`))
        .expect(409);
      expect(res.body.message).toMatch(
        /assign another contractor before removing the last one/,
      );

      await assign(applicant.user.id, otherContractor.organization.id).expect(
        201,
      );
      await t
        .as(applicant.user.id)
        .delete(url(`/assignments/${contractor.organization.id}`))
        .expect(200);
      // The removed contractor loses access.
      await t.as(contractor.user.id).get(url()).expect(404);
    });

    it('concurrent removals cannot leave work in progress without a contractor', async () => {
      // Deterministic race: an open transaction locks the project (as a
      // removal does) and removes one of the two contractors without
      // committing. The API is then asked to remove the other one: it must
      // wait for the lock, see only one contractor left, and refuse.
      await assignAndStart();
      await assign(applicant.user.id, otherContractor.organization.id).expect(
        201,
      );

      let markLocked!: () => void;
      let release!: () => void;
      const locked = new Promise<void>((resolve) => (markLocked = resolve));
      const released = new Promise<void>((resolve) => (release = resolve));
      const firstRemoval = t.prisma.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT id FROM projects WHERE id = ${projectId}::uuid FOR UPDATE`;
          await tx.projectAssignment.deleteMany({
            where: {
              projectId,
              contractorOrganizationId: otherContractor.organization.id,
            },
          });
          markLocked();
          await released;
        },
        { timeout: 20_000 },
      );
      await locked;

      const secondRemoval = t
        .as(applicant.user.id)
        .delete(url(`/assignments/${contractor.organization.id}`))
        .then((res) => res);
      await new Promise((resolve) => setTimeout(resolve, 500));
      release();
      await firstRemoval;

      expect((await secondRemoval).status).toBe(409);
      await expect(
        t.prisma.projectAssignment.count({ where: { projectId } }),
      ).resolves.toBe(1);
    });
  });

  describe('starting work', () => {
    it('needs a contractor first', async () => {
      const res = await start(applicant.user.id).expect(409);
      expect(res.body.message).toBe('Assign a contractor before starting work');
    });

    it('an assigned contractor starts work: APPROVED -> IN_PROGRESS, start date recorded', async () => {
      await assign(applicant.user.id, contractor.organization.id).expect(201);

      const res = await start(contractor.user.id).expect(200);

      expect(res.body).toMatchObject({
        actualStartDate: TODAY,
        permit: { status: 'IN_PROGRESS' },
        availableActions: ['updateProgress', 'complete'],
      });
      const history = await t
        .as(applicant.user.id)
        .get(`/api/v1/permits/${permitId}/history`)
        .expect(200);
      expect(history.body.statusHistory.at(-1)).toMatchObject({
        fromStatus: 'APPROVED',
        toStatus: 'IN_PROGRESS',
        actor: { id: contractor.user.id },
      });
    });

    it('validates the start date against today and the permitted period', async () => {
      await assign(applicant.user.id, contractor.organization.id).expect(201);
      await start(contractor.user.id, { actualStartDate: '2027-03-06' }).expect(
        400,
      ); // future
      const early = await start(contractor.user.id, {
        actualStartDate: '2027-02-28',
      }).expect(400);
      expect(early.body.message).toMatch(
        /within the permitted period 2027-03-01 to 2027-03-15/,
      );
      await start(contractor.user.id, { actualStartDate: '2027-03-02' }).expect(
        200,
      );
    });

    it('unassigned contractors and authorities cannot start work; it cannot start twice', async () => {
      await assign(applicant.user.id, contractor.organization.id).expect(201);
      await start(otherContractor.user.id).expect(404);
      await start(authority.user.id).expect(403);
      await start(applicant.user.id).expect(200);
      await start(contractor.user.id).expect(409);
    });

    it('an approved permit can no longer be cancelled once work has started', async () => {
      await assignAndStart();
      await t
        .as(applicant.user.id)
        .post(`/api/v1/permits/${permitId}/cancel`)
        .send({ reason: 'Too late to cancel now.' })
        .expect(409);
    });
  });

  describe('progress', () => {
    it('contractors report progress, kept as history (newest first)', async () => {
      await assignAndStart();
      await progress(contractor.user.id, {
        progressPercent: 30,
        note: 'Trenching done',
      }).expect(200);
      const res = await progress(contractor.user.id, {
        progressPercent: 60,
        restorationStatus: 'IN_PROGRESS',
      }).expect(200);

      expect(res.body).toMatchObject({
        progressPercent: 60,
        restorationStatus: 'IN_PROGRESS',
      });
      expect(
        res.body.progressUpdates.map(
          (u: { progressPercent: number }) => u.progressPercent,
        ),
      ).toEqual([60, 30]);
      expect(res.body.progressUpdates[1]).toMatchObject({
        note: 'Trenching done',
        author: { id: contractor.user.id },
      });
    });

    it('a decrease needs a note', async () => {
      await assignAndStart();
      await progress(contractor.user.id, { progressPercent: 50 }).expect(200);
      const res = await progress(contractor.user.id, {
        progressPercent: 40,
      }).expect(400);
      expect(res.body.message).toMatch(/going down from 50% to 40%/);
      await progress(contractor.user.id, {
        progressPercent: 40,
        note: 'Re-excavation after a failed pressure test',
      }).expect(200);
    });

    it('validates values and who may report, and only while in progress', async () => {
      await assign(applicant.user.id, contractor.organization.id).expect(201);
      await progress(contractor.user.id, { progressPercent: 10 }).expect(409); // not started
      await start(contractor.user.id).expect(200);

      await progress(contractor.user.id, { progressPercent: 101 }).expect(400);
      await progress(contractor.user.id, {
        progressPercent: 50,
        restorationStatus: 'VERIFIED',
      }).expect(400);
      await progress(applicant.user.id, { progressPercent: 50 }).expect(403);
    });
  });

  describe('completion and restoration', () => {
    it('completes with restoration details and releases the road', async () => {
      // A conflict with another active permit on the same road.
      await createPermitRecord(t.prisma, {
        applicantOrganizationId: otherUtility.organization.id,
        createdById: otherUtility.user.id,
        status: PermitStatus.APPROVED,
        wkt: lineWkt([50, -20], [50, 20]),
      });
      await t
        .as(authority.user.id)
        .post(`/api/v1/permits/${permitId}/conflicts/detect`)
        .expect(200);
      await expect(t.prisma.conflict.count()).resolves.toBe(1);

      await assignAndStart();
      await progress(contractor.user.id, { progressPercent: 80 }).expect(200);
      const res = await complete(contractor.user.id, restoration).expect(200);

      expect(res.body).toMatchObject({
        progressPercent: 100,
        actualEndDate: TODAY,
        restorationStatus: 'COMPLETED',
        restorationCompletedAt: TODAY,
        restorationNotes: restoration.restorationNotes,
        permit: { status: 'COMPLETED' },
        availableActions: [],
      });
      expect(res.body.progressUpdates[0]).toMatchObject({
        progressPercent: 100,
        note: 'Work completed',
      });
      await expect(t.prisma.conflict.count()).resolves.toBe(0);
    });

    it('requires restoration details and sensible dates', async () => {
      await assignAndStart();
      await complete(contractor.user.id, {}).expect(400);
      await complete(contractor.user.id, {
        ...restoration,
        restorationNotes: 'done',
      }).expect(400);
      await complete(contractor.user.id, {
        ...restoration,
        restorationCompletedAt: '2027-03-06',
      }).expect(400);
      const early = await complete(contractor.user.id, {
        ...restoration,
        actualEndDate: '2027-03-04',
      }).expect(400);
      expect(early.body.message).toMatch(
        /cannot be before work started \(2027-03-05\)/,
      );
    });

    it('only an assigned contractor completes; afterwards nothing can change', async () => {
      await assignAndStart();
      await complete(applicant.user.id, restoration).expect(403);
      await complete(contractor.user.id, restoration).expect(200);

      await progress(contractor.user.id, {
        progressPercent: 90,
        note: 'late update',
      }).expect(409);
      await assign(applicant.user.id, otherContractor.organization.id).expect(
        409,
      );
      await complete(contractor.user.id, restoration).expect(409);
    });

    it('an authority verifies the restoration', async () => {
      await assignAndStart();
      const verify = (userId: string) =>
        t
          .as(userId)
          .post(url('/verify-restoration'))
          .send({ notes: 'Inspected; surface sealed and level.' });

      await verify(authority.user.id).expect(409); // not completed yet
      await complete(contractor.user.id, restoration).expect(200);
      await verify(contractor.user.id).expect(403);

      const res = await verify(authority.user.id).expect(200);
      expect(res.body.restorationStatus).toBe('VERIFIED');
      await verify(authority.user.id).expect(409);

      const log = await t.prisma.auditLog.findFirstOrThrow({
        where: { action: 'project.restoration_verified' },
      });
      expect(log).toMatchObject({
        actorId: authority.user.id,
        before: { restorationStatus: 'COMPLETED' },
        after: { restorationStatus: 'VERIFIED' },
        metadata: { verificationNotes: 'Inspected; surface sealed and level.' },
      });
    });
  });

  it('audits the whole execution', async () => {
    const colleague = await createMember(t.prisma, OrganizationType.CONTRACTOR);
    await addMembership(
      t.prisma,
      colleague.user.id,
      contractor.organization.id,
    );
    await assignAndStart();
    await progress(colleague.user.id, { progressPercent: 50 }).expect(200);
    await complete(contractor.user.id, restoration).expect(200);

    const projectLogs = await t.prisma.auditLog.findMany({
      where: { entityId: projectId },
      orderBy: { id: 'asc' },
    });
    expect(projectLogs.map((l) => l.action)).toEqual([
      'project.contractor_assigned',
      'project.updated', // start date
      'project.updated', // progress 50
      'project.updated', // completion
    ]);
    expect(projectLogs[2]).toMatchObject({
      actorId: colleague.user.id,
      before: { progressPercent: 0 },
      after: { progressPercent: 50 },
    });
    const permitLogs = await t.prisma.auditLog.findMany({
      where: { entityId: permitId, action: 'permit.status_changed' },
      orderBy: { id: 'asc' },
    });
    expect(permitLogs.map((l) => l.after)).toEqual([
      { status: 'IN_PROGRESS' },
      { status: 'COMPLETED' },
    ]);
  });

  it('the real approval flow creates a project that can be worked on', async () => {
    const res = await t
      .as(applicant.user.id)
      .post('/api/v1/permits')
      .send({
        projectName: 'Fresh permit',
        workType: 'TELECOM',
        roadName: 'Arniko Highway',
        startDate: TODAY,
        endDate: '2027-03-20',
        geometries: [
          {
            geometry: {
              type: 'LineString',
              coordinates: [
                [85.35, 27.7],
                [85.351, 27.7],
              ],
            },
          },
        ],
      })
      .expect(201);
    const id = res.body.id;
    await t
      .as(applicant.user.id)
      .post(`/api/v1/permits/${id}/submit`)
      .expect(200);
    await t
      .as(authority.user.id)
      .post(`/api/v1/permits/${id}/start-review`)
      .expect(200);
    await t
      .as(authority.user.id)
      .post(`/api/v1/permits/${id}/approve`)
      .send({})
      .expect(200);

    const project = await t.prisma.project.findUniqueOrThrow({
      where: { permitId: id },
    });
    await t
      .as(applicant.user.id)
      .post(`/api/v1/projects/${project.id}/assignments`)
      .send({ contractorOrganizationId: contractor.organization.id })
      .expect(201);
    await t
      .as(contractor.user.id)
      .post(`/api/v1/projects/${project.id}/start`)
      .send({})
      .expect(200);
  });
});
