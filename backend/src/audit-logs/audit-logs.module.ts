import { Global, Module } from '@nestjs/common';
import { AuditLogService } from './audit-log.service';
import { AuditLogsController } from './audit-logs.controller';
import { AuditLogsQueryService } from './audit-logs-query.service';

/** Global so every domain module can record audit entries. */
@Global()
@Module({
  controllers: [AuditLogsController],
  providers: [AuditLogService, AuditLogsQueryService],
  exports: [AuditLogService],
})
export class AuditLogsModule {}
