import { OrganizationType } from '../src/generated/prisma/client';
import {
  createAdmin,
  createMember,
  createOrganization,
} from './setup/factories';
import { createTestApp, TestApp } from './setup/test-app';
import { truncateAll } from './setup/test-prisma';

describe('Organizations (e2e)', () => {
  let t: TestApp;
  let adminId: string;
  let utilityUserId: string;

  beforeAll(async () => {
    t = await createTestApp();
  });

  afterAll(async () => {
    await t.app.close();
  });

  beforeEach(async () => {
    await truncateAll(t.prisma);
    adminId = (await createAdmin(t.prisma)).user.id;
    utilityUserId = (
      await createMember(t.prisma, OrganizationType.UTILITY_PROVIDER)
    ).user.id;
  });

  const newOrg = {
    name: '  Nepal Telecom  ',
    code: 'ntc',
    type: OrganizationType.UTILITY_PROVIDER,
    contactEmail: 'Info@NTC.example',
  };

  describe('POST /organizations', () => {
    it('lets an admin create an organization (trimmed, code upper-cased, email lower-cased)', async () => {
      const res = await t
        .as(adminId)
        .post('/api/v1/organizations')
        .send(newOrg)
        .expect(201);

      expect(res.body).toMatchObject({
        name: 'Nepal Telecom',
        code: 'NTC',
        type: 'UTILITY_PROVIDER',
        contactEmail: 'info@ntc.example',
        isActive: true,
      });
    });

    it('rejects anonymous callers with 401', async () => {
      await t.as().post('/api/v1/organizations').send(newOrg).expect(401);
    });

    it('forbids non-admins with 403', async () => {
      await t
        .as(utilityUserId)
        .post('/api/v1/organizations')
        .send(newOrg)
        .expect(403);
    });

    it('returns 409 for a duplicate code, regardless of case', async () => {
      await t
        .as(adminId)
        .post('/api/v1/organizations')
        .send(newOrg)
        .expect(201);
      const res = await t
        .as(adminId)
        .post('/api/v1/organizations')
        .send({ ...newOrg, code: 'NTC', name: 'Another' })
        .expect(409);

      expect(res.body.message).toBe(
        'A record with the same unique value already exists',
      );
    });

    it('validates the body and rejects unknown fields', async () => {
      const res = await t
        .as(adminId)
        .post('/api/v1/organizations')
        .send({ name: 'X', code: '-bad', type: 'BANK', isAdmin: true })
        .expect(400);

      const messages = (res.body.message as string[]).join(' | ');
      expect(messages).toMatch(/name must be longer/);
      expect(messages).toMatch(/code must be 2-50 characters/);
      expect(messages).toMatch(/type must be one of/);
      expect(messages).toMatch(/property isAdmin should not exist/);
    });
  });

  describe('GET /organizations', () => {
    beforeEach(async () => {
      await createOrganization(t.prisma, OrganizationType.AUTHORITY, {
        name: 'Lalitpur Metropolitan City',
        code: 'LMC',
      });
      await createOrganization(t.prisma, OrganizationType.AUTHORITY, {
        name: 'Department of Roads',
        code: 'DOR',
        isActive: false,
      });
      await createOrganization(t.prisma, OrganizationType.CONTRACTOR, {
        name: 'Himal Builders',
        code: 'HB',
      });
    });

    it('is available to any authenticated user, paginated', async () => {
      const res = await t
        .as(utilityUserId)
        .get('/api/v1/organizations?limit=2&page=1')
        .expect(200);

      // 2 from beforeEach in the outer block + 3 here
      expect(res.body.meta).toEqual({
        page: 1,
        limit: 2,
        total: 5,
        totalPages: 3,
      });
      expect(res.body.data).toHaveLength(2);
    });

    it('filters by type and active flag', async () => {
      const res = await t
        .as(utilityUserId)
        .get('/api/v1/organizations?type=AUTHORITY&isActive=false')
        .expect(200);

      expect(res.body.data.map((o: { code: string }) => o.code)).toEqual([
        'DOR',
      ]);
    });

    it('searches name and code case-insensitively', async () => {
      const search = async (term: string) => {
        const res = await t
          .as(utilityUserId)
          .get(`/api/v1/organizations?search=${term}`)
          .expect(200);
        return res.body.data.map((o: { code: string }) => o.code);
      };

      expect(await search('METRO')).toEqual(['LMC']); // name
      expect(await search('dor')).toEqual(['DOR']); // code
    });

    it('sorts by the requested field', async () => {
      const res = await t
        .as(utilityUserId)
        .get('/api/v1/organizations?type=AUTHORITY&sortBy=code&sortOrder=asc')
        .expect(200);

      expect(res.body.data.map((o: { code: string }) => o.code)).toEqual([
        'DOR',
        'LMC',
      ]);
    });

    it('rejects an unknown sort field', async () => {
      await t
        .as(utilityUserId)
        .get('/api/v1/organizations?sortBy=passwordHash')
        .expect(400);
    });
  });

  describe('GET /organizations/:id', () => {
    it('returns 404 for an unknown id and 400 for a malformed one', async () => {
      await t
        .as(utilityUserId)
        .get('/api/v1/organizations/00000000-0000-4000-8000-000000000000')
        .expect(404);
      await t
        .as(utilityUserId)
        .get('/api/v1/organizations/not-a-uuid')
        .expect(400);
    });
  });

  describe('PATCH /organizations/:id', () => {
    it('lets an admin rename and deactivate an organization', async () => {
      const org = await createOrganization(
        t.prisma,
        OrganizationType.CONTRACTOR,
      );
      const res = await t
        .as(adminId)
        .patch(`/api/v1/organizations/${org.id}`)
        .send({ name: 'Renamed Builders', isActive: false })
        .expect(200);

      expect(res.body).toMatchObject({
        name: 'Renamed Builders',
        isActive: false,
      });
    });

    it('does not allow changing the organization type', async () => {
      const org = await createOrganization(
        t.prisma,
        OrganizationType.CONTRACTOR,
      );
      await t
        .as(adminId)
        .patch(`/api/v1/organizations/${org.id}`)
        .send({ type: 'AUTHORITY' })
        .expect(400);
    });

    it('refuses to deactivate the platform organization', async () => {
      const platform = await t.prisma.organization.findFirstOrThrow({
        where: { type: 'PLATFORM' },
      });
      const res = await t
        .as(adminId)
        .patch(`/api/v1/organizations/${platform.id}`)
        .send({ isActive: false })
        .expect(400);

      expect(res.body.message).toBe(
        'The platform organization cannot be deactivated',
      );
    });

    it('forbids non-admins', async () => {
      const org = await createOrganization(
        t.prisma,
        OrganizationType.CONTRACTOR,
      );
      await t
        .as(utilityUserId)
        .patch(`/api/v1/organizations/${org.id}`)
        .send({ name: 'Hacked' })
        .expect(403);
    });
  });
});
