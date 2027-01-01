import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  AuthorityDecision,
  AuthorityResponsibility,
  MembershipRole,
  NotificationType,
  PermitStatus,
  Prisma,
  ReviewDecision,
} from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuthUser, isAdmin } from '../auth/auth-user';
import { AuditAction } from '../audit-logs/audit-actions';
import { AuditLogService } from '../audit-logs/audit-log.service';
import { Clock } from '../common/clock/clock.service';
import { fromDbDate } from '../common/dates/calendar-date';
import {
  ConflictsService,
  DETECTION_LOCK_KEY,
} from '../conflicts/conflicts.service';
import { JurisdictionsService } from '../jurisdictions/jurisdictions.service';
import { NotificationsService } from '../notifications/notifications.service';
import { isApplicant, responsibleAuthorityIds } from '../permits/permit-access';
import { PermitWorkflowService } from '../permits/permit-workflow.service';
import {
  accessInfo,
  PermitRecord,
  PermitsService,
} from '../permits/permits.service';
import {
  ApproveDto,
  CancelDto,
  CommentDto,
  CreateCommentDto,
  DecisionDto,
  PermitHistoryDto,
  WorkflowResultDto,
} from './dto/workflow.dto';

type Tx = Prisma.TransactionClient;

/**
 * The review workflow: submit, review decisions and cancellation.
 *
 * Who decides is worked out from where the work is: on submission the
 * permit is routed to every municipality / road agency whose area it
 * touches (they must all approve) and to the wards it touches (informed).
 * Each status change goes through PermitWorkflowService (rule table,
 * race-safe update, history, audit and notifications in one transaction).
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
    private readonly jurisdictions: JurisdictionsService,
    private readonly notifications: NotificationsService,
  ) {}

  /** DRAFT / REQUESTED_MODIFICATION -> SUBMITTED, with conflict detection. */
  async submit(actor: AuthUser, id: string): Promise<WorkflowResultDto> {
    const permit = await this.workflow.loadForAction(actor, id, 'submit');
    if (fromDbDate(permit.startDate) < this.clock.today()) {
      throw new BadRequestException(
        `startDate ${fromDbDate(permit.startDate)} is in the past; update the work period before submitting`,
      );
    }

    // Routing, submission and conflict detection commit together: a permit
    // is never SUBMITTED without knowing who decides and what it clashes with.
    const detection = await this.prisma.$transaction(
      async (tx) => {
        await this.jurisdictions.route(tx, id);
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
      await this.lockUnderReview(tx, id);

      const openCritical = await this.conflicts.countOpenCritical(id, tx);
      if (openCritical > 0 && !dto.conflictOverrideReason) {
        throw new ConflictException(
          `${openCritical} CRITICAL conflict(s) are still OPEN. Acknowledge or resolve them, ` +
            'or provide conflictOverrideReason explaining why approval is justified.',
        );
      }

      const { decided, stillWaiting } = await this.decide(
        tx,
        actor,
        permit,
        AuthorityDecision.APPROVED,
        dto.comments ?? null,
      );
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

      if (stillWaiting.length === 0) {
        // Every responsible office has approved.
        await this.workflow.transition(
          tx,
          actor,
          permit,
          'approve',
          dto.comments ?? null,
        );
        await tx.project.create({ data: { permitId: id } });
      } else {
        await this.notifications.notify(tx, {
          recipientIds: await this.notifications.membersOf(
            tx,
            [permit.applicantOrganizationId],
            [MembershipRole.UTILITY_PROVIDER],
          ),
          type: NotificationType.PERMIT_STATUS_CHANGED,
          title: `Permit ${permit.permitNumber} approved by ${decided.join(', ')}`,
          body: `Still waiting for: ${stillWaiting.join(', ')}. The permit is approved once every responsible office has approved it.`,
          payload: { permitId: id, permitNumber: permit.permitNumber },
        });
      }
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
      // One responsible office saying no is enough.
      await this.lockUnderReview(tx, id);
      await this.decide(
        tx,
        actor,
        permit,
        AuthorityDecision.REJECTED,
        dto.comments,
      );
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
      await this.lockUnderReview(tx, id);
      await this.decide(
        tx,
        actor,
        permit,
        AuthorityDecision.MODIFICATION_REQUESTED,
        dto.comments,
      );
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

  // --- coordination notes ------------------------------------------------------

  /** Notes on a permit (ward responses, departments with clashing work, reviewers). */
  async comments(actor: AuthUser, id: string): Promise<CommentDto[]> {
    await this.commentAccess(actor, id);
    return this.prisma.permitComment.findMany({
      where: { permitId: id },
      select: COMMENT_SELECT,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
  }

  async addComment(
    actor: AuthUser,
    id: string,
    dto: CreateCommentDto,
  ): Promise<CommentDto> {
    const { permit, organizationId } = await this.commentAccess(actor, id);

    return this.prisma.$transaction(async (tx) => {
      const comment = await tx.permitComment.create({
        data: {
          permitId: id,
          organizationId,
          authorId: actor.id,
          body: dto.body,
        },
        select: COMMENT_SELECT,
      });
      await this.audit.record(
        {
          action: AuditAction.PermitCommented,
          entityType: 'permit',
          entityId: id,
          metadata: { organizationId, commentId: comment.id },
        },
        tx,
      );

      const title = `New note on permit ${permit.permitNumber} from ${comment.organization.name}`;
      const body =
        dto.body.length > 200 ? `${dto.body.slice(0, 197)}...` : dto.body;
      // The applicant and the responsible offices see it on the permit...
      await this.notifications.notify(tx, {
        recipientIds: [
          ...(await this.notifications.membersOf(
            tx,
            [permit.applicantOrganizationId],
            [MembershipRole.UTILITY_PROVIDER],
          )),
          ...(await this.notifications.membersOf(tx, permit.authorityIds, [
            MembershipRole.AUTHORITY,
          ])),
        ],
        type: NotificationType.PERMIT_COMMENT,
        title,
        body,
        payload: { permitId: id, permitNumber: permit.permitNumber },
      });
      // ...departments with clashing work see it from their own permit.
      for (const clash of permit.clashingPermits) {
        await this.notifications.notify(tx, {
          recipientIds: await this.notifications.membersOf(
            tx,
            [clash.applicantOrganizationId],
            [MembershipRole.UTILITY_PROVIDER],
          ),
          type: NotificationType.PERMIT_COMMENT,
          title,
          body,
          payload: { permitId: clash.id, aboutPermitId: id },
        });
      }
      return comment;
    });
  }

  // ---------------------------------------------------------------------------

  /**
   * Locks the permit row for the rest of the transaction, so decisions by
   * several offices are applied one after another, and checks it is still
   * under review.
   */
  private async lockUnderReview(tx: Tx, id: string): Promise<void> {
    const [row] = await tx.$queryRaw<{ status: PermitStatus }[]>`
      SELECT status FROM permits WHERE id = ${id}::uuid FOR UPDATE
    `;
    if (row?.status !== PermitStatus.UNDER_REVIEW) {
      throw new ConflictException(
        'This permit was changed by someone else in the meantime. Reload it and try again.',
      );
    }
  }

  /**
   * Records a decision for the caller's responsible office(s) (an
   * administrator decides for every office still pending). Returns the
   * offices that decided and the approving offices still waiting.
   */
  private async decide(
    tx: Tx,
    actor: AuthUser,
    permit: PermitRecord,
    decision: AuthorityDecision,
    comments: string | null,
  ): Promise<{ decided: string[]; stillWaiting: string[] }> {
    const approvals = await tx.permitAuthority.findMany({
      where: {
        permitId: permit.id,
        responsibility: AuthorityResponsibility.APPROVAL,
      },
      include: { organization: { select: { name: true } } },
    });
    const myOffices = responsibleAuthorityIds(
      actor,
      { authorities: approvals },
      AuthorityResponsibility.APPROVAL,
    );
    const mine = approvals.filter(
      (a) =>
        a.decision === AuthorityDecision.PENDING &&
        (myOffices.includes(a.organizationId) ||
          (myOffices.length === 0 && isAdmin(actor))),
    );
    if (mine.length === 0) {
      throw new ConflictException(
        'Your office has already recorded its decision on this permit',
      );
    }

    const now = this.clock.now();
    await tx.permitAuthority.updateMany({
      where: { id: { in: mine.map((a) => a.id) } },
      data: { decision, decidedById: actor.id, decidedAt: now, comments },
    });
    for (const office of mine) {
      await this.audit.record(
        {
          action: AuditAction.PermitAuthorityDecision,
          entityType: 'permit',
          entityId: permit.id,
          before: { decision: AuthorityDecision.PENDING },
          after: { decision },
          metadata: {
            organizationId: office.organizationId,
            organization: office.organization.name,
            comments,
          },
        },
        tx,
      );
    }

    const decidedIds = new Set(mine.map((a) => a.id));
    return {
      decided: mine.map((a) => a.organization.name),
      stillWaiting: approvals
        .filter(
          (a) =>
            !decidedIds.has(a.id) && a.decision !== AuthorityDecision.APPROVED,
        )
        .map((a) => a.organization.name),
    };
  }

  /**
   * Who may read and write a permit's notes, and on behalf of which
   * organization: anyone who can see the permit, plus departments whose own
   * permits clash with it (they cannot see the permit itself, only respond).
   */
  private async commentAccess(actor: AuthUser, id: string) {
    const permit = await this.prisma.permit.findUnique({
      where: { id },
      select: {
        id: true,
        permitNumber: true,
        applicantOrganizationId: true,
        authorities: { select: { organizationId: true, responsibility: true } },
        conflictsAsA: {
          select: {
            permitB: { select: { id: true, applicantOrganizationId: true } },
          },
        },
        conflictsAsB: {
          select: {
            permitA: { select: { id: true, applicantOrganizationId: true } },
          },
        },
      },
    });
    if (!permit) throw new NotFoundException('Permit not found');

    const clashingPermits = [
      ...permit.conflictsAsA.map((c) => c.permitB),
      ...permit.conflictsAsB.map((c) => c.permitA),
    ];
    const info = {
      ...permit,
      authorityIds: permit.authorities.map((a) => a.organizationId),
      clashingPermits,
    };

    let visible = true;
    let record: PermitRecord | null = null;
    try {
      record = await this.permits.loadVisible(actor, id);
    } catch {
      visible = false;
    }

    const utilityOrgs = actor.memberships
      .filter((m) => m.role === MembershipRole.UTILITY_PROVIDER)
      .map((m) => m.organizationId);
    const clashingOrg = clashingPermits.find((p) =>
      utilityOrgs.includes(p.applicantOrganizationId),
    )?.applicantOrganizationId;

    let organizationId: string | undefined;
    if (
      visible &&
      record &&
      isApplicant(actor, record.applicantOrganizationId)
    ) {
      organizationId = record.applicantOrganizationId;
    } else if (visible && record) {
      organizationId =
        responsibleAuthorityIds(actor, accessInfo(record))[0] ??
        clashingOrg ??
        actor.memberships.find((m) => m.role === MembershipRole.ADMIN)
          ?.organizationId ??
        actor.memberships.find((m) => m.role === MembershipRole.CONTRACTOR)
          ?.organizationId;
    } else {
      organizationId = clashingOrg;
    }

    if (!organizationId) {
      if (!visible) throw new NotFoundException('Permit not found');
      throw new ForbiddenException('You cannot write notes on this permit');
    }
    return { permit: info, organizationId };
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

const COMMENT_SELECT = {
  id: true,
  body: true,
  createdAt: true,
  author: { select: { id: true, name: true } },
  organization: { select: { id: true, name: true } },
} satisfies Prisma.PermitCommentSelect;
