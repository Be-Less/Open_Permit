import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthUserService } from '../../src/auth/auth-user.service';
import { RequestWithUser } from '../../src/auth/decorators/current-user.decorator';
import { IS_PUBLIC_KEY } from '../../src/auth/decorators/public.decorator';

export const TEST_USER_HEADER = 'x-test-user-id';

/**
 * Test replacement for AuthenticationGuard: identifies the caller by a
 * header instead of a token, but loads the identity through the real
 * AuthUserService, so user status and membership rules are still enforced.
 */
@Injectable()
export class TestAuthenticationGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly authUsers: AuthUserService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context
      .switchToHttp()
      .getRequest<
        RequestWithUser & { headers: Record<string, string | undefined> }
      >();
    const userId = request.headers[TEST_USER_HEADER];
    const user = userId ? await this.authUsers.load(userId) : null;
    if (!user) {
      throw new UnauthorizedException('Authentication required');
    }
    request.user = user;
    return true;
  }
}
