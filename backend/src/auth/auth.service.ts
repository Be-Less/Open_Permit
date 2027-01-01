import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import {
  MembershipStatus,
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

const INVALID_CREDENTIALS = 'Invalid email or password';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
    private readonly tokens: TokenService,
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
        await tx.organizationMembership.create({
          data: {
            userId: created.id,
            organizationId: organization.id,
            role,
            status: MembershipStatus.PENDING,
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
      throw new UnauthorizedException(INVALID_CREDENTIALS);
    }
    if (!(await this.passwords.verify(account.passwordHash, dto.password))) {
      throw new UnauthorizedException(INVALID_CREDENTIALS);
    }

    // Status is only revealed to someone who knows the password.
    if (account.status === UserStatus.PENDING) {
      throw new ForbiddenException(
        'Your account is awaiting administrator approval',
      );
    }
    if (account.status === UserStatus.SUSPENDED) {
      throw new ForbiddenException('Your account has been suspended');
    }

    const user = await this.prisma.user.update({
      where: { id: account.id },
      data: { lastLoginAt: new Date() },
      select: USER_PUBLIC_SELECT,
    });
    const token = await this.tokens.issue(user.id);

    return { ...token, tokenType: 'Bearer', user };
  }
}
