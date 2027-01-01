import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  MembershipRole,
  NotificationType,
  OrganizationType,
  PermitStatus,
  Prisma,
  RestorationStatus,
} from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuthUser } from '../auth/auth-user';
import { AuditAction } from '../audit-logs/audit-actions';
import { diff } from '../audit-logs/audit-diff';
import { AuditLogService } from '../audit-logs/audit-log.service';
import { Clock } from '../common/clock/clock.service';
import { fromDbDate, toDbDate } from '../common/dates/calendar-date';
import {
  Paginated,
  paginated,
  toPrismaPage,
} from '../common/pagination/paginated';
import { ConflictsService } from '../conflicts/conflicts.service';
import { NotificationsService } from '../notifications/notifications.service';
import {
  canViewPermit,
  PermitAccessInfo,
  permitVisibilityWhere,
  workflowActorsFor,
} from '../permits/permit-access';
import { PermitWorkflowService } from '../permits/permit-workflow.service';
import { ProjectAction, ProjectDto } from './dto/project.dto';
import {
  AssignContractorDto,
  CompleteProjectDto,
  ListProjectsQueryDto,
  StartWorkDto,
  UpdateProgressDto,
  VerifyRestorationDto,
} from './dto/project-requests.dto';
import { availableProjectActions, checkProjectAction } from './project-rules';

const PROJECT_INCLUDE = {
  permit: {
    select: {
      id: true,
      permitNumber: true,
      projectName: true,
      status: true,
      workType: true,
      roadName: true,
      startDate: true,
      endDate: true,
      applicantOrganizationId: true,
      applicantOrganization: { select: { id: true, name: true } },
      authorities: { select: { organizationId: true, responsibility: true } },
    },
  },
  assignments: {
    select: {
      contractorOrganizationId: true,
      createdAt: true,
      contractorOrganization: { select: { name: true, code: true } },
      assignedBy: { select: { id: true, name: true } },
    },
    orderBy: { createdAt: 'asc' },
  },
} satisfies Prisma.ProjectInclude;

type ProjectRecord = Prisma.ProjectGetPayload<{
  include: typeof PROJECT_INCLUDE;
}>;
type Tx = Prisma.TransactionClient;

/** Project fields recorded in the audit log. */
const PROJECT_AUDIT_FIELDS = [
  'progressPercent',
  'actualStartDate',
  'actualEndDate',
  'restorationStatus',
  'restorationCompletedAt',
] as const;

const PROGRESS_HISTORY_LIMIT = 50;

function accessInfoOf(project: ProjectRecord): PermitAccessInfo {
  return {
    status: project.permit.status,
    applicantOrganizationId: project.permit.applicantOrganizationId,
    contractorOrganizationIds: project.assignments.map(
      (a) => a.contractorOrganizationId,
    ),
    authorities: project.permit.authorities,
  };
}

/**
 * Execution of approved permits: contractor assignment, start of work,
 * progress reports, completion with restoration details, and restoration
 * verification. Starting and completing work are permit transitions and go
 * through PermitWorkflowService like every other status change.
 */
@Injectable()
export class ProjectsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly workflow: PermitWorkflowService,
    private readonly conflicts: ConflictsService,
    private readonly audit: AuditLogService,
    private readonly clock: Clock,
    private readonly notifications: NotificationsService,
  ) {}

  async findAll(
    actor: AuthUser,
    query: ListProjectsQueryDto,
  ): Promise<Paginated<ProjectDto>> {
    const filters: Prisma.ProjectWhereInput[] = [
      { permit: permitVisibilityWhere(actor) },
    ];
    if (query.status) filters.push({ permit: { status: query.status } });
    if (query.restorationStatus)
      filters.push({ restorationStatus: query.restorationStatus });
    if (query.contractorOrganizationId) {
      filters.push({
        assignments: {
          some: { contractorOrganizationId: query.contractorOrganizationId },
        },
      });
    }
    if (query.search) {
      filters.push({
        permit: {
          OR: [
            { permitNumber: { contains: query.search, mode: 'insensitive' } },
            { projectName: { contains: query.search, mode: 'insensitive' } },
          ],
        },
      });
    }

    const where: Prisma.ProjectWhereInput = { AND: filters };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.project.findMany({
        where,
        include: PROJECT_INCLUDE,
        orderBy: [{ [query.sortBy]: query.sortOrder }, { id: 'asc' }],
        ...toPrismaPage(query),
      }),
      this.prisma.project.count({ where }),
    ]);
    return paginated(
      rows.map((row) => this.toDto(row)),
      total,
      query,
    );
  }

  async findOne(actor: AuthUser, id: string): Promise<ProjectDto> {
    const project = await this.loadVisible(actor, id);
    const updates = await this.prisma.projectProgressUpdate.findMany({
      where: { projectId: id },
      select: {
        progressPercent: true,
        note: true,
        createdAt: true,
        author: { select: { id: true, name: true } },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: PROGRESS_HISTORY_LIMIT,
    });

    const dto = this.toDto(project);
    dto.progressUpdates = updates;
    dto.availableActions = availableProjectActions(
      this.state(project),
      workflowActorsFor(actor, accessInfoOf(project)),
    );
    return dto;
  }

  async assignContractor(
    actor: AuthUser,
    id: string,
    dto: AssignContractorDto,
  ): Promise<ProjectDto> {
    const project = await this.loadForAction(actor, id, 'assignContractor');
    const contractor = await this.prisma.organization.findUnique({
      where: { id: dto.contractorOrganizationId },
    });
    if (
      !contractor ||
      contractor.type !== OrganizationType.CONTRACTOR ||
      !contractor.isActive
    ) {
      throw new BadRequestException(
        'contractorOrganizationId must refer to an active CONTRACTOR organization',
      );
    }

    await this.prisma.$transaction(async (tx) => {
      await this.lockAndRecheck(tx, actor, id, 'assignContractor');
      try {
        await tx.projectAssignment.create({
          data: {
            projectId: id,
            contractorOrganizationId: contractor.id,
            assignedById: actor.id,
          },
        });
      } catch (error) {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2002'
        ) {
          throw new ConflictException(
            `${contractor.name} is already assigned to this project`,
          );
        }
        throw error;
      }
      await this.audit.record(
        {
          action: AuditAction.ProjectContractorAssigned,
          entityType: 'project',
          entityId: id,
          metadata: {
            permitId: project.permitId,
            contractorOrganizationId: contractor.id,
            contractorName: contractor.name,
          },
        },
        tx,
      );
      await this.notifications.notify(tx, {
        recipientIds: await this.notifications.membersOf(
          tx,
          [contractor.id],
          [MembershipRole.CONTRACTOR],
        ),
        type: NotificationType.PROJECT_ASSIGNED,
        title: `${contractor.name} assigned to permit ${project.permit.permitNumber}`,
        body:
          `${project.permit.applicantOrganization.name} assigned your organization to ` +
          `"${project.permit.projectName}" on ${project.permit.roadName} ` +
          `(${fromDbDate(project.permit.startDate)} to ${fromDbDate(project.permit.endDate)}).`,
        payload: { projectId: id, permitId: project.permitId },
      });
    });
    return this.findOne(actor, id);
  }

  async removeContractor(
    actor: AuthUser,
    id: string,
    contractorOrganizationId: string,
  ): Promise<ProjectDto> {
    const project = await this.loadForAction(actor, id, 'removeContractor');
    await this.prisma.$transaction(async (tx) => {
      // Re-checked under the lock so concurrent removals cannot leave work
      // in progress without any contractor.
      await this.lockAndRecheck(tx, actor, id, 'removeContractor');
      const { count } = await tx.projectAssignment.deleteMany({
        where: { projectId: id, contractorOrganizationId },
      });
      if (count === 0) {
        throw new NotFoundException(
          'That organization is not assigned to this project',
        );
      }
      await this.audit.record(
        {
          action: AuditAction.ProjectContractorRemoved,
          entityType: 'project',
          entityId: id,
          metadata: { permitId: project.permitId, contractorOrganizationId },
        },
        tx,
      );
    });
    return this.findOne(actor, id);
  }

  /** APPROVED -> IN_PROGRESS, recording the actual start date. */
  async startWork(
    actor: AuthUser,
    id: string,
    dto: StartWorkDto,
  ): Promise<ProjectDto> {
    const project = await this.loadForAction(actor, id, 'startWork');
    const permit = await this.workflow.loadForAction(
      actor,
      project.permitId,
      'startWork',
    );

    const today = this.clock.today();
    const startDate = dto.actualStartDate ?? today;
    const permittedFrom = fromDbDate(permit.startDate);
    const permittedTo = fromDbDate(permit.endDate);
    if (startDate > today) {
      throw new BadRequestException('actualStartDate cannot be in the future');
    }
    if (startDate < permittedFrom || startDate > permittedTo) {
      throw new BadRequestException(
        `Work may only start within the permitted period ${permittedFrom} to ${permittedTo}`,
      );
    }

    await this.prisma.$transaction(async (tx) => {
      await this.lockAndRecheck(tx, actor, id, 'startWork');
      await this.workflow.transition(tx, actor, permit, 'startWork', null);
      await this.updateProject(tx, id, {
        actualStartDate: toDbDate(startDate),
      });
    });
    return this.findOne(actor, id);
  }

  async updateProgress(
    actor: AuthUser,
    id: string,
    dto: UpdateProgressDto,
  ): Promise<ProjectDto> {
    await this.loadForAction(actor, id, 'updateProgress');
    await this.prisma.$transaction(async (tx) => {
      const current = await this.lockAndRecheck(
        tx,
        actor,
        id,
        'updateProgress',
      );
      if (dto.progressPercent < current.progressPercent && !dto.note) {
        throw new BadRequestException(
          `Progress is going down from ${current.progressPercent}% to ${dto.progressPercent}%: a note explaining why is required`,
        );
      }

      await this.updateProject(tx, id, {
        progressPercent: dto.progressPercent,
        restorationStatus: dto.restorationStatus,
      });
      await tx.projectProgressUpdate.create({
        data: {
          projectId: id,
          authorId: actor.id,
          progressPercent: dto.progressPercent,
          note: dto.note,
        },
      });
      await this.notifyApplicant(
        tx,
        current,
        `Permit ${current.permit.permitNumber}: work is ${dto.progressPercent}% complete`,
        `Progress on "${current.permit.projectName}" was reported at ${dto.progressPercent}%` +
          (dto.note ? `: ${dto.note}` : '.'),
      );
    });
    return this.findOne(actor, id);
  }

  /**
   * IN_PROGRESS -> COMPLETED with restoration details. The permit stops
   * occupying the road, so its open conflicts are cleared.
   */
  async complete(
    actor: AuthUser,
    id: string,
    dto: CompleteProjectDto,
  ): Promise<ProjectDto> {
    const project = await this.loadForAction(actor, id, 'complete');
    const permit = await this.workflow.loadForAction(
      actor,
      project.permitId,
      'complete',
    );

    const today = this.clock.today();
    const endDate = dto.actualEndDate ?? today;
    const startedOn = project.actualStartDate
      ? fromDbDate(project.actualStartDate)
      : null;
    for (const [field, value] of [
      ['actualEndDate', endDate],
      ['restorationCompletedAt', dto.restorationCompletedAt],
    ] as const) {
      if (value > today) {
        throw new BadRequestException(`${field} cannot be in the future`);
      }
      if (startedOn && value < startedOn) {
        throw new BadRequestException(
          `${field} cannot be before work started (${startedOn})`,
        );
      }
    }

    await this.prisma.$transaction(async (tx) => {
      const current = await this.lockAndRecheck(tx, actor, id, 'complete');
      await this.workflow.transition(tx, actor, permit, 'complete', null);
      await this.updateProject(tx, id, {
        progressPercent: 100,
        actualEndDate: toDbDate(endDate),
        restorationStatus: RestorationStatus.COMPLETED,
        restorationCompletedAt: toDbDate(dto.restorationCompletedAt),
        restorationNotes: dto.restorationNotes,
      });
      if (current.progressPercent < 100) {
        await tx.projectProgressUpdate.create({
          data: {
            projectId: id,
            authorId: actor.id,
            progressPercent: 100,
            note: 'Work completed',
          },
        });
      }
      await this.conflicts.clearForPermit(
        project.permitId,
        'permit_completed',
        tx,
      );
    });
    return this.findOne(actor, id);
  }

  /** An authority confirms the road was properly restored. */
  async verifyRestoration(
    actor: AuthUser,
    id: string,
    dto: VerifyRestorationDto,
  ): Promise<ProjectDto> {
    await this.loadForAction(actor, id, 'verifyRestoration');
    await this.prisma.$transaction(async (tx) => {
      const current = await this.lockAndRecheck(
        tx,
        actor,
        id,
        'verifyRestoration',
      );
      await this.updateProject(
        tx,
        id,
        { restorationStatus: RestorationStatus.VERIFIED },
        { verificationNotes: dto.notes ?? null },
      );
      await this.notifyApplicant(
        tx,
        current,
        `Permit ${current.permit.permitNumber}: road restoration verified`,
        `The restoration of ${current.permit.roadName} for "${current.permit.projectName}" was inspected and verified.`,
        { includeContractors: true },
      );
    });
    return this.findOne(actor, id);
  }

  // ---------------------------------------------------------------------------

  /** 404 if the project's permit is not visible to the caller. */
  private async loadVisible(
    actor: AuthUser,
    id: string,
  ): Promise<ProjectRecord> {
    const project = await this.prisma.project.findUnique({
      where: { id },
      include: PROJECT_INCLUDE,
    });
    if (!project || !canViewPermit(actor, accessInfoOf(project))) {
      throw new NotFoundException('Project not found');
    }
    return project;
  }

  private async loadForAction(
    actor: AuthUser,
    id: string,
    action: ProjectAction,
  ): Promise<ProjectRecord> {
    const project = await this.loadVisible(actor, id);
    this.assertAllowed(actor, project, action);
    return project;
  }

  private assertAllowed(
    actor: AuthUser,
    project: ProjectRecord,
    action: ProjectAction,
  ): void {
    const check = checkProjectAction(
      action,
      this.state(project),
      workflowActorsFor(actor, accessInfoOf(project)),
    );
    if (!check.allowed) {
      throw check.reason === 'not_permitted'
        ? new ForbiddenException(check.message)
        : new ConflictException(check.message);
    }
  }

  /**
   * Locks the project row for the rest of the transaction and re-checks the
   * action against the now-current state, so concurrent changes to the same
   * project are serialized and decided on fresh data.
   */
  private async lockAndRecheck(
    tx: Tx,
    actor: AuthUser,
    id: string,
    action: ProjectAction,
  ): Promise<ProjectRecord> {
    await tx.$queryRaw`SELECT id FROM projects WHERE id = ${id}::uuid FOR UPDATE`;
    const current = await tx.project.findUniqueOrThrow({
      where: { id },
      include: PROJECT_INCLUDE,
    });
    this.assertAllowed(actor, current, action);
    return current;
  }

  /** Updates the project and audits the changed fields. */
  private async updateProject(
    tx: Tx,
    id: string,
    data: Prisma.ProjectUncheckedUpdateInput,
    metadata?: Record<string, unknown>,
  ): Promise<void> {
    const before = await tx.project.findUniqueOrThrow({ where: { id } });
    const after = await tx.project.update({ where: { id }, data });
    const changes = diff(before, after, PROJECT_AUDIT_FIELDS);
    const action =
      after.restorationStatus === RestorationStatus.VERIFIED &&
      before.restorationStatus !== RestorationStatus.VERIFIED
        ? AuditAction.ProjectRestorationVerified
        : AuditAction.ProjectUpdated;
    if (changes || metadata) {
      await this.audit.record(
        {
          action,
          entityType: 'project',
          entityId: id,
          before: changes?.before ?? null,
          after: changes?.after ?? null,
          metadata: { permitId: after.permitId, ...metadata },
        },
        tx,
      );
    }
  }

  /** Notifies the applicant organization (and optionally the contractors). */
  private async notifyApplicant(
    tx: Tx,
    project: ProjectRecord,
    title: string,
    body: string,
    options: { includeContractors?: boolean } = {},
  ): Promise<void> {
    const recipients = await this.notifications.membersOf(
      tx,
      [project.permit.applicantOrganizationId],
      [MembershipRole.UTILITY_PROVIDER],
    );
    if (options.includeContractors) {
      recipients.push(
        ...(await this.notifications.membersOf(
          tx,
          project.assignments.map((a) => a.contractorOrganizationId),
          [MembershipRole.CONTRACTOR],
        )),
      );
    }
    await this.notifications.notify(tx, {
      recipientIds: recipients,
      type: NotificationType.PROJECT_PROGRESS_UPDATED,
      title,
      body,
      payload: { projectId: project.id, permitId: project.permitId },
    });
  }

  private state(project: ProjectRecord) {
    return {
      permitStatus: project.permit.status,
      restorationStatus: project.restorationStatus,
      contractorCount: project.assignments.length,
    };
  }

  private toDto(project: ProjectRecord): ProjectDto {
    const { permit } = project;
    return {
      id: project.id,
      permit: {
        id: permit.id,
        permitNumber: permit.permitNumber,
        projectName: permit.projectName,
        status: permit.status as PermitStatus,
        workType: permit.workType,
        roadName: permit.roadName,
        startDate: fromDbDate(permit.startDate),
        endDate: fromDbDate(permit.endDate),
        applicantOrganization: permit.applicantOrganization,
      },
      progressPercent: project.progressPercent,
      actualStartDate: project.actualStartDate
        ? fromDbDate(project.actualStartDate)
        : null,
      actualEndDate: project.actualEndDate
        ? fromDbDate(project.actualEndDate)
        : null,
      restorationStatus: project.restorationStatus,
      restorationCompletedAt: project.restorationCompletedAt
        ? fromDbDate(project.restorationCompletedAt)
        : null,
      restorationNotes: project.restorationNotes,
      contractors: project.assignments.map((a) => ({
        organizationId: a.contractorOrganizationId,
        name: a.contractorOrganization.name,
        code: a.contractorOrganization.code,
        assignedBy: a.assignedBy,
        assignedAt: a.createdAt,
      })),
      createdAt: project.createdAt,
      updatedAt: project.updatedAt,
    };
  }
}
