import './setup/low-auth-throttle'; // must stay first
import request from 'supertest';
import { createTestApp, TestApp } from './setup/test-app';

describe('Auth rate limiting (e2e)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });

  afterAll(async () => {
    await t.app.close();
  });

  it('returns 429 after too many login attempts from one client', async () => {
    const attempt = () =>
      request(t.app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email: 'nobody@example.test', password: 'wrong password' });

    const statuses: number[] = [];
    for (let i = 0; i < 4; i++) {
      statuses.push((await attempt()).status);
    }

    expect(statuses).toEqual([401, 401, 401, 429]);
  });

  it('does not rate-limit ordinary endpoints', async () => {
    for (let i = 0; i < 6; i++) {
      await request(t.app.getHttpServer()).get('/api/v1/health').expect(200);
    }
  });
});
