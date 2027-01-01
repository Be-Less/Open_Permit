import {
  MembershipStatus,
  OrganizationType,
  UserStatus,
} from '../src/generated/prisma/client';
import {
  addMembership,
  createAdmin,
  createMember,
  createOrganization,
  createUser,
} from './setup/factories';
import { createTestApp, TestApp } from './setup/test-app';
import { truncateAll } from './setup/test-prisma';

describe('Memberships (e2e)', () => {
  let t: TestApp;
  let admin: Awaited<ReturnType<typeof createAdmin>>;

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

  describe('POST /organizations/:id/members', () => {
    it('adds an ACTIVE member with the role derived from the organization type', async () => {
      const org = await createOrganization(
        t.prisma,
        OrganizationType.AUTHORITY,
      );
      const user = await createUser(t.prisma, { status: UserStatus.PENDING });

      const res = await t
        .as(admin.user.id)
        .post(`/api/v1/organizations/${org.id}/members`)
        .send({ userId: user.id })
        .expect(201);

      expect(res.body).toMatchObject({
        userId: user.id,
        organizationId: org.id,
        role: 'AUTHORITY',
        status: 'ACTIVE',
        isPrimary: true, // first membership
        approvedById: admin.user.id,
        user: { id: user.id, email: user.email },
      });
      // Being added by an admin activates a pending account.
      await expect(
        t.prisma.user.findUniqueOrThrow({ where: { id: user.id } }),
      ).resolves.toMatchObject({
        status: 'ACTIVE',
      });
    });

    it('does not reactivate a suspended user', async () => {
      const org = await createOrganization(
        t.prisma,
        OrganizationType.CONTRACTOR,
      );
      const user = await createUser(t.prisma, { status: UserStatus.SUSPENDED });

      await t
        .as(admin.user.id)
        .post(`/api/v1/organizations/${org.id}/members`)
        .send({ userId: user.id })
        .expect(201);

      await expect(
        t.prisma.user.findUniqueOrThrow({ where: { id: user.id } }),
      ).resolves.toMatchObject({
        status: 'SUSPENDED',
      });
    });

    it('rejects a role in the body (roles are derived, not chosen)', async () => {
      const org = await createOrganization(
        t.prisma,
        OrganizationType.UTILITY_PROVIDER,
      );
      const user = await createUser(t.prisma);

      await t
        .as(admin.user.id)
        .post(`/api/v1/organizations/${org.id}/members`)
        .send({ userId: user.id, role: 'ADMIN' })
        .expect(400);
    });

    it('moves the primary flag when asked', async () => {
      const member = await createMember(t.prisma, OrganizationType.CONTRACTOR);
      const second = await createOrganization(
        t.prisma,
        OrganizationType.CONTRACTOR,
      );

      await t
        .as(admin.user.id)
        .post(`/api/v1/organizations/${second.id}/members`)
        .send({ userId: member.user.id, isPrimary: true })
        .expect(201);

      const memberships = await t.prisma.organizationMembership.findMany({
        where: { userId: member.user.id },
      });
      expect(
        memberships.filter((m) => m.isPrimary).map((m) => m.organizationId),
      ).toEqual([second.id]);
    });

    it('returns 409 for an existing member, 404 for unknown user or org, 400 for an inactive org', async () => {
      const member = await createMember(t.prisma, OrganizationType.CONTRACTOR);
      const inactive = await createOrganization(
        t.prisma,
        OrganizationType.CONTRACTOR,
        { isActive: false },
      );
      const missing = '00000000-0000-4000-8000-000000000000';

      await t
        .as(admin.user.id)
        .post(`/api/v1/organizations/${member.organization.id}/members`)
        .send({ userId: member.user.id })
        .expect(409);
      await t
        .as(admin.user.id)
        .post(`/api/v1/organizations/${member.organization.id}/members`)
        .send({ userId: missing })
        .expect(404);
      await t
        .as(admin.user.id)
        .post(`/api/v1/organizations/${missing}/members`)
        .send({ userId: member.user.id })
        .expect(404);
      await t
        .as(admin.user.id)
        .post(`/api/v1/organizations/${inactive.id}/members`)
        .send({ userId: member.user.id })
        .expect(400);
    });

    it('forbids non-admins', async () => {
      const member = await createMember(
        t.prisma,
        OrganizationType.UTILITY_PROVIDER,
      );
      const other = await createUser(t.prisma);

      await t
        .as(member.user.id)
        .post(`/api/v1/organizations/${member.organization.id}/members`)
        .send({ userId: other.id })
        .expect(403);
    });
  });

  describe('GET /organizations/:id/members', () => {
    it('is visible to admins and to members of that organization only', async () => {
      const member = await createMember(
        t.prisma,
        OrganizationType.UTILITY_PROVIDER,
      );
      const outsider = await createMember(
        t.prisma,
        OrganizationType.UTILITY_PROVIDER,
      );
      const url = `/api/v1/organizations/${member.organization.id}/members`;

      const asMember = await t.as(member.user.id).get(url).expect(200);
      expect(
        asMember.body.data.map((m: { userId: string }) => m.userId),
      ).toEqual([member.user.id]);

      await t.as(admin.user.id).get(url).expect(200);
      await t.as(outsider.user.id).get(url).expect(403);
    });

    it('filters by status', async () => {
      const org = await createOrganization(
        t.prisma,
        OrganizationType.AUTHORITY,
      );
      const pending = await createUser(t.prisma, {
        status: UserStatus.PENDING,
      });
      await addMembership(t.prisma, pending.id, org.id, {
        status: MembershipStatus.PENDING,
      });

      const res = await t
        .as(admin.user.id)
        .get(`/api/v1/organizations/${org.id}/members?status=PENDING`)
        .expect(200);
      expect(res.body.meta.total).toBe(1);
    });
  });

  describe('PATCH /memberships/:id', () => {
    it('approves a pending join request: membership ACTIVE, user ACTIVE, primary set', async () => {
      const org = await createOrganization(
        t.prisma,
        OrganizationType.UTILITY_PROVIDER,
      );
      const user = await createUser(t.prisma, { status: UserStatus.PENDING });
      const request = await addMembership(t.prisma, user.id, org.id, {
        status: MembershipStatus.PENDING,
      });

      // Pending users cannot act yet.
      await t.as(user.id).get(`/api/v1/users/${user.id}`).expect(401);

      const res = await t
        .as(admin.user.id)
        .patch(`/api/v1/memberships/${request.id}`)
        .send({ status: 'ACTIVE' })
        .expect(200);
      expect(res.body).toMatchObject({
        status: 'ACTIVE',
        isPrimary: true,
        approvedById: admin.user.id,
      });

      await t.as(user.id).get(`/api/v1/users/${user.id}`).expect(200);
    });

    it('revoking a membership removes the rights it granted, immediately', async () => {
      const member = await createMember(
        t.prisma,
        OrganizationType.UTILITY_PROVIDER,
      );
      const url = `/api/v1/organizations/${member.organization.id}/members`;
      await t.as(member.user.id).get(url).expect(200);

      const res = await t
        .as(admin.user.id)
        .patch(`/api/v1/memberships/${member.membership.id}`)
        .send({ status: 'REVOKED' })
        .expect(200);
      expect(res.body).toMatchObject({ status: 'REVOKED', isPrimary: false });

      await t.as(member.user.id).get(url).expect(403);
    });

    it('rejects invalid transitions', async () => {
      const member = await createMember(t.prisma, OrganizationType.CONTRACTOR);

      await t
        .as(admin.user.id)
        .patch(`/api/v1/memberships/${member.membership.id}`)
        .send({ status: 'PENDING' })
        .expect(400);
      await t
        .as(admin.user.id)
        .patch(`/api/v1/memberships/${member.membership.id}`)
        .send({})
        .expect(400);
    });

    it('only allows ACTIVE memberships to be primary', async () => {
      const org = await createOrganization(
        t.prisma,
        OrganizationType.CONTRACTOR,
      );
      const user = await createUser(t.prisma);
      const pending = await addMembership(t.prisma, user.id, org.id, {
        status: MembershipStatus.PENDING,
      });

      const res = await t
        .as(admin.user.id)
        .patch(`/api/v1/memberships/${pending.id}`)
        .send({ isPrimary: true })
        .expect(400);
      expect(res.body.message).toBe('Only an ACTIVE membership can be primary');
    });

    it('refuses to revoke the last active administrator', async () => {
      const res = await t
        .as(admin.user.id)
        .patch(`/api/v1/memberships/${admin.membership.id}`)
        .send({ status: 'REVOKED' })
        .expect(409);
      expect(res.body.message).toBe(
        'Cannot revoke the last active administrator',
      );

      // With a second admin it is allowed.
      const second = await createUser(t.prisma);
      await addMembership(t.prisma, second.id, admin.organization.id);
      await t
        .as(admin.user.id)
        .patch(`/api/v1/memberships/${admin.membership.id}`)
        .send({ status: 'REVOKED' })
        .expect(200);
    });

    it('cannot lose the last admin to concurrent revocations', async () => {
      // Deterministic race: an open transaction revokes admin A and holds
      // the row lock; meanwhile A (still an admin in committed state) asks
      // the API to revoke admin B. The service must wait for the lock, see
      // that A is gone, and refuse. Without FOR UPDATE it would read the
      // stale committed state, allow it, and leave zero administrators.
      const second = await createUser(t.prisma);
      const secondMembership = await addMembership(
        t.prisma,
        second.id,
        admin.organization.id,
      );

      let markLocked!: () => void;
      let release!: () => void;
      const locked = new Promise<void>((resolve) => (markLocked = resolve));
      const released = new Promise<void>((resolve) => (release = resolve));

      const holder = t.prisma.$transaction(
        async (tx) => {
          await tx.organizationMembership.update({
            where: { id: admin.membership.id },
            data: { status: MembershipStatus.REVOKED },
          });
          markLocked();
          await released;
        },
        { timeout: 20_000 },
      );
      await locked;

      const response = t
        .as(admin.user.id)
        .patch(`/api/v1/memberships/${secondMembership.id}`)
        .send({ status: 'REVOKED' })
        .then((r) => r);

      // Give the request time to reach the lock, then commit A's revocation.
      await new Promise((resolve) => setTimeout(resolve, 500));
      release();
      await holder;

      const res = await response;
      expect(res.status).toBe(409);
      expect(res.body.message).toBe(
        'Cannot revoke the last active administrator',
      );
      await expect(
        t.prisma.organizationMembership.count({
          where: { role: 'ADMIN', status: 'ACTIVE' },
        }),
      ).resolves.toBe(1);
    });

    it('forbids non-admins', async () => {
      const member = await createMember(t.prisma, OrganizationType.AUTHORITY);
      await t
        .as(member.user.id)
        .patch(`/api/v1/memberships/${member.membership.id}`)
        .send({ isPrimary: false })
        .expect(403);
    });
  });
});
