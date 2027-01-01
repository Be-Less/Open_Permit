import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { MembershipRole } from '../generated/prisma/client';
import type { AuthUser } from '../auth/auth-user';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { Paginated } from '../common/pagination/paginated';
import { ApiPaginatedResponse } from '../common/swagger/api-paginated-response.decorator';
import { ConflictsService } from './conflicts.service';
import { CheckConflictsDto } from './dto/check-conflicts.dto';
import {
  CheckConflictsResponseDto,
  ConflictDto,
  DetectionResultDto,
} from './dto/conflict.dto';
import { ListConflictsQueryDto } from './dto/list-conflicts-query.dto';
import { UpdateConflictDto } from './dto/update-conflict.dto';

@ApiTags('conflicts')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Not authenticated' })
@Controller()
export class ConflictsController {
  constructor(private readonly conflicts: ConflictsService) {}

  @Post('conflicts/check')
  @HttpCode(HttpStatus.OK)
  @Roles(
    MembershipRole.UTILITY_PROVIDER,
    MembershipRole.AUTHORITY,
    MembershipRole.ADMIN,
  )
  @ApiOkResponse({
    type: CheckConflictsResponseDto,
    description: 'Conflicts a planned permit would have. Nothing is stored.',
  })
  @ApiBadRequestResponse({ description: 'Invalid dates or geometry' })
  check(@Body() dto: CheckConflictsDto): Promise<CheckConflictsResponseDto> {
    return this.conflicts.check(dto);
  }

  @Get('conflicts')
  @ApiPaginatedResponse(ConflictDto)
  findAll(
    @CurrentUser() actor: AuthUser,
    @Query() query: ListConflictsQueryDto,
  ): Promise<Paginated<ConflictDto>> {
    return this.conflicts.findAll(actor, query);
  }

  @Get('conflicts/:id')
  @ApiOkResponse({ type: ConflictDto })
  @ApiNotFoundResponse()
  findOne(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ConflictDto> {
    return this.conflicts.findOne(actor, id);
  }

  @Patch('conflicts/:id')
  @Roles(MembershipRole.AUTHORITY, MembershipRole.ADMIN)
  @ApiOkResponse({ type: ConflictDto })
  @ApiBadRequestResponse({
    description: 'Same status, or notes missing for RESOLVED/DISMISSED',
  })
  @ApiForbiddenResponse({ description: 'Requires AUTHORITY or ADMIN' })
  @ApiNotFoundResponse()
  updateStatus(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateConflictDto,
  ): Promise<ConflictDto> {
    return this.conflicts.updateStatus(actor, id, dto);
  }

  @Get('permits/:permitId/conflicts')
  @ApiOkResponse({ type: [ConflictDto] })
  @ApiNotFoundResponse({
    description: 'Permit does not exist or is not visible to you',
  })
  listForPermit(
    @CurrentUser() actor: AuthUser,
    @Param('permitId', ParseUUIDPipe) permitId: string,
  ): Promise<ConflictDto[]> {
    return this.conflicts.listForPermit(actor, permitId);
  }

  @Post('permits/:permitId/conflicts/detect')
  @HttpCode(HttpStatus.OK)
  @Roles(MembershipRole.AUTHORITY, MembershipRole.ADMIN)
  @ApiOkResponse({ type: DetectionResultDto })
  @ApiForbiddenResponse({ description: 'Requires AUTHORITY or ADMIN' })
  @ApiNotFoundResponse()
  @ApiConflictResponse({
    description: 'Permit is not active (e.g. DRAFT, CANCELLED)',
  })
  detect(
    @CurrentUser() actor: AuthUser,
    @Param('permitId', ParseUUIDPipe) permitId: string,
  ): Promise<DetectionResultDto> {
    return this.conflicts.detectForPermit(actor, permitId);
  }
}
