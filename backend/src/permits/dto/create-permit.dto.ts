import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { WorkType } from '../../generated/prisma/client';
import { IsCalendarDate } from '../../common/dates/calendar-date';
import { PermitGeometryInputDto } from './permit-geometry.dto';

export const MAX_GEOMETRIES_PER_PERMIT = 20;

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class CreatePermitDto {
  @ApiProperty({ example: 'Ring Road water main replacement', maxLength: 200 })
  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(200)
  projectName: string;

  @ApiPropertyOptional({ maxLength: 5000 })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(5000)
  description?: string;

  @ApiProperty({ enum: WorkType })
  @IsEnum(WorkType)
  workType: WorkType;

  @ApiProperty({ example: 'Ring Road (Koteshwor - Tinkune)', maxLength: 200 })
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(200)
  roadName: string;

  @ApiPropertyOptional({
    example: 'North lane, 50 m east of the Tinkune junction',
    maxLength: 2000,
  })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(2000)
  locationDescription?: string;

  @ApiPropertyOptional({
    example: 'Kathmandu Metropolitan City',
    maxLength: 100,
  })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(100)
  municipality?: string;

  @ApiPropertyOptional({ example: '32', maxLength: 50 })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(50)
  ward?: string;

  @ApiProperty({
    example: '2027-03-01',
    description: 'First day of work (inclusive)',
  })
  @IsCalendarDate()
  startDate: string;

  @ApiProperty({
    example: '2027-03-15',
    description: 'Last day of work (inclusive)',
  })
  @IsCalendarDate()
  endDate: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description:
      'Applicant organization. Defaults to your primary utility organization; required if that is ambiguous.',
  })
  @IsOptional()
  @IsUUID()
  applicantOrganizationId?: string;

  @ApiProperty({
    type: [PermitGeometryInputDto],
    minItems: 1,
    maxItems: MAX_GEOMETRIES_PER_PERMIT,
    description: 'One entry per work site',
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_GEOMETRIES_PER_PERMIT)
  @ValidateNested({ each: true })
  @Type(() => PermitGeometryInputDto)
  geometries: PermitGeometryInputDto[];
}
