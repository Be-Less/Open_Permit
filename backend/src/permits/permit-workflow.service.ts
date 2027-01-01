import {
  ConflictException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import {
  AuthorityResponsibility,
  MembershipRole,
  NotificationType,
  Prisma,
} from '../generated/prisma/client';
import { AuthUser } from '../auth/auth-user';
import { AuditAction } from '../audit-logs/audit-actions';
import { AuditLogService } from '../audit-logs/audit-log.service';
import { fromDbDate } from '../common/dates/calendar-date';
import { NotificationsService } from '../notifications/notifications.service';
import { workflowActorsFor } from './permit-access';
import {
  checkTransition,
  PERMIT_TRANSITIONS,
  WorkflowAction,
} from './permit-workflow';
import { accessInfo, PermitRecord, PermitsService } from './permits.service';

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
 * Applies permit lifecycle transitions. Used by the approval workflow
 * (submit ... cancel) and by projects (start work, complete), so every
 * status change follows the same rules and leaves the same records.
 */
@Injectable()
export class PermitWorkflowService {
  constructor(
    private readonly permits: PermitsService,
    private readonly audit: AuditLogService,
    private readonly notifications: NotificationsService,
  ) {}

  /**
   * Loads a permit the caller can see (404 otherwise) and checks the action
   * against the workflow rules: 403 if the caller may never perform it on
   * this permit, 409 if the permit is not in a state that allows it.
   */
  async loadForAction(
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
   * gets 409 rather than silently acting on a different state. Writes the
   * status history, audit entry and notifications in the same transaction.
   */
  async transition(
    tx: Prisma.TransactionClient,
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

    await this.notifyStatusChange(tx, permit, action, to, reason);
  }

  /**
   * The applicant organization hears about every status change; reviewers
   * additionally hear about new submissions.
   */
  private async notifyStatusChange(
    tx: Prisma.TransactionClient,
    permit: PermitRecord,
    action: WorkflowAction,
    to: string,
    reason: string | null,
  ): Promise<void> {
    const payload = {
      permitId: permit.id,
      permitNumber: permit.permitNumber,
      status: to,
    };

    await this.notifications.notify(tx, {
      recipientIds: await this.notifications.membersOf(
        tx,
        [permit.applicantOrganizationId],
        [MembershipRole.UTILITY_PROVIDER],
      ),
      type: NotificationType.PERMIT_STATUS_CHANGED,
      title: `Permit ${permit.permitNumber} is now ${to}`,
      body:
        `"${permit.projectName}" moved from ${permit.status} to ${to}.` +
        (reason ? ` Reason: ${reason}` : ''),
      payload,
    });

    if (action === 'submit') {
      // The offices the permit was routed to (by location) hear about it.
      const routed = await tx.permitAuthority.findMany({
        where: { permitId: permit.id },
        select: { organizationId: true, responsibility: true },
      });
      const where = `${permit.roadName}, ${fromDbDate(permit.startDate)} to ${fromDbDate(permit.endDate)}`;
      for (const [responsibility, title, body] of [
        [
          AuthorityResponsibility.APPROVAL,
          `Permit ${permit.permitNumber} needs your approval`,
          `${permit.applicantOrganization.name} applied to dig in your area: "${permit.projectName}" on ${where}.`,
        ],
        [
          AuthorityResponsibility.NOTIFICATION,
          `Road work planned in your area: permit ${permit.permitNumber}`,
          `${permit.applicantOrganization.name} applied for "${permit.projectName}" on ${where}. You can respond with a note on the permit.`,
        ],
      ] as const) {
        await this.notifications.notify(tx, {
          recipientIds: await this.notifications.membersOf(
            tx,
            routed
              .filter((r) => r.responsibility === responsibility)
              .map((r) => r.organizationId),
            [MembershipRole.AUTHORITY],
          ),
          type: NotificationType.PERMIT_SUBMITTED,
          title,
          body,
          payload,
        });
      }
    }
  }
}
