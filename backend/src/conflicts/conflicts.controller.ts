import { Controller, Get, Param, ParseUUIDPipe } from '@nestjs/common';
import { ConflictsService } from './conflicts.service';

@Controller('conflicts')
export class ConflictsController {
  constructor(private readonly conflictService: ConflictsService) {}

  @Get(':projectId')
  findConflicts(@Param('projectId', ParseUUIDPipe) projectId: string) {
    return this.conflictService.findConflicts(projectId);
  }
}
