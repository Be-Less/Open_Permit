import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsEnum,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Validate,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';
import { PermitStatus, WorkType } from '../../generated/prisma/client';
import { IsCalendarDate } from '../../common/dates/calendar-date';
import { PaginationQueryDto } from '../../common/pagination/pagination-query.dto';
import { ToBoolean } from '../../common/validation/to-boolean';
import { parseBbox } from '../../spatial/bbox';

export const PERMIT_SORT_FIELDS = [
  'createdAt',
  'startDate',
  'submittedAt',
  'permitNumber',
] as const;
export type PermitSortField = (typeof PERMIT_SORT_FIELDS)[number];

@ValidatorConstraint({ name: 'isBbox' })
class IsBboxConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    return typeof value === 'string' && parseBbox(value) !== null;
  }
  defaultMessage(): string {
    return 'bbox must be "minLon,minLat,maxLon,maxLat" within WGS 84 ranges, with min < max';
  }
}

export class ListPermitsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: PERMIT_SORT_FIELDS, default: 'createdAt' })
  @IsOptional()
  @IsIn(PERMIT_SORT_FIELDS)
  sortBy: PermitSortField = 'createdAt';

  @ApiPropertyOptional({ enum: PermitStatus })
  @IsOptional()
  @IsEnum(PermitStatus)
  status?: PermitStatus;

  @ApiPropertyOptional({ enum: WorkType })
  @IsOptional()
  @IsEnum(WorkType)
  workType?: WorkType;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Applicant organization',
  })
  @IsOptional()
  @IsUUID()
  organizationId?: string;

  @ApiPropertyOptional({
    example: '2027-03-01',
    description: 'Only permits whose work period overlaps [from, to]',
  })
  @IsOptional()
  @IsCalendarDate()
  from?: string;

  @ApiPropertyOptional({ example: '2027-03-31' })
  @IsOptional()
  @IsCalendarDate()
  to?: string;

  @ApiPropertyOptional({
    description:
      'Case-insensitive match on permit number, project name or road name',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @ApiPropertyOptional({
    example: '85.30,27.69,85.35,27.73',
    description:
      'Map viewport "minLon,minLat,maxLon,maxLat": permits with a work site intersecting it',
  })
  @IsOptional()
  @Validate(IsBboxConstraint)
  bbox?: string;

  @ApiPropertyOptional({
    default: false,
    description: 'Include GeoJSON geometries (for map views)',
  })
  @IsOptional()
  @ToBoolean()
  @IsBoolean()
  includeGeometry?: boolean;
}
