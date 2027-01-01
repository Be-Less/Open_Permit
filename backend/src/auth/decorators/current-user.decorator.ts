import {
  createParamDecorator,
  ExecutionContext,
  InternalServerErrorException,
} from '@nestjs/common';
import { AuthUser } from '../auth-user';

export interface RequestWithUser {
  user?: AuthUser;
}

/** Injects the authenticated caller. Only valid on non-@Public() routes. */
export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthUser => {
    const request = ctx.switchToHttp().getRequest<RequestWithUser>();
    if (!request.user) {
      // The authentication guard guarantees a user on protected routes, so
      // reaching this is a programming error (e.g. @CurrentUser on a @Public route).
      throw new InternalServerErrorException(
        'No authenticated user on request',
      );
    }
    return request.user;
  },
);
