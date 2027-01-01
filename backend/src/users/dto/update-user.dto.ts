import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import { UserStatus } from '../../generated/prisma/client';

/** Statuses an admin may set directly. PENDING is only set by registration. */
export const ADMIN_SETTABLE_USER_STATUSES = [
  UserStatus.ACTIVE,
  UserStatus.SUSPENDED,
] as const;

export class UpdateUserDto {
  @ApiPropertyOptional({ example: 'Sita Sharma', maxLength: 100 })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  name?: string;

  @ApiPropertyOptional({
    enum: ADMIN_SETTABLE_USER_STATUSES,
    description: 'ADMIN only. Admins cannot change their own status.',
  })
  @IsOptional()
  @IsIn(ADMIN_SETTABLE_USER_STATUSES)
  status?: (typeof ADMIN_SETTABLE_USER_STATUSES)[number];
}
