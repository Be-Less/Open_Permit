import { Module, ValidationPipe } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER, APP_INTERCEPTOR, APP_PIPE } from '@nestjs/core';
import { validateEnv } from './config/env.validation';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { PrismaModule } from './prisma/prisma.module';
import { HealthModule } from './health/health.module';
import { AuthModule } from './auth/auth.module';
import { OrganizationsModule } from './organizations/organizations.module';
import { UsersModule } from './users/users.module';
import { MembershipsModule } from './memberships/memberships.module';
import { AuditLogsModule } from './audit-logs/audit-logs.module';
import { NotificationsModule } from './notifications/notifications.module';
import { SpatialModule } from './spatial/spatial.module';
import { PermitsModule } from './permits/permits.module';
import { ConflictsModule } from './conflicts/conflicts.module';
import { ApprovalModule } from './approval/approval.module';
import { ProjectsModule } from './projects/projects.module';
import { JurisdictionsModule } from './jurisdictions/jurisdictions.module';
import { OrganizationRequestsModule } from './organization-requests/organization-requests.module';
import { ClockModule } from './common/clock/clock.module';
import { RequestContextInterceptor } from './common/request-context/request-context';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      validate: validateEnv,
    }),
    PrismaModule,
    ClockModule,
    AuditLogsModule,
    NotificationsModule,
    SpatialModule,
    AuthModule,
    HealthModule,
    OrganizationsModule,
    UsersModule,
    MembershipsModule,
    PermitsModule,
    ConflictsModule,
    ApprovalModule,
    ProjectsModule,
    JurisdictionsModule,
    OrganizationRequestsModule,
  ],
  providers: [
    // Registered as providers (not in main.ts) so e2e tests that import
    // AppModule get exactly the same validation and error handling.
    {
      provide: APP_PIPE,
      useValue: new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
    { provide: APP_INTERCEPTOR, useClass: RequestContextInterceptor },
  ],
})
export class AppModule {}
