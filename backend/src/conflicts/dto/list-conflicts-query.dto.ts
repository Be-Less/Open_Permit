import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsIn, IsOptional, IsUUID } from 'class-validator';
import {
  ConflictSeverity,
  ConflictStatus,
  SpatialRelation,
} from '../../generated/prisma/client';
import { PaginationQueryDto } from '../../common/pagination/pagination-query.dto';

export const CONFLICT_SORT_FIELDS = [
  'severity',
  'detectedAt',
  'distanceMeters',
] as const;
export type ConflictSortField = (typeof CONFLICT_SORT_FIELDS)[number];

export class ListConflictsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({
    enum: CONFLICT_SORT_FIELDS,
    default: 'severity',
    description:
      'With the default sortOrder=desc, severity sorts highest (CRITICAL) first',
  })
  @IsOptional()
  @IsIn(CONFLICT_SORT_FIELDS)
  sortBy: ConflictSortField = 'severity';

  @ApiPropertyOptional({ enum: ConflictStatus })
  @IsOptional()
  @IsEnum(ConflictStatus)
  status?: ConflictStatus;

  @ApiPropertyOptional({ enum: ConflictSeverity })
  @IsOptional()
  @IsEnum(ConflictSeverity)
  severity?: ConflictSeverity;

  @ApiPropertyOptional({ enum: SpatialRelation })
  @IsOptional()
  @IsEnum(SpatialRelation)
  spatialRelation?: SpatialRelation;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Conflicts involving this permit',
  })
  @IsOptional()
  @IsUUID()
  permitId?: string;
}
