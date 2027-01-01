import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuthUser, isAdmin } from '../auth/auth-user';
import {
  Paginated,
  paginated,
  toPrismaPage,
} from '../common/pagination/paginated';
import { ListUsersQueryDto } from './dto/list-users-query.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import {
  PublicUser,
  USER_DETAIL_SELECT,
  USER_PUBLIC_SELECT,
  UserDetail,
} from './users.select';
import { AuditAction } from '../audit-logs/audit-actions';
import { diff } from '../audit-logs/audit-diff';
import { AuditLogService } from '../audit-logs/audit-log.service';

/** Fields recorded in the audit log. Never add passwordHash. */
export const USER_AUDIT_FIELDS = ['name', 'email', 'status'] as const;

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLogService,
  ) {}

  /** ADMIN only (enforced by the controller). */
  async findAll(query: ListUsersQueryDto): Promise<Paginated<PublicUser>> {
    const membershipFilter: Prisma.OrganizationMembershipWhereInput = {
      organizationId: query.organizationId,
      role: query.role,
    };
    const where: Prisma.UserWhereInput = {
      status: query.status,
      ...((query.organizationId || query.role) && {
        memberships: { some: membershipFilter },
      }),
      ...(query.search && {
        OR: [
          { name: { contains: query.search, mode: 'insensitive' } },
          { email: { contains: query.search, mode: 'insensitive' } },
        ],
      }),
    };

    const [data, total] = await this.prisma.$transaction([
      this.prisma.user.findMany({
        where,
        select: USER_PUBLIC_SELECT,
        orderBy: [{ [query.sortBy]: query.sortOrder }, { id: 'asc' }],
        ...toPrismaPage(query),
      }),
      this.prisma.user.count({ where }),
    ]);

    return paginated(data, total, query);
  }

  /** Admins can view anyone; other users only themselves. */
  async findOne(actor: AuthUser, id: string): Promise<UserDetail> {
    if (actor.id !== id && !isAdmin(actor)) {
      throw new ForbiddenException('You can only view your own account');
    }

    const user = await this.prisma.user.findUnique({
      where: { id },
      select: USER_DETAIL_SELECT,
    });
    if (!user) {
      throw new NotFoundException('User not found');
    }
    return user;
  }

  /**
   * Users may change their own name. Admins may also change other users'
   * names and statuses, but never their own status (prevents self-lockout).
   */
  async update(
    actor: AuthUser,
    id: string,
    dto: UpdateUserDto,
  ): Promise<UserDetail> {
    const admin = isAdmin(actor);
    const self = actor.id === id;

    if (!self && !admin) {
      throw new ForbiddenException('You can only update your own account');
    }
    if (dto.status !== undefined) {
      if (!admin) {
        throw new ForbiddenException(
          'Only administrators can change account status',
        );
      }
      if (self) {
        throw new ForbiddenException(
          'Administrators cannot change their own status',
        );
      }
    }

    return this.prisma.$transaction(async (tx) => {
      const before = await tx.user.findUnique({
        where: { id },
        select: USER_PUBLIC_SELECT,
      });
      if (!before) {
        throw new NotFoundException('User not found');
      }

      const updated = await tx.user.update({
        where: { id },
        data: { name: dto.name, status: dto.status },
        select: USER_DETAIL_SELECT,
      });

      const changes = diff(before, updated, USER_AUDIT_FIELDS);
      if (changes) {
        await this.audit.record(
          {
            action: AuditAction.UserUpdated,
            entityType: 'user',
            entityId: id,
            ...changes,
          },
          tx,
        );
      }
      return updated;
    });
  }
}
