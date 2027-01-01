import { Global, Module } from '@nestjs/common';
import { SpatialRepository } from './spatial.repository';
import { WorkSiteValidator } from './work-site-validator.service';

/** Global: permits, conflict detection and projects all need spatial access. */
@Global()
@Module({
  providers: [SpatialRepository, WorkSiteValidator],
  exports: [SpatialRepository, WorkSiteValidator],
})
export class SpatialModule {}
