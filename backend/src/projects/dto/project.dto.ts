import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  PermitStatus,
  RestorationStatus,
  WorkType,
} from '../../generated/prisma/client';

export const PROJECT_ACTIONS = [
  'assignContractor',
  'removeContractor',
  'startWork',
  'updateProgress',
  'complete',
  'verifyRestoration',
] as const;
export type ProjectAction = (typeof PROJECT_ACTIONS)[number];

class NamedRefDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty()
  name: string;
}

class ProjectPermitDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ example: 'OP-2027-000042' })
  permitNumber: string;

  @ApiProperty()
  projectName: string;

  @ApiProperty({ enum: PermitStatus })
  status: PermitStatus;

  @ApiProperty({ enum: WorkType })
  workType: WorkType;

  @ApiProperty()
  roadName: string;

  @ApiProperty({ example: '2027-03-01', description: 'Permitted start' })
  startDate: string;

  @ApiProperty({ example: '2027-03-15', description: 'Permitted end' })
  endDate: string;

  @ApiProperty({ type: NamedRefDto })
  applicantOrganization: NamedRefDto;
}

export class ContractorAssignmentDto {
  @ApiProperty({ format: 'uuid' })
  organizationId: string;

  @ApiProperty()
  name: string;

  @ApiProperty()
  code: string;

  @ApiProperty({ type: NamedRefDto })
  assignedBy: NamedRefDto;

  @ApiProperty()
  assignedAt: Date;
}

export class ProgressUpdateDto {
  @ApiProperty()
  progressPercent: number;

  @ApiPropertyOptional({ type: String, nullable: true })
  note: string | null;

  @ApiProperty({ type: NamedRefDto })
  author: NamedRefDto;

  @ApiProperty()
  createdAt: Date;
}

export class ProjectDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ type: ProjectPermitDto })
  permit: ProjectPermitDto;

  @ApiProperty({ minimum: 0, maximum: 100 })
  progressPercent: number;

  @ApiPropertyOptional({ type: String, nullable: true, example: '2027-03-05' })
  actualStartDate: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: '2027-03-14' })
  actualEndDate: string | null;

  @ApiProperty({ enum: RestorationStatus })
  restorationStatus: RestorationStatus;

  @ApiPropertyOptional({ type: String, nullable: true, example: '2027-03-14' })
  restorationCompletedAt: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  restorationNotes: string | null;

  @ApiProperty({ type: [ContractorAssignmentDto] })
  contractors: ContractorAssignmentDto[];

  @ApiProperty()
  createdAt: Date;

  @ApiProperty()
  updatedAt: Date;

  @ApiPropertyOptional({
    type: [ProgressUpdateDto],
    description: 'Newest first (single-project responses)',
  })
  progressUpdates?: ProgressUpdateDto[];

  @ApiPropertyOptional({
    enum: PROJECT_ACTIONS,
    isArray: true,
    description: 'Actions you can perform now (single-project responses)',
  })
  availableActions?: ProjectAction[];
}
