import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { ReviewDecision } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuthUser } from '../auth/auth-user';
import { AuditAction } from '../audit-logs/audit-actions';
import { AuditLogService } from '../audit-logs/audit-log.service';
import { Clock } from '../common/clock/clock.service';
import { fromDbDate } from '../common/dates/calendar-date';
import {
  ConflictsService,
  DETECTION_LOCK_KEY,
} from '../conflicts/conflicts.service';
import { PermitWorkflowService } from '../permits/permit-workflow.service';
import { PermitsService } from '../permits/permits.service';
import {
  ApproveDto,
  CancelDto,
  DecisionDto,
  PermitHistoryDto,
  WorkflowResultDto,
} from './dto/workflow.dto';

/**
 * The review workflow: submit, review decisions and cancellation. Each
 * status change goes through PermitWorkflowService (rule table, race-safe
 * update, history and audit in the same transaction).
 */
@Injectable()
export class ApprovalService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly permits: PermitsService,
    private readonly conflicts: ConflictsService,
    private readonly audit: AuditLogService,
    private readonly clock: Clock,
    private readonly workflow: PermitWorkflowService,
  ) {}

  /** DRAFT / REQUESTED_MODIFICATION -> SUBMITTED, with conflict detection. */
  async submit(actor: AuthUser, id: string): Promise<WorkflowResultDto> {
    const permit = await this.workflow.loadForAction(actor, id, 'submit');
    if (fromDbDate(permit.startDate) < this.clock.today()) {
      throw new BadRequestException(
        `startDate ${fromDbDate(permit.startDate)} is in the past; update the work period before submitting`,
      );
    }

    // Submission and conflict detection commit together: a permit is never
    // SUBMITTED without its conflicts having been checked.
    const detection = await this.prisma.$transaction(
      async (tx) => {
        await this.workflow.transition(tx, actor, permit, 'submit', null, {
          submittedAt: this.clock.now(),
        });
        return this.conflicts.detectAndStore(id, tx);
      },
      { timeout: 30_000 },
    );

    return this.result(actor, id, detection);
  }

  /** SUBMITTED -> UNDER_REVIEW. */
  async startReview(actor: AuthUser, id: string): Promise<WorkflowResultDto> {
    const permit = await this.workflow.loadForAction(actor, id, 'startReview');
    await this.prisma.$transaction((tx) =>
      this.workflow.transition(tx, actor, permit, 'startReview', null),
    );
    return this.result(actor, id);
  }

  /**
   * UNDER_REVIEW -> APPROVED. Detection is re-run first (other permits may
   * have been submitted since this one). Approval is then refused while any
   * CRITICAL conflict is still OPEN, unless the reviewer records why it is
   * justified anyway. Approval creates the permit's project.
   */
  async approve(
    actor: AuthUser,
    id: string,
    dto: ApproveDto,
  ): Promise<WorkflowResultDto> {
    const permit = await this.workflow.loadForAction(actor, id, 'approve');
    if (fromDbDate(permit.endDate) < this.clock.today()) {
      throw new ConflictException(
        `The work period ended on ${fromDbDate(permit.endDate)}; request a modification with new dates instead`,
      );
    }

    // Committed separately so the reviewer can inspect newly found conflicts
    // even if approval is then refused.
    const detection = await this.conflicts.detectAndStore(id);

    await this.prisma.$transaction(async (tx) => {
      // Hold the detection lock so no conflict can be added between the
      // count below and the commit.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${DETECTION_LOCK_KEY}))`;
      await this.workflow.transition(
        tx,
        actor,
        permit,
        'approve',
        dto.comments ?? null,
      );

      const openCritical = await this.conflicts.countOpenCritical(id, tx);
      if (openCritical > 0 && !dto.conflictOverrideReason) {
        throw new ConflictException(
          `${openCritical} CRITICAL conflict(s) are still OPEN. Acknowledge or resolve them, ` +
            'or provide conflictOverrideReason explaining why approval is justified.',
        );
      }

      await tx.permitReview.create({
        data: {
          permitId: id,
          reviewerId: actor.id,
          decision: ReviewDecision.APPROVED,
          comments: dto.comments,
          conditions: dto.conditions,
          conflictOverrideReason:
            openCritical > 0 ? dto.conflictOverrideReason : null,
        },
      });
      const project = await tx.project.create({ data: { permitId: id } });

      if (openCritical > 0) {
        await this.audit.record(
          {
            action: AuditAction.PermitConflictOverride,
            entityType: 'permit',
            entityId: id,
            metadata: {
              openCriticalConflicts: openCritical,
              reason: dto.conflictOverrideReason ?? null,
            },
          },
          tx,
        );
      }
      return project;
    });

    return this.result(actor, id, detection);
  }

  /** UNDER_REVIEW -> REJECTED. Final; the permit's open conflicts are cleared. */
  async reject(
    actor: AuthUser,
    id: string,
    dto: DecisionDto,
  ): Promise<WorkflowResultDto> {
    const permit = await this.workflow.loadForAction(actor, id, 'reject');
    await this.prisma.$transaction(async (tx) => {
      await this.workflow.transition(tx, actor, permit, 'reject', dto.comments);
      await tx.permitReview.create({
        data: {
          permitId: id,
          reviewerId: actor.id,
          decision: ReviewDecision.REJECTED,
          comments: dto.comments,
        },
      });
      await this.conflicts.clearForPermit(id, 'permit_rejected', tx);
    });
    return this.result(actor, id);
  }

  /** UNDER_REVIEW -> REQUESTED_MODIFICATION. The applicant may edit and resubmit. */
  async requestModification(
    actor: AuthUser,
    id: string,
    dto: DecisionDto,
  ): Promise<WorkflowResultDto> {
    const permit = await this.workflow.loadForAction(
      actor,
      id,
      'requestModification',
    );
    await this.prisma.$transaction(async (tx) => {
      await this.workflow.transition(
        tx,
        actor,
        permit,
        'requestModification',
        dto.comments,
      );
      await tx.permitReview.create({
        data: {
          permitId: id,
          reviewerId: actor.id,
          decision: ReviewDecision.MODIFICATION_REQUESTED,
          comments: dto.comments,
        },
      });
    });
    return this.result(actor, id);
  }

  /** Any pre-work state -> CANCELLED. Final; the permit's open conflicts are cleared. */
  async cancel(
    actor: AuthUser,
    id: string,
    dto: CancelDto,
  ): Promise<WorkflowResultDto> {
    const permit = await this.workflow.loadForAction(actor, id, 'cancel');
    await this.prisma.$transaction(async (tx) => {
      await this.workflow.transition(tx, actor, permit, 'cancel', dto.reason);
      await this.conflicts.clearForPermit(id, 'permit_cancelled', tx);
    });
    return this.result(actor, id);
  }

  async history(actor: AuthUser, id: string): Promise<PermitHistoryDto> {
    await this.permits.loadVisible(actor, id);
    const actorSelect = { select: { id: true, name: true } };
    const [statusHistory, reviews] = await this.prisma.$transaction([
      this.prisma.permitStatusHistory.findMany({
        where: { permitId: id },
        select: {
          fromStatus: true,
          toStatus: true,
          reason: true,
          createdAt: true,
          actor: actorSelect,
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      }),
      this.prisma.permitReview.findMany({
        where: { permitId: id },
        select: {
          id: true,
          decision: true,
          comments: true,
          conditions: true,
          conflictOverrideReason: true,
          createdAt: true,
          reviewer: actorSelect,
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      }),
    ]);
    return { statusHistory, reviews };
  }

  // ---------------------------------------------------------------------------

  private async result(
    actor: AuthUser,
    id: string,
    detection?: WorkflowResultDto['detection'],
  ): Promise<WorkflowResultDto> {
    const permit = await this.permits.findOne(actor, id);
    if (!detection) {
      return { permit };
    }
    return {
      permit,
      detection,
      conflicts: await this.conflicts.listForPermit(actor, id),
    };
  }
}
