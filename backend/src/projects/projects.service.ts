import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Project } from './entities/project.entity';
import { Organization } from '../organizations/entities/organization.entity';
import { CreateProjectDto } from './dto/create-project.dto';
import { UpdateProjectDto } from './dto/update-project.dto';

@Injectable()
export class ProjectsService {
  constructor(
    @InjectRepository(Project)
    private readonly projectRepository: Repository<Project>,

    @InjectRepository(Organization)
    private readonly organizationRepository: Repository<Organization>,
  ) {}

  async create(data: CreateProjectDto) {
    if (data.endDate < data.startDate) {
      throw new BadRequestException('End date cannot be before start date');
    }

    const organization = await this.organizationRepository.findOne({
      where: { id: data.organizationId },
    });

    if (!organization) {
      throw new NotFoundException('Organization not found');
    }

    const project = this.projectRepository.create({
      title: data.title,
      description: data.description,
      type: data.type,
      status: data.status,
      startDate: data.startDate,
      endDate: data.endDate,
      organization,
      organizationId: organization.id,
      location: data.location ?? null,
    });

    return this.projectRepository.save(project);
  }

  async findAll() {
    return this.projectRepository.find({
      relations: { organization: true },
      order: { createdAt: 'DESC' },
    });
  }

  async findOne(id: string) {
    const project = await this.projectRepository.findOne({
      where: { id },
      relations: { organization: true },
    });

    if (!project) {
      throw new NotFoundException('Project not found');
    }

    return project;
  }
  async update(id: string, data: UpdateProjectDto) {
    const project = await this.findOne(id);

    const startDate = data.startDate ?? project.startDate;
    const endDate = data.endDate ?? project.endDate;

    if (endDate < startDate) {
      throw new BadRequestException('End date cannot be before start date');
    }
    if (data.organizationId) {
      const organization = await this.organizationRepository.findOne({
        where: { id: data.organizationId },
      });

      if (!organization) {
        throw new NotFoundException('Organization not found');
      }

      project.organization = organization;
      project.organizationId = organization.id;
    }

    const { organizationId, ...projectData } = data;

    this.projectRepository.merge(project, projectData);

    return this.projectRepository.save(project);
  }
  async remove(id: string) {
    const project = await this.findOne(id);

    await this.projectRepository.remove(project);

    return {
      message: 'Project deleted successfully',
      id,
    };
  }
}
