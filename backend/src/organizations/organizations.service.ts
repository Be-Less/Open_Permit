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

@Injectable()
export class OrganizationsService {
  constructor(private readonly prisma: PrismaService) {}

  create(dto: CreateOrganizationDto): Promise<Organization> {
    // Duplicate codes surface as P2002 and are mapped to 409 by the filter.
    return this.prisma.organization.create({ data: dto });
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
    return this.prisma.organization.update({ where: { id }, data: dto });
  }
}
