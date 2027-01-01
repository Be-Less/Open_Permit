import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { STATUS_CODES } from 'node:http';
import { Prisma } from '../../generated/prisma/client';

export interface ErrorResponseBody {
  statusCode: number;
  error: string;
  message: string | string[];
  path: string;
  timestamp: string;
}

interface ResolvedError {
  statusCode: number;
  message: string | string[];
}

const INTERNAL_ERROR: ResolvedError = {
  statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
  message: 'Internal server error',
};

// Prisma error codes: https://www.prisma.io/docs/orm/reference/error-reference
const PRISMA_CODE_MAP: Record<string, ResolvedError> = {
  P2000: {
    statusCode: HttpStatus.BAD_REQUEST,
    message: 'A value is too long for its field',
  },
  P2002: {
    statusCode: HttpStatus.CONFLICT,
    message: 'A record with the same unique value already exists',
  },
  P2003: {
    statusCode: HttpStatus.CONFLICT,
    message:
      'The operation references a record that does not exist or is still in use',
  },
  P2025: { statusCode: HttpStatus.NOT_FOUND, message: 'Record not found' },
  P2034: {
    statusCode: HttpStatus.CONFLICT,
    message: 'The operation conflicted with a concurrent update; please retry',
  },
};

// PostgreSQL SQLSTATE codes, used for raw queries and CHECK constraints,
// which Prisma reports under generic codes (P2010, P2039, ...).
const SQLSTATE_MAP: Record<string, ResolvedError> = {
  '22001': PRISMA_CODE_MAP.P2000,
  '23502': {
    statusCode: HttpStatus.BAD_REQUEST,
    message: 'A required value is missing',
  },
  '23503': PRISMA_CODE_MAP.P2003,
  '23505': PRISMA_CODE_MAP.P2002,
  '23514': {
    statusCode: HttpStatus.BAD_REQUEST,
    message: 'The request violates a data integrity rule',
  },
  '40001': PRISMA_CODE_MAP.P2034,
  '40P01': PRISMA_CODE_MAP.P2034,
};

/** SQLSTATE nested in a driver-adapter error, if present. */
function sqlState(
  error: Prisma.PrismaClientKnownRequestError,
): string | undefined {
  const meta = error.meta as
    { driverAdapterError?: { cause?: { originalCode?: unknown } } } | undefined;
  const code = meta?.driverAdapterError?.cause?.originalCode;
  return typeof code === 'string' ? code : undefined;
}

/**
 * Converts every exception into a consistent JSON error body.
 *
 * Database errors are mapped to HTTP statuses with generic messages: the raw
 * driver message can contain the full failing row (including password
 * hashes), so it is never sent to the client nor logged for 4xx mappings.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  constructor(private readonly httpAdapterHost: HttpAdapterHost) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const { httpAdapter } = this.httpAdapterHost;
    const ctx = host.switchToHttp();
    const request: unknown = ctx.getRequest();
    const path = String(httpAdapter.getRequestUrl(request));

    const { statusCode, message } = this.resolve(exception);

    if (statusCode >= 500) {
      // Prisma stacks embed the driver message, so they are not logged.
      const stack =
        exception instanceof Error &&
        !(exception instanceof Prisma.PrismaClientKnownRequestError)
          ? exception.stack
          : undefined;
      this.logger.error(
        `Unhandled exception on ${path}: ${this.describe(exception)}`,
        stack,
      );
    }

    const body: ErrorResponseBody = {
      statusCode,
      error: STATUS_CODES[statusCode] ?? 'Error',
      message,
      path,
      timestamp: new Date().toISOString(),
    };

    httpAdapter.reply(ctx.getResponse(), body, statusCode);
  }

  resolve(exception: unknown): ResolvedError {
    if (exception instanceof HttpException) {
      return this.resolveHttpException(exception);
    }

    const clientError = this.resolveExposedClientError(exception);
    if (clientError) {
      return clientError;
    }

    if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      const state = sqlState(exception);
      return (
        PRISMA_CODE_MAP[exception.code] ??
        (state ? SQLSTATE_MAP[state] : undefined) ??
        INTERNAL_ERROR
      );
    }

    return INTERNAL_ERROR;
  }

  /**
   * Errors raised by Express middleware (e.g. the JSON body parser) follow
   * the http-errors convention: a 4xx `status` and `expose: true` when the
   * message is safe to show the client (e.g. 413 "request entity too large").
   */
  private resolveExposedClientError(exception: unknown): ResolvedError | null {
    if (typeof exception !== 'object' || exception === null) return null;
    const { status, expose, message } = exception as {
      status?: unknown;
      expose?: unknown;
      message?: unknown;
    };
    if (
      expose === true &&
      typeof status === 'number' &&
      status >= 400 &&
      status < 500 &&
      typeof message === 'string'
    ) {
      return { statusCode: status, message };
    }
    return null;
  }

  private resolveHttpException(exception: HttpException): ResolvedError {
    const statusCode = exception.getStatus();
    const response = exception.getResponse();

    if (typeof response === 'string') {
      return { statusCode, message: response };
    }

    const message = (response as { message?: unknown }).message;
    if (typeof message === 'string' || Array.isArray(message)) {
      return { statusCode, message: message as string | string[] };
    }

    return { statusCode, message: exception.message };
  }

  /** Log line for 5xx errors: Prisma code + SQLSTATE rather than raw text. */
  private describe(exception: unknown): string {
    if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      return `Prisma ${exception.code} (SQLSTATE ${sqlState(exception) ?? 'n/a'})`;
    }
    return exception instanceof Error ? exception.message : String(exception);
  }
}
