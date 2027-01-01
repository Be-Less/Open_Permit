import { INestApplicationContext } from '@nestjs/common';
import {
  JurisdictionLevel,
  OrganizationType,
  WorkType,
} from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AdminBootstrapService } from '../auth/admin-bootstrap.service';
import { AuthUser } from '../auth/auth-user';
import { AuthUserService } from '../auth/auth-user.service';
import { AuthService } from '../auth/auth.service';
import { ApprovalService } from '../approval/approval.service';
import { Clock } from '../common/clock/clock.service';
import { runAsActor } from '../common/request-context/request-context';
import { JurisdictionsService } from '../jurisdictions/jurisdictions.service';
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

const line = (...points: [number, number][]): WorkGeometry => ({
  type: 'LineString',
  coordinates: points,
});

/**
 * APPROXIMATE boundaries for the demonstration only: simple boxes in roughly
 * the right places in the Kathmandu Valley. Real deployments must load the
 * official boundaries (Survey Department / OpenStreetMap) through
 * PUT /organizations/:id/jurisdiction.
 */
const box = (w: number, s: number, e: number, n: number): WorkGeometry => ({
  type: 'Polygon',
  coordinates: [
    [
      [w, s],
      [e, s],
      [e, n],
      [w, n],
      [w, s],
    ],
  ],
});
const AREA = {
  budhanilkantha: box(85.345, 27.755, 85.395, 27.8),
  ward3: box(85.355, 27.765, 85.375, 27.78),
  tokha: box(85.3, 27.745, 85.345, 27.8),
  kathmandu: box(85.28, 27.67, 85.37, 27.745),
};

// Work sites (1 m of latitude is about 0.000009 degrees here).
const SITE = {
  waterPipeline: line([85.358, 27.77], [85.368, 27.77]), // Budhanilkantha, ward 3, ~1 km
  fibreCrossing: line([85.363, 27.768], [85.363, 27.772]), // crosses it
  cableParallel: line([85.3585, 27.770027], [85.3675, 27.770027]), // ~3 m north of it
  pipelineToTokha: line([85.338, 27.785], [85.352, 27.785]), // crosses into Tokha
  kathmanduConnections: line([85.32, 27.7], [85.323, 27.7]),
  kathmanduStreetLights: line([85.33, 27.705], [85.332, 27.705]),
  draftValveChamber: line([85.37, 27.79], [85.373, 27.79]),
};

/**
 * Fills an empty database with a realistic demonstration set in the
 * Kathmandu Valley: municipalities with (approximate) boundaries, a ward,
 * utilities, a contractor, and permits at every stage, some of which clash.
 * Everything goes through the real services, so routing, audit trails,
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
  const jurisdictions = app.get(JurisdictionsService);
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

  // --- administrator, organizations and boundaries ----------------------------
  const adminUser = await app.get(AdminBootstrapService).createAdmin({
    email: 'admin@openpermit.demo',
    name: 'Asha Admin',
    password,
  });
  const admin = await load(adminUser.id);

  const org = await as(admin, async () => {
    const create = (name: string, code: string, type: OrganizationType) =>
      organizations.create({ name, code, type });
    const created = {
      water: await create(
        'Kathmandu Upatyaka Khanepani Limited',
        'KUKL',
        OrganizationType.UTILITY_PROVIDER,
      ),
      telecom: await create(
        'Nepal Telecom',
        'NTC',
        OrganizationType.UTILITY_PROVIDER,
      ),
      electricity: await create(
        'Nepal Electricity Authority',
        'NEA',
        OrganizationType.UTILITY_PROVIDER,
      ),
      budhanilkantha: await create(
        'Budhanilkantha Municipality',
        'BUDHANILKANTHA',
        OrganizationType.AUTHORITY,
      ),
      ward3: await create(
        'Budhanilkantha Municipality, Ward No. 3',
        'BUDHANILKANTHA-W3',
        OrganizationType.AUTHORITY,
      ),
      tokha: await create(
        'Tokha Municipality',
        'TOKHA',
        OrganizationType.AUTHORITY,
      ),
      kathmandu: await create(
        'Kathmandu Metropolitan City',
        'KMC',
        OrganizationType.AUTHORITY,
      ),
      builders: await create(
        'Himal Builders Pvt. Ltd.',
        'HIMAL',
        OrganizationType.CONTRACTOR,
      ),
    };
    const { MUNICIPALITY, WARD } = JurisdictionLevel;
    await jurisdictions.setJurisdiction(created.budhanilkantha.id, {
      level: MUNICIPALITY,
      area: AREA.budhanilkantha,
    });
    await jurisdictions.setJurisdiction(created.tokha.id, {
      level: MUNICIPALITY,
      area: AREA.tokha,
    });
    await jurisdictions.setJurisdiction(created.kathmandu.id, {
      level: MUNICIPALITY,
      area: AREA.kathmandu,
    });
    await jurisdictions.setJurisdiction(created.ward3.id, {
      level: WARD,
      area: AREA.ward3,
      parentOrganizationId: created.budhanilkantha.id,
    });
    return created;
  });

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
  const budhanilkantha = await registerAndApprove(
    'Hari Karki',
    'budhanilkantha@openpermit.demo',
    org.budhanilkantha.id,
  );
  const ward3 = await registerAndApprove(
    'Maya Tamang',
    'ward3@openpermit.demo',
    org.ward3.id,
  );
  // Tokha's reviewer decides nothing in the demo: approving the pipeline
  // into Tokha is left for whoever tries it.
  await registerAndApprove(
    'Suresh Adhikari',
    'tokha@openpermit.demo',
    org.tokha.id,
  );
  const kathmandu = await registerAndApprove(
    'Anita Shrestha',
    'kathmandu@openpermit.demo',
    org.kathmandu.id,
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
    municipality: string,
    geometry: WorkGeometry,
    startDate: string,
    endDate: string,
  ) =>
    as(actor, () =>
      permits.create(actor, {
        projectName,
        workType,
        roadName,
        municipality,
        startDate,
        endDate,
        geometries: [{ geometry }],
      }),
    );

  // Khanepani's pipeline in Budhanilkantha: the municipality approves, ward 3
  // is informed. Nepal Telecom and NEA plan work on the same road at the same
  // time, which OpenPermit flags.
  const pipeline = await newPermit(
    water,
    'Drinking water pipeline, Budhanilkantha',
    WorkType.WATER_SUPPLY,
    'Budhanilkantha Road (near Narayanthan)',
    'Budhanilkantha Municipality',
    SITE.waterPipeline,
    inDays(7),
    inDays(21),
  );
  await as(water, () => approval.submit(water, pipeline.id));

  const fibre = await newPermit(
    telecom,
    'Fibre duct crossing',
    WorkType.TELECOM,
    'Budhanilkantha Road (near Narayanthan)',
    'Budhanilkantha Municipality',
    SITE.fibreCrossing,
    inDays(10),
    inDays(25),
  );
  await as(telecom, () => approval.submit(telecom, fibre.id));
  // The other department responds on the water permit.
  await as(telecom, () =>
    approval.addComment(telecom, pipeline.id, {
      body: 'Nepal Telecom can lay its fibre duct in the open water trench. Please share the excavation dates.',
    }),
  );

  const cable = await newPermit(
    electricity,
    'Underground 11 kV cable',
    WorkType.ELECTRICITY,
    'Budhanilkantha Road (near Narayanthan)',
    'Budhanilkantha Municipality',
    SITE.cableParallel,
    inDays(14),
    inDays(30),
  );
  await as(electricity, () => approval.submit(electricity, cable.id));
  await as(budhanilkantha, () =>
    approval.startReview(budhanilkantha, pipeline.id),
  );
  await as(ward3, () =>
    approval.addComment(ward3, pipeline.id, {
      body: 'Ward 3: please keep the school entrance open between 9 and 10 am.',
    }),
  );

  // A pipeline crossing from Budhanilkantha into Tokha: both municipalities
  // must approve. Budhanilkantha has; Tokha has not yet.
  const toTokha = await newPermit(
    water,
    'Pipeline extension to Tokha',
    WorkType.WATER_SUPPLY,
    'Tokha - Budhanilkantha link road',
    'Budhanilkantha / Tokha',
    SITE.pipelineToTokha,
    inDays(20),
    inDays(35),
  );
  await as(water, () => approval.submit(water, toTokha.id));
  await as(budhanilkantha, () =>
    approval.startReview(budhanilkantha, toTokha.id),
  );
  await as(budhanilkantha, () =>
    approval.approve(budhanilkantha, toTokha.id, {
      comments: 'Approved for the Budhanilkantha section.',
    }),
  );

  // Approved and under way in Kathmandu, with a contractor reporting progress.
  const connections = await newPermit(
    water,
    'New Baneshwor service connections',
    WorkType.WATER_SUPPLY,
    'New Baneshwor Road',
    'Kathmandu Metropolitan City',
    SITE.kathmanduConnections,
    today,
    inDays(14),
  );
  await as(water, () => approval.submit(water, connections.id));
  await as(kathmandu, () => approval.startReview(kathmandu, connections.id));
  await as(kathmandu, () =>
    approval.approve(kathmandu, connections.id, {
      conditions: 'Work between 20:00 and 06:00 only. Keep one lane open.',
    }),
  );
  const connectionsProject = await prisma.project.findUniqueOrThrow({
    where: { permitId: connections.id },
  });
  await as(water, () =>
    projects.assignContractor(water, connectionsProject.id, {
      contractorOrganizationId: org.builders.id,
    }),
  );
  await as(contractor, () =>
    projects.startWork(contractor, connectionsProject.id, {}),
  );
  await as(contractor, () =>
    projects.updateProgress(contractor, connectionsProject.id, {
      progressPercent: 40,
      note: 'Trench open on the north side; 12 of 30 connections done.',
    }),
  );

  // A finished job in Kathmandu with verified road restoration.
  const streetLights = await newPermit(
    electricity,
    'Street light cabling',
    WorkType.ELECTRICITY,
    'Tinkune Chowk',
    'Kathmandu Metropolitan City',
    SITE.kathmanduStreetLights,
    today,
    inDays(5),
  );
  await as(electricity, () => approval.submit(electricity, streetLights.id));
  await as(kathmandu, () => approval.startReview(kathmandu, streetLights.id));
  await as(kathmandu, () => approval.approve(kathmandu, streetLights.id, {}));
  const lightsProject = await prisma.project.findUniqueOrThrow({
    where: { permitId: streetLights.id },
  });
  await as(electricity, () =>
    projects.assignContractor(electricity, lightsProject.id, {
      contractorOrganizationId: org.builders.id,
    }),
  );
  await as(contractor, () =>
    projects.startWork(contractor, lightsProject.id, {}),
  );
  await as(contractor, () =>
    projects.complete(contractor, lightsProject.id, {
      restorationCompletedAt: today,
      restorationNotes: 'Cable trench backfilled and footpath tiles relaid.',
    }),
  );
  await as(kathmandu, () =>
    projects.verifyRestoration(kathmandu, lightsProject.id, {
      notes: 'Inspected: footpath level and complete.',
    }),
  );

  // A draft that has not been sent yet.
  await newPermit(
    water,
    'Valve chamber upgrade',
    WorkType.WATER_SUPPLY,
    'Budhanilkantha Temple Road',
    'Budhanilkantha Municipality',
    SITE.draftValveChamber,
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
        email: 'water@openpermit.demo',
        role: 'Utility',
        organization: 'KUKL (Khanepani)',
        note: 'Applies for pipelines; one clashes with other work',
      },
      {
        email: 'telecom@openpermit.demo',
        role: 'Utility',
        organization: 'Nepal Telecom',
        note: 'Working at the same spot; has responded',
      },
      {
        email: 'electricity@openpermit.demo',
        role: 'Utility',
        organization: 'Nepal Electricity Authority',
        note: 'Cable 3 m from the water pipeline',
      },
      {
        email: 'budhanilkantha@openpermit.demo',
        role: 'Municipality',
        organization: 'Budhanilkantha Municipality',
        note: 'Approves work in Budhanilkantha',
      },
      {
        email: 'ward3@openpermit.demo',
        role: 'Ward office',
        organization: 'Budhanilkantha Ward No. 3',
        note: 'Informed; can respond, cannot approve',
      },
      {
        email: 'tokha@openpermit.demo',
        role: 'Municipality',
        organization: 'Tokha Municipality',
        note: 'Must also approve the pipeline into Tokha',
      },
      {
        email: 'kathmandu@openpermit.demo',
        role: 'Municipality',
        organization: 'Kathmandu Metropolitan City',
        note: 'Approved jobs under way in Kathmandu',
      },
      {
        email: 'contractor@openpermit.demo',
        role: 'Contractor',
        organization: 'Himal Builders',
        note: 'Reports progress on assigned jobs',
      },
      {
        email: 'admin@openpermit.demo',
        role: 'Administrator',
        organization: 'OpenPermit',
        note: 'Approves new users, manages offices and boundaries',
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
