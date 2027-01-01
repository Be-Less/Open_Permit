import { Injectable } from '@nestjs/common';
import { MembershipStatus, UserStatus } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuthUser } from './auth-user';

@Injectable()
export class AuthUserService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Loads the caller's identity and effective permissions, or null if the
   * user does not exist or is not ACTIVE. Only ACTIVE memberships in active
   * organizations count.
   */
  async load(userId: string): Promise<AuthUser | null> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        name: true,
        status: true,
        memberships: {
          where: {
            status: MembershipStatus.ACTIVE,
            organization: { isActive: true },
          },
          select: {
            id: true,
            organizationId: true,
            role: true,
            isPrimary: true,
            organization: { select: { type: true } },
          },
          orderBy: { createdAt: 'asc' },
        },
      },
    });

    if (!user || user.status !== UserStatus.ACTIVE) {
      return null;
    }

    return {
      id: user.id,
      email: user.email,
      name: user.name,
      memberships: user.memberships.map((m) => ({
        membershipId: m.id,
        organizationId: m.organizationId,
        organizationType: m.organization.type,
        role: m.role,
        isPrimary: m.isPrimary,
      })),
    };
  }
}
