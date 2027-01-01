import { ConflictException, Injectable } from '@nestjs/common';
import {
  MembershipRole,
  MembershipStatus,
  OrganizationType,
  UserStatus,
} from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { USER_PUBLIC_SELECT, PublicUser } from '../users/users.select';
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  PasswordService,
} from './password.service';
import { AuditAction } from '../audit-logs/audit-actions';
import { snapshot } from '../audit-logs/audit-diff';
import { AuditLogService } from '../audit-logs/audit-log.service';
import { USER_AUDIT_FIELDS } from '../users/users.service';

export const PLATFORM_ORGANIZATION = {
  code: 'PLATFORM',
  name: 'OpenPermit Platform',
} as const;

export interface CreateAdminInput {
  email: string;
  name: string;
  password: string;
}

/**
 * Creates administrators from the command line (`npm run admin:create`).
 * Registration can never grant ADMIN, so this is how the first admin exists.
 */
@Injectable()
export class AdminBootstrapService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
    private readonly audit: AuditLogService,
  ) {}

  /** Returns a list of problems; empty when the input is acceptable. */
  validate(input: CreateAdminInput): string[] {
    const problems: string[] = [];
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email.trim())) {
      problems.push('email must be a valid email address');
    }
    const name = input.name.trim();
    if (name.length < 2 || name.length > 100) {
      problems.push('name must be 2-100 characters');
    }
    if (
      input.password.length < PASSWORD_MIN_LENGTH ||
      input.password.length > PASSWORD_MAX_LENGTH
    ) {
      problems.push(
        `password must be ${PASSWORD_MIN_LENGTH}-${PASSWORD_MAX_LENGTH} characters`,
      );
    }
    return problems;
  }

  async createAdmin(input: CreateAdminInput): Promise<PublicUser> {
    const email = input.email.trim().toLowerCase();
    const passwordHash = await this.passwords.hash(input.password);

    return this.prisma.$transaction(async (tx) => {
      if (await tx.user.count({ where: { email } })) {
        throw new ConflictException(
          `A user with email ${email} already exists`,
        );
      }

      const platform =
        (await tx.organization.findFirst({
          where: { type: OrganizationType.PLATFORM },
          orderBy: { createdAt: 'asc' },
        })) ??
        (await tx.organization.create({
          data: { ...PLATFORM_ORGANIZATION, type: OrganizationType.PLATFORM },
        }));

      const user = await tx.user.create({
        data: {
          email,
          name: input.name.trim(),
          passwordHash,
          status: UserStatus.ACTIVE,
        },
        select: USER_PUBLIC_SELECT,
      });
      await tx.organizationMembership.create({
        data: {
          userId: user.id,
          organizationId: platform.id,
          role: MembershipRole.ADMIN,
          status: MembershipStatus.ACTIVE,
          isPrimary: true,
          approvedAt: new Date(),
        },
      });
      await this.audit.record(
        {
          action: AuditAction.AdminCreated,
          entityType: 'user',
          entityId: user.id,
          actorId: null, // system action (command line)
          after: snapshot(user, USER_AUDIT_FIELDS),
          metadata: { source: 'cli', organizationId: platform.id },
        },
        tx,
      );
      return user;
    });
  }
}
