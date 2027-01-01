import {
  ApiProperty,
  ApiPropertyOptional,
  type ApiPropertyOptions,
} from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  IsWorkGeometry,
  WORK_GEOMETRY_TYPES,
  type WorkGeometry,
} from '../../spatial/work-geometry';

const GEOMETRY_SCHEMA: ApiPropertyOptions = {
  type: 'object',
  description:
    'GeoJSON geometry (RFC 7946) in WGS 84, coordinates as [longitude, latitude]. ' +
    `Allowed types: ${WORK_GEOMETRY_TYPES.join(', ')}.`,
  required: ['type', 'coordinates'],
  properties: {
    type: { type: 'string', enum: [...WORK_GEOMETRY_TYPES] },
    coordinates: { type: 'array', items: {} },
  },
  example: {
    type: 'LineString',
    coordinates: [
      [85.324, 27.7172],
      [85.325, 27.718],
    ],
  },
};

export class PermitGeometryInputDto {
  @ApiPropertyOptional({
    example: 'Section A: Ring Road north lane',
    maxLength: 100,
  })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(100)
  label?: string;

  @ApiPropertyOptional({
    example: 1.5,
    minimum: 0.1,
    maximum: 100,
    description: 'Trench width in metres, for line geometries',
  })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2, allowNaN: false, allowInfinity: false })
  @Min(0.1)
  @Max(100)
  workWidthMeters?: number;

  @ApiProperty(GEOMETRY_SCHEMA)
  @IsWorkGeometry()
  geometry: WorkGeometry;
}

export class PermitGeometryDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  label: string | null;

  @ApiPropertyOptional({ type: Number, nullable: true })
  workWidthMeters: number | null;

  @ApiProperty(GEOMETRY_SCHEMA)
  geometry: WorkGeometry;

  @ApiProperty({
    description: 'Geodesic length in metres (lines)',
    example: 98.6,
  })
  lengthMeters: number;

  @ApiProperty({
    description: 'Geodesic area in square metres (polygons)',
    example: 0,
  })
  areaSqMeters: number;
}
