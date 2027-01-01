import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  MembershipRole,
  PermitStatus,
  Prisma,
} from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuthUser } from '../auth/auth-user';
import { AuditAction } from '../audit-logs/audit-actions';
import { diff, snapshot } from '../audit-logs/audit-diff';
import { AuditLogService } from '../audit-logs/audit-log.service';
import { fromDbDate, toDbDate } from '../common/dates/calendar-date';
import {
  Paginated,
  paginated,
  toPrismaPage,
} from '../common/pagination/paginated';
import { parseBbox } from '../spatial/bbox';
import { WorkSiteValidator } from '../spatial/work-site-validator.service';
import {
  SpatialRepository,
  StoredGeometry,
} from '../spatial/spatial.repository';
import { CreatePermitDto } from './dto/create-permit.dto';
import { ListPermitsQueryDto } from './dto/list-permits-query.dto';
import { PermitDto } from './dto/permit.dto';
import { UpdatePermitDto } from './dto/update-permit.dto';
import {
  canViewPermit,
  EDITABLE_PERMIT_STATUSES,
  isApplicant,
  PermitAccessInfo,
  permitVisibilityWhere,
  workflowActorsFor,
} from './permit-access';
import { availableActions } from './permit-workflow';

const PERMIT_INCLUDE = {
  applicantOrganization: { select: { id: true, name: true, code: true } },
  createdBy: { select: { id: true, name: true } },
  project: {
    select: { assignments: { select: { contractorOrganizationId: true } } },
  },
  authorities: {
    select: {
      organizationId: true,
      responsibility: true,
      decision: true,
      decidedAt: true,
      comments: true,
      organization: { select: { name: true, jurisdictionLevel: true } },
      decidedBy: { select: { id: true, name: true } },
    },
    orderBy: [{ responsibility: 'asc' }, { createdAt: 'asc' }],
  },
} satisfies Prisma.PermitInclude;

export type PermitRecord = Prisma.PermitGetPayload<{
  include: typeof PERMIT_INCLUDE;
}>;

export function accessInfo(permit: PermitRecord): PermitAccessInfo {
  return {
    status: permit.status,
    applicantOrganizationId: permit.applicantOrganizationId,
    contractorOrganizationIds:
      permit.project?.assignments.map((a) => a.contractorOrganizationId) ?? [],
    authorities: permit.authorities.map((a) => ({
      organizationId: a.organizationId,
      responsibility: a.responsibility,
    })),
  };
}

/** Fields recorded in the audit log (in API form: dates as YYYY-MM-DD). */
const PERMIT_AUDIT_FIELDS = [
  'projectName',
  'description',
  'workType',
  'roadName',
  'locationDescription',
  'municipality',
  'ward',
  'startDate',
  'endDate',
  'status',
] as const;

@Injectable()
export class PermitsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly spatial: SpatialRepository,
    private readonly audit: AuditLogService,
    private readonly workSites: WorkSiteValidator,
  ) {}

  async create(actor: AuthUser, dto: CreatePermitDto): Promise<PermitDto> {
    const applicantOrganizationId = this.resolveApplicantOrganization(
      actor,
      dto.applicantOrganizationId,
    );
    this.assertDateRange(dto.startDate, dto.endDate);
    const geometries = await this.workSites.prepare(dto.geometries);

    const id = await this.prisma.$transaction(async (tx) => {
      const permit = await tx.permit.create({
        data: {
          applicantOrganizationId,
          createdById: actor.id,
          projectName: dto.projectName,
          description: dto.description,
          workType: dto.workType,
          roadName: dto.roadName,
          locationDescription: dto.locationDescription,
          municipality: dto.municipality,
          ward: dto.ward,
          startDate: toDbDate(dto.startDate),
          endDate: toDbDate(dto.endDate),
        },
        include: PERMIT_INCLUDE,
      });
      await this.spatial.insertGeometries(tx, permit.id, geometries);
      await tx.permitStatusHistory.create({
        data: {
          permitId: permit.id,
          fromStatus: null,
          toStatus: permit.status,
          actorId: actor.id,
        },
      });

      await this.audit.record(
        {
          action: AuditAction.PermitCreated,
          entityType: 'permit',
          entityId: permit.id,
          after: snapshot(this.toDto(permit), PERMIT_AUDIT_FIELDS),
          metadata: {
            permitNumber: permit.permitNumber,
            applicantOrganizationId,
            geometryCount: geometries.length,
          },
        },
        tx,
      );
      return permit.id;
    });

    return this.findOne(actor, id);
  }

  async findAll(
    actor: AuthUser,
    query: ListPermitsQueryDto,
  ): Promise<Paginated<PermitDto>> {
    const filters: Prisma.PermitWhereInput[] = [permitVisibilityWhere(actor)];

    if (query.status) filters.push({ status: query.status });
    if (query.workType) filters.push({ workType: query.workType });
    if (query.organizationId)
      filters.push({ applicantOrganizationId: query.organizationId });
    // Work period overlaps [from, to] (both inclusive).
    if (query.from) filters.push({ endDate: { gte: toDbDate(query.from) } });
    if (query.to) filters.push({ startDate: { lte: toDbDate(query.to) } });
    if (query.search) {
      filters.push({
        OR: [
          { permitNumber: { contains: query.search, mode: 'insensitive' } },
          { projectName: { contains: query.search, mode: 'insensitive' } },
          { roadName: { contains: query.search, mode: 'insensitive' } },
        ],
      });
    }
    if (query.bbox) {
      const ids = await this.spatial.permitIdsIntersecting(
        parseBbox(query.bbox)!,
      );
      filters.push({ id: { in: ids } });
    }

    const where: Prisma.PermitWhereInput = { AND: filters };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.permit.findMany({
        where,
        include: PERMIT_INCLUDE,
        orderBy: [this.permitOrderBy(query), { id: 'asc' }],
        ...toPrismaPage(query),
      }),
      this.prisma.permit.count({ where }),
    ]);

    const geometries = query.includeGeometry
      ? await this.spatial.findByPermitIds(rows.map((r) => r.id))
      : undefined;
    return paginated(
      rows.map((row) =>
        this.toDto(
          row,
          geometries?.filter((g) => g.permitId === row.id),
        ),
      ),
      total,
      query,
    );
  }

  async findOne(actor: AuthUser, id: string): Promise<PermitDto> {
    const permit = await this.loadVisible(actor, id);
    const geometries = await this.spatial.findByPermitIds([id]);
    const dto = this.toDto(permit, geometries);
    dto.availableActions = availableActions(
      permit.status,
      workflowActorsFor(actor, accessInfo(permit)),
    );
    return dto;
  }

  async update(
    actor: AuthUser,
    id: string,
    dto: UpdatePermitDto,
  ): Promise<PermitDto> {
    const current = await this.loadVisible(actor, id);
    this.assertEditable(actor, current);

    const startDate = dto.startDate ?? fromDbDate(current.startDate);
    const endDate = dto.endDate ?? fromDbDate(current.endDate);
    this.assertDateRange(startDate, endDate);
    const geometries = dto.geometries
      ? await this.workSites.prepare(dto.geometries)
      : undefined;

    await this.prisma.$transaction(async (tx) => {
      // Conditional on the version the client loaded and on the status still
      // being editable: a concurrent edit or submission makes this a no-op.
      const { count } = await tx.permit.updateMany({
        where: {
          id,
          version: dto.version,
          status: { in: [...EDITABLE_PERMIT_STATUSES] },
        },
        data: {
          projectName: dto.projectName,
          description: dto.description,
          workType: dto.workType,
          roadName: dto.roadName,
          locationDescription: dto.locationDescription,
          municipality: dto.municipality,
          ward: dto.ward,
          startDate: dto.startDate ? toDbDate(dto.startDate) : undefined,
          endDate: dto.endDate ? toDbDate(dto.endDate) : undefined,
          version: { increment: 1 },
        },
      });
      if (count === 0) {
        throw new ConflictException(
          'This permit was changed by someone else since you loaded it. Reload it and try again.',
        );
      }

      if (geometries) {
        await this.spatial.replaceGeometries(tx, id, geometries);
      }

      const updated = await tx.permit.findUniqueOrThrow({
        where: { id },
        include: PERMIT_INCLUDE,
      });
      const changes = diff(
        this.toDto(current),
        this.toDto(updated),
        PERMIT_AUDIT_FIELDS,
      );
      await this.audit.record(
        {
          action: AuditAction.PermitUpdated,
          entityType: 'permit',
          entityId: id,
          before: changes?.before ?? null,
          after: changes?.after ?? null,
          metadata: {
            version: updated.version,
            ...(geometries && {
              geometriesReplaced: true,
              geometryCount: geometries.length,
            }),
          },
        },
        tx,
      );
    });

    return this.findOne(actor, id);
  }

  /** Only drafts can be deleted; anything submitted is cancelled instead (phase 7). */
  async remove(
    actor: AuthUser,
    id: string,
  ): Promise<{ id: string; deleted: true }> {
    const permit = await this.loadVisible(actor, id);
    if (!isApplicant(actor, permit.applicantOrganizationId)) {
      throw new ForbiddenException(
        'Only the applicant organization can delete this permit',
      );
    }
    if (permit.status !== PermitStatus.DRAFT) {
      throw new ConflictException(
        'Only DRAFT permits can be deleted. Submitted permits must be cancelled instead.',
      );
    }

    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.permit.deleteMany({
        where: { id, status: PermitStatus.DRAFT },
      });
      if (count === 0) {
        throw new ConflictException('This permit is no longer a draft');
      }
      await this.audit.record(
        {
          action: AuditAction.PermitDeleted,
          entityType: 'permit',
          entityId: id,
          before: snapshot(this.toDto(permit), PERMIT_AUDIT_FIELDS),
          metadata: { permitNumber: permit.permitNumber },
        },
        tx,
      );
    });
    return { id, deleted: true };
  }

  // ---------------------------------------------------------------------------

  /** submittedAt is null for drafts; those sort last. Other fields are never null. */
  private permitOrderBy(
    query: ListPermitsQueryDto,
  ): Prisma.PermitOrderByWithRelationInput {
    return query.sortBy === 'submittedAt'
      ? { submittedAt: { sort: query.sortOrder, nulls: 'last' } }
      : { [query.sortBy]: query.sortOrder };
  }

  /** 404 (not 403) when the permit is invisible, so its existence is not revealed. */
  async loadVisible(actor: AuthUser, id: string): Promise<PermitRecord> {
    const permit = await this.prisma.permit.findUnique({
      where: { id },
      include: PERMIT_INCLUDE,
    });
    if (!permit || !canViewPermit(actor, accessInfo(permit))) {
      throw new NotFoundException('Permit not found');
    }
    return permit;
  }

  private assertEditable(actor: AuthUser, permit: PermitRecord): void {
    if (!isApplicant(actor, permit.applicantOrganizationId)) {
      throw new ForbiddenException(
        'Only the applicant organization can edit this permit',
      );
    }
    if (!EDITABLE_PERMIT_STATUSES.includes(permit.status)) {
      throw new ConflictException(
        `A ${permit.status} permit cannot be edited (only DRAFT or REQUESTED_MODIFICATION)`,
      );
    }
  }

  /**
   * The applicant organization: the one given (which must be one of the
   * caller's utility organizations), else the caller's only or primary one.
   */
  private resolveApplicantOrganization(
    actor: AuthUser,
    requested?: string,
  ): string {
    const utilityMemberships = actor.memberships.filter(
      (m) => m.role === MembershipRole.UTILITY_PROVIDER,
    );
    if (requested) {
      if (!utilityMemberships.some((m) => m.organizationId === requested)) {
        throw new ForbiddenException(
          'You can only apply on behalf of a utility organization you belong to',
        );
      }
      return requested;
    }
    const chosen =
      utilityMemberships.length === 1
        ? utilityMemberships[0]
        : utilityMemberships.find((m) => m.isPrimary);
    if (!chosen) {
      throw new BadRequestException(
        'applicantOrganizationId is required: you belong to several utility organizations',
      );
    }
    return chosen.organizationId;
  }

  private assertDateRange(startDate: string, endDate: string): void {
    if (endDate < startDate) {
      throw new BadRequestException('endDate must be on or after startDate');
    }
  }

  private toDto(
    permit: PermitRecord,
    geometries?: StoredGeometry[],
  ): PermitDto {
    const dto: PermitDto = {
      id: permit.id,
      permitNumber: permit.permitNumber,
      status: permit.status,
      projectName: permit.projectName,
      description: permit.description,
      workType: permit.workType,
      roadName: permit.roadName,
      locationDescription: permit.locationDescription,
      municipality: permit.municipality,
      ward: permit.ward,
      startDate: fromDbDate(permit.startDate),
      endDate: fromDbDate(permit.endDate),
      submittedAt: permit.submittedAt,
      version: permit.version,
      applicantOrganization: permit.applicantOrganization,
      createdBy: permit.createdBy,
      createdAt: permit.createdAt,
      updatedAt: permit.updatedAt,
      authorities: permit.authorities.map((a) => ({
        organizationId: a.organizationId,
        name: a.organization.name,
        level: a.organization.jurisdictionLevel,
        responsibility: a.responsibility,
        decision: a.decision,
        decidedBy: a.decidedBy,
        decidedAt: a.decidedAt,
        comments: a.comments,
      })),
    };
    if (geometries) {
      dto.geometries = geometries.map(({ permitId: _permitId, ...g }) => g);
      dto.totalLengthMeters = geometries.reduce(
        (sum, g) => sum + g.lengthMeters,
        0,
      );
      dto.totalAreaSqMeters = geometries.reduce(
        (sum, g) => sum + g.areaSqMeters,
        0,
      );
    }
    return dto;
  }
}
