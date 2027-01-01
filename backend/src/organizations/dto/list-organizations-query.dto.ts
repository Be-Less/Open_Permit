import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsEnum,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { OrganizationType } from '../../generated/prisma/client';
import { PaginationQueryDto } from '../../common/pagination/pagination-query.dto';
import { ToBoolean } from '../../common/validation/to-boolean';

export const ORGANIZATION_SORT_FIELDS = ['createdAt', 'name', 'code'] as const;
export type OrganizationSortField = (typeof ORGANIZATION_SORT_FIELDS)[number];

export class ListOrganizationsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: ORGANIZATION_SORT_FIELDS, default: 'createdAt' })
  @IsOptional()
  @IsIn(ORGANIZATION_SORT_FIELDS)
  sortBy: OrganizationSortField = 'createdAt';

  @ApiPropertyOptional({ enum: OrganizationType })
  @IsOptional()
  @IsEnum(OrganizationType)
  type?: OrganizationType;

  @ApiPropertyOptional()
  @IsOptional()
  @ToBoolean()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({
    description: 'Case-insensitive match on name or code',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;
}
