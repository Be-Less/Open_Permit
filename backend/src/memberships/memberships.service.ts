import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  MembershipRole,
  MembershipStatus,
  NotificationType,
  Prisma,
  UserStatus,
} from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuthUser, isAdmin, isMemberOf } from '../auth/auth-user';
import {
  Paginated,
  paginated,
  toPrismaPage,
} from '../common/pagination/paginated';
import { AddMemberDto } from './dto/add-member.dto';
import { ListMembersQueryDto } from './dto/list-members-query.dto';
import { UpdateMembershipDto } from './dto/update-membership.dto';
import {
  canTransitionMembership,
  roleForOrganizationType,
} from './membership-rules';
import { AuditAction } from '../audit-logs/audit-actions';
import { diff, snapshot } from '../audit-logs/audit-diff';
import { AuditLogService } from '../audit-logs/audit-log.service';
import { NotificationsService } from '../notifications/notifications.service';

const MEMBERSHIP_AUDIT_FIELDS = [
  'userId',
  'organizationId',
  'role',
  'status',
  'isPrimary',
] as const;

const MEMBERSHIP_SELECT = {
  id: true,
  userId: true,
  organizationId: true,
  role: true,
  status: true,
  isPrimary: true,
  approvedById: true,
  approvedAt: true,
  createdAt: true,
  updatedAt: true,
  user: { select: { id: true, name: true, email: true } },
} satisfies Prisma.OrganizationMembershipSelect;

export type MembershipView = Prisma.OrganizationMembershipGetPayload<{
  select: typeof MEMBERSHIP_SELECT;
}>;

type Tx = Prisma.TransactionClient;

@Injectable()
export class MembershipsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLogService,
    private readonly notifications: NotificationsService,
  ) {}

  /** Admins, or active members of the organization, can list its members. */
  async listMembers(
    actor: AuthUser,
    organizationId: string,
    query: ListMembersQueryDto,
  ): Promise<Paginated<MembershipView>> {
    if (!isAdmin(actor) && !isMemberOf(actor, organizationId)) {
      throw new ForbiddenException('You are not a member of this organization');
    }
    await this.ensureOrganizationExists(organizationId);

    const where: Prisma.OrganizationMembershipWhereInput = {
      organizationId,
      status: query.status,
    };
    const [data, total] = await this.prisma.$transaction([
      this.prisma.organizationMembership.findMany({
        where,
        select: MEMBERSHIP_SELECT,
        orderBy: [{ createdAt: query.sortOrder }, { id: 'asc' }],
        ...toPrismaPage(query),
      }),
      this.prisma.organizationMembership.count({ where }),
    ]);
    return paginated(data, total, query);
  }

  /**
   * ADMIN adds an existing user to an organization. The membership is
   * ACTIVE immediately (the admin is the approver), and a PENDING user is
   * activated. Suspended users stay suspended.
   */
  async addMember(
    actor: AuthUser,
    organizationId: string,
    dto: AddMemberDto,
  ): Promise<MembershipView> {
    return this.prisma.$transaction(async (tx) => {
      const organization = await tx.organization.findUnique({
        where: { id: organizationId },
      });
      if (!organization) {
        throw new NotFoundException('Organization not found');
      }
      if (!organization.isActive) {
        throw new BadRequestException(
          'Cannot add members to an inactive organization',
        );
      }

      const user = await tx.user.findUnique({
        where: { id: dto.userId },
        select: { id: true, status: true },
      });
      if (!user) {
        throw new NotFoundException('User not found');
      }

      const makePrimary =
        dto.isPrimary ?? !(await this.hasPrimary(tx, user.id));
      if (makePrimary) {
        await this.clearPrimary(tx, user.id);
      }

      // A duplicate (user, organization) pair raises P2002 -> 409.
      const membership = await tx.organizationMembership.create({
        data: {
          userId: user.id,
          organizationId,
          role: roleForOrganizationType(organization.type),
          status: MembershipStatus.ACTIVE,
          isPrimary: makePrimary,
          approvedById: actor.id,
          approvedAt: new Date(),
        },
        select: MEMBERSHIP_SELECT,
      });

      await this.audit.record(
        {
          action: AuditAction.MembershipAdded,
          entityType: 'membership',
          entityId: membership.id,
          after: snapshot(membership, MEMBERSHIP_AUDIT_FIELDS),
        },
        tx,
      );
      await this.activatePendingUser(tx, user.id, membership.id);
      await this.notifyApproved(
        tx,
        membership.userId,
        membership.id,
        organization.id,
      );
      return membership;
    });
  }

  /** ADMIN approves, rejects, revokes or reinstates a membership, or sets it primary. */
  async update(
    actor: AuthUser,
    membershipId: string,
    dto: UpdateMembershipDto,
  ): Promise<MembershipView> {
    if (dto.status === undefined && dto.isPrimary === undefined) {
      throw new BadRequestException('Nothing to update');
    }

    return this.prisma.$transaction(async (tx) => {
      const membership = await tx.organizationMembership.findUnique({
        where: { id: membershipId },
        include: { organization: { select: { isActive: true } } },
      });
      if (!membership) {
        throw new NotFoundException('Membership not found');
      }

      let status = membership.status;
      const data: Prisma.OrganizationMembershipUncheckedUpdateInput = {};

      if (dto.status !== undefined && dto.status !== membership.status) {
        if (!canTransitionMembership(membership.status, dto.status)) {
          throw new BadRequestException(
            `Cannot change membership from ${membership.status} to ${dto.status}`,
          );
        }

        if (dto.status === MembershipStatus.ACTIVE) {
          if (!membership.organization.isActive) {
            throw new BadRequestException(
              'Cannot activate a membership in an inactive organization',
            );
          }
          data.approvedById = actor.id;
          data.approvedAt = new Date();
        } else {
          // REVOKED
          if (
            membership.role === MembershipRole.ADMIN &&
            membership.status === MembershipStatus.ACTIVE
          ) {
            await this.ensureNotLastAdmin(tx, membership.id);
          }
          data.isPrimary = false;
        }
        data.status = dto.status;
        status = dto.status;
      }

      if (dto.isPrimary !== undefined) {
        if (dto.isPrimary && status !== MembershipStatus.ACTIVE) {
          throw new BadRequestException(
            'Only an ACTIVE membership can be primary',
          );
        }
        if (dto.isPrimary && !membership.isPrimary) {
          await this.clearPrimary(tx, membership.userId);
        }
        data.isPrimary = dto.isPrimary && status === MembershipStatus.ACTIVE;
      } else if (
        status === MembershipStatus.ACTIVE &&
        !(await this.hasPrimary(tx, membership.userId))
      ) {
        // First active membership becomes primary automatically.
        data.isPrimary = true;
      }

      const updated = await tx.organizationMembership.update({
        where: { id: membership.id },
        data,
        select: MEMBERSHIP_SELECT,
      });

      const changes = diff(membership, updated, MEMBERSHIP_AUDIT_FIELDS);
      if (changes) {
        await this.audit.record(
          {
            action: AuditAction.MembershipUpdated,
            entityType: 'membership',
            entityId: membership.id,
            ...changes,
          },
          tx,
        );
      }

      if (status === MembershipStatus.ACTIVE) {
        await this.activatePendingUser(tx, membership.userId, membership.id);
      }
      if (
        membership.status !== MembershipStatus.ACTIVE &&
        status === MembershipStatus.ACTIVE
      ) {
        await this.notifyApproved(
          tx,
          membership.userId,
          membership.id,
          membership.organizationId,
        );
      }
      return updated;
    });
  }

  // ---------------------------------------------------------------------------

  private async ensureOrganizationExists(id: string): Promise<void> {
    const count = await this.prisma.organization.count({ where: { id } });
    if (!count) {
      throw new NotFoundException('Organization not found');
    }
  }

  private async hasPrimary(tx: Tx, userId: string): Promise<boolean> {
    return (
      (await tx.organizationMembership.count({
        where: { userId, isPrimary: true },
      })) > 0
    );
  }

  /** Must run before setting a new primary (partial unique index). */
  private async clearPrimary(tx: Tx, userId: string): Promise<void> {
    await tx.organizationMembership.updateMany({
      where: { userId, isPrimary: true },
      data: { isPrimary: false },
    });
  }

  private async notifyApproved(
    tx: Tx,
    userId: string,
    membershipId: string,
    organizationId: string,
  ): Promise<void> {
    const organization = await tx.organization.findUniqueOrThrow({
      where: { id: organizationId },
      select: { name: true },
    });
    await this.notifications.notify(tx, {
      recipientIds: [userId],
      type: NotificationType.MEMBERSHIP_APPROVED,
      title: `You are now a member of ${organization.name}`,
      body: `Your membership of ${organization.name} is active. You can sign in and act on its behalf.`,
      payload: { membershipId, organizationId },
    });
  }

  /** Activates a PENDING account whose membership was just approved (audited). */
  private async activatePendingUser(
    tx: Tx,
    userId: string,
    membershipId: string,
  ): Promise<void> {
    const { count } = await tx.user.updateMany({
      where: { id: userId, status: UserStatus.PENDING },
      data: { status: UserStatus.ACTIVE },
    });
    if (count > 0) {
      await this.audit.record(
        {
          action: AuditAction.UserUpdated,
          entityType: 'user',
          entityId: userId,
          before: { status: UserStatus.PENDING },
          after: { status: UserStatus.ACTIVE },
          metadata: { reason: 'membership_approved', membershipId },
        },
        tx,
      );
    }
  }

  /**
   * Prevents locking everyone out of administration. The effective admin
   * rows are locked (FOR UPDATE) so two concurrent revocations cannot both
   * see "another admin still exists".
   */
  private async ensureNotLastAdmin(
    tx: Tx,
    membershipId: string,
  ): Promise<void> {
    const admins = await tx.$queryRaw<{ id: string }[]>`
      SELECT m.id
      FROM organization_memberships m
      JOIN users u ON u.id = m.user_id
      JOIN organizations o ON o.id = m.organization_id
      WHERE m.role = 'ADMIN'
        AND m.status = 'ACTIVE'
        AND u.status = 'ACTIVE'
        AND o.is_active
      FOR UPDATE OF m
    `;
    const others = admins.filter((row) => row.id !== membershipId);
    if (others.length === 0) {
      throw new ConflictException(
        'Cannot revoke the last active administrator',
      );
    }
  }
}
