import { Module } from '@nestjs/common';
import { JurisdictionsController } from './jurisdictions.controller';
import { JurisdictionsService } from './jurisdictions.service';

@Module({
  controllers: [JurisdictionsController],
  providers: [JurisdictionsService],
  // The approval workflow routes permits when they are submitted.
  exports: [JurisdictionsService],
})
export class JurisdictionsModule {}
