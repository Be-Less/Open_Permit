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
import { Roles } from '../auth/decorators/roles.decorator';
import { ApiPaginatedResponse } from '../common/swagger/api-paginated-response.decorator';
import { Paginated } from '../common/pagination/paginated';
import { CreateOrganizationDto } from './dto/create-organization.dto';
import { ListOrganizationsQueryDto } from './dto/list-organizations-query.dto';
import { OrganizationDto } from './dto/organization.dto';
import { UpdateOrganizationDto } from './dto/update-organization.dto';
import { OrganizationsService } from './organizations.service';

@ApiTags('organizations')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Not authenticated' })
@Controller('organizations')
export class OrganizationsController {
  constructor(private readonly organizationsService: OrganizationsService) {}

  @Post()
  @Roles(MembershipRole.ADMIN)
  @ApiCreatedResponse({ type: OrganizationDto })
  @ApiForbiddenResponse({ description: 'Requires ADMIN' })
  @ApiConflictResponse({ description: 'Code already in use' })
  create(@Body() dto: CreateOrganizationDto): Promise<OrganizationDto> {
    return this.organizationsService.create(dto);
  }

  @Get()
  @ApiPaginatedResponse(OrganizationDto)
  findAll(
    @Query() query: ListOrganizationsQueryDto,
  ): Promise<Paginated<OrganizationDto>> {
    return this.organizationsService.findAll(query);
  }

  @Get(':id')
  @ApiOkResponse({ type: OrganizationDto })
  @ApiNotFoundResponse()
  findOne(@Param('id', ParseUUIDPipe) id: string): Promise<OrganizationDto> {
    return this.organizationsService.findOne(id);
  }

  @Patch(':id')
  @Roles(MembershipRole.ADMIN)
  @ApiOkResponse({ type: OrganizationDto })
  @ApiForbiddenResponse({ description: 'Requires ADMIN' })
  @ApiNotFoundResponse()
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateOrganizationDto,
  ): Promise<OrganizationDto> {
    return this.organizationsService.update(id, dto);
  }
}
