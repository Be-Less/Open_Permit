import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AuthUserService } from './auth-user.service';
import { AuthenticationGuard } from './guards/authentication.guard';
import { RolesGuard } from './guards/roles.guard';

@Module({
  providers: [
    AuthUserService,
    AuthenticationGuard,
    RolesGuard,
    // Order matters: authenticate first, then check roles. `useExisting`
    // lets tests replace AuthenticationGuard via overrideProvider().
    { provide: APP_GUARD, useExisting: AuthenticationGuard },
    { provide: APP_GUARD, useExisting: RolesGuard },
  ],
  exports: [AuthUserService],
})
export class AuthModule {}
