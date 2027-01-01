import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { PermitStatus, RestorationStatus } from '../../generated/prisma/client';
import { IsCalendarDate } from '../../common/dates/calendar-date';
import { PaginationQueryDto } from '../../common/pagination/pagination-query.dto';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class AssignContractorDto {
  @ApiProperty({
    format: 'uuid',
    description: 'An active CONTRACTOR organization',
  })
  @IsUUID()
  contractorOrganizationId: string;
}

export class StartWorkDto {
  @ApiPropertyOptional({
    example: '2027-03-05',
    description:
      'Defaults to today. Must be within the permitted period and not in the future.',
  })
  @IsOptional()
  @IsCalendarDate()
  actualStartDate?: string;
}

/** Restoration states a contractor may report while work is ongoing. */
export const REPORTABLE_RESTORATION_STATUSES = [
  RestorationStatus.NOT_STARTED,
  RestorationStatus.IN_PROGRESS,
] as const;

export class UpdateProgressDto {
  @ApiProperty({ minimum: 0, maximum: 100, example: 40 })
  @IsInt()
  @Min(0)
  @Max(100)
  progressPercent: number;

  @ApiPropertyOptional({
    maxLength: 2000,
    description: 'Required when the new value is lower than the previous one',
    example: 'Trenching complete on the north lane; pipe laying started.',
  })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(2000)
  note?: string;

  @ApiPropertyOptional({
    enum: REPORTABLE_RESTORATION_STATUSES,
    description:
      'COMPLETED is set by completing the project; VERIFIED by an authority',
  })
  @IsOptional()
  @IsIn(REPORTABLE_RESTORATION_STATUSES)
  restorationStatus?: (typeof REPORTABLE_RESTORATION_STATUSES)[number];
}

export class CompleteProjectDto {
  @ApiPropertyOptional({
    example: '2027-03-14',
    description:
      'Last day of work. Defaults to today; not before the start or in the future.',
  })
  @IsOptional()
  @IsCalendarDate()
  actualEndDate?: string;

  @ApiProperty({
    example: '2027-03-14',
    description: 'Day the road surface was restored',
  })
  @IsCalendarDate()
  restorationCompletedAt: string;

  @ApiProperty({
    minLength: 10,
    maxLength: 5000,
    example:
      'Trench backfilled and compacted; 120 m of asphalt relaid to full road width.',
  })
  @Transform(trim)
  @IsString()
  @MinLength(10)
  @MaxLength(5000)
  restorationNotes: string;
}

export class VerifyRestorationDto {
  @ApiPropertyOptional({
    maxLength: 2000,
    example: 'Inspected on site; surface level and sealed.',
  })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(2000)
  notes?: string;
}

export const PROJECT_SORT_FIELDS = [
  'createdAt',
  'updatedAt',
  'progressPercent',
] as const;
export type ProjectSortField = (typeof PROJECT_SORT_FIELDS)[number];

export class ListProjectsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: PROJECT_SORT_FIELDS, default: 'createdAt' })
  @IsOptional()
  @IsIn(PROJECT_SORT_FIELDS)
  sortBy: ProjectSortField = 'createdAt';

  @ApiPropertyOptional({
    enum: PermitStatus,
    description: "Status of the project's permit",
  })
  @IsOptional()
  @IsEnum(PermitStatus)
  status?: PermitStatus;

  @ApiPropertyOptional({ enum: RestorationStatus })
  @IsOptional()
  @IsEnum(RestorationStatus)
  restorationStatus?: RestorationStatus;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  contractorOrganizationId?: string;

  @ApiPropertyOptional({
    description: 'Case-insensitive match on permit number or project name',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;
}
