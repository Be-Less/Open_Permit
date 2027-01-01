import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsIn, IsOptional } from 'class-validator';
import { MembershipStatus } from '../../generated/prisma/client';

export const SETTABLE_MEMBERSHIP_STATUSES = [
  MembershipStatus.ACTIVE,
  MembershipStatus.REVOKED,
] as const;

export class UpdateMembershipDto {
  @ApiPropertyOptional({
    enum: SETTABLE_MEMBERSHIP_STATUSES,
    description: 'ACTIVE approves or reinstates; REVOKED rejects or removes.',
  })
  @IsOptional()
  @IsIn(SETTABLE_MEMBERSHIP_STATUSES)
  status?: (typeof SETTABLE_MEMBERSHIP_STATUSES)[number];

  @ApiPropertyOptional({
    description: 'Only ACTIVE memberships can be primary.',
  })
  @IsOptional()
  @IsBoolean()
  isPrimary?: boolean;
}
