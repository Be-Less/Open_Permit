import {
  Body,
  Controller,
  Delete,
  Get,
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
  ApiCreatedResponse,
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
import { CreatePermitDto } from './dto/create-permit.dto';
import { ListPermitsQueryDto } from './dto/list-permits-query.dto';
import { PermitDto } from './dto/permit.dto';
import { UpdatePermitDto } from './dto/update-permit.dto';
import { PermitsService } from './permits.service';

@ApiTags('permits')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Not authenticated' })
@Controller('permits')
export class PermitsController {
  constructor(private readonly permitsService: PermitsService) {}

  @Post()
  @Roles(MembershipRole.UTILITY_PROVIDER)
  @ApiCreatedResponse({ type: PermitDto, description: 'Created as DRAFT' })
  @ApiBadRequestResponse({ description: 'Invalid fields, dates or geometry' })
  @ApiForbiddenResponse({
    description: 'Requires UTILITY_PROVIDER in the applicant organization',
  })
  create(
    @CurrentUser() actor: AuthUser,
    @Body() dto: CreatePermitDto,
  ): Promise<PermitDto> {
    return this.permitsService.create(actor, dto);
  }

  @Get()
  @ApiPaginatedResponse(PermitDto)
  findAll(
    @CurrentUser() actor: AuthUser,
    @Query() query: ListPermitsQueryDto,
  ): Promise<Paginated<PermitDto>> {
    return this.permitsService.findAll(actor, query);
  }

  @Get(':id')
  @ApiOkResponse({ type: PermitDto })
  @ApiNotFoundResponse({ description: 'Does not exist or not visible to you' })
  findOne(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<PermitDto> {
    return this.permitsService.findOne(actor, id);
  }

  @Patch(':id')
  @ApiOkResponse({ type: PermitDto })
  @ApiBadRequestResponse({ description: 'Invalid fields, dates or geometry' })
  @ApiForbiddenResponse({ description: 'Not the applicant organization' })
  @ApiNotFoundResponse()
  @ApiConflictResponse({
    description: 'Not editable in its current status, or version mismatch',
  })
  update(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePermitDto,
  ): Promise<PermitDto> {
    return this.permitsService.update(actor, id, dto);
  }

  @Delete(':id')
  @ApiOkResponse({ description: 'Draft deleted' })
  @ApiForbiddenResponse({ description: 'Not the applicant organization' })
  @ApiNotFoundResponse()
  @ApiConflictResponse({ description: 'Only drafts can be deleted' })
  remove(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<{ id: string; deleted: true }> {
    return this.permitsService.remove(actor, id);
  }
}
