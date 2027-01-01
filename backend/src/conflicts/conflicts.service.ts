import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Project } from '../projects/entities/project.entity';

@Injectable()
export class ConflictsService {
  constructor(
    @InjectRepository(Project)
    private readonly projectRepository: Repository<Project>,
  ) {}

  async findConflicts(projectId: string) {
    const project = await this.projectRepository.findOne({
      where: { id: projectId },
    });

    if (!project) {
      throw new NotFoundException('Project not found');
    }

    const conflicts = await this.projectRepository.query(
      `
      SELECT
        other.id, 
        other.title,
        other.type,
        other.status,
        other."startDate",
        other."endDate",
        other."organizationId",
        org.name AS "organizationName",
        ST_AsGeoJSON(other.location)::json AS location
        FROM projects AS other
        INNER JOIN organizations AS org
        ON org.id = other."organizationId"
        WHERE other.id <> $1
        AND other.location IS NOT NULL
        AND ST_Intersects(
        other.location,
        ST_SetSRID(
        ST_GeomFromGeoJSON($2::json),
        4326
       )
        )
        AND other."startDate" <= $4
        AND other."endDate" >= $3
        AND other.status NOT IN ('CANCELLED', 'COMPLETED')
      ORDER BY other."startDate" ASC
      `,
      [project.id, project.location, project.startDate, project.endDate],
    );

    return {
      projectId: project.id,
      conflictCount: conflicts.length,
      conflicts,
    };
  }
}
