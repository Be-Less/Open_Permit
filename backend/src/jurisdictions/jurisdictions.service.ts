import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  JurisdictionLevel,
  OrganizationType,
  Prisma,
} from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditAction } from '../audit-logs/audit-actions';
import { AuditLogService } from '../audit-logs/audit-log.service';
import { SpatialRepository } from '../spatial/spatial.repository';
import { WorkSiteValidator } from '../spatial/work-site-validator.service';
import {
  JurisdictionAreaDto,
  LookupDto,
  LookupResultDto,
  SetJurisdictionDto,
} from './dto/jurisdiction.dto';
import { RoutedAuthority, routeTo } from './jurisdiction-rules';

type Tx = Prisma.TransactionClient;

export const NO_AUTHORITY_MESSAGE =
  'No municipality or road authority registered in OpenPermit covers this location, so nobody could approve it. ' +
  'Check the route on the map, or contact the administrator.';

/**
 * Who is responsible for work where. Authorities have boundaries; a permit
 * is routed to every municipality / road agency its work touches (they must
 * all approve) and to the wards it touches (they are informed).
 */
@Injectable()
export class JurisdictionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly spatial: SpatialRepository,
    private readonly workSites: WorkSiteValidator,
    private readonly audit: AuditLogService,
  ) {}

  /** For the application form: who would approve work drawn here. */
  async lookup(dto: LookupDto): Promise<LookupResultDto> {
    const sites = await this.workSites.prepare(dto.geometries);
    const covering = await this.spatial.authoritiesCovering({
      geometries: sites.map((s) => s.geometry),
    });
    const { approvers, informed } = routeTo(covering);
    const strip = ({
      organizationId,
      name,
      level,
      responsibility,
    }: RoutedAuthority) => ({
      organizationId,
      name,
      level,
      responsibility,
    });
    return { approvers: approvers.map(strip), informed: informed.map(strip) };
  }

  /**
   * Routes a permit being (re)submitted: replaces its responsible
   * authorities and resets their decisions. Refuses when no body could
   * approve the work.
   */
  async route(tx: Tx, permitId: string): Promise<RoutedAuthority[]> {
    const covering = await this.spatial.authoritiesCovering({ permitId }, tx);
    const { approvers, informed } = routeTo(covering);
    if (approvers.length === 0) {
      throw new BadRequestException(NO_AUTHORITY_MESSAGE);
    }

    const routed: RoutedAuthority[] = [...approvers, ...informed];
    await tx.permitAuthority.deleteMany({ where: { permitId } });
    await tx.permitAuthority.createMany({
      data: routed.map((a) => ({
        permitId,
        organizationId: a.organizationId,
        responsibility: a.responsibility,
      })),
    });
    return routed;
  }

  async areas(): Promise<JurisdictionAreaDto[]> {
    return this.spatial.jurisdictionAreas();
  }

  /** ADMIN: sets an authority's kind and boundary. */
  async setJurisdiction(
    organizationId: string,
    dto: SetJurisdictionDto,
  ): Promise<JurisdictionAreaDto> {
    const organization = await this.prisma.organization.findUnique({
      where: { id: organizationId },
    });
    if (!organization) {
      throw new NotFoundException('Organization not found');
    }
    if (organization.type !== OrganizationType.AUTHORITY) {
      throw new BadRequestException(
        'Only AUTHORITY organizations have a jurisdiction',
      );
    }

    let parentOrganizationId: string | null = null;
    if (dto.level === JurisdictionLevel.WARD) {
      if (!dto.parentOrganizationId) {
        throw new BadRequestException(
          'A ward needs parentOrganizationId: the municipality it belongs to',
        );
      }
      const parent = await this.prisma.organization.findUnique({
        where: { id: dto.parentOrganizationId },
      });
      if (
        !parent ||
        parent.type !== OrganizationType.AUTHORITY ||
        parent.jurisdictionLevel !== JurisdictionLevel.MUNICIPALITY
      ) {
        throw new BadRequestException(
          'parentOrganizationId must be a municipality',
        );
      }
      parentOrganizationId = parent.id;
    } else if (dto.parentOrganizationId) {
      throw new BadRequestException(
        'Only a ward belongs to a parent organization',
      );
    }

    // Validity of the boundary itself (self-intersections and the like).
    const problems = await this.spatial.validate([dto.area]);
    if (problems.length > 0) {
      throw new BadRequestException(problems.map((p) => `area: ${p.reason}`));
    }
    const area = {
      type: dto.area.type,
      coordinates: dto.area.coordinates,
    } as SetJurisdictionDto['area'];

    await this.prisma.$transaction(async (tx) => {
      await tx.organization.update({
        where: { id: organizationId },
        data: { jurisdictionLevel: dto.level, parentOrganizationId },
      });
      await this.spatial.setJurisdictionArea(tx, organizationId, area);
      await this.audit.record(
        {
          action: AuditAction.OrganizationJurisdictionSet,
          entityType: 'organization',
          entityId: organizationId,
          before: { jurisdictionLevel: organization.jurisdictionLevel },
          after: { jurisdictionLevel: dto.level, parentOrganizationId },
        },
        tx,
      );
    });

    const saved = (await this.spatial.jurisdictionAreas()).find(
      (a) => a.organizationId === organizationId,
    );
    return saved!;
  }
}
