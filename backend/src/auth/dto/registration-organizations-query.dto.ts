import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { OrganizationType } from '../../generated/prisma/client';
import { PaginationQueryDto } from '../../common/pagination/pagination-query.dto';

/** Organization types anyone may request to join. PLATFORM (admins) is invitation-only. */
export const SELF_REGISTRATION_TYPES = [
  OrganizationType.UTILITY_PROVIDER,
  OrganizationType.AUTHORITY,
  OrganizationType.CONTRACTOR,
] as const;

export class RegistrationOrganizationsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: SELF_REGISTRATION_TYPES })
  @IsOptional()
  @IsIn(SELF_REGISTRATION_TYPES)
  type?: (typeof SELF_REGISTRATION_TYPES)[number];

  @ApiPropertyOptional({
    description: 'Case-insensitive match on name or code',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;
}
