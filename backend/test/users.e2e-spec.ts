import { OrganizationType, UserStatus } from '../src/generated/prisma/client';
import {
  addMembership,
  createAdmin,
  createMember,
  createUser,
} from './setup/factories';
import { createTestApp, TestApp } from './setup/test-app';
import { truncateAll } from './setup/test-prisma';

describe('Users (e2e)', () => {
  let t: TestApp;
  let adminId: string;
  let utility: Awaited<ReturnType<typeof createMember>>;
  let authority: Awaited<ReturnType<typeof createMember>>;

  beforeAll(async () => {
    t = await createTestApp();
  });

  afterAll(async () => {
    await t.app.close();
  });

  beforeEach(async () => {
    await truncateAll(t.prisma);
    adminId = (await createAdmin(t.prisma)).user.id;
    utility = await createMember(t.prisma, OrganizationType.UTILITY_PROVIDER);
    authority = await createMember(t.prisma, OrganizationType.AUTHORITY);
  });

  describe('GET /users', () => {
    it('lets an admin list users, never exposing password hashes', async () => {
      const res = await t.as(adminId).get('/api/v1/users').expect(200);

      expect(res.body.meta.total).toBe(3);
      expect(JSON.stringify(res.body)).not.toMatch(
        /passwordHash|not-a-real-hash/,
      );
    });

    it('filters by organization, role and status', async () => {
      await createUser(t.prisma, { status: UserStatus.SUSPENDED });

      const byOrg = await t
        .as(adminId)
        .get(`/api/v1/users?organizationId=${utility.organization.id}`)
        .expect(200);
      expect(byOrg.body.data.map((u: { id: string }) => u.id)).toEqual([
        utility.user.id,
      ]);

      const byRole = await t
        .as(adminId)
        .get('/api/v1/users?role=AUTHORITY')
        .expect(200);
      expect(byRole.body.data.map((u: { id: string }) => u.id)).toEqual([
        authority.user.id,
      ]);

      const suspended = await t
        .as(adminId)
        .get('/api/v1/users?status=SUSPENDED')
        .expect(200);
      expect(suspended.body.meta.total).toBe(1);
    });

    it('forbids non-admins', async () => {
      await t.as(utility.user.id).get('/api/v1/users').expect(403);
      await t.as(authority.user.id).get('/api/v1/users').expect(403);
    });
  });

  describe('GET /users/:id', () => {
    it('lets users view themselves, including memberships', async () => {
      const res = await t
        .as(utility.user.id)
        .get(`/api/v1/users/${utility.user.id}`)
        .expect(200);

      expect(res.body).toMatchObject({
        id: utility.user.id,
        memberships: [
          {
            organizationId: utility.organization.id,
            role: 'UTILITY_PROVIDER',
            status: 'ACTIVE',
            isPrimary: true,
          },
        ],
      });
      expect(res.body).not.toHaveProperty('passwordHash');
    });

    it('forbids viewing other users unless admin', async () => {
      await t
        .as(utility.user.id)
        .get(`/api/v1/users/${authority.user.id}`)
        .expect(403);
      await t.as(adminId).get(`/api/v1/users/${authority.user.id}`).expect(200);
    });

    it('returns 404 to an admin for an unknown user', async () => {
      await t
        .as(adminId)
        .get('/api/v1/users/00000000-0000-4000-8000-000000000000')
        .expect(404);
    });
  });

  describe('PATCH /users/:id', () => {
    it('lets users rename themselves', async () => {
      const res = await t
        .as(utility.user.id)
        .patch(`/api/v1/users/${utility.user.id}`)
        .send({ name: '  Sita Sharma ' })
        .expect(200);

      expect(res.body.name).toBe('Sita Sharma');
    });

    it('does not let users change their own status or other users', async () => {
      await t
        .as(utility.user.id)
        .patch(`/api/v1/users/${utility.user.id}`)
        .send({ status: 'ACTIVE' })
        .expect(403);
      await t
        .as(utility.user.id)
        .patch(`/api/v1/users/${authority.user.id}`)
        .send({ name: 'Hacked' })
        .expect(403);
    });

    it('rejects fields that cannot be changed here', async () => {
      await t
        .as(utility.user.id)
        .patch(`/api/v1/users/${utility.user.id}`)
        .send({ email: 'x@y.z' })
        .expect(400);
      await t
        .as(utility.user.id)
        .patch(`/api/v1/users/${utility.user.id}`)
        .send({ passwordHash: 'x' })
        .expect(400);
    });

    it('lets an admin suspend a user, which immediately revokes their access', async () => {
      await t
        .as(adminId)
        .patch(`/api/v1/users/${utility.user.id}`)
        .send({ status: 'SUSPENDED' })
        .expect(200);

      await t
        .as(utility.user.id)
        .get(`/api/v1/users/${utility.user.id}`)
        .expect(401);
    });

    it('does not let an admin change their own status', async () => {
      const res = await t
        .as(adminId)
        .patch(`/api/v1/users/${adminId}`)
        .send({ status: 'SUSPENDED' })
        .expect(403);
      expect(res.body.message).toBe(
        'Administrators cannot change their own status',
      );
    });

    it('does not allow setting PENDING directly', async () => {
      await t
        .as(adminId)
        .patch(`/api/v1/users/${utility.user.id}`)
        .send({ status: 'PENDING' })
        .expect(400);
    });
  });

  describe('identity loading', () => {
    it('treats PENDING users as unauthenticated', async () => {
      const pending = await createUser(t.prisma, {
        status: UserStatus.PENDING,
      });
      await t.as(pending.id).get(`/api/v1/users/${pending.id}`).expect(401);
    });

    it('ignores memberships in deactivated organizations', async () => {
      const platform = await t.prisma.organization.findFirstOrThrow({
        where: { type: 'PLATFORM' },
      });
      const otherAdmin = await createUser(t.prisma);
      await addMembership(t.prisma, otherAdmin.id, platform.id);
      await t.as(otherAdmin.id).get('/api/v1/users').expect(200);

      // Admin rights held through an inactive organization do not count.
      await t.prisma.organization.update({
        where: { id: platform.id },
        data: { isActive: false },
      });
      await t.as(otherAdmin.id).get('/api/v1/users').expect(403);
    });
  });
});
