import { Module } from '@nestjs/common';
import { PermitsController } from './permits.controller';
import { PermitsService } from './permits.service';
import { PermitWorkflowService } from './permit-workflow.service';

@Module({
  controllers: [PermitsController],
  providers: [PermitsService, PermitWorkflowService],
  exports: [PermitsService, PermitWorkflowService],
})
export class PermitsModule {}
