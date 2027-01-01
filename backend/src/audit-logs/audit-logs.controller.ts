import { Controller, Get, Query } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { MembershipRole } from '../generated/prisma/client';
import { Roles } from '../auth/decorators/roles.decorator';
import { Paginated } from '../common/pagination/paginated';
import { ApiPaginatedResponse } from '../common/swagger/api-paginated-response.decorator';
import { AuditLogsQueryService } from './audit-logs-query.service';
import { AuditLogDto } from './dto/audit-log.dto';
import { ListAuditLogsQueryDto } from './dto/list-audit-logs-query.dto';

@ApiTags('audit-logs')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Not authenticated' })
@Controller('audit-logs')
export class AuditLogsController {
  constructor(private readonly auditLogs: AuditLogsQueryService) {}

  /** Read-only: the audit trail cannot be changed through the API (or in the database). */
  @Get()
  @Roles(MembershipRole.ADMIN)
  @ApiPaginatedResponse(AuditLogDto)
  @ApiForbiddenResponse({ description: 'Requires ADMIN' })
  findAll(
    @Query() query: ListAuditLogsQueryDto,
  ): Promise<Paginated<AuditLogDto>> {
    return this.auditLogs.findAll(query);
  }
}
