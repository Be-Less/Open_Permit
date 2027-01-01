import { Module } from '@nestjs/common';
import { ConflictDetectionService } from './conflict-detection.service';
import { ConflictsController } from './conflicts.controller';
import { ConflictsService } from './conflicts.service';

@Module({
  controllers: [ConflictsController],
  providers: [ConflictDetectionService, ConflictsService],
  // The approval workflow (phase 7) runs detection when a permit is submitted.
  exports: [ConflictsService],
})
export class ConflictsModule {}
