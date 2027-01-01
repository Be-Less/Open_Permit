import request from 'supertest';
import {
  MembershipStatus,
  OrganizationType,
  UserStatus,
} from '../src/generated/prisma/client';
import { AdminBootstrapService } from '../src/auth/admin-bootstrap.service';
import { AuditLogService } from '../src/audit-logs/audit-log.service';
import { PasswordService } from '../src/auth/password.service';
import {
  addMembership,
  createAdmin,
  createMember,
  createOrganization,
  createUser,
} from './setup/factories';
import { createTestApp, TestApp } from './setup/test-app';
import { truncateAll } from './setup/test-prisma';

const PASSWORD = 'correct horse battery staple';
const USER_AGENT = 'OpenPermit-Test/1.0';

describe('Audit logs (e2e)', () => {
  let t: TestApp;
  let admin: Awaited<ReturnType<typeof createAdmin>>;

  const logs = (where: { action?: string; entityId?: string } = {}) =>
    t.prisma.auditLog.findMany({ where, orderBy: { id: 'asc' } });

  beforeAll(async () => {
    t = await createTestApp();
  });

  afterAll(async () => {
    await t.app.close();
  });

  beforeEach(async () => {
    await truncateAll(t.prisma);
    admin = await createAdmin(t.prisma);
  });

  afterEach(() => jest.restoreAllMocks());

  describe('what gets recorded', () => {
    it('organization.created: actor, IP, user agent and a snapshot', async () => {
      const res = await t
        .as(admin.user.id)
        .post('/api/v1/organizations')
        .set('User-Agent', USER_AGENT)
        .send({ name: 'Nepal Telecom', code: 'NTC', type: 'UTILITY_PROVIDER' })
        .expect(201);

      const [log] = await logs({ action: 'organization.created' });
      expect(log).toMatchObject({
        entityType: 'organization',
        entityId: res.body.id,
        actorId: admin.user.id,
        userAgent: USER_AGENT,
        before: null,
        after: {
          name: 'Nepal Telecom',
          code: 'NTC',
          type: 'UTILITY_PROVIDER',
          isActive: true,
        },
      });
      expect(log.ipAddress).toMatch(/127\.0\.0\.1|::1/);
    });

    it('organization.updated: only changed fields; a no-op update records nothing', async () => {
      const org = await createOrganization(
        t.prisma,
        OrganizationType.CONTRACTOR,
        { name: 'Old Name' },
      );

      await t
        .as(admin.user.id)
        .patch(`/api/v1/organizations/${org.id}`)
        .send({ name: 'New Name', isActive: true })
        .expect(200);
      await t
        .as(admin.user.id)
        .patch(`/api/v1/organizations/${org.id}`)
        .send({ name: 'New Name' })
        .expect(200);

      const updates = await logs({ action: 'organization.updated' });
      expect(updates).toHaveLength(1);
      expect(updates[0]).toMatchObject({
        before: { name: 'Old Name' },
        after: { name: 'New Name' },
      });
    });

    it('user.updated when an admin suspends someone', async () => {
      const member = await createMember(t.prisma, OrganizationType.AUTHORITY);

      await t
        .as(admin.user.id)
        .patch(`/api/v1/users/${member.user.id}`)
        .send({ status: 'SUSPENDED' })
        .expect(200);

      const [log] = await logs({ action: 'user.updated' });
      expect(log).toMatchObject({
        entityId: member.user.id,
        actorId: admin.user.id,
        before: { status: 'ACTIVE' },
        after: { status: 'SUSPENDED' },
      });
    });

    it('membership approval records the membership change and the account activation', async () => {
      const org = await createOrganization(
        t.prisma,
        OrganizationType.UTILITY_PROVIDER,
      );
      const user = await createUser(t.prisma, { status: UserStatus.PENDING });
      const request = await addMembership(t.prisma, user.id, org.id, {
        status: MembershipStatus.PENDING,
      });

      await t
        .as(admin.user.id)
        .patch(`/api/v1/memberships/${request.id}`)
        .send({ status: 'ACTIVE' })
        .expect(200);

      const [membershipLog] = await logs({ action: 'membership.updated' });
      expect(membershipLog).toMatchObject({
        entityId: request.id,
        actorId: admin.user.id,
        before: { status: 'PENDING', isPrimary: false },
        after: { status: 'ACTIVE', isPrimary: true },
      });
      const [activation] = await logs({
        action: 'user.updated',
        entityId: user.id,
      });
      expect(activation).toMatchObject({
        actorId: admin.user.id,
        before: { status: 'PENDING' },
        after: { status: 'ACTIVE' },
        metadata: { reason: 'membership_approved', membershipId: request.id },
      });
    });

    it('membership.added when an admin adds a member', async () => {
      const org = await createOrganization(
        t.prisma,
        OrganizationType.CONTRACTOR,
      );
      const user = await createUser(t.prisma);

      const res = await t
        .as(admin.user.id)
        .post(`/api/v1/organizations/${org.id}/members`)
        .send({ userId: user.id })
        .expect(201);

      const [log] = await logs({ action: 'membership.added' });
      expect(log).toMatchObject({
        entityId: res.body.id,
        actorId: admin.user.id,
        after: {
          userId: user.id,
          organizationId: org.id,
          role: 'CONTRACTOR',
          status: 'ACTIVE',
        },
      });
    });

    it('registration records the new user (as actor) and the membership request', async () => {
      const org = await createOrganization(
        t.prisma,
        OrganizationType.UTILITY_PROVIDER,
      );

      const res = await request(t.app.getHttpServer())
        .post('/api/v1/auth/register')
        .send({
          name: 'Ram',
          email: 'ram@example.test',
          password: PASSWORD,
          organizationId: org.id,
        })
        .expect(201);
      const userId = res.body.user.id;

      const [registered] = await logs({ action: 'user.registered' });
      expect(registered).toMatchObject({
        entityId: userId,
        actorId: userId,
        after: { email: 'ram@example.test', status: 'PENDING' },
      });
      const [requested] = await logs({ action: 'membership.requested' });
      expect(requested).toMatchObject({
        actorId: userId,
        after: {
          userId,
          organizationId: org.id,
          role: 'UTILITY_PROVIDER',
          status: 'PENDING',
        },
      });
    });

    it('records successful and failed logins with the reason', async () => {
      const passwordHash = await t.app.get(PasswordService).hash(PASSWORD);
      const user = await t.prisma.user.create({
        data: {
          email: 'login@example.test',
          name: 'Login',
          passwordHash,
          status: UserStatus.ACTIVE,
        },
      });
      const login = (email: string, password: string) =>
        request(t.app.getHttpServer())
          .post('/api/v1/auth/login')
          .send({ email, password });

      await login('login@example.test', PASSWORD).expect(200);
      await login('login@example.test', 'wrong password').expect(401);
      await login('ghost@example.test', PASSWORD).expect(401);

      const [success] = await logs({ action: 'auth.login_succeeded' });
      expect(success).toMatchObject({ entityId: user.id, actorId: user.id });

      const failures = await logs({ action: 'auth.login_failed' });
      expect(
        failures.map((f) => ({
          entityId: f.entityId,
          actorId: f.actorId,
          metadata: f.metadata,
        })),
      ).toEqual([
        {
          entityId: user.id,
          actorId: null,
          metadata: { email: 'login@example.test', reason: 'wrong_password' },
        },
        {
          entityId: null,
          actorId: null,
          metadata: { email: 'ghost@example.test', reason: 'unknown_email' },
        },
      ]);
    });

    it('records admins created from the command line as a system action', async () => {
      const created = await t.app.get(AdminBootstrapService).createAdmin({
        email: 'root@example.test',
        name: 'Root',
        password: PASSWORD,
      });

      const [log] = await logs({ action: 'user.admin_created' });
      expect(log).toMatchObject({
        entityId: created.id,
        actorId: null,
        ipAddress: null,
        metadata: { source: 'cli' },
      });
    });

    it('never stores passwords or password hashes', async () => {
      const org = await createOrganization(
        t.prisma,
        OrganizationType.UTILITY_PROVIDER,
      );
      await request(t.app.getHttpServer())
        .post('/api/v1/auth/register')
        .send({
          name: 'Ram',
          email: 'ram@example.test',
          password: PASSWORD,
          organizationId: org.id,
        })
        .expect(201);
      await request(t.app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email: 'ram@example.test', password: PASSWORD });
      await t.app.get(AdminBootstrapService).createAdmin({
        email: 'root@example.test',
        name: 'Root',
        password: PASSWORD,
      });

      const rows = await logs();
      expect(rows.length).toBeGreaterThanOrEqual(4);
      const everything = JSON.stringify(rows, (_key, value: unknown) =>
        typeof value === 'bigint' ? value.toString() : value,
      );
      expect(everything).not.toContain(PASSWORD);
      expect(everything).not.toMatch(/argon2|passwordHash/i);
    });
  });

  it('is atomic: if the audit entry cannot be written, the change is rolled back', async () => {
    jest
      .spyOn(t.app.get(AuditLogService), 'record')
      .mockRejectedValueOnce(new Error('audit store unavailable'));
    jest.spyOn(console, 'error').mockImplementation(() => undefined);

    await t
      .as(admin.user.id)
      .post('/api/v1/organizations')
      .send({ name: 'Ghost Org', code: 'GHOST', type: 'CONTRACTOR' })
      .expect(500);

    await expect(
      t.prisma.organization.count({ where: { code: 'GHOST' } }),
    ).resolves.toBe(0);
  });

  describe('GET /audit-logs', () => {
    beforeEach(async () => {
      const org = await createOrganization(
        t.prisma,
        OrganizationType.CONTRACTOR,
      );
      await t
        .as(admin.user.id)
        .patch(`/api/v1/organizations/${org.id}`)
        .send({ name: 'Renamed' })
        .expect(200);
      await t
        .as(admin.user.id)
        .post('/api/v1/organizations')
        .send({ name: 'Second', code: 'SEC', type: 'AUTHORITY' })
        .expect(201);
    });

    it('lets admins list entries, newest first, with actor details and string ids', async () => {
      const res = await t
        .as(admin.user.id)
        .get('/api/v1/audit-logs')
        .expect(200);

      expect(res.body.meta.total).toBe(2);
      expect(res.body.data.map((l: { action: string }) => l.action)).toEqual([
        'organization.created',
        'organization.updated',
      ]);
      expect(res.body.data[0]).toMatchObject({
        id: expect.stringMatching(/^\d+$/),
        actor: { id: admin.user.id, email: admin.user.email },
      });
    });

    it('filters by entity, actor, action prefix and time range', async () => {
      const org = await t.prisma.organization.findFirstOrThrow({
        where: { name: 'Renamed' },
      });

      const byEntity = await t
        .as(admin.user.id)
        .get(`/api/v1/audit-logs?entityType=organization&entityId=${org.id}`)
        .expect(200);
      expect(
        byEntity.body.data.map((l: { action: string }) => l.action),
      ).toEqual(['organization.updated']);

      const byActor = await t
        .as(admin.user.id)
        .get(`/api/v1/audit-logs?actorId=${admin.user.id}`)
        .expect(200);
      expect(byActor.body.meta.total).toBe(2);

      const byPrefix = await t
        .as(admin.user.id)
        .get('/api/v1/audit-logs?action=organization.')
        .expect(200);
      expect(byPrefix.body.meta.total).toBe(2);

      const future = await t
        .as(admin.user.id)
        .get('/api/v1/audit-logs?from=2999-01-01T00:00:00Z')
        .expect(200);
      expect(future.body.meta.total).toBe(0);
    });

    it('validates filters', async () => {
      await t
        .as(admin.user.id)
        .get('/api/v1/audit-logs?entityType=passwords')
        .expect(400);
      await t
        .as(admin.user.id)
        .get('/api/v1/audit-logs?from=yesterday')
        .expect(400);
      await t
        .as(admin.user.id)
        .get("/api/v1/audit-logs?action=x'%20OR%201=1")
        .expect(400);
    });

    it('is admin-only and read-only', async () => {
      const member = await createMember(t.prisma, OrganizationType.AUTHORITY);
      await t.as(member.user.id).get('/api/v1/audit-logs').expect(403);
      await t.as().get('/api/v1/audit-logs').expect(401);

      // No write routes exist.
      await t.as(admin.user.id).post('/api/v1/audit-logs').send({}).expect(404);
      await t
        .as(admin.user.id)
        .patch('/api/v1/audit-logs/1')
        .send({})
        .expect(404);
    });
  });
});
