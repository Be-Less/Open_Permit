import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import {
  MembershipRole,
  MembershipStatus,
  NotificationType,
  Prisma,
  UserStatus,
} from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  Paginated,
  paginated,
  toPrismaPage,
} from '../common/pagination/paginated';
import { roleForOrganizationType } from '../memberships/membership-rules';
import { USER_PUBLIC_SELECT } from '../users/users.select';
import {
  LoginResponseDto,
  RegisterResponseDto,
  RegistrationOrganizationDto,
} from './dto/auth-responses.dto';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import {
  RegistrationOrganizationsQueryDto,
  SELF_REGISTRATION_TYPES,
} from './dto/registration-organizations-query.dto';
import { PasswordService } from './password.service';
import { TokenService } from './token.service';
import { AuditAction } from '../audit-logs/audit-actions';
import { snapshot } from '../audit-logs/audit-diff';
import { AuditLogService } from '../audit-logs/audit-log.service';
import { NotificationsService } from '../notifications/notifications.service';
import { USER_AUDIT_FIELDS } from '../users/users.service';

type LoginFailureReason =
  'unknown_email' | 'wrong_password' | 'account_pending' | 'account_suspended';

const INVALID_CREDENTIALS = 'Invalid email or password';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
    private readonly tokens: TokenService,
    private readonly audit: AuditLogService,
    private readonly notifications: NotificationsService,
  ) {}

  /** Active organizations that accept join requests (public). */
  async registrationOrganizations(
    query: RegistrationOrganizationsQueryDto,
  ): Promise<Paginated<RegistrationOrganizationDto>> {
    const where: Prisma.OrganizationWhereInput = {
      isActive: true,
      type: query.type ?? { in: [...SELF_REGISTRATION_TYPES] },
      ...(query.search && {
        OR: [
          { name: { contains: query.search, mode: 'insensitive' } },
          { code: { contains: query.search, mode: 'insensitive' } },
        ],
      }),
    };
    const [data, total] = await this.prisma.$transaction([
      this.prisma.organization.findMany({
        where,
        select: { id: true, name: true, code: true, type: true },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        ...toPrismaPage(query),
      }),
      this.prisma.organization.count({ where }),
    ]);
    return paginated(data, total, query);
  }

  /**
   * Creates a PENDING user with a PENDING membership request. The user can
   * sign in once an administrator approves the membership.
   */
  async register(dto: RegisterDto): Promise<RegisterResponseDto> {
    const organization = await this.prisma.organization.findUnique({
      where: { id: dto.organizationId },
    });
    const selfRegistrable =
      organization?.isActive &&
      (SELF_REGISTRATION_TYPES as readonly string[]).includes(
        organization.type,
      );
    if (!organization || !selfRegistrable) {
      throw new BadRequestException(
        'Organization is not open for registration',
      );
    }

    const passwordHash = await this.passwords.hash(dto.password);
    const role = roleForOrganizationType(organization.type);

    try {
      const user = await this.prisma.$transaction(async (tx) => {
        const created = await tx.user.create({
          data: {
            email: dto.email,
            name: dto.name,
            passwordHash,
            status: UserStatus.PENDING,
          },
          select: USER_PUBLIC_SELECT,
        });
        const membership = await tx.organizationMembership.create({
          data: {
            userId: created.id,
            organizationId: organization.id,
            role,
            status: MembershipStatus.PENDING,
          },
        });

        // Self-registration: the new user is the actor.
        await this.audit.record(
          {
            action: AuditAction.UserRegistered,
            entityType: 'user',
            entityId: created.id,
            actorId: created.id,
            after: snapshot(created, USER_AUDIT_FIELDS),
          },
          tx,
        );
        await this.audit.record(
          {
            action: AuditAction.MembershipRequested,
            entityType: 'membership',
            entityId: membership.id,
            actorId: created.id,
            after: {
              userId: created.id,
              organizationId: organization.id,
              role,
              status: MembershipStatus.PENDING,
            },
          },
          tx,
        );
        await this.notifications.notify(tx, {
          recipientIds: await this.notifications.usersWithRole(
            tx,
            MembershipRole.ADMIN,
          ),
          type: NotificationType.MEMBERSHIP_REQUESTED,
          title: `${created.name} asked to join ${organization.name}`,
          body: `${created.name} (${created.email}) registered and requested ${role} access to ${organization.name}. Review the request under the organization's members.`,
          payload: {
            userId: created.id,
            organizationId: organization.id,
            membershipId: membership.id,
          },
        });
        return created;
      });

      return {
        user,
        membership: {
          organizationId: organization.id,
          role,
          status: MembershipStatus.PENDING,
        },
        message:
          'Registration received. You can sign in once an administrator approves your membership.',
      };
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException(
          'An account with this email already exists',
        );
      }
      throw error;
    }
  }

  async login(dto: LoginDto): Promise<LoginResponseDto> {
    const account = await this.prisma.user.findUnique({
      where: { email: dto.email },
      select: { id: true, passwordHash: true, status: true },
    });

    if (!account) {
      await this.passwords.verifyDummy(dto.password);
      await this.recordLoginFailure(dto.email, 'unknown_email');
      throw new UnauthorizedException(INVALID_CREDENTIALS);
    }
    if (!(await this.passwords.verify(account.passwordHash, dto.password))) {
      await this.recordLoginFailure(dto.email, 'wrong_password', account.id);
      throw new UnauthorizedException(INVALID_CREDENTIALS);
    }

    // Status is only revealed to someone who knows the password.
    if (account.status === UserStatus.PENDING) {
      await this.recordLoginFailure(dto.email, 'account_pending', account.id);
      throw new ForbiddenException(
        'Your account is awaiting administrator approval',
      );
    }
    if (account.status === UserStatus.SUSPENDED) {
      await this.recordLoginFailure(dto.email, 'account_suspended', account.id);
      throw new ForbiddenException('Your account has been suspended');
    }

    const user = await this.prisma.$transaction(async (tx) => {
      const loggedIn = await tx.user.update({
        where: { id: account.id },
        data: { lastLoginAt: new Date() },
        select: USER_PUBLIC_SELECT,
      });
      await this.audit.record(
        {
          action: AuditAction.AuthLoginSucceeded,
          entityType: 'user',
          entityId: account.id,
          actorId: account.id,
        },
        tx,
      );
      return loggedIn;
    });
    const token = await this.tokens.issue(user.id);

    return { ...token, tokenType: 'Bearer', user };
  }

  /**
   * Failed sign-ins are recorded for security monitoring. The attempted
   * email is kept (it may not belong to any account); passwords never are.
   */
  private recordLoginFailure(
    email: string,
    reason: LoginFailureReason,
    userId?: string,
  ): Promise<void> {
    return this.audit.record({
      action: AuditAction.AuthLoginFailed,
      entityType: 'user',
      entityId: userId ?? null,
      actorId: null,
      metadata: { email, reason },
    });
  }
}
