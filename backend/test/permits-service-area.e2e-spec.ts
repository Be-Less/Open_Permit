import './setup/nepal-service-area'; // must stay first
import { OrganizationType } from '../src/generated/prisma/client';
import { createMember } from './setup/factories';
import { createTestApp, TestApp } from './setup/test-app';
import { truncateAll } from './setup/test-prisma';

describe('Permits with SERVICE_AREA_BBOX (e2e)', () => {
  let t: TestApp;
  let userId: string;

  const permitWith = (coordinates: number[][]) => ({
    projectName: 'Service area check',
    workType: 'TELECOM',
    roadName: 'Ring Road',
    startDate: '2027-03-01',
    endDate: '2027-03-02',
    geometries: [{ geometry: { type: 'LineString', coordinates } }],
  });

  beforeAll(async () => {
    t = await createTestApp();
  });

  afterAll(async () => {
    await t.app.close();
  });

  beforeEach(async () => {
    await truncateAll(t.prisma);
    userId = (await createMember(t.prisma, OrganizationType.UTILITY_PROVIDER))
      .user.id;
  });

  it('accepts geometries inside the service area', async () => {
    await t
      .as(userId)
      .post('/api/v1/permits')
      .send(
        permitWith([
          [85.324, 27.7172],
          [85.325, 27.7172],
        ]),
      )
      .expect(201);
  });

  it('rejects swapped latitude/longitude (Kathmandu entered as lat 85, lon 27)', async () => {
    const res = await t
      .as(userId)
      .post('/api/v1/permits')
      .send(
        permitWith([
          [27.7172, 85.324],
          [27.7172, 85.325],
        ]),
      )
      .expect(400);

    expect(res.body.message).toEqual([
      'geometries[0].geometry: geometry lies outside the service area (check longitude/latitude order)',
    ]);
  });
});
