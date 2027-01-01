import request from 'supertest';
import { AdminBootstrapService } from '../src/auth/admin-bootstrap.service';
import { lineGeoJson } from './setup/geometry';
import { createTestApp, TestApp } from './setup/test-app';
import { truncateAll } from './setup/test-prisma';

/**
 * The whole "Dig Once, Restore Once" story, driven only through the public
 * API with real logins: nothing is set up directly in the database except
 * the first administrator (which is how a real deployment starts too).
 */
describe('Scenario: two utilities, one road (e2e)', () => {
  let t: TestApp;
  const PASSWORD = 'correct horse battery staple';
  const http = () => request(t.app.getHttpServer());

  beforeAll(async () => {
    // "Today" is the first day of the water main's permitted period.
    t = await createTestApp({ today: '2027-03-01' });
    await truncateAll(t.prisma);
  });

  afterAll(async () => {
    await t.app.close();
  });

  async function login(email: string): Promise<string> {
    const res = await http()
      .post('/api/v1/auth/login')
      .send({ email, password: PASSWORD })
      .expect(200);
    return res.body.accessToken;
  }

  /** Authenticated request helpers for a token. */
  const as = (token: string) => ({
    get: (url: string) =>
      http().get(url).set('Authorization', `Bearer ${token}`),
    post: (url: string, body: object = {}) =>
      http().post(url).set('Authorization', `Bearer ${token}`).send(body),
    patch: (url: string, body: object) =>
      http().patch(url).set('Authorization', `Bearer ${token}`).send(body),
    put: (url: string, body: object) =>
      http().put(url).set('Authorization', `Bearer ${token}`).send(body),
  });

  it('runs from registration to verified road restoration', async () => {
    // 1. The platform starts with one administrator (npm run admin:create).
    await t.app.get(AdminBootstrapService).createAdmin({
      email: 'admin@city.example',
      name: 'Admin',
      password: PASSWORD,
    });
    const admin = as(await login('admin@city.example'));

    // 2. The administrator registers the organizations.
    const org = async (name: string, code: string, type: string) =>
      (
        await admin
          .post('/api/v1/organizations', { name, code, type })
          .expect(201)
      ).body.id as string;
    const waterOrg = await org('City Water Board', 'WATER', 'UTILITY_PROVIDER');
    const telecomOrg = await org('City Telecom', 'TEL', 'UTILITY_PROVIDER');
    const cityOrg = await org('City Municipality', 'CITY', 'AUTHORITY');
    // The city's boundary decides which applications it approves.
    await admin
      .put(`/api/v1/organizations/${cityOrg}/jurisdiction`, {
        level: 'MUNICIPALITY',
        area: {
          type: 'Polygon',
          coordinates: [
            [
              [85.2, 27.6],
              [85.5, 27.6],
              [85.5, 27.8],
              [85.2, 27.8],
              [85.2, 27.6],
            ],
          ],
        },
      })
      .expect(200);
    const builderOrg = await org('Road Builders Ltd', 'RBL', 'CONTRACTOR');

    // 3. Staff register themselves; the administrator approves each request.
    const people = [
      ['water@city.example', waterOrg],
      ['telecom@city.example', telecomOrg],
      ['reviewer@city.example', cityOrg],
      ['builder@city.example', builderOrg],
    ] as const;
    for (const [email, organizationId] of people) {
      await http()
        .post('/api/v1/auth/register')
        .send({
          name: email.split('@')[0],
          email,
          password: PASSWORD,
          organizationId,
        })
        .expect(201);
      // Cannot sign in before approval.
      await http()
        .post('/api/v1/auth/login')
        .send({ email, password: PASSWORD })
        .expect(403);
    }
    const requests = await admin
      .get('/api/v1/notifications?type=MEMBERSHIP_REQUESTED')
      .expect(200);
    expect(requests.body.meta.total).toBe(4);
    for (const note of requests.body.data) {
      await admin
        .patch(`/api/v1/memberships/${note.payload.membershipId}`, {
          status: 'ACTIVE',
        })
        .expect(200);
    }

    const water = as(await login('water@city.example'));
    const telecom = as(await login('telecom@city.example'));
    const reviewer = as(await login('reviewer@city.example'));
    const builder = as(await login('builder@city.example'));

    // 4. Telecom already has a fibre permit on the road, sent for review.
    const fibre = (
      await telecom
        .post('/api/v1/permits', {
          projectName: 'Fibre duct',
          workType: 'TELECOM',
          roadName: 'Main Street',
          startDate: '2027-03-05',
          endDate: '2027-03-20',
          geometries: [{ geometry: lineGeoJson([50, -20], [50, 20]) }],
        })
        .expect(201)
    ).body;
    await telecom.post(`/api/v1/permits/${fibre.id}/submit`).expect(200);

    // 5. The water board plans a main along the same street. Before saving,
    //    a preview shows it would clash with the fibre work.
    const route = lineGeoJson([0, 0], [100, 0]);
    const preview = await water
      .post('/api/v1/conflicts/check', {
        startDate: '2027-03-01',
        endDate: '2027-03-15',
        geometries: [{ geometry: route }],
      })
      .expect(200);
    expect(preview.body.conflicts[0]).toMatchObject({
      severity: 'CRITICAL',
      otherPermit: { id: fibre.id },
    });

    const main = (
      await water
        .post('/api/v1/permits', {
          projectName: 'Water main replacement',
          workType: 'WATER_SUPPLY',
          roadName: 'Main Street',
          startDate: '2027-03-01',
          endDate: '2027-03-15',
          geometries: [{ geometry: route }],
        })
        .expect(201)
    ).body;
    const submitted = await water
      .post(`/api/v1/permits/${main.id}/submit`)
      .expect(200);
    expect(submitted.body.conflicts).toHaveLength(1);
    const conflictId = submitted.body.conflicts[0].id;

    // 6. Both sides and the reviewer are told about the conflict.
    const telecomInbox = await telecom
      .get('/api/v1/notifications?type=CONFLICT_DETECTED')
      .expect(200);
    expect(telecomInbox.body.meta.total).toBe(1);
    const reviewerInbox = await reviewer
      .get('/api/v1/notifications')
      .expect(200);
    expect(
      reviewerInbox.body.data.map((n: { type: string }) => n.type),
    ).toEqual(
      expect.arrayContaining(['PERMIT_SUBMITTED', 'CONFLICT_DETECTED']),
    );

    // 7. The reviewer cannot approve while the critical conflict is open...
    await reviewer.post(`/api/v1/permits/${main.id}/start-review`).expect(200);
    await reviewer.post(`/api/v1/permits/${main.id}/approve`).expect(409);

    // ...coordinates the utilities (dig once: telecom lays its duct in the
    // water trench), records the outcome, and approves.
    await reviewer
      .patch(`/api/v1/conflicts/${conflictId}`, {
        status: 'RESOLVED',
        resolutionNotes:
          'Telecom duct will be laid in the open water trench on 10-12 March.',
      })
      .expect(200);
    await reviewer
      .post(`/api/v1/permits/${main.id}/approve`, {
        conditions: 'Share the trench with City Telecom.',
      })
      .expect(200);

    // 8. The water board hires the builder, who does the work.
    const project = (
      await water
        .get(`/api/v1/projects?search=${main.permitNumber}`)
        .expect(200)
    ).body.data[0];
    await water
      .post(`/api/v1/projects/${project.id}/assignments`, {
        contractorOrganizationId: builderOrg,
      })
      .expect(201);
    const jobs = await builder.get('/api/v1/projects').expect(200);
    expect(jobs.body.data.map((p: { id: string }) => p.id)).toEqual([
      project.id,
    ]);

    // Work starts today (1 March), the first permitted day.
    const started = await builder
      .post(`/api/v1/projects/${project.id}/start`)
      .expect(200);
    expect(started.body.actualStartDate).toBe('2027-03-01');
    await builder
      .patch(`/api/v1/projects/${project.id}/progress`, {
        progressPercent: 50,
        note: 'Half the main laid',
      })
      .expect(200);
    await builder
      .post(`/api/v1/projects/${project.id}/complete`, {
        restorationCompletedAt: '2027-03-01',
        restorationNotes:
          'Trench backfilled and the street resurfaced once, for both utilities.',
      })
      .expect(200);

    // 9. The city inspects and verifies the restoration.
    const verified = await reviewer
      .post(`/api/v1/projects/${project.id}/verify-restoration`, {
        notes: 'Surface inspected.',
      })
      .expect(200);
    expect(verified.body).toMatchObject({
      restorationStatus: 'VERIFIED',
      permit: { status: 'COMPLETED' },
    });

    // 10. The full history is on record.
    const history = await water
      .get(`/api/v1/permits/${main.id}/history`)
      .expect(200);
    expect(
      history.body.statusHistory.map((h: { toStatus: string }) => h.toStatus),
    ).toEqual([
      'DRAFT',
      'SUBMITTED',
      'UNDER_REVIEW',
      'APPROVED',
      'IN_PROGRESS',
      'COMPLETED',
    ]);
    const audit = await admin
      .get(`/api/v1/audit-logs?entityId=${main.id}`)
      .expect(200);
    expect(audit.body.meta.total).toBeGreaterThanOrEqual(6);
    const waterInbox = await water.get('/api/v1/notifications').expect(200);
    expect(waterInbox.body.unreadCount).toBeGreaterThanOrEqual(5);
  });
});
