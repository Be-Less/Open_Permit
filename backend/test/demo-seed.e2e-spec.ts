import request from 'supertest';
import { seedDemoData } from '../src/seed/demo-seed';
import { createTestApp, TestApp } from './setup/test-app';
import { truncateAll } from './setup/test-prisma';

const PASSWORD = 'demo password for tests';

describe('Demo data (npm run db:seed)', () => {
  let t: TestApp;
  let summary: Awaited<ReturnType<typeof seedDemoData>>;

  const login = async (email: string) => {
    const res = await request(t.app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password: PASSWORD });
    return res;
  };

  beforeAll(async () => {
    t = await createTestApp();
    await truncateAll(t.prisma);
    summary = await seedDemoData(t.app, PASSWORD);
  }, 120_000);

  afterAll(async () => {
    await t.app.close();
  });

  it('creates permits in every stage of the lifecycle', () => {
    expect(summary.permits.map((p) => p.status).sort()).toEqual(
      [
        'COMPLETED',
        'DRAFT',
        'IN_PROGRESS',
        'SUBMITTED',
        'SUBMITTED',
        'UNDER_REVIEW',
        'UNDER_REVIEW',
      ].sort(),
    );
  });

  it('routes each permit to the municipality it is in', async () => {
    const routed = await t.prisma.permitAuthority.findMany({
      include: {
        permit: { select: { projectName: true } },
        organization: { select: { name: true } },
      },
    });
    const to = (project: string) =>
      routed
        .filter((r) => r.permit.projectName === project)
        .map(
          (r) => `${r.organization.name} (${r.responsibility}, ${r.decision})`,
        )
        .sort();

    expect(to('Drinking water pipeline, Budhanilkantha')).toEqual([
      'Budhanilkantha Municipality (APPROVAL, PENDING)',
      'Budhanilkantha Municipality, Ward No. 3 (NOTIFICATION, PENDING)',
    ]);
    // Crossing into Tokha: Budhanilkantha has approved, Tokha still to decide.
    expect(to('Pipeline extension to Tokha')).toEqual([
      'Budhanilkantha Municipality (APPROVAL, APPROVED)',
      'Tokha Municipality (APPROVAL, PENDING)',
    ]);
    expect(to('New Baneshwor service connections')).toEqual([
      'Kathmandu Metropolitan City (APPROVAL, APPROVED)',
    ]);
  });

  it('includes responses from the other department and the ward', async () => {
    const notes = await t.prisma.permitComment.findMany({
      include: { organization: { select: { name: true } } },
    });
    expect(notes.map((n) => n.organization.name).sort()).toEqual([
      'Budhanilkantha Municipality, Ward No. 3',
      'Nepal Telecom',
    ]);
  });

  it('produces real conflicts, including a CRITICAL one that blocks approval', async () => {
    expect(summary.conflicts).toBeGreaterThanOrEqual(2);
    const severities = (await t.prisma.conflict.findMany()).map(
      (c) => c.severity,
    );
    expect(severities).toContain('CRITICAL');
    expect(severities).toContain('WARNING');
  });

  it('every active demo account can sign in; the pending one cannot', async () => {
    for (const account of summary.accounts.filter(
      (a) => a.role !== '(pending)',
    )) {
      expect({
        email: account.email,
        status: (await login(account.email)).status,
      }).toEqual({
        email: account.email,
        status: 200,
      });
    }
    expect((await login('newcomer@openpermit.demo')).status).toBe(403);
  });

  it('attributes audit entries to the demo users, as real use would', async () => {
    const statusChanges = await t.prisma.auditLog.findMany({
      where: { action: 'permit.status_changed' },
    });
    expect(statusChanges.length).toBeGreaterThan(5);
    expect(statusChanges.every((log) => log.actorId !== null)).toBe(true);
  });

  it('leaves notifications for the demo users to find', async () => {
    const reviewer = await t.prisma.user.findUniqueOrThrow({
      where: { email: 'budhanilkantha@openpermit.demo' },
    });
    const types = (
      await t.prisma.notification.findMany({ where: { userId: reviewer.id } })
    ).map((n) => n.type);
    expect(types).toContain('PERMIT_SUBMITTED');
    expect(types).toContain('CONFLICT_DETECTED');
  });

  it('refuses to run on a database that already has data', async () => {
    await expect(seedDemoData(t.app, PASSWORD)).rejects.toThrow(
      /empty database/,
    );
  });
});
