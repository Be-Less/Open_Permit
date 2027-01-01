import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  Organization,
  OrganizationType,
  Prisma,
} from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  Paginated,
  paginated,
  toPrismaPage,
} from '../common/pagination/paginated';
import { CreateOrganizationDto } from './dto/create-organization.dto';
import { ListOrganizationsQueryDto } from './dto/list-organizations-query.dto';
import { UpdateOrganizationDto } from './dto/update-organization.dto';
import { AuditAction } from '../audit-logs/audit-actions';
import { diff, snapshot } from '../audit-logs/audit-diff';
import { AuditLogService } from '../audit-logs/audit-log.service';

const ORGANIZATION_AUDIT_FIELDS = [
  'name',
  'code',
  'type',
  'contactEmail',
  'contactPhone',
  'isActive',
] as const satisfies readonly (keyof Organization)[];

@Injectable()
export class OrganizationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLogService,
  ) {}

  create(dto: CreateOrganizationDto): Promise<Organization> {
    return this.prisma.$transaction(async (tx) => {
      // Duplicate codes surface as P2002 and are mapped to 409 by the filter.
      const organization = await tx.organization.create({ data: dto });
      await this.audit.record(
        {
          action: AuditAction.OrganizationCreated,
          entityType: 'organization',
          entityId: organization.id,
          after: snapshot(organization, ORGANIZATION_AUDIT_FIELDS),
        },
        tx,
      );
      return organization;
    });
  }

  async findAll(
    query: ListOrganizationsQueryDto,
  ): Promise<Paginated<Organization>> {
    const where: Prisma.OrganizationWhereInput = {
      type: query.type,
      isActive: query.isActive,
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
        // Secondary key keeps page boundaries stable when values tie.
        orderBy: [{ [query.sortBy]: query.sortOrder }, { id: 'asc' }],
        ...toPrismaPage(query),
      }),
      this.prisma.organization.count({ where }),
    ]);

    return paginated(data, total, query);
  }

  async findOne(id: string): Promise<Organization> {
    const organization = await this.prisma.organization.findUnique({
      where: { id },
    });
    if (!organization) {
      throw new NotFoundException('Organization not found');
    }
    return organization;
  }

  async update(id: string, dto: UpdateOrganizationDto): Promise<Organization> {
    const organization = await this.findOne(id);
    // Admin rights come from PLATFORM memberships; deactivating it would
    // lock every administrator out at once.
    if (
      dto.isActive === false &&
      organization.type === OrganizationType.PLATFORM
    ) {
      throw new BadRequestException(
        'The platform organization cannot be deactivated',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.organization.update({
        where: { id },
        data: dto,
      });
      const changes = diff(organization, updated, ORGANIZATION_AUDIT_FIELDS);
      if (changes) {
        await this.audit.record(
          {
            action: AuditAction.OrganizationUpdated,
            entityType: 'organization',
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
