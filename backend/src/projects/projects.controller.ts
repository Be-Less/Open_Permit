import {
  Body,
  Controller,
  Delete,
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
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { AuthUser } from '../auth/auth-user';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Paginated } from '../common/pagination/paginated';
import { ApiPaginatedResponse } from '../common/swagger/api-paginated-response.decorator';
import { ProjectDto } from './dto/project.dto';
import {
  AssignContractorDto,
  CompleteProjectDto,
  ListProjectsQueryDto,
  StartWorkDto,
  UpdateProgressDto,
  VerifyRestorationDto,
} from './dto/project-requests.dto';
import { ProjectsService } from './projects.service';

@ApiTags('projects')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Not authenticated' })
@Controller('projects')
export class ProjectsController {
  constructor(private readonly projects: ProjectsService) {}

  @Get()
  @ApiOperation({
    summary: 'Projects you can see (same visibility as their permits)',
  })
  @ApiPaginatedResponse(ProjectDto)
  findAll(
    @CurrentUser() actor: AuthUser,
    @Query() query: ListProjectsQueryDto,
  ): Promise<Paginated<ProjectDto>> {
    return this.projects.findAll(actor, query);
  }

  @Get(':id')
  @ApiOkResponse({ type: ProjectDto })
  @ApiNotFoundResponse()
  findOne(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ProjectDto> {
    return this.projects.findOne(actor, id);
  }

  @Post(':id/assignments')
  @ApiOperation({
    summary: 'Assign a contractor organization (applicant or admin)',
  })
  @ApiOkResponse({ type: ProjectDto })
  @ApiBadRequestResponse({
    description: 'Not an active contractor organization',
  })
  @ApiForbiddenResponse()
  @ApiNotFoundResponse()
  @ApiConflictResponse({
    description: 'Already assigned, or permit not APPROVED / IN_PROGRESS',
  })
  assignContractor(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AssignContractorDto,
  ): Promise<ProjectDto> {
    return this.projects.assignContractor(actor, id, dto);
  }

  @Delete(':id/assignments/:organizationId')
  @ApiOperation({
    summary: 'Remove a contractor (not the last one while work is in progress)',
  })
  @ApiOkResponse({ type: ProjectDto })
  @ApiForbiddenResponse()
  @ApiNotFoundResponse()
  @ApiConflictResponse()
  removeContractor(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
  ): Promise<ProjectDto> {
    return this.projects.removeContractor(actor, id, organizationId);
  }

  @Post(':id/start')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Start work: APPROVED -> IN_PROGRESS (applicant or assigned contractor)',
  })
  @ApiOkResponse({ type: ProjectDto })
  @ApiBadRequestResponse({
    description: 'Start date outside the permitted period or in the future',
  })
  @ApiForbiddenResponse()
  @ApiNotFoundResponse()
  @ApiConflictResponse({
    description: 'Not APPROVED, or no contractor assigned',
  })
  startWork(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: StartWorkDto,
  ): Promise<ProjectDto> {
    return this.projects.startWork(actor, id, dto);
  }

  @Patch(':id/progress')
  @ApiOperation({
    summary: 'Report construction progress (assigned contractor)',
  })
  @ApiOkResponse({ type: ProjectDto })
  @ApiBadRequestResponse({
    description: 'Invalid value, or a decrease without a note',
  })
  @ApiForbiddenResponse()
  @ApiNotFoundResponse()
  @ApiConflictResponse({ description: 'Work is not IN_PROGRESS' })
  updateProgress(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateProgressDto,
  ): Promise<ProjectDto> {
    return this.projects.updateProgress(actor, id, dto);
  }

  @Post(':id/complete')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Complete work with restoration details: IN_PROGRESS -> COMPLETED (assigned contractor)',
  })
  @ApiOkResponse({ type: ProjectDto })
  @ApiBadRequestResponse({
    description: 'Dates in the future or before work started',
  })
  @ApiForbiddenResponse()
  @ApiNotFoundResponse()
  @ApiConflictResponse({ description: 'Work is not IN_PROGRESS' })
  complete(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CompleteProjectDto,
  ): Promise<ProjectDto> {
    return this.projects.complete(actor, id, dto);
  }

  @Post(':id/verify-restoration')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Confirm the road was properly restored (authority or admin)',
  })
  @ApiOkResponse({ type: ProjectDto })
  @ApiForbiddenResponse()
  @ApiNotFoundResponse()
  @ApiConflictResponse({
    description: 'Work not completed or restoration not reported',
  })
  verifyRestoration(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: VerifyRestorationDto,
  ): Promise<ProjectDto> {
    return this.projects.verifyRestoration(actor, id, dto);
  }
}
