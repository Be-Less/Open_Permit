import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsEnum,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import { ConflictStatus } from '../../generated/prisma/client';

export class UpdateConflictDto {
  @ApiProperty({
    enum: ConflictStatus,
    description:
      'ACKNOWLEDGED: seen and being handled. RESOLVED: coordinated (e.g. shared trench, rescheduled). ' +
      'DISMISSED: not a real conflict. OPEN: reopen.',
  })
  @IsEnum(ConflictStatus)
  status: ConflictStatus;

  @ApiPropertyOptional({
    maxLength: 2000,
    description:
      'Required when resolving or dismissing: what was decided and why',
    example:
      'Telecom duct will share the water trench; fibre work moved to 10-15 March.',
  })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(5)
  @MaxLength(2000)
  resolutionNotes?: string;
}
