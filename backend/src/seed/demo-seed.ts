import { INestApplicationContext } from '@nestjs/common';
import { OrganizationType, WorkType } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AdminBootstrapService } from '../auth/admin-bootstrap.service';
import { AuthUser } from '../auth/auth-user';
import { AuthUserService } from '../auth/auth-user.service';
import { AuthService } from '../auth/auth.service';
import { ApprovalService } from '../approval/approval.service';
import { Clock } from '../common/clock/clock.service';
import { runAsActor } from '../common/request-context/request-context';
import { MembershipsService } from '../memberships/memberships.service';
import { OrganizationsService } from '../organizations/organizations.service';
import { PermitsService } from '../permits/permits.service';
import { ProjectsService } from '../projects/projects.service';
import { addDays } from '../scheduling/work-periods';
import type { WorkGeometry } from '../spatial/work-geometry';

export interface DemoAccount {
  email: string;
  role: string;
  organization: string;
  note: string;
}

export interface DemoSummary {
  password: string;
  accounts: DemoAccount[];
  permits: { permitNumber: string; projectName: string; status: string }[];
  conflicts: number;
}

/** A straight line at a fixed latitude, or a north-south line at a fixed longitude. */
const line = (...points: [number, number][]): WorkGeometry => ({
  type: 'LineString',
  coordinates: points,
});

// Around Baneshwor / Tinkune on the Kathmandu Ring Road. 1 m of latitude is
// about 0.000009 degrees here.
const RING_ROAD = line([85.34, 27.69], [85.345, 27.69]); // ~490 m east-west
const FIBRE_CROSSING = line([85.3425, 27.689], [85.3425, 27.691]); // crosses it
const CABLE_PARALLEL = line([85.3405, 27.690027], [85.3445, 27.690027]); // ~3 m north
const NEW_BANESHWOR = line([85.335, 27.6965], [85.338, 27.6965]);
const TINKUNE = line([85.347, 27.686], [85.349, 27.686]);
const KOTESHWOR_DRAFT = line([85.35, 27.679], [85.352, 27.6795]);

/**
 * Fills an empty database with a realistic demonstration: organizations,
 * users of every role, and permits at different stages, some of which
 * conflict. Everything goes through the real services, so audit trails,
 * status history, conflicts and notifications are exactly what real use
 * would produce.
 */
export async function seedDemoData(
  app: INestApplicationContext,
  password: string,
): Promise<DemoSummary> {
  const prisma = app.get(PrismaService);
  if ((await prisma.user.count()) > 0) {
    throw new Error(
      'The database already contains users. Demo data can only be loaded into an empty database.',
    );
  }

  const clock = app.get(Clock);
  const authUsers = app.get(AuthUserService);
  const auth = app.get(AuthService);
  const memberships = app.get(MembershipsService);
  const organizations = app.get(OrganizationsService);
  const permits = app.get(PermitsService);
  const approval = app.get(ApprovalService);
  const projects = app.get(ProjectsService);

  const today = clock.today();
  const inDays = (days: number) => addDays(today, days);
  const load = async (userId: string): Promise<AuthUser> => {
    const user = await authUsers.load(userId);
    if (!user) throw new Error(`Demo user ${userId} is not active`);
    return user;
  };
  const as = <T>(user: AuthUser, work: () => Promise<T>) =>
    runAsActor(user, work, 'openpermit-demo-seed');

  // --- administrator and organizations ---------------------------------------
  const adminUser = await app.get(AdminBootstrapService).createAdmin({
    email: 'admin@openpermit.demo',
    name: 'Asha Admin',
    password,
  });
  const admin = await load(adminUser.id);

  const org = await as(admin, async () => ({
    water: await organizations.create({
      name: 'Kathmandu Upatyaka Khanepani Limited',
      code: 'KUKL',
      type: OrganizationType.UTILITY_PROVIDER,
      contactEmail: 'permits@kukl.demo',
    }),
    telecom: await organizations.create({
      name: 'Nepal Telecom',
      code: 'NTC',
      type: OrganizationType.UTILITY_PROVIDER,
    }),
    electricity: await organizations.create({
      name: 'Nepal Electricity Authority',
      code: 'NEA',
      type: OrganizationType.UTILITY_PROVIDER,
    }),
    city: await organizations.create({
      name: 'Kathmandu Metropolitan City',
      code: 'KMC',
      type: OrganizationType.AUTHORITY,
    }),
    builders: await organizations.create({
      name: 'Himal Builders Pvt. Ltd.',
      code: 'HIMAL',
      type: OrganizationType.CONTRACTOR,
    }),
  }));

  // --- users: registered, then approved by the administrator -----------------
  async function registerAndApprove(
    name: string,
    email: string,
    organizationId: string,
  ) {
    const { user } = await auth.register({
      name,
      email,
      password,
      organizationId,
    });
    const request = await prisma.organizationMembership.findFirstOrThrow({
      where: { userId: user.id, organizationId },
    });
    await as(admin, () =>
      memberships.update(admin, request.id, { status: 'ACTIVE' }),
    );
    return load(user.id);
  }

  const water = await registerAndApprove(
    'Sita Sharma',
    'water@openpermit.demo',
    org.water.id,
  );
  const telecom = await registerAndApprove(
    'Ram Thapa',
    'telecom@openpermit.demo',
    org.telecom.id,
  );
  const electricity = await registerAndApprove(
    'Gita Gurung',
    'electricity@openpermit.demo',
    org.electricity.id,
  );
  const reviewer = await registerAndApprove(
    'Hari Karki',
    'reviewer@openpermit.demo',
    org.city.id,
  );
  const contractor = await registerAndApprove(
    'Bikash Tamang',
    'contractor@openpermit.demo',
    org.builders.id,
  );
  // Left waiting so the administrator has a request to approve.
  await auth.register({
    name: 'Nabin Shrestha',
    email: 'newcomer@openpermit.demo',
    password,
    organizationId: org.telecom.id,
  });

  // --- permits ----------------------------------------------------------------
  const newPermit = (
    actor: AuthUser,
    projectName: string,
    workType: WorkType,
    roadName: string,
    geometry: WorkGeometry,
    startDate: string,
    endDate: string,
  ) =>
    as(actor, () =>
      permits.create(actor, {
        projectName,
        workType,
        roadName,
        municipality: 'Kathmandu Metropolitan City',
        startDate,
        endDate,
        geometries: [{ geometry }],
      }),
    );

  // Three utilities planning work on the same stretch in the same weeks:
  // the situation OpenPermit exists to catch.
  const waterMain = await newPermit(
    water,
    'Ring Road water main replacement',
    WorkType.WATER_SUPPLY,
    'Ring Road (Baneshwor - Tinkune)',
    RING_ROAD,
    inDays(7),
    inDays(21),
  );
  await as(water, () => approval.submit(water, waterMain.id));

  const fibre = await newPermit(
    telecom,
    'Fibre duct crossing at Baneshwor',
    WorkType.TELECOM,
    'Ring Road (Baneshwor)',
    FIBRE_CROSSING,
    inDays(10),
    inDays(25),
  );
  await as(telecom, () => approval.submit(telecom, fibre.id));

  const cable = await newPermit(
    electricity,
    'Underground 11 kV cable',
    WorkType.ELECTRICITY,
    'Ring Road (Baneshwor - Tinkune)',
    CABLE_PARALLEL,
    inDays(14),
    inDays(30),
  );
  await as(electricity, () => approval.submit(electricity, cable.id));
  await as(reviewer, () => approval.startReview(reviewer, waterMain.id));

  // Approved and under way, with a contractor reporting progress.
  const inProgress = await newPermit(
    water,
    'New Baneshwor service connections',
    WorkType.WATER_SUPPLY,
    'New Baneshwor Road',
    NEW_BANESHWOR,
    today,
    inDays(14),
  );
  await as(water, () => approval.submit(water, inProgress.id));
  await as(reviewer, () => approval.startReview(reviewer, inProgress.id));
  await as(reviewer, () =>
    approval.approve(reviewer, inProgress.id, {
      conditions: 'Work between 20:00 and 06:00 only. Keep one lane open.',
    }),
  );
  const inProgressProject = await prisma.project.findUniqueOrThrow({
    where: { permitId: inProgress.id },
  });
  await as(water, () =>
    projects.assignContractor(water, inProgressProject.id, {
      contractorOrganizationId: org.builders.id,
    }),
  );
  await as(contractor, () =>
    projects.startWork(contractor, inProgressProject.id, {}),
  );
  await as(contractor, () =>
    projects.updateProgress(contractor, inProgressProject.id, {
      progressPercent: 40,
      note: 'Trench open on the north side; 12 of 30 connections done.',
    }),
  );

  // A finished job with verified road restoration.
  const finished = await newPermit(
    electricity,
    'Tinkune street light cabling',
    WorkType.ELECTRICITY,
    'Tinkune Chowk',
    TINKUNE,
    today,
    inDays(5),
  );
  await as(electricity, () => approval.submit(electricity, finished.id));
  await as(reviewer, () => approval.startReview(reviewer, finished.id));
  await as(reviewer, () => approval.approve(reviewer, finished.id, {}));
  const finishedProject = await prisma.project.findUniqueOrThrow({
    where: { permitId: finished.id },
  });
  await as(electricity, () =>
    projects.assignContractor(electricity, finishedProject.id, {
      contractorOrganizationId: org.builders.id,
    }),
  );
  await as(contractor, () =>
    projects.startWork(contractor, finishedProject.id, {}),
  );
  await as(contractor, () =>
    projects.complete(contractor, finishedProject.id, {
      restorationCompletedAt: today,
      restorationNotes: 'Cable trench backfilled and footpath tiles relaid.',
    }),
  );
  await as(reviewer, () =>
    projects.verifyRestoration(reviewer, finishedProject.id, {
      notes: 'Inspected: footpath level and complete.',
    }),
  );

  // A draft that has not been sent yet.
  await newPermit(
    water,
    'Koteshwor valve chamber upgrade',
    WorkType.WATER_SUPPLY,
    'Koteshwor - Jadibuti Road',
    KOTESHWOR_DRAFT,
    inDays(30),
    inDays(40),
  );

  const allPermits = await prisma.permit.findMany({
    select: { permitNumber: true, projectName: true, status: true },
    orderBy: { permitNumber: 'asc' },
  });

  return {
    password,
    accounts: [
      {
        email: 'admin@openpermit.demo',
        role: 'ADMIN',
        organization: 'OpenPermit Platform',
        note: 'Approve join requests, manage organizations',
      },
      {
        email: 'water@openpermit.demo',
        role: 'UTILITY_PROVIDER',
        organization: 'KUKL (water)',
        note: 'Has permits in every stage',
      },
      {
        email: 'telecom@openpermit.demo',
        role: 'UTILITY_PROVIDER',
        organization: 'Nepal Telecom',
        note: 'Fibre permit that conflicts with the water main',
      },
      {
        email: 'electricity@openpermit.demo',
        role: 'UTILITY_PROVIDER',
        organization: 'Nepal Electricity Authority',
        note: 'Cable running 3 m from the water main',
      },
      {
        email: 'reviewer@openpermit.demo',
        role: 'AUTHORITY',
        organization: 'Kathmandu Metropolitan City',
        note: 'Review and approve permits',
      },
      {
        email: 'contractor@openpermit.demo',
        role: 'CONTRACTOR',
        organization: 'Himal Builders',
        note: 'Reports progress on assigned jobs',
      },
      {
        email: 'newcomer@openpermit.demo',
        role: '(pending)',
        organization: 'Nepal Telecom',
        note: 'Cannot sign in until the admin approves',
      },
    ],
    permits: allPermits,
    conflicts: await prisma.conflict.count(),
  };
}
