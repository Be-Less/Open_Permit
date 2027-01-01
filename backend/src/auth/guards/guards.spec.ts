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
import { AuthUserService } from '../auth-user.service';
import { TokenService } from '../token.service';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { ROLES_KEY } from '../decorators/roles.decorator';
import { AuthenticationGuard } from './authentication.guard';
import { RolesGuard } from './roles.guard';

interface FakeRequest {
  user?: AuthUser;
  headers: Record<string, string>;
}

function context(
  metadata: Record<string, unknown>,
  request: FakeRequest = { headers: {} },
): ExecutionContext {
  const handler = () => undefined;
  class Controller {}
  for (const [key, value] of Object.entries(metadata)) {
    Reflect.defineMetadata(key, value, handler);
  }
  return {
    getHandler: () => handler,
    getClass: () => Controller,
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
}

const withUser = (user?: AuthUser): FakeRequest => ({ user, headers: {} });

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
  const tokens = { verify: jest.fn() };
  const authUsers = { load: jest.fn() };
  const guard = new AuthenticationGuard(
    new Reflector(),
    tokens as unknown as TokenService,
    authUsers as unknown as AuthUserService,
  );
  const bearer = (token: string): FakeRequest => ({
    headers: { authorization: `Bearer ${token}` },
  });

  beforeEach(() => jest.resetAllMocks());

  it('allows @Public() routes without a token', async () => {
    await expect(
      guard.canActivate(context({ [IS_PUBLIC_KEY]: true })),
    ).resolves.toBe(true);
    expect(tokens.verify).not.toHaveBeenCalled();
  });

  it('rejects a missing or non-Bearer Authorization header', async () => {
    await expect(guard.canActivate(context({}))).rejects.toThrow(
      'Authentication required',
    );
    await expect(
      guard.canActivate(
        context({}, { headers: { authorization: 'Basic dXNlcjpwYXNz' } }),
      ),
    ).rejects.toThrow('Authentication required');
  });

  it('rejects an invalid or expired token', async () => {
    tokens.verify.mockResolvedValue(null);

    await expect(guard.canActivate(context({}, bearer('bad')))).rejects.toThrow(
      'Invalid or expired token',
    );
  });

  it('rejects a valid token for a user who is no longer active', async () => {
    tokens.verify.mockResolvedValue('u1');
    authUsers.load.mockResolvedValue(null);

    await expect(guard.canActivate(context({}, bearer('ok')))).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('attaches the loaded user for a valid token', async () => {
    tokens.verify.mockResolvedValue('u1');
    authUsers.load.mockResolvedValue(authority);
    const request = bearer('ok');

    await expect(guard.canActivate(context({}, request))).resolves.toBe(true);
    expect(tokens.verify).toHaveBeenCalledWith('ok');
    expect(request.user).toBe(authority);
  });
});

describe('RolesGuard', () => {
  const guard = new RolesGuard(new Reflector());

  it('allows routes without @Roles()', () => {
    expect(guard.canActivate(context({}, withUser(authority)))).toBe(true);
  });

  it('allows a user holding one of the required roles', () => {
    const ctx = context(
      { [ROLES_KEY]: [MembershipRole.ADMIN, MembershipRole.AUTHORITY] },
      withUser(authority),
    );
    expect(guard.canActivate(ctx)).toBe(true);
  });

  it('forbids a user without the required role', () => {
    const ctx = context(
      { [ROLES_KEY]: [MembershipRole.ADMIN] },
      withUser(authority),
    );
    expect(() => guard.canActivate(ctx)).toThrow(ForbiddenException);
  });

  it('forbids when there is no user', () => {
    const ctx = context({ [ROLES_KEY]: [MembershipRole.ADMIN] });
    expect(() => guard.canActivate(ctx)).toThrow(ForbiddenException);
  });
});
