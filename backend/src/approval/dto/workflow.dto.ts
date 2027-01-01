import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { PermitStatus, ReviewDecision } from '../../generated/prisma/client';
import { ConflictDto } from '../../conflicts/dto/conflict.dto';
import { PermitDto } from '../../permits/dto/permit.dto';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class ApproveDto {
  @ApiPropertyOptional({ maxLength: 5000 })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(5000)
  comments?: string;

  @ApiPropertyOptional({
    maxLength: 5000,
    example:
      'Work only between 22:00 and 05:00. Restore asphalt within 7 days.',
  })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(5000)
  conditions?: string;

  @ApiPropertyOptional({
    minLength: 20,
    maxLength: 2000,
    description:
      'Required to approve while CRITICAL conflicts are still OPEN: why approval is justified anyway. Stored with the review and audited.',
  })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(20)
  @MaxLength(2000)
  conflictOverrideReason?: string;
}

/** Rejecting or requesting changes must tell the applicant why. */
export class DecisionDto {
  @ApiProperty({
    minLength: 10,
    maxLength: 5000,
    example:
      'Route crosses the newly resurfaced section; use the service lane instead.',
  })
  @Transform(trim)
  @IsString()
  @MinLength(10)
  @MaxLength(5000)
  comments: string;
}

export class CancelDto {
  @ApiProperty({
    minLength: 10,
    maxLength: 2000,
    example: 'Project postponed to next fiscal year.',
  })
  @Transform(trim)
  @IsString()
  @MinLength(10)
  @MaxLength(2000)
  reason: string;
}

export class DetectionSummaryDto {
  @ApiProperty()
  created: number;

  @ApiProperty()
  updated: number;

  @ApiProperty()
  reopened: number;

  @ApiProperty()
  cleared: number;
}

export class WorkflowResultDto {
  @ApiProperty({ type: PermitDto })
  permit: PermitDto;

  @ApiPropertyOptional({
    type: DetectionSummaryDto,
    description:
      'Present when the action ran conflict detection (submit, approve)',
  })
  detection?: DetectionSummaryDto;

  @ApiPropertyOptional({
    type: [ConflictDto],
    description: "The permit's conflicts after the action (submit, approve)",
  })
  conflicts?: ConflictDto[];
}

class HistoryActorDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty()
  name: string;
}

export class StatusChangeDto {
  @ApiPropertyOptional({
    enum: PermitStatus,
    nullable: true,
    description: 'Null for creation',
  })
  fromStatus: PermitStatus | null;

  @ApiProperty({ enum: PermitStatus })
  toStatus: PermitStatus;

  @ApiProperty({ type: HistoryActorDto })
  actor: HistoryActorDto;

  @ApiPropertyOptional({ type: String, nullable: true })
  reason: string | null;

  @ApiProperty()
  createdAt: Date;
}

export class ReviewDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ enum: ReviewDecision })
  decision: ReviewDecision;

  @ApiProperty({ type: HistoryActorDto })
  reviewer: HistoryActorDto;

  @ApiPropertyOptional({ type: String, nullable: true })
  comments: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  conditions: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  conflictOverrideReason: string | null;

  @ApiProperty()
  createdAt: Date;
}

export class PermitHistoryDto {
  @ApiProperty({ type: [StatusChangeDto], description: 'Oldest first' })
  statusHistory: StatusChangeDto[];

  @ApiProperty({ type: [ReviewDto], description: 'Oldest first' })
  reviews: ReviewDto[];
}

class NoteAuthorDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty()
  name: string;
}

export class CommentDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty()
  body: string;

  @ApiProperty()
  createdAt: Date;

  @ApiProperty({ type: NoteAuthorDto })
  author: NoteAuthorDto;

  @ApiProperty({
    type: NoteAuthorDto,
    description: 'The organization the author wrote for',
  })
  organization: NoteAuthorDto;
}

export class CreateCommentDto {
  @ApiProperty({
    minLength: 2,
    maxLength: 2000,
    example:
      'Nepal Telecom agrees to lay its duct in the open water trench on 10-12 Magh.',
  })
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(2000)
  body: string;
}
