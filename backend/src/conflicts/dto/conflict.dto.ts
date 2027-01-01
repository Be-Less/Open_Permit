import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ConflictSeverity,
  ConflictStatus,
  IntersectionKind,
  PermitStatus,
  SpatialRelation,
  TemporalRelation,
  WorkType,
} from '../../generated/prisma/client';

class ConflictOrganizationDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty()
  name: string;
}

/**
 * The details of a permit shown to anyone who can see a conflict involving
 * it. Deliberately limited (no project name, description or contacts): the
 * other party may be a different, competing organization.
 */
export class ConflictPermitSummaryDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ example: 'OP-2027-000042' })
  permitNumber: string;

  @ApiProperty({ enum: PermitStatus })
  status: PermitStatus;

  @ApiProperty({ enum: WorkType })
  workType: WorkType;

  @ApiProperty({ example: '2027-03-01' })
  startDate: string;

  @ApiProperty({ example: '2027-03-15' })
  endDate: string;

  @ApiProperty({ type: ConflictOrganizationDto })
  applicantOrganization: ConflictOrganizationDto;
}

/** Measurements and classification shared by previews and stored conflicts. */
export class ConflictMetricsDto {
  @ApiProperty({ enum: ConflictSeverity })
  severity: ConflictSeverity;

  @ApiProperty({
    enum: SpatialRelation,
    description:
      'OVERLAP: work sites intersect. PROXIMITY: within the buffer distance only.',
  })
  spatialRelation: SpatialRelation;

  @ApiPropertyOptional({
    enum: IntersectionKind,
    nullable: true,
    description:
      'For OVERLAP: POINT (crossing), LINEAR (shared alignment) or AREAL',
  })
  intersectionKind: IntersectionKind | null;

  @ApiProperty({
    enum: TemporalRelation,
    description:
      'OVERLAP: work periods share days. WITHIN_WINDOW: close enough to coordinate.',
  })
  temporalRelation: TemporalRelation;

  @ApiPropertyOptional({ type: String, nullable: true, example: '2027-03-10' })
  overlapStartDate: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: '2027-03-15' })
  overlapEndDate: string | null;

  @ApiPropertyOptional({
    type: Number,
    nullable: true,
    description: 'Days both permits occupy the road',
  })
  overlapDays: number | null;

  @ApiPropertyOptional({
    type: Number,
    nullable: true,
    description: 'Days between the work periods',
  })
  gapDays: number | null;

  @ApiProperty({
    description:
      'Shortest distance between work sites, metres (0 if overlapping)',
  })
  distanceMeters: number;

  @ApiProperty({
    description:
      'Length of work within the buffer distance of the other permit, metres',
  })
  sharedLengthMeters: number;

  @ApiPropertyOptional({
    type: Number,
    nullable: true,
    description: 'Overlapping area, square metres',
  })
  sharedAreaSqMeters: number | null;

  @ApiPropertyOptional({
    type: Object,
    nullable: true,
    description:
      'GeoJSON: the intersection, or the shortest line between the sites',
  })
  location: Record<string, unknown> | null;
}

export class ConflictFindingDto extends ConflictMetricsDto {
  @ApiProperty({ type: ConflictPermitSummaryDto })
  otherPermit: ConflictPermitSummaryDto;
}

class ConflictReviewerDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty()
  name: string;
}

export class ConflictDto extends ConflictMetricsDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ enum: ConflictStatus })
  status: ConflictStatus;

  @ApiProperty({ type: ConflictPermitSummaryDto })
  permitA: ConflictPermitSummaryDto;

  @ApiProperty({ type: ConflictPermitSummaryDto })
  permitB: ConflictPermitSummaryDto;

  @ApiPropertyOptional({
    type: ConflictPermitSummaryDto,
    description: 'On /permits/{id}/conflicts: the permit on the other side',
  })
  otherPermit?: ConflictPermitSummaryDto;

  @ApiProperty()
  detectedAt: Date;

  @ApiProperty({ description: 'Last time detection re-measured this conflict' })
  lastEvaluatedAt: Date;

  @ApiPropertyOptional({ type: Date, nullable: true })
  resolvedAt: Date | null;

  @ApiPropertyOptional({ type: ConflictReviewerDto, nullable: true })
  resolvedBy: ConflictReviewerDto | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  resolutionNotes: string | null;
}

export class CheckConflictsResponseDto {
  @ApiProperty()
  conflictCount: number;

  @ApiProperty({ type: [ConflictFindingDto] })
  conflicts: ConflictFindingDto[];
}

export class DetectionResultDto {
  @ApiProperty({ description: 'New conflicts found' })
  created: number;

  @ApiProperty({ description: 'Existing conflicts re-measured' })
  updated: number;

  @ApiProperty({
    description: 'Reviewed conflicts reopened because they became more severe',
  })
  reopened: number;

  @ApiProperty({
    description: 'Open conflicts removed because they no longer apply',
  })
  cleared: number;

  @ApiProperty({ type: [ConflictDto] })
  conflicts: ConflictDto[];
}
