import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  AuthorityDecision,
  AuthorityResponsibility,
  JurisdictionLevel,
  PermitStatus,
  WorkType,
} from '../../generated/prisma/client';
import { PermitGeometryDto } from './permit-geometry.dto';
import { WORKFLOW_ACTIONS, type WorkflowAction } from '../permit-workflow';

class PermitOrganizationDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty()
  name: string;

  @ApiProperty()
  code: string;
}

class PermitUserDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty()
  name: string;
}

export class PermitAuthorityDto {
  @ApiProperty({ format: 'uuid' })
  organizationId: string;

  @ApiProperty({ example: 'Budhanilkantha Municipality' })
  name: string;

  @ApiPropertyOptional({ enum: JurisdictionLevel, nullable: true })
  level: JurisdictionLevel | null;

  @ApiProperty({
    enum: AuthorityResponsibility,
    description:
      'APPROVAL: must approve. NOTIFICATION: informed (e.g. ward office).',
  })
  responsibility: AuthorityResponsibility;

  @ApiProperty({ enum: AuthorityDecision })
  decision: AuthorityDecision;

  @ApiPropertyOptional({ type: PermitUserDto, nullable: true })
  decidedBy: PermitUserDto | null;

  @ApiPropertyOptional({ type: Date, nullable: true })
  decidedAt: Date | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  comments: string | null;
}

export class PermitDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ example: 'OP-2027-000042' })
  permitNumber: string;

  @ApiProperty({ enum: PermitStatus })
  status: PermitStatus;

  @ApiProperty()
  projectName: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  description: string | null;

  @ApiProperty({ enum: WorkType })
  workType: WorkType;

  @ApiProperty()
  roadName: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  locationDescription: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  municipality: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  ward: string | null;

  @ApiProperty({ example: '2027-03-01' })
  startDate: string;

  @ApiProperty({ example: '2027-03-15' })
  endDate: string;

  @ApiPropertyOptional({ type: Date, nullable: true })
  submittedAt: Date | null;

  @ApiProperty({
    description: 'Send back unchanged when updating (optimistic locking)',
  })
  version: number;

  @ApiProperty({ type: PermitOrganizationDto })
  applicantOrganization: PermitOrganizationDto;

  @ApiProperty({ type: PermitUserDto })
  createdBy: PermitUserDto;

  @ApiProperty()
  createdAt: Date;

  @ApiProperty()
  updatedAt: Date;

  @ApiProperty({
    type: [PermitAuthorityDto],
    description:
      'Offices responsible for the permit, worked out from its location when submitted (empty for drafts)',
  })
  authorities: PermitAuthorityDto[];

  @ApiPropertyOptional({
    type: [PermitGeometryDto],
    description:
      'Included on single-permit responses, and in lists when includeGeometry=true',
  })
  geometries?: PermitGeometryDto[];

  @ApiPropertyOptional({ description: 'Sum of geometry lengths, in metres' })
  totalLengthMeters?: number;

  @ApiPropertyOptional({
    description: 'Sum of geometry areas, in square metres',
  })
  totalAreaSqMeters?: number;

  @ApiPropertyOptional({
    enum: WORKFLOW_ACTIONS,
    isArray: true,
    description:
      'Workflow actions you can perform on this permit now (single-permit responses)',
  })
  availableActions?: WorkflowAction[];
}
