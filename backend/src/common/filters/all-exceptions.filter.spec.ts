import {
  ArgumentsHost,
  BadRequestException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { Prisma } from '../../generated/prisma/client';
import {
  AllExceptionsFilter,
  ErrorResponseBody,
} from './all-exceptions.filter';

function prismaError(code: string, sqlState?: string) {
  return new Prisma.PrismaClientKnownRequestError(
    // Mimics a driver message leaking the failing row.
    'violates constraint. Failing row contains (secret-password-hash)',
    {
      code,
      clientVersion: 'test',
      meta: sqlState
        ? { driverAdapterError: { cause: { originalCode: sqlState } } }
        : undefined,
    },
  );
}

describe('AllExceptionsFilter', () => {
  let reply: jest.Mock;
  let filter: AllExceptionsFilter;
  let host: ArgumentsHost;
  let logError: jest.SpyInstance;

  beforeEach(() => {
    reply = jest.fn();
    const adapterHost = {
      httpAdapter: { getRequestUrl: () => '/api/v1/things', reply },
    } as unknown as HttpAdapterHost;
    filter = new AllExceptionsFilter(adapterHost);
    host = {
      switchToHttp: () => ({ getRequest: () => ({}), getResponse: () => ({}) }),
    } as unknown as ArgumentsHost;
    logError = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
  });

  afterEach(() => jest.restoreAllMocks());

  const run = (exception: unknown) => {
    filter.catch(exception, host);
    const [, body, status] = reply.mock.calls[0] as [
      unknown,
      ErrorResponseBody,
      number,
    ];
    return { body, status };
  };

  it('keeps HttpException status and validation messages', () => {
    const { body, status } = run(
      new BadRequestException([
        'title must be a string',
        'endDate must be a date',
      ]),
    );

    expect(status).toBe(400);
    expect(body).toMatchObject({
      statusCode: 400,
      error: 'Bad Request',
      message: ['title must be a string', 'endDate must be a date'],
      path: '/api/v1/things',
    });
    expect(() => new Date(body.timestamp).toISOString()).not.toThrow();
  });

  it('keeps custom HttpException messages', () => {
    const { body, status } = run(new NotFoundException('Permit not found'));

    expect(status).toBe(404);
    expect(body.message).toBe('Permit not found');
  });

  it.each([
    ['P2002', undefined, 409],
    ['P2003', undefined, 409],
    ['P2025', undefined, 404],
    ['P2034', undefined, 409],
    ['P2010', '23514', 400], // CHECK violation in a raw query
    ['P2039', '23514', 400], // CHECK violation in a Prisma query
    ['P2010', '23505', 409], // unique violation in a raw query
    ['P2010', '40P01', 409], // deadlock
  ])('maps Prisma %s (SQLSTATE %s) to HTTP %i', (code, state, expected) => {
    const { status, body } = run(prismaError(code, state));

    expect(status).toBe(expected);
    expect(JSON.stringify(body)).not.toContain('secret-password-hash');
  });

  it('keeps exposed 4xx errors from Express middleware (e.g. body too large)', () => {
    const tooLarge = Object.assign(new Error('request entity too large'), {
      status: 413,
      expose: true,
      type: 'entity.too.large',
    });
    const { status, body } = run(tooLarge);

    expect(status).toBe(413);
    expect(body).toMatchObject({
      error: 'Payload Too Large',
      message: 'request entity too large',
    });
  });

  it('does not trust unexposed or non-4xx middleware errors', () => {
    const hidden = Object.assign(new Error('internal detail'), {
      status: 400,
      expose: false,
    });
    expect(run(hidden).status).toBe(500);
    const serverSide = Object.assign(new Error('boom'), {
      status: 503,
      expose: true,
    });
    expect(run(serverSide).status).toBe(500);
  });

  it('returns a generic 500 for unmapped database errors without leaking details', () => {
    const { status, body } = run(prismaError('P2010', 'XX000'));

    expect(status).toBe(500);
    expect(body.message).toBe('Internal server error');
  });

  it('returns a generic 500 for unknown errors and logs them', () => {
    const { status, body } = run(new Error('db password is hunter2'));

    expect(status).toBe(500);
    expect(body.message).toBe('Internal server error');
    expect(logError).toHaveBeenCalled();
  });

  it('never logs Prisma error messages or stacks', () => {
    run(prismaError('P2010', 'XX000'));

    const logged = JSON.stringify(logError.mock.calls);
    expect(logged).toContain('P2010');
    expect(logged).not.toContain('secret-password-hash');
  });
});
