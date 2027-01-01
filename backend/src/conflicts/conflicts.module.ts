import { Module } from '@nestjs/common';
import { ConflictsService } from './conflicts.service';
import { ConflictsController } from './conflicts.controller';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Project } from '../projects/entities/project.entity';
import { Conflict } from './entities/conflict.entity';

@Module({
  imports: [TypeOrmModule.forFeature([Project, Conflict])],
  providers: [ConflictsService],
  controllers: [ConflictsController],
})
export class ConflictsModule {}
