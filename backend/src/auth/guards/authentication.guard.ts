import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthUserService } from '../auth-user.service';
import { RequestWithUser } from '../decorators/current-user.decorator';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { TokenService } from '../token.service';

type HttpRequest = RequestWithUser & {
  headers: { authorization?: string };
};

function bearerToken(header: string | undefined): string | null {
  if (!header) return null;
  const [scheme, token] = header.split(' ');
  return scheme?.toLowerCase() === 'bearer' && token ? token : null;
}

/**
 * Global guard: every route requires a valid Bearer token for an ACTIVE
 * user unless marked @Public(). Attaches the caller (with current
 * memberships) to the request for RolesGuard and @CurrentUser().
 */
@Injectable()
export class AuthenticationGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: TokenService,
    private readonly authUsers: AuthUserService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const request = context.switchToHttp().getRequest<HttpRequest>();
    const token = bearerToken(request.headers.authorization);
    if (!token) {
      throw new UnauthorizedException('Authentication required');
    }

    const userId = await this.tokens.verify(token);
    if (!userId) {
      throw new UnauthorizedException('Invalid or expired token');
    }

    const user = await this.authUsers.load(userId);
    if (!user) {
      // Deleted, suspended or not yet approved since the token was issued.
      throw new UnauthorizedException('Account is not active');
    }

    request.user = user;
    return true;
  }
}
