import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsOptional,
  IsUUID,
  ValidateNested,
} from 'class-validator';
import { IsCalendarDate } from '../../common/dates/calendar-date';
import { MAX_GEOMETRIES_PER_PERMIT } from '../../permits/dto/create-permit.dto';
import { PermitGeometryInputDto } from '../../permits/dto/permit-geometry.dto';

/** A planned permit to check before (or without) saving it. Nothing is stored. */
export class CheckConflictsDto {
  @ApiProperty({ example: '2027-03-01' })
  @IsCalendarDate()
  startDate: string;

  @ApiProperty({ example: '2027-03-15' })
  @IsCalendarDate()
  endDate: string;

  @ApiProperty({
    type: [PermitGeometryInputDto],
    minItems: 1,
    maxItems: MAX_GEOMETRIES_PER_PERMIT,
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_GEOMETRIES_PER_PERMIT)
  @ValidateNested({ each: true })
  @Type(() => PermitGeometryInputDto)
  geometries: PermitGeometryInputDto[];

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Ignore this permit (e.g. the one being edited) when checking',
  })
  @IsOptional()
  @IsUUID()
  excludePermitId?: string;
}
