import request from 'supertest';
import {
  OrganizationType,
  PermitStatus,
  UserStatus,
} from '../src/generated/prisma/client';
import {
  addMembership,
  createAdmin,
  createApprovedProject,
  createMember,
  createOrganization,
  createPermitRecord,
  createUser,
} from './setup/factories';
import { lineGeoJson, lineWkt } from './setup/geometry';
import { createTestApp, TestApp } from './setup/test-app';
import { truncateAll } from './setup/test-prisma';

const TODAY = '2027-02-15';

describe('Notifications (e2e)', () => {
  let t: TestApp;
  let admin: Awaited<ReturnType<typeof createAdmin>>;
  let applicant: Awaited<ReturnType<typeof createMember>>;
  let colleagueId: string;
  let otherUtility: Awaited<ReturnType<typeof createMember>>;
  let authority: Awaited<ReturnType<typeof createMember>>;
  let contractor: Awaited<ReturnType<typeof createMember>>;

  /** Notifications of a user, oldest first. */
  const inbox = (userId: string) =>
    t.prisma.notification.findMany({
      where: { userId },
      orderBy: { createdAt: 'asc' },
    });
  const typesOf = async (userId: string) =>
    (await inbox(userId)).map((n) => n.type);

  beforeAll(async () => {
    t = await createTestApp({ today: TODAY });
  });

  afterAll(async () => {
    await t.app.close();
  });

  beforeEach(async () => {
    await truncateAll(t.prisma);
    admin = await createAdmin(t.prisma);
    applicant = await createMember(t.prisma, OrganizationType.UTILITY_PROVIDER);
    const colleague = await createUser(t.prisma);
    await addMembership(t.prisma, colleague.id, applicant.organization.id, {
      isPrimary: true,
    });
    colleagueId = colleague.id;
    otherUtility = await createMember(
      t.prisma,
      OrganizationType.UTILITY_PROVIDER,
    );
    authority = await createMember(t.prisma, OrganizationType.AUTHORITY);
    contractor = await createMember(t.prisma, OrganizationType.CONTRACTOR);
  });

  async function createDraft() {
    const res = await t
      .as(applicant.user.id)
      .post('/api/v1/permits')
      .send({
        projectName: 'Ring Road water main',
        workType: 'WATER_SUPPLY',
        roadName: 'Ring Road',
        startDate: '2027-03-01',
        endDate: '2027-03-15',
        geometries: [{ geometry: lineGeoJson([0, 0], [100, 0]) }],
      })
      .expect(201);
    return res.body as { id: string; permitNumber: string };
  }

  describe('membership', () => {
    it('admins hear about registrations; the user hears about approval', async () => {
      const org = await createOrganization(
        t.prisma,
        OrganizationType.UTILITY_PROVIDER,
        { name: 'Nepal Telecom' },
      );
      const registered = await request(t.app.getHttpServer())
        .post('/api/v1/auth/register')
        .send({
          name: 'Ram Thapa',
          email: 'ram@ntc.example',
          password: 'correct horse battery staple',
          organizationId: org.id,
        })
        .expect(201);

      const [adminNote] = await inbox(admin.user.id);
      expect(adminNote).toMatchObject({
        type: 'MEMBERSHIP_REQUESTED',
        title: 'Ram Thapa asked to join Nepal Telecom',
        payload: { userId: registered.body.user.id, organizationId: org.id },
      });

      const membershipId = (adminNote.payload as { membershipId: string })
        .membershipId;
      await t
        .as(admin.user.id)
        .patch(`/api/v1/memberships/${membershipId}`)
        .send({ status: 'ACTIVE' })
        .expect(200);

      expect(await inbox(registered.body.user.id)).toEqual([
        expect.objectContaining({
          type: 'MEMBERSHIP_APPROVED',
          title: 'You are now a member of Nepal Telecom',
        }),
      ]);
      // The approving admin is not notified of their own action.
      expect(await typesOf(admin.user.id)).toEqual(['MEMBERSHIP_REQUESTED']);
    });
  });

  describe('permit workflow', () => {
    it('submission: reviewers and colleagues are told, the submitter is not', async () => {
      const permit = await createDraft();
      await t
        .as(applicant.user.id)
        .post(`/api/v1/permits/${permit.id}/submit`)
        .expect(200);

      expect(await inbox(authority.user.id)).toEqual([
        expect.objectContaining({
          type: 'PERMIT_SUBMITTED',
          title: `Permit ${permit.permitNumber} needs your approval`,
          payload: expect.objectContaining({ permitId: permit.id }),
        }),
      ]);
      expect(await inbox(colleagueId)).toEqual([
        expect.objectContaining({
          type: 'PERMIT_STATUS_CHANGED',
          title: `Permit ${permit.permitNumber} is now SUBMITTED`,
        }),
      ]);
      expect(await inbox(applicant.user.id)).toEqual([]);
      expect(await inbox(otherUtility.user.id)).toEqual([]);
    });

    it("decisions reach the applicant organization, with the reviewer's reason", async () => {
      const permit = await createDraft();
      await t
        .as(applicant.user.id)
        .post(`/api/v1/permits/${permit.id}/submit`)
        .expect(200);
      await t
        .as(authority.user.id)
        .post(`/api/v1/permits/${permit.id}/start-review`)
        .expect(200);
      await t
        .as(authority.user.id)
        .post(`/api/v1/permits/${permit.id}/request-modification`)
        .send({ comments: 'Please move the trench to the service lane.' })
        .expect(200);

      const notes = await inbox(applicant.user.id);
      expect(notes.map((n) => n.title)).toEqual([
        `Permit ${permit.permitNumber} is now UNDER_REVIEW`,
        `Permit ${permit.permitNumber} is now REQUESTED_MODIFICATION`,
      ]);
      expect(notes[1].body).toContain(
        'Reason: Please move the trench to the service lane.',
      );
      // Reviewers are not told about their own decisions.
      expect(await typesOf(authority.user.id)).toEqual(['PERMIT_SUBMITTED']);
    });

    it('a refused action notifies no one (notifications roll back with it)', async () => {
      await createPermitRecord(t.prisma, {
        applicantOrganizationId: otherUtility.organization.id,
        createdById: otherUtility.user.id,
        status: PermitStatus.APPROVED,
        wkt: lineWkt([50, -20], [50, 20]),
        startDate: '2027-03-10',
        endDate: '2027-03-20',
      });
      const permit = await createDraft();
      await t
        .as(applicant.user.id)
        .post(`/api/v1/permits/${permit.id}/submit`)
        .expect(200);
      await t
        .as(authority.user.id)
        .post(`/api/v1/permits/${permit.id}/start-review`)
        .expect(200);
      const before = await t.prisma.notification.count();

      await t
        .as(authority.user.id)
        .post(`/api/v1/permits/${permit.id}/approve`)
        .send({})
        .expect(409);

      await expect(t.prisma.notification.count()).resolves.toBe(before);
    });
  });

  describe('conflicts', () => {
    it('each side, including the submitter, learns about the other permit without its project details; reviewers hear about CRITICAL ones', async () => {
      const other = await createPermitRecord(t.prisma, {
        applicantOrganizationId: otherUtility.organization.id,
        createdById: otherUtility.user.id,
        status: PermitStatus.APPROVED,
        projectName: 'Confidential fibre backbone',
        wkt: lineWkt([50, -20], [50, 20]),
        startDate: '2027-03-10',
        endDate: '2027-03-20',
      });
      const permit = await createDraft();
      await t
        .as(applicant.user.id)
        .post(`/api/v1/permits/${permit.id}/submit`)
        .expect(200);

      const [colleagueConflict] = (await inbox(colleagueId)).filter(
        (n) => n.type === 'CONFLICT_DETECTED',
      );
      expect(colleagueConflict).toMatchObject({
        title: `Clash with ${otherUtility.organization.name}: your permit ${permit.permitNumber}`,
        body: expect.stringContaining(
          `${otherUtility.organization.name}'s permit ${other.permitNumber}`,
        ),
      });
      expect(colleagueConflict.body).toMatch(
        /are at the same place, at the same time \(2027-03-10 to 2027-03-15\)/,
      );

      // The person who submitted, and so caused the clash, is told as well.
      expect(
        (await inbox(applicant.user.id)).filter(
          (n) => n.type === 'CONFLICT_DETECTED',
        ),
      ).toEqual([expect.objectContaining({ title: colleagueConflict.title })]);

      const [otherSide] = await inbox(otherUtility.user.id);
      expect(otherSide).toMatchObject({
        type: 'CONFLICT_DETECTED',
        title: `Clash with ${applicant.organization.name}: your permit ${other.permitNumber}`,
      });
      expect(otherSide.body).toContain(permit.permitNumber);
      expect(otherSide.body).not.toContain('Ring Road water main');
      expect(colleagueConflict.body).not.toContain(
        'Confidential fibre backbone',
      );

      expect(await typesOf(authority.user.id)).toEqual([
        'PERMIT_SUBMITTED',
        'CONFLICT_DETECTED',
      ]);
    });
  });

  describe('projects', () => {
    it('contractors hear about assignment; the applicant about progress and verification', async () => {
      const { permit, project } = await createApprovedProject(t.prisma, {
        applicantOrganizationId: applicant.organization.id,
        createdById: applicant.user.id,
        startDate: TODAY,
        endDate: '2027-03-15',
      });
      await t
        .as(applicant.user.id)
        .post(`/api/v1/projects/${project.id}/assignments`)
        .send({ contractorOrganizationId: contractor.organization.id })
        .expect(201);

      expect(await inbox(contractor.user.id)).toEqual([
        expect.objectContaining({
          type: 'PROJECT_ASSIGNED',
          title: `${contractor.organization.name} assigned to permit ${permit.permitNumber}`,
          payload: { projectId: project.id, permitId: permit.id },
        }),
      ]);

      await t
        .as(contractor.user.id)
        .post(`/api/v1/projects/${project.id}/start`)
        .send({})
        .expect(200);
      await t
        .as(contractor.user.id)
        .patch(`/api/v1/projects/${project.id}/progress`)
        .send({ progressPercent: 60, note: 'Pipes laid' })
        .expect(200);
      await t
        .as(contractor.user.id)
        .post(`/api/v1/projects/${project.id}/complete`)
        .send({
          restorationCompletedAt: TODAY,
          restorationNotes: 'Asphalt relaid over the full trench.',
        })
        .expect(200);
      await t
        .as(authority.user.id)
        .post(`/api/v1/projects/${project.id}/verify-restoration`)
        .send({})
        .expect(200);

      expect((await inbox(applicant.user.id)).map((n) => n.title)).toEqual([
        `Permit ${permit.permitNumber} is now IN_PROGRESS`,
        `Permit ${permit.permitNumber}: work is 60% complete`,
        `Permit ${permit.permitNumber} is now COMPLETED`,
        `Permit ${permit.permitNumber}: road restoration verified`,
      ]);
      expect((await inbox(contractor.user.id)).map((n) => n.type)).toEqual([
        'PROJECT_ASSIGNED',
        'PROJECT_PROGRESS_UPDATED', // restoration verified
      ]);
    });
  });

  it('inactive accounts and memberships are not notified', async () => {
    const suspended = await createUser(t.prisma, {
      status: UserStatus.SUSPENDED,
    });
    await addMembership(t.prisma, suspended.id, authority.organization.id);
    const permit = await createDraft();
    await t
      .as(applicant.user.id)
      .post(`/api/v1/permits/${permit.id}/submit`)
      .expect(200);

    expect(await inbox(suspended.id)).toEqual([]);
    expect(await typesOf(authority.user.id)).toEqual(['PERMIT_SUBMITTED']);
  });

  describe('reading notifications', () => {
    beforeEach(async () => {
      const permit = await createDraft();
      await t
        .as(applicant.user.id)
        .post(`/api/v1/permits/${permit.id}/submit`)
        .expect(200);
      await t
        .as(authority.user.id)
        .post(`/api/v1/permits/${permit.id}/start-review`)
        .expect(200);
    });

    it('lists only your own, newest first, with the unread count', async () => {
      const res = await t
        .as(colleagueId)
        .get('/api/v1/notifications')
        .expect(200);

      expect(res.body.meta.total).toBe(2);
      expect(res.body.unreadCount).toBe(2);
      expect(res.body.data.map((n: { title: string }) => n.title)).toEqual([
        expect.stringMatching(/is now UNDER_REVIEW$/),
        expect.stringMatching(/is now SUBMITTED$/),
      ]);
      const authorityView = await t
        .as(authority.user.id)
        .get('/api/v1/notifications')
        .expect(200);
      expect(
        authorityView.body.data.map((n: { type: string }) => n.type),
      ).toEqual(['PERMIT_SUBMITTED']);
    });

    it('marks one or all as read, and filters by read state', async () => {
      const [newest] = (
        await t.as(colleagueId).get('/api/v1/notifications').expect(200)
      ).body.data;

      const read = await t
        .as(colleagueId)
        .post(`/api/v1/notifications/${newest.id}/read`)
        .expect(200);
      expect(read.body.readAt).not.toBeNull();
      expect(
        (await t.as(colleagueId).get('/api/v1/notifications/unread-count'))
          .body,
      ).toEqual({ unreadCount: 1 });
      const unread = await t
        .as(colleagueId)
        .get('/api/v1/notifications?unread=true')
        .expect(200);
      expect(unread.body.data).toHaveLength(1);

      const all = await t
        .as(colleagueId)
        .post('/api/v1/notifications/read-all')
        .expect(200);
      expect(all.body).toEqual({ updated: 1 });
      expect(
        (await t.as(colleagueId).get('/api/v1/notifications/unread-count'))
          .body,
      ).toEqual({ unreadCount: 0 });
    });

    it("cannot read or mark someone else's notification", async () => {
      const [theirs] = await inbox(colleagueId);
      await t
        .as(authority.user.id)
        .post(`/api/v1/notifications/${theirs.id}/read`)
        .expect(404);
      await expect(
        t.prisma.notification.findUniqueOrThrow({ where: { id: theirs.id } }),
      ).resolves.toMatchObject({ readAt: null });
    });
  });
});
