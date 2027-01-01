import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { AsyncLocalStorage } from 'node:async_hooks';
import { Observable } from 'rxjs';
import type { RequestWithUser } from '../../auth/decorators/current-user.decorator';

type HttpRequest = RequestWithUser & {
  ip?: string;
  headers: Record<string, string | string[] | undefined>;
};

interface RequestContextStore {
  request: HttpRequest;
}

const storage = new AsyncLocalStorage<RequestContextStore>();

/** Who is making the current request and from where (undefined outside HTTP, e.g. CLI). */
export interface RequestMetadata {
  actorId?: string;
  ipAddress?: string;
  userAgent?: string;
}

export function currentRequestMetadata(): RequestMetadata {
  const request = storage.getStore()?.request;
  if (!request) return {};

  const userAgent = request.headers['user-agent'];
  return {
    // Read lazily: the user is attached by the authentication guard.
    actorId: request.user?.id,
    ipAddress: request.ip,
    userAgent: Array.isArray(userAgent) ? userAgent[0] : userAgent,
  };
}

/**
 * Runs work outside HTTP (command-line tools, seeding) as a given user, so
 * audit entries and notification rules attribute it correctly.
 */
export function runAsActor<T>(
  user: NonNullable<RequestWithUser['user']>,
  work: () => Promise<T>,
  userAgent = 'openpermit-cli',
): Promise<T> {
  return storage.run(
    { request: { user, headers: { 'user-agent': userAgent } } },
    work,
  );
}

/**
 * Makes the current HTTP request available to deeper layers (e.g. audit
 * logging) without threading it through every method signature.
 * Interceptors run after guards, so the authenticated user is known.
 */
@Injectable()
export class RequestContextInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') {
      return next.handle();
    }
    const request = context.switchToHttp().getRequest<HttpRequest>();
    return new Observable((subscriber) =>
      storage.run({ request }, () => next.handle().subscribe(subscriber)),
    );
  }
}
