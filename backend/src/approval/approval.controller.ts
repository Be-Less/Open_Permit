import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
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
import { MembershipRole } from '../generated/prisma/client';
import type { AuthUser } from '../auth/auth-user';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { ApprovalService } from './approval.service';
import {
  ApproveDto,
  CancelDto,
  CommentDto,
  CreateCommentDto,
  DecisionDto,
  PermitHistoryDto,
  WorkflowResultDto,
} from './dto/workflow.dto';

const { UTILITY_PROVIDER, AUTHORITY, ADMIN } = MembershipRole;

@ApiTags('approval workflow')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Not authenticated' })
@ApiNotFoundResponse({
  description: 'Permit does not exist or is not visible to you',
})
@ApiForbiddenResponse({
  description: 'You cannot perform this action on this permit',
})
@Controller('permits/:id')
export class ApprovalController {
  constructor(private readonly approval: ApprovalService) {}

  @Post('submit')
  @HttpCode(HttpStatus.OK)
  @Roles(UTILITY_PROVIDER)
  @ApiOperation({
    summary: 'Submit (or resubmit) a permit for review',
    description:
      'DRAFT or REQUESTED_MODIFICATION -> SUBMITTED. Runs conflict detection.',
  })
  @ApiOkResponse({ type: WorkflowResultDto })
  @ApiBadRequestResponse({ description: 'Start date is in the past' })
  @ApiConflictResponse({ description: 'Not in a submittable state' })
  submit(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<WorkflowResultDto> {
    return this.approval.submit(actor, id);
  }

  @Post('start-review')
  @HttpCode(HttpStatus.OK)
  @Roles(AUTHORITY, ADMIN)
  @ApiOperation({ summary: 'SUBMITTED -> UNDER_REVIEW' })
  @ApiOkResponse({ type: WorkflowResultDto })
  @ApiConflictResponse({ description: 'Not SUBMITTED' })
  startReview(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<WorkflowResultDto> {
    return this.approval.startReview(actor, id);
  }

  @Post('approve')
  @HttpCode(HttpStatus.OK)
  @Roles(AUTHORITY, ADMIN)
  @ApiOperation({
    summary: 'UNDER_REVIEW -> APPROVED',
    description:
      'Re-runs conflict detection. Refused while CRITICAL conflicts are OPEN unless conflictOverrideReason is given. Creates the project.',
  })
  @ApiOkResponse({ type: WorkflowResultDto })
  @ApiConflictResponse({
    description:
      'Not UNDER_REVIEW, work period already ended, or open CRITICAL conflicts',
  })
  approve(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ApproveDto,
  ): Promise<WorkflowResultDto> {
    return this.approval.approve(actor, id, dto);
  }

  @Post('reject')
  @HttpCode(HttpStatus.OK)
  @Roles(AUTHORITY, ADMIN)
  @ApiOperation({ summary: 'UNDER_REVIEW -> REJECTED (final)' })
  @ApiOkResponse({ type: WorkflowResultDto })
  @ApiConflictResponse({ description: 'Not UNDER_REVIEW' })
  reject(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: DecisionDto,
  ): Promise<WorkflowResultDto> {
    return this.approval.reject(actor, id, dto);
  }

  @Post('request-modification')
  @HttpCode(HttpStatus.OK)
  @Roles(AUTHORITY, ADMIN)
  @ApiOperation({ summary: 'UNDER_REVIEW -> REQUESTED_MODIFICATION' })
  @ApiOkResponse({ type: WorkflowResultDto })
  @ApiConflictResponse({ description: 'Not UNDER_REVIEW' })
  requestModification(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: DecisionDto,
  ): Promise<WorkflowResultDto> {
    return this.approval.requestModification(actor, id, dto);
  }

  @Post('cancel')
  @HttpCode(HttpStatus.OK)
  @Roles(UTILITY_PROVIDER, ADMIN)
  @ApiOperation({ summary: 'Cancel a permit before work starts (final)' })
  @ApiOkResponse({ type: WorkflowResultDto })
  @ApiConflictResponse({
    description: 'Work has started or the permit is already final',
  })
  cancel(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CancelDto,
  ): Promise<WorkflowResultDto> {
    return this.approval.cancel(actor, id, dto);
  }

  @Get('history')
  @ApiOperation({ summary: 'Status changes and review decisions' })
  @ApiOkResponse({ type: PermitHistoryDto })
  history(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<PermitHistoryDto> {
    return this.approval.history(actor, id);
  }

  @Get('comments')
  @ApiOperation({
    summary: 'Coordination notes on the permit',
    description:
      'Readable by anyone who can see the permit, and by departments whose own permits clash with it.',
  })
  @ApiOkResponse({ type: [CommentDto] })
  comments(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<CommentDto[]> {
    return this.approval.comments(actor, id);
  }

  @Post('comments')
  @ApiOperation({
    summary:
      'Write a coordination note (e.g. a ward or a department with clashing work responding)',
  })
  @ApiOkResponse({ type: CommentDto })
  addComment(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateCommentDto,
  ): Promise<CommentDto> {
    return this.approval.addComment(actor, id, dto);
  }
}
