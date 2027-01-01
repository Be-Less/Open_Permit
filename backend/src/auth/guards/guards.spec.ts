import {
  ExecutionContext,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  MembershipRole,
  OrganizationType,
} from '../../generated/prisma/client';
import { AuthUser } from '../auth-user';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { ROLES_KEY } from '../decorators/roles.decorator';
import { AuthenticationGuard } from './authentication.guard';
import { RolesGuard } from './roles.guard';

function context(
  metadata: Record<string, unknown>,
  user?: AuthUser,
): ExecutionContext {
  const handler = () => undefined;
  class Controller {}
  for (const [key, value] of Object.entries(metadata)) {
    Reflect.defineMetadata(key, value, handler);
  }
  return {
    getHandler: () => handler,
    getClass: () => Controller,
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  } as unknown as ExecutionContext;
}

const authority: AuthUser = {
  id: 'u1',
  email: 'reviewer@authority.example',
  name: 'Reviewer',
  memberships: [
    {
      membershipId: 'm1',
      organizationId: 'o1',
      organizationType: OrganizationType.AUTHORITY,
      role: MembershipRole.AUTHORITY,
      isPrimary: true,
    },
  ],
};

describe('AuthenticationGuard', () => {
  const guard = new AuthenticationGuard(new Reflector());

  it('allows @Public() routes', () => {
    expect(guard.canActivate(context({ [IS_PUBLIC_KEY]: true }))).toBe(true);
  });

  it('denies every other route (deny by default)', () => {
    expect(() => guard.canActivate(context({}))).toThrow(UnauthorizedException);
  });
});

describe('RolesGuard', () => {
  const guard = new RolesGuard(new Reflector());

  it('allows routes without @Roles()', () => {
    expect(guard.canActivate(context({}, authority))).toBe(true);
  });

  it('allows a user holding one of the required roles', () => {
    const ctx = context(
      { [ROLES_KEY]: [MembershipRole.ADMIN, MembershipRole.AUTHORITY] },
      authority,
    );
    expect(guard.canActivate(ctx)).toBe(true);
  });

  it('forbids a user without the required role', () => {
    const ctx = context({ [ROLES_KEY]: [MembershipRole.ADMIN] }, authority);
    expect(() => guard.canActivate(ctx)).toThrow(ForbiddenException);
  });

  it('forbids when there is no user', () => {
    const ctx = context({ [ROLES_KEY]: [MembershipRole.ADMIN] });
    expect(() => guard.canActivate(ctx)).toThrow(ForbiddenException);
  });
});
