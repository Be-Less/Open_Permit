import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Prisma, ReviewDecision } from '../generated/prisma/client';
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
import { workflowActorsFor } from '../permits/permit-access';
import {
  checkTransition,
  PERMIT_TRANSITIONS,
  WorkflowAction,
} from '../permits/permit-workflow';
import {
  accessInfo,
  PermitRecord,
  PermitsService,
} from '../permits/permits.service';
import {
  ApproveDto,
  CancelDto,
  DecisionDto,
  PermitHistoryDto,
  WorkflowResultDto,
} from './dto/workflow.dto';

type Tx = Prisma.TransactionClient;

const ACTION_LABEL: Record<WorkflowAction, string> = {
  submit: 'submit',
  startReview: 'start reviewing',
  approve: 'approve',
  reject: 'reject',
  requestModification: 'request changes to',
  cancel: 'cancel',
  startWork: 'start work on',
  complete: 'complete',
};

/**
 * Moves permits through their lifecycle. Every transition is checked
 * against the rule table (permit-workflow.ts), applied with a conditional
 * update so concurrent actions cannot both succeed, and recorded in the
 * status history and audit log within the same transaction.
 */
@Injectable()
export class ApprovalService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly permits: PermitsService,
    private readonly conflicts: ConflictsService,
    private readonly audit: AuditLogService,
    private readonly clock: Clock,
  ) {}

  /** DRAFT / REQUESTED_MODIFICATION -> SUBMITTED, with conflict detection. */
  async submit(actor: AuthUser, id: string): Promise<WorkflowResultDto> {
    const permit = await this.loadForAction(actor, id, 'submit');
    if (fromDbDate(permit.startDate) < this.clock.today()) {
      throw new BadRequestException(
        `startDate ${fromDbDate(permit.startDate)} is in the past; update the work period before submitting`,
      );
    }

    // Submission and conflict detection commit together: a permit is never
    // SUBMITTED without its conflicts having been checked.
    const detection = await this.prisma.$transaction(
      async (tx) => {
        await this.transition(tx, actor, permit, 'submit', null, {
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
    const permit = await this.loadForAction(actor, id, 'startReview');
    await this.prisma.$transaction((tx) =>
      this.transition(tx, actor, permit, 'startReview', null),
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
    const permit = await this.loadForAction(actor, id, 'approve');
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
      await this.transition(tx, actor, permit, 'approve', dto.comments ?? null);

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
    const permit = await this.loadForAction(actor, id, 'reject');
    await this.prisma.$transaction(async (tx) => {
      await this.transition(tx, actor, permit, 'reject', dto.comments);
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
    const permit = await this.loadForAction(actor, id, 'requestModification');
    await this.prisma.$transaction(async (tx) => {
      await this.transition(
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
    const permit = await this.loadForAction(actor, id, 'cancel');
    await this.prisma.$transaction(async (tx) => {
      await this.transition(tx, actor, permit, 'cancel', dto.reason);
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

  /**
   * Loads a permit the caller can see (404 otherwise) and checks the action
   * against the workflow rules: 403 if the caller may never perform it on
   * this permit, 409 if the permit is not in a state that allows it.
   */
  private async loadForAction(
    actor: AuthUser,
    id: string,
    action: WorkflowAction,
  ): Promise<PermitRecord> {
    const permit = await this.permits.loadVisible(actor, id);
    const check = checkTransition(
      action,
      permit.status,
      workflowActorsFor(actor, accessInfo(permit)),
    );
    if (!check.allowed) {
      if (check.reason === 'not_permitted') {
        throw new ForbiddenException(
          `You cannot ${ACTION_LABEL[action]} this permit`,
        );
      }
      throw new ConflictException(
        `Cannot ${ACTION_LABEL[action]} a permit that is ${permit.status}`,
      );
    }
    return permit;
  }

  /**
   * Applies a transition if the permit is still in the status it was loaded
   * with. If another action got there first, nothing changes and the caller
   * gets 409 rather than silently acting on a different state.
   */
  private async transition(
    tx: Tx,
    actor: AuthUser,
    permit: PermitRecord,
    action: WorkflowAction,
    reason: string | null,
    extra: Prisma.PermitUpdateManyMutationInput = {},
  ): Promise<void> {
    const to = PERMIT_TRANSITIONS[action].to;
    const { count } = await tx.permit.updateMany({
      where: { id: permit.id, status: permit.status },
      data: { ...extra, status: to, version: { increment: 1 } },
    });
    if (count === 0) {
      throw new ConflictException(
        'This permit was changed by someone else in the meantime. Reload it and try again.',
      );
    }

    await tx.permitStatusHistory.create({
      data: {
        permitId: permit.id,
        fromStatus: permit.status,
        toStatus: to,
        actorId: actor.id,
        reason,
      },
    });
    await this.audit.record(
      {
        action: AuditAction.PermitStatusChanged,
        entityType: 'permit',
        entityId: permit.id,
        before: { status: permit.status },
        after: { status: to },
        metadata: {
          workflowAction: action,
          reason,
          permitNumber: permit.permitNumber,
        },
      },
      tx,
    );
  }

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
