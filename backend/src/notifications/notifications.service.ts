import { Injectable, NotFoundException } from '@nestjs/common';
import {
  MembershipRole,
  MembershipStatus,
  NotificationType,
  Prisma,
  UserStatus,
} from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuthUser } from '../auth/auth-user';
import {
  Paginated,
  paginated,
  toPrismaPage,
} from '../common/pagination/paginated';
import { currentRequestMetadata } from '../common/request-context/request-context';
import { ListNotificationsQueryDto } from './dto/list-notifications-query.dto';
import { NotificationDto } from './dto/notification.dto';

type Tx = Prisma.TransactionClient;

export interface NotificationInput {
  recipientIds: readonly string[];
  type: NotificationType;
  title: string;
  body: string;
  /** Identifiers a client can use to link to the subject (permitId, conflictId, ...). */
  payload?: Record<string, string | number | null>;
  /**
   * Also notify the person performing the action. For consequences they may
   * not have seen on screen, such as a clash their submission created.
   */
  includeActor?: boolean;
}

const TITLE_MAX = 200;

/**
 * In-app notifications. They are written in the same transaction as the
 * change they announce (like audit entries), so a notification never
 * exists for a change that was rolled back and is never lost for one that
 * committed. Delivery by email or push could later be driven from this table.
 */
@Injectable()
export class NotificationsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Notifies the recipients, minus the person performing the action (no one
   * is notified of their own action) unless `includeActor` is set. Returns
   * how many were created.
   */
  async notify(tx: Tx, input: NotificationInput): Promise<number> {
    const actorId = currentRequestMetadata().actorId;
    const recipients = [...new Set(input.recipientIds)].filter(
      (id) => input.includeActor || id !== actorId,
    );
    if (recipients.length === 0) return 0;

    const { count } = await tx.notification.createMany({
      data: recipients.map((userId) => ({
        userId,
        type: input.type,
        title: input.title.slice(0, TITLE_MAX),
        body: input.body,
        payload: input.payload ?? Prisma.DbNull,
      })),
    });
    return count;
  }

  /**
   * Active users holding an active membership (optionally with given roles)
   * in any of the organizations. Pending and suspended accounts are excluded.
   */
  async membersOf(
    tx: Tx,
    organizationIds: readonly string[],
    roles?: readonly MembershipRole[],
  ): Promise<string[]> {
    if (organizationIds.length === 0) return [];
    return this.activeUserIds(tx, {
      organizationId: { in: [...organizationIds] },
      ...(roles && { role: { in: [...roles] } }),
    });
  }

  /** Active users with the role in any active organization (e.g. all reviewers). */
  usersWithRole(tx: Tx, role: MembershipRole): Promise<string[]> {
    return this.activeUserIds(tx, { role });
  }

  // --- reading -----------------------------------------------------------------

  async findAll(
    actor: AuthUser,
    query: ListNotificationsQueryDto,
  ): Promise<Paginated<NotificationDto> & { unreadCount: number }> {
    const where: Prisma.NotificationWhereInput = {
      userId: actor.id,
      type: query.type,
      ...(query.unread !== undefined && {
        readAt: query.unread ? null : { not: null },
      }),
    };
    const [data, total, unreadCount] = await this.prisma.$transaction([
      this.prisma.notification.findMany({
        where,
        select: NOTIFICATION_SELECT,
        orderBy: [{ createdAt: query.sortOrder }, { id: 'asc' }],
        ...toPrismaPage(query),
      }),
      this.prisma.notification.count({ where }),
      this.prisma.notification.count({
        where: { userId: actor.id, readAt: null },
      }),
    ]);
    return { ...paginated(data, total, query), unreadCount };
  }

  async unreadCount(actor: AuthUser): Promise<{ unreadCount: number }> {
    const unreadCount = await this.prisma.notification.count({
      where: { userId: actor.id, readAt: null },
    });
    return { unreadCount };
  }

  /** 404 for someone else's notification, so ids cannot be probed. */
  async markRead(actor: AuthUser, id: string): Promise<NotificationDto> {
    // Already-read notifications keep their original readAt.
    await this.prisma.notification.updateMany({
      where: { id, userId: actor.id, readAt: null },
      data: { readAt: new Date() },
    });
    const notification = await this.prisma.notification.findFirst({
      where: { id, userId: actor.id },
      select: NOTIFICATION_SELECT,
    });
    if (!notification) {
      throw new NotFoundException('Notification not found');
    }
    return notification;
  }

  async markAllRead(actor: AuthUser): Promise<{ updated: number }> {
    const { count } = await this.prisma.notification.updateMany({
      where: { userId: actor.id, readAt: null },
      data: { readAt: new Date() },
    });
    return { updated: count };
  }

  private async activeUserIds(
    tx: Tx,
    membership: Prisma.OrganizationMembershipWhereInput,
  ): Promise<string[]> {
    const rows = await tx.organizationMembership.findMany({
      where: {
        ...membership,
        status: MembershipStatus.ACTIVE,
        organization: { isActive: true },
        user: { status: UserStatus.ACTIVE },
      },
      select: { userId: true },
      distinct: ['userId'],
    });
    return rows.map((row) => row.userId);
  }
}

const NOTIFICATION_SELECT = {
  id: true,
  type: true,
  title: true,
  body: true,
  payload: true,
  readAt: true,
  createdAt: true,
} satisfies Prisma.NotificationSelect;
