import { Global, Module } from '@nestjs/common';
import { SpatialRepository } from './spatial.repository';

/** Global: permits, conflict detection and projects all need spatial access. */
@Global()
@Module({
  providers: [SpatialRepository],
  exports: [SpatialRepository],
})
export class SpatialModule {}
