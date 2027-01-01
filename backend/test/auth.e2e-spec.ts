import { JwtService } from '@nestjs/jwt';
import request from 'supertest';
import { OrganizationType, UserStatus } from '../src/generated/prisma/client';
import { AdminBootstrapService } from '../src/auth/admin-bootstrap.service';
import { PasswordService } from '../src/auth/password.service';
import { JWT_AUDIENCE, JWT_ISSUER } from '../src/auth/token.service';
import { createAdmin, createOrganization } from './setup/factories';
import { createTestApp, TestApp } from './setup/test-app';
import { truncateAll } from './setup/test-prisma';

const PASSWORD = 'correct horse battery staple';

describe('Auth (e2e)', () => {
  let t: TestApp;
  let utilityOrgId: string;

  const http = () => request(t.app.getHttpServer());
  const register = (body: Record<string, unknown>) =>
    http().post('/api/v1/auth/register').send(body);
  const login = (email: string, password = PASSWORD) =>
    http().post('/api/v1/auth/login').send({ email, password });

  /** Creates an ACTIVE user with a real password hash. */
  async function createLoginUser(
    email: string,
    status: UserStatus = UserStatus.ACTIVE,
  ) {
    return t.prisma.user.create({
      data: {
        email,
        name: 'Login User',
        status,
        passwordHash: await t.app.get(PasswordService).hash(PASSWORD),
      },
    });
  }

  beforeAll(async () => {
    t = await createTestApp();
  });

  afterAll(async () => {
    await t.app.close();
  });

  beforeEach(async () => {
    await truncateAll(t.prisma);
    utilityOrgId = (
      await createOrganization(t.prisma, OrganizationType.UTILITY_PROVIDER)
    ).id;
  });

  describe('GET /auth/organizations (public)', () => {
    it('lists active organizations open for registration, excluding PLATFORM', async () => {
      await createAdmin(t.prisma); // creates a PLATFORM organization
      await createOrganization(t.prisma, OrganizationType.AUTHORITY, {
        name: 'Closed',
        isActive: false,
      });

      const res = await http().get('/api/v1/auth/organizations').expect(200);

      expect(res.body.data).toEqual([
        {
          id: utilityOrgId,
          name: expect.any(String),
          code: expect.any(String),
          type: 'UTILITY_PROVIDER',
        },
      ]);
    });
  });

  describe('POST /auth/register', () => {
    const valid = () => ({
      name: 'Sita Sharma',
      email: '  Sita@KUKL.example ',
      password: PASSWORD,
      organizationId: utilityOrgId,
    });

    it('creates a PENDING user with a PENDING membership request', async () => {
      const res = await register(valid()).expect(201);

      expect(res.body).toMatchObject({
        user: {
          email: 'sita@kukl.example',
          name: 'Sita Sharma',
          status: 'PENDING',
        },
        membership: {
          organizationId: utilityOrgId,
          role: 'UTILITY_PROVIDER',
          status: 'PENDING',
        },
      });
      expect(JSON.stringify(res.body)).not.toMatch(
        /passwordHash|argon2|correct horse/,
      );

      const stored = await t.prisma.user.findUniqueOrThrow({
        where: { email: 'sita@kukl.example' },
      });
      expect(stored.passwordHash).toMatch(/^\$argon2id\$/);
    });

    it('returns 409 for an email that is already registered (any case)', async () => {
      await register(valid()).expect(201);
      const res = await register({
        ...valid(),
        email: 'SITA@kukl.example',
      }).expect(409);
      expect(res.body.message).toBe(
        'An account with this email already exists',
      );
    });

    it('cannot be used to join the platform (admin) organization', async () => {
      const { organization } = await createAdmin(t.prisma);
      await register({ ...valid(), organizationId: organization.id }).expect(
        400,
      );
    });

    it('rejects inactive and unknown organizations', async () => {
      const inactive = await createOrganization(
        t.prisma,
        OrganizationType.CONTRACTOR,
        { isActive: false },
      );
      await register({ ...valid(), organizationId: inactive.id }).expect(400);
      await register({
        ...valid(),
        organizationId: '00000000-0000-4000-8000-000000000000',
      }).expect(400);
    });

    it('enforces the password policy and rejects extra fields', async () => {
      const short = await register({ ...valid(), password: 'short' }).expect(
        400,
      );
      expect(short.body.message.join(' ')).toMatch(
        /password must be longer than or equal to 12/,
      );

      await register({ ...valid(), role: 'ADMIN' }).expect(400);
      await register({ ...valid(), status: 'ACTIVE' }).expect(400);
    });
  });

  describe('POST /auth/login', () => {
    it('returns a Bearer token for an active user, and records the login time', async () => {
      const user = await createLoginUser('active@example.test');

      const res = await login('ACTIVE@example.test').expect(200);

      expect(res.body).toMatchObject({
        tokenType: 'Bearer',
        expiresIn: 3600,
        user: { id: user.id, email: 'active@example.test', status: 'ACTIVE' },
      });
      expect(res.body.accessToken).toEqual(expect.any(String));
      expect(res.body.user.lastLoginAt).not.toBeNull();
      expect(JSON.stringify(res.body)).not.toMatch(/passwordHash/);
    });

    it('gives the same answer for a wrong password and an unknown email', async () => {
      await createLoginUser('active@example.test');

      const wrongPassword = await login(
        'active@example.test',
        'not the password',
      ).expect(401);
      const unknownEmail = await login('nobody@example.test').expect(401);

      expect(wrongPassword.body.message).toBe('Invalid email or password');
      expect(unknownEmail.body.message).toBe(wrongPassword.body.message);
    });

    it('refuses pending and suspended accounts (only after a correct password)', async () => {
      await createLoginUser('pending@example.test', UserStatus.PENDING);
      await createLoginUser('suspended@example.test', UserStatus.SUSPENDED);

      const pending = await login('pending@example.test').expect(403);
      expect(pending.body.message).toBe(
        'Your account is awaiting administrator approval',
      );
      const suspended = await login('suspended@example.test').expect(403);
      expect(suspended.body.message).toBe('Your account has been suspended');

      // Wrong password reveals nothing about status.
      await login('suspended@example.test', 'not the password').expect(401);
    });
  });

  describe('access tokens', () => {
    let userId: string;
    let token: string;

    beforeEach(async () => {
      userId = (await createLoginUser('active@example.test')).id;
      token = (await login('active@example.test').expect(200)).body.accessToken;
    });

    const profile = (authorization?: string) => {
      const req = http().get('/api/v1/auth/profile');
      return authorization ? req.set('Authorization', authorization) : req;
    };

    it('GET /auth/profile returns the caller', async () => {
      const res = await profile(`Bearer ${token}`).expect(200);
      expect(res.body).toMatchObject({
        id: userId,
        email: 'active@example.test',
        memberships: [],
      });
    });

    it('rejects missing, malformed and non-Bearer credentials', async () => {
      await profile().expect(401);
      await profile('Bearer').expect(401);
      await profile(`Basic ${token}`).expect(401);
      await profile('Bearer not.a.jwt').expect(401);
    });

    it('rejects tampered, foreign, expired and unsigned tokens', async () => {
      const jwt = t.app.get(JwtService);
      const [header, , signature] = token.split('.');
      const forgedPayload = Buffer.from(
        JSON.stringify({
          sub: userId,
          iss: JWT_ISSUER,
          aud: JWT_AUDIENCE,
          exp: 9999999999,
        }),
      ).toString('base64url');

      const cases: Record<string, string> = {
        tamperedPayload: `${header}.${forgedPayload}.${signature}`,
        otherSecret: jwt.sign({ sub: userId }, { secret: 'x'.repeat(40) }),
        wrongAudience: jwt.sign(
          { sub: userId },
          { audience: 'some-other-api' },
        ),
        wrongIssuer: jwt.sign({ sub: userId }, { issuer: 'someone-else' }),
        // Correctly signed, but expired a minute ago.
        expired: jwt.sign({ sub: userId }, { expiresIn: -60 }),
        algNone: `${Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url')}.${forgedPayload}.`,
      };

      for (const [name, bad] of Object.entries(cases)) {
        const res = await profile(`Bearer ${bad}`);
        expect({ name, status: res.status }).toEqual({ name, status: 401 });
      }
    });

    it('stops working as soon as the user is suspended', async () => {
      await profile(`Bearer ${token}`).expect(200);
      await t.prisma.user.update({
        where: { id: userId },
        data: { status: UserStatus.SUSPENDED },
      });

      const res = await profile(`Bearer ${token}`).expect(401);
      expect(res.body.message).toBe('Account is not active');
    });
  });

  it('full flow: register -> cannot log in -> admin approves -> log in -> use the API', async () => {
    const admin = await createAdmin(t.prisma);

    const registered = await register({
      name: 'Ram Thapa',
      email: 'ram@utility.example',
      password: PASSWORD,
      organizationId: utilityOrgId,
    }).expect(201);
    await login('ram@utility.example').expect(403);

    // Admin finds the pending request and approves it.
    const pending = await t
      .as(admin.user.id)
      .get(`/api/v1/organizations/${utilityOrgId}/members?status=PENDING`)
      .expect(200);
    expect(pending.body.data).toHaveLength(1);
    await t
      .as(admin.user.id)
      .patch(`/api/v1/memberships/${pending.body.data[0].id}`)
      .send({ status: 'ACTIVE' })
      .expect(200);

    const { accessToken } = (await login('ram@utility.example').expect(200))
      .body;
    const me = await http()
      .get('/api/v1/auth/profile')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);

    expect(me.body).toMatchObject({
      id: registered.body.user.id,
      status: 'ACTIVE',
      memberships: [
        {
          organizationId: utilityOrgId,
          role: 'UTILITY_PROVIDER',
          status: 'ACTIVE',
          isPrimary: true,
        },
      ],
    });
    // And the role now grants access to organization-scoped endpoints.
    await http()
      .get(`/api/v1/organizations/${utilityOrgId}/members`)
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);
  });

  describe('AdminBootstrapService (npm run admin:create)', () => {
    it('creates the platform organization and an admin who can log in', async () => {
      const bootstrap = t.app.get(AdminBootstrapService);
      const input = {
        email: 'Root@OpenPermit.example',
        name: 'Root Admin',
        password: PASSWORD,
      };

      expect(bootstrap.validate(input)).toEqual([]);
      await bootstrap.createAdmin(input);

      const { accessToken } = (
        await login('root@openpermit.example').expect(200)
      ).body;
      await http()
        .get('/api/v1/users')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);

      // A second admin reuses the same platform organization.
      await bootstrap.createAdmin({
        ...input,
        email: 'second@openpermit.example',
      });
      await expect(
        t.prisma.organization.count({ where: { type: 'PLATFORM' } }),
      ).resolves.toBe(1);
    });

    it('refuses an existing email and reports invalid input', async () => {
      const bootstrap = t.app.get(AdminBootstrapService);
      await bootstrap.createAdmin({
        email: 'root@openpermit.example',
        name: 'Root',
        password: PASSWORD,
      });

      await expect(
        bootstrap.createAdmin({
          email: 'ROOT@openpermit.example',
          name: 'Again',
          password: PASSWORD,
        }),
      ).rejects.toThrow('already exists');
      expect(
        bootstrap.validate({ email: 'nope', name: 'X', password: 'short' }),
      ).toHaveLength(3);
    });
  });
});
