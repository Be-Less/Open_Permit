import {
  Body,
  Controller,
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
import { AddMemberDto } from './dto/add-member.dto';
import { ListMembersQueryDto } from './dto/list-members-query.dto';
import { MembershipDto } from './dto/membership.dto';
import { UpdateMembershipDto } from './dto/update-membership.dto';
import { MembershipsService } from './memberships.service';

@ApiTags('memberships')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Not authenticated' })
@Controller()
export class MembershipsController {
  constructor(private readonly membershipsService: MembershipsService) {}

  @Get('organizations/:organizationId/members')
  @ApiPaginatedResponse(MembershipDto)
  @ApiForbiddenResponse({
    description: 'Not ADMIN and not a member of the organization',
  })
  @ApiNotFoundResponse()
  listMembers(
    @CurrentUser() actor: AuthUser,
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Query() query: ListMembersQueryDto,
  ): Promise<Paginated<MembershipDto>> {
    return this.membershipsService.listMembers(actor, organizationId, query);
  }

  @Post('organizations/:organizationId/members')
  @Roles(MembershipRole.ADMIN)
  @ApiCreatedResponse({ type: MembershipDto })
  @ApiBadRequestResponse({ description: 'Organization is inactive' })
  @ApiForbiddenResponse({ description: 'Requires ADMIN' })
  @ApiNotFoundResponse({ description: 'Organization or user not found' })
  @ApiConflictResponse({ description: 'User is already a member' })
  addMember(
    @CurrentUser() actor: AuthUser,
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @Body() dto: AddMemberDto,
  ): Promise<MembershipDto> {
    return this.membershipsService.addMember(actor, organizationId, dto);
  }

  @Patch('memberships/:id')
  @Roles(MembershipRole.ADMIN)
  @ApiOkResponse({ type: MembershipDto })
  @ApiBadRequestResponse({ description: 'Invalid status change' })
  @ApiForbiddenResponse({ description: 'Requires ADMIN' })
  @ApiNotFoundResponse()
  @ApiConflictResponse({
    description: 'Would remove the last active administrator',
  })
  update(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateMembershipDto,
  ): Promise<MembershipDto> {
    return this.membershipsService.update(actor, id, dto);
  }
}
