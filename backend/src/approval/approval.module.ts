import { Module } from '@nestjs/common';
import { ConflictsModule } from '../conflicts/conflicts.module';
import { JurisdictionsModule } from '../jurisdictions/jurisdictions.module';
import { PermitsModule } from '../permits/permits.module';
import { ApprovalController } from './approval.controller';
import { ApprovalService } from './approval.service';

@Module({
  imports: [PermitsModule, ConflictsModule, JurisdictionsModule],
  controllers: [ApprovalController],
  providers: [ApprovalService],
  exports: [ApprovalService],
})
export class ApprovalModule {}
