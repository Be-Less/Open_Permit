import {
  IsDateString,
  IsEnum,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';
import { ProjectStatus, ProjectType } from '../entities/project.entity';

export class CreateProjectDto {
  @IsString()
  @MaxLength(150)
  title: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsEnum(ProjectType)
  type: ProjectType;

  @IsOptional()
  @IsEnum(ProjectStatus)
  status?: ProjectStatus;

  @IsDateString()
  startDate: string;

  @IsDateString()
  endDate: string;

  @IsUUID()
  organizationId: string;

  @IsOptional()
  @IsObject()
  location?: {
    type: 'LineString';
    coordinates: [number, number][];
  };
}
