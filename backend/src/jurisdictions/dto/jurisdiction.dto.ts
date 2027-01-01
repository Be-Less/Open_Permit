import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsOptional,
  IsUUID,
  ValidateNested,
} from 'class-validator';
import {
  AuthorityResponsibility,
  JurisdictionLevel,
} from '../../generated/prisma/client';
import { MAX_GEOMETRIES_PER_PERMIT } from '../../permits/dto/create-permit.dto';
import { PermitGeometryInputDto } from '../../permits/dto/permit-geometry.dto';
import {
  BOUNDARY_RULES,
  IsWorkGeometry,
  type WorkGeometry,
} from '../../spatial/work-geometry';

export class SetJurisdictionDto {
  @ApiProperty({
    enum: JurisdictionLevel,
    description:
      'MUNICIPALITY and ROAD_AGENCY approve work inside their boundary; WARD is informed and can respond.',
  })
  @IsEnum(JurisdictionLevel)
  level: JurisdictionLevel;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Required for a WARD: the municipality it belongs to',
  })
  @IsOptional()
  @IsUUID()
  parentOrganizationId?: string;

  @ApiProperty({
    type: 'object',
    additionalProperties: true,
    description:
      'Boundary as a GeoJSON Polygon or MultiPolygon in WGS 84 ([longitude, latitude]), e.g. exported from the Survey Department or OpenStreetMap.',
  })
  @IsWorkGeometry(undefined, BOUNDARY_RULES)
  area: WorkGeometry;
}

export class LookupDto {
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
}

export class RoutedAuthorityDto {
  @ApiProperty({ format: 'uuid' })
  organizationId: string;

  @ApiProperty({ example: 'Budhanilkantha Municipality' })
  name: string;

  @ApiProperty({ enum: JurisdictionLevel })
  level: JurisdictionLevel;

  @ApiProperty({ enum: AuthorityResponsibility })
  responsibility: AuthorityResponsibility;
}

export class LookupResultDto {
  @ApiProperty({
    type: [RoutedAuthorityDto],
    description: 'Must approve the work',
  })
  approvers: RoutedAuthorityDto[];

  @ApiProperty({
    type: [RoutedAuthorityDto],
    description: 'Will be informed (e.g. ward offices)',
  })
  informed: RoutedAuthorityDto[];
}

export class JurisdictionAreaDto {
  @ApiProperty({ format: 'uuid' })
  organizationId: string;

  @ApiProperty()
  name: string;

  @ApiProperty()
  code: string;

  @ApiProperty({ enum: JurisdictionLevel })
  level: JurisdictionLevel;

  @ApiPropertyOptional({ type: String, format: 'uuid', nullable: true })
  parentOrganizationId: string | null;

  @ApiProperty({
    type: 'object',
    additionalProperties: true,
    description: 'GeoJSON MultiPolygon',
  })
  area: Record<string, unknown>;
}
