import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  ConflictSeverity,
  ConflictStatus,
  Prisma,
} from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuthUser, isAdmin } from '../auth/auth-user';
import { AuditAction } from '../audit-logs/audit-actions';
import { diff, snapshot } from '../audit-logs/audit-diff';
import { AuditLogService } from '../audit-logs/audit-log.service';
import { fromDbDate, toDbDate } from '../common/dates/calendar-date';
import {
  Paginated,
  paginated,
  toPrismaPage,
} from '../common/pagination/paginated';
import { SpatialRepository } from '../spatial/spatial.repository';
import { WorkSiteValidator } from '../spatial/work-site-validator.service';
import { canViewPermit, permitVisibilityWhere } from '../permits/permit-access';
import {
  ACTIVE_PERMIT_STATUSES,
  NOTE_REQUIRED_STATUSES,
  shouldReopen,
} from './conflict-rules';
import {
  ConflictDetectionService,
  ConflictFinding,
} from './conflict-detection.service';
import { CheckConflictsDto } from './dto/check-conflicts.dto';
import {
  CheckConflictsResponseDto,
  ConflictDto,
  ConflictPermitSummaryDto,
  DetectionResultDto,
} from './dto/conflict.dto';
import { ListConflictsQueryDto } from './dto/list-conflicts-query.dto';
import { UpdateConflictDto } from './dto/update-conflict.dto';

const PERMIT_SUMMARY_SELECT = {
  id: true,
  permitNumber: true,
  status: true,
  workType: true,
  startDate: true,
  endDate: true,
  applicantOrganization: { select: { id: true, name: true } },
} satisfies Prisma.PermitSelect;

const CONFLICT_INCLUDE = {
  permitA: { select: PERMIT_SUMMARY_SELECT },
  permitB: { select: PERMIT_SUMMARY_SELECT },
  resolvedBy: { select: { id: true, name: true } },
} satisfies Prisma.ConflictInclude;

type PermitSummaryRecord = Prisma.PermitGetPayload<{
  select: typeof PERMIT_SUMMARY_SELECT;
}>;
type ConflictRecord = Prisma.ConflictGetPayload<{
  include: typeof CONFLICT_INCLUDE;
}>;
type Tx = Prisma.TransactionClient;

/** Fields recorded when a conflict's classification or status changes. */
const CONFLICT_AUDIT_FIELDS = [
  'severity',
  'spatialRelation',
  'temporalRelation',
  'status',
  'resolutionNotes',
] as const;

/**
 * Serializes conflict detection across the whole database. Without it, two
 * permits submitted at the same moment could each be checked before the
 * other is visible, and neither would see the conflict. Detection is rare
 * and fast, so a single global lock costs little.
 */
export const DETECTION_LOCK_KEY = 'openpermit.conflict-detection';

const decimal = (value: Prisma.Decimal | null) =>
  value === null ? null : Number(value);

@Injectable()
export class ConflictsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly detection: ConflictDetectionService,
    private readonly spatial: SpatialRepository,
    private readonly workSites: WorkSiteValidator,
    private readonly audit: AuditLogService,
  ) {}

  /** Checks a planned permit against existing ones without storing anything. */
  async check(dto: CheckConflictsDto): Promise<CheckConflictsResponseDto> {
    if (dto.endDate < dto.startDate) {
      throw new BadRequestException('endDate must be on or after startDate');
    }
    const sites = await this.workSites.prepare(dto.geometries);
    const findings = await this.detection.findConflicts(
      { geometries: sites.map((s) => s.geometry) },
      { startDate: dto.startDate, endDate: dto.endDate },
      { excludePermitId: dto.excludePermitId },
    );

    const summaries = await this.permitSummaries(
      findings.map((f) => f.otherPermitId),
    );
    return {
      conflictCount: findings.length,
      conflicts: findings.map(({ otherPermitId, ...metrics }) => ({
        ...metrics,
        otherPermit: summaries.get(otherPermitId)!,
      })),
    };
  }

  /**
   * Runs detection for a permit and reconciles the stored conflicts:
   * new pairs are created, existing ones re-measured (and reopened if they
   * became more severe), and open ones that no longer apply are removed.
   * Reviewed (RESOLVED / DISMISSED) records are kept as history.
   *
   * Pass a transaction to make detection part of a larger change (e.g.
   * submitting a permit); otherwise it runs in its own.
   */
  async detectAndStore(
    permitId: string,
    tx?: Tx,
  ): Promise<Omit<DetectionResultDto, 'conflicts'>> {
    if (!tx) {
      return this.prisma.$transaction(
        (inner) => this.detectAndStore(permitId, inner),
        {
          timeout: 30_000,
        },
      );
    }

    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${DETECTION_LOCK_KEY}))`;

    const permit = await tx.permit.findUniqueOrThrow({
      where: { id: permitId },
      select: { startDate: true, endDate: true },
    });
    const findings = await this.detection.findConflicts(
      { permitId },
      {
        startDate: fromDbDate(permit.startDate),
        endDate: fromDbDate(permit.endDate),
      },
      {},
      tx,
    );

    const existing = await tx.conflict.findMany({
      where: { OR: [{ permitAId: permitId }, { permitBId: permitId }] },
    });
    const existingByOther = new Map(
      existing.map((c) => [
        c.permitAId === permitId ? c.permitBId : c.permitAId,
        c,
      ]),
    );

    const result = { created: 0, updated: 0, reopened: 0, cleared: 0 };
    const now = new Date();

    for (const finding of findings) {
      const [permitAId, permitBId] = [permitId, finding.otherPermitId].sort();
      const data = this.conflictData(finding, now);
      const previous = existingByOther.get(finding.otherPermitId);
      existingByOther.delete(finding.otherPermitId);

      if (!previous) {
        const created = await tx.conflict.create({
          data: { ...data, permitAId, permitBId, detectedAt: now },
        });
        await this.spatial.setConflictLocation(
          tx,
          created.id,
          finding.location,
        );
        await this.audit.record(
          {
            action: AuditAction.ConflictDetected,
            entityType: 'conflict',
            entityId: created.id,
            after: snapshot(created, CONFLICT_AUDIT_FIELDS),
            metadata: { permitAId, permitBId, triggeredByPermitId: permitId },
          },
          tx,
        );
        result.created++;
        continue;
      }

      const reopen = shouldReopen(
        previous.status,
        previous.severity,
        finding.severity,
      );
      const updated = await tx.conflict.update({
        where: { id: previous.id },
        data: {
          ...data,
          ...(reopen && {
            status: ConflictStatus.OPEN,
            resolvedById: null,
            resolvedAt: null,
          }),
        },
      });
      await this.spatial.setConflictLocation(tx, updated.id, finding.location);
      result.updated++;

      const changes = diff(previous, updated, CONFLICT_AUDIT_FIELDS);
      if (changes) {
        await this.audit.record(
          {
            action: reopen
              ? AuditAction.ConflictReopened
              : AuditAction.ConflictReclassified,
            entityType: 'conflict',
            entityId: updated.id,
            ...changes,
            metadata: { triggeredByPermitId: permitId },
          },
          tx,
        );
        if (reopen) result.reopened++;
      }
    }

    // Pairs that no longer conflict (geometry or dates changed, or the other
    // permit is no longer active).
    for (const stale of existingByOther.values()) {
      if (
        stale.status === ConflictStatus.OPEN ||
        stale.status === ConflictStatus.ACKNOWLEDGED
      ) {
        await tx.conflict.delete({ where: { id: stale.id } });
        await this.audit.record(
          {
            action: AuditAction.ConflictCleared,
            entityType: 'conflict',
            entityId: stale.id,
            before: snapshot(stale, CONFLICT_AUDIT_FIELDS),
            metadata: {
              permitAId: stale.permitAId,
              permitBId: stale.permitBId,
              triggeredByPermitId: permitId,
            },
          },
          tx,
        );
        result.cleared++;
      }
    }

    return result;
  }

  /** Manual (re-)detection by a reviewer for a permit that is in progress through review. */
  async detectForPermit(
    actor: AuthUser,
    permitId: string,
  ): Promise<DetectionResultDto> {
    const permit = await this.loadVisiblePermit(actor, permitId);
    if (!ACTIVE_PERMIT_STATUSES.includes(permit.status)) {
      throw new ConflictException(
        `Conflicts are only detected for active permits, not ${permit.status} ones`,
      );
    }
    const result = await this.detectAndStore(permitId);
    const conflicts = await this.listForPermit(actor, permitId);
    return { ...result, conflicts };
  }

  /** Stored conflicts involving a permit, most urgent first, from that permit's perspective. */
  async listForPermit(
    actor: AuthUser,
    permitId: string,
  ): Promise<ConflictDto[]> {
    await this.loadVisiblePermit(actor, permitId);
    const rows = await this.prisma.conflict.findMany({
      where: { OR: [{ permitAId: permitId }, { permitBId: permitId }] },
      include: CONFLICT_INCLUDE,
      orderBy: [{ severity: 'asc' }, { distanceMeters: 'asc' }, { id: 'asc' }],
    });
    const dtos = await this.toDtos(rows);
    for (const dto of dtos) {
      dto.otherPermit = dto.permitA.id === permitId ? dto.permitB : dto.permitA;
    }
    return dtos;
  }

  async findAll(
    actor: AuthUser,
    query: ListConflictsQueryDto,
  ): Promise<Paginated<ConflictDto>> {
    const filters: Prisma.ConflictWhereInput[] = [this.visibilityWhere(actor)];
    if (query.status) filters.push({ status: query.status });
    if (query.severity) filters.push({ severity: query.severity });
    if (query.spatialRelation)
      filters.push({ spatialRelation: query.spatialRelation });
    if (query.permitId) {
      filters.push({
        OR: [{ permitAId: query.permitId }, { permitBId: query.permitId }],
      });
    }

    const where: Prisma.ConflictWhereInput = { AND: filters };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.conflict.findMany({
        where,
        include: CONFLICT_INCLUDE,
        orderBy: [
          this.conflictOrderBy(query),
          { detectedAt: 'desc' },
          { id: 'asc' },
        ],
        ...toPrismaPage(query),
      }),
      this.prisma.conflict.count({ where }),
    ]);
    return paginated(await this.toDtos(rows), total, query);
  }

  async findOne(actor: AuthUser, id: string): Promise<ConflictDto> {
    const [dto] = await this.toDtos([
      await this.loadVisibleConflict(actor, id),
    ]);
    return dto;
  }

  /** A reviewer acknowledges, resolves, dismisses or reopens a conflict. */
  async updateStatus(
    actor: AuthUser,
    id: string,
    dto: UpdateConflictDto,
  ): Promise<ConflictDto> {
    const current = await this.loadVisibleConflict(actor, id);
    if (dto.status === current.status) {
      throw new BadRequestException(`Conflict is already ${current.status}`);
    }
    if (NOTE_REQUIRED_STATUSES.includes(dto.status) && !dto.resolutionNotes) {
      throw new BadRequestException(
        `resolutionNotes are required to mark a conflict ${dto.status}`,
      );
    }

    const closing = NOTE_REQUIRED_STATUSES.includes(dto.status);
    await this.prisma.$transaction(async (tx) => {
      const updated = await tx.conflict.update({
        where: { id },
        data: {
          status: dto.status,
          // Omitted notes leave the existing ones in place.
          resolutionNotes: dto.resolutionNotes,
          resolvedById: closing ? actor.id : null,
          resolvedAt: closing ? new Date() : null,
        },
      });
      const changes = diff(current, updated, CONFLICT_AUDIT_FIELDS);
      await this.audit.record(
        {
          action: AuditAction.ConflictStatusChanged,
          entityType: 'conflict',
          entityId: id,
          before: changes?.before ?? null,
          after: changes?.after ?? null,
        },
        tx,
      );
    });
    return this.findOne(actor, id);
  }

  /**
   * Removes the open (and acknowledged) conflicts of a permit that no longer
   * occupies the road because it was rejected or cancelled. Reviewed
   * (RESOLVED / DISMISSED) records are kept as history.
   */
  async clearForPermit(
    permitId: string,
    reason: string,
    tx: Tx,
  ): Promise<number> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${DETECTION_LOCK_KEY}))`;
    const stale = await tx.conflict.findMany({
      where: {
        OR: [{ permitAId: permitId }, { permitBId: permitId }],
        status: { in: [ConflictStatus.OPEN, ConflictStatus.ACKNOWLEDGED] },
      },
    });
    for (const conflict of stale) {
      await tx.conflict.delete({ where: { id: conflict.id } });
      await this.audit.record(
        {
          action: AuditAction.ConflictCleared,
          entityType: 'conflict',
          entityId: conflict.id,
          before: snapshot(conflict, CONFLICT_AUDIT_FIELDS),
          metadata: {
            permitAId: conflict.permitAId,
            permitBId: conflict.permitBId,
            triggeredByPermitId: permitId,
            reason,
          },
        },
        tx,
      );
    }
    return stale.length;
  }

  /** Open CRITICAL conflicts involving a permit (these block approval). */
  countOpenCritical(permitId: string, tx: Tx): Promise<number> {
    return tx.conflict.count({
      where: {
        OR: [{ permitAId: permitId }, { permitBId: permitId }],
        severity: ConflictSeverity.CRITICAL,
        status: ConflictStatus.OPEN,
      },
    });
  }

  // ---------------------------------------------------------------------------

  /**
   * The severity enum is declared most-severe-first (CRITICAL ... INFO), so
   * "highest severity first" (desc) is ascending enum order.
   */
  private conflictOrderBy(
    query: ListConflictsQueryDto,
  ): Prisma.ConflictOrderByWithRelationInput {
    if (query.sortBy === 'severity') {
      return { severity: query.sortOrder === 'desc' ? 'asc' : 'desc' };
    }
    return { [query.sortBy]: query.sortOrder };
  }

  /** A conflict is visible to anyone who can see either of its permits. */
  private visibilityWhere(actor: AuthUser): Prisma.ConflictWhereInput {
    if (isAdmin(actor)) return {};
    const visiblePermits = permitVisibilityWhere(actor);
    return { OR: [{ permitA: visiblePermits }, { permitB: visiblePermits }] };
  }

  private async loadVisibleConflict(
    actor: AuthUser,
    id: string,
  ): Promise<ConflictRecord> {
    const conflict = await this.prisma.conflict.findFirst({
      where: { AND: [{ id }, this.visibilityWhere(actor)] },
      include: CONFLICT_INCLUDE,
    });
    if (!conflict) {
      throw new NotFoundException('Conflict not found');
    }
    return conflict;
  }

  private async loadVisiblePermit(actor: AuthUser, permitId: string) {
    const permit = await this.prisma.permit.findUnique({
      where: { id: permitId },
      select: {
        status: true,
        applicantOrganizationId: true,
        project: {
          select: {
            assignments: { select: { contractorOrganizationId: true } },
          },
        },
      },
    });
    if (
      !permit ||
      !canViewPermit(actor, {
        status: permit.status,
        applicantOrganizationId: permit.applicantOrganizationId,
        contractorOrganizationIds:
          permit.project?.assignments.map((a) => a.contractorOrganizationId) ??
          [],
      })
    ) {
      throw new NotFoundException('Permit not found');
    }
    return permit;
  }

  private conflictData(finding: ConflictFinding, evaluatedAt: Date) {
    return {
      severity: finding.severity,
      spatialRelation: finding.spatialRelation,
      intersectionKind: finding.intersectionKind,
      temporalRelation: finding.temporalRelation,
      overlapStartDate: finding.overlapStartDate
        ? toDbDate(finding.overlapStartDate)
        : null,
      overlapEndDate: finding.overlapEndDate
        ? toDbDate(finding.overlapEndDate)
        : null,
      overlapDays: finding.overlapDays,
      gapDays: finding.gapDays,
      distanceMeters: finding.distanceMeters,
      sharedLengthMeters: finding.sharedLengthMeters,
      sharedAreaSqMeters: finding.sharedAreaSqMeters,
      lastEvaluatedAt: evaluatedAt,
    };
  }

  private async permitSummaries(
    ids: string[],
  ): Promise<Map<string, ConflictPermitSummaryDto>> {
    const permits = await this.prisma.permit.findMany({
      where: { id: { in: ids } },
      select: PERMIT_SUMMARY_SELECT,
    });
    return new Map(permits.map((p) => [p.id, this.summary(p)]));
  }

  private summary(permit: PermitSummaryRecord): ConflictPermitSummaryDto {
    return {
      ...permit,
      startDate: fromDbDate(permit.startDate),
      endDate: fromDbDate(permit.endDate),
    };
  }

  private async toDtos(rows: ConflictRecord[]): Promise<ConflictDto[]> {
    const locations = await this.spatial.conflictLocations(
      rows.map((r) => r.id),
    );
    return rows.map((row) => ({
      id: row.id,
      status: row.status,
      severity: row.severity,
      spatialRelation: row.spatialRelation,
      intersectionKind: row.intersectionKind,
      temporalRelation: row.temporalRelation,
      overlapStartDate: row.overlapStartDate
        ? fromDbDate(row.overlapStartDate)
        : null,
      overlapEndDate: row.overlapEndDate
        ? fromDbDate(row.overlapEndDate)
        : null,
      overlapDays: row.overlapDays,
      gapDays: row.gapDays,
      distanceMeters: Number(row.distanceMeters),
      sharedLengthMeters: decimal(row.sharedLengthMeters) ?? 0,
      sharedAreaSqMeters: decimal(row.sharedAreaSqMeters),
      location: locations.get(row.id) ?? null,
      permitA: this.summary(row.permitA),
      permitB: this.summary(row.permitB),
      detectedAt: row.detectedAt,
      lastEvaluatedAt: row.lastEvaluatedAt,
      resolvedAt: row.resolvedAt,
      resolvedBy: row.resolvedBy,
      resolutionNotes: row.resolutionNotes,
    }));
  }
}
