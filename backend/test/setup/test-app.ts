import { INestApplication } from '@nestjs/common';
import { Test, TestingModuleBuilder } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/app.setup';
import { JwtService } from '@nestjs/jwt';
import { Clock } from '../../src/common/clock/clock.service';
import { PrismaService } from '../../src/prisma/prisma.service';

export interface TestApp {
  app: INestApplication<App>;
  prisma: PrismaService;
  /** Supertest agent authenticated as the given user (or anonymous). */
  as(userId?: string): {
    get(url: string): request.Test;
    post(url: string): request.Test;
    patch(url: string): request.Test;
    delete(url: string): request.Test;
    put(url: string): request.Test;
  };
}

/**
 * The full application, unmodified. `as(userId)` sends a real access token
 * signed with the application's JWT configuration, so every request goes
 * through the production authentication guard.
 */
export async function createTestApp(
  options: {
    today?: string;
    /** Replace providers, e.g. a fake document store. */
    configure?: (builder: TestingModuleBuilder) => TestingModuleBuilder;
  } = {},
): Promise<TestApp> {
  let builder = Test.createTestingModule({ imports: [AppModule] });
  if (options.configure) builder = options.configure(builder);
  if (options.today) {
    // A fixed "today" (midday in Kathmandu) so date rules are deterministic.
    const today = options.today;
    builder = builder.overrideProvider(Clock).useValue({
      now: () => new Date(`${today}T06:00:00.000Z`),
      today: () => today,
    });
  }
  const moduleRef = await builder.compile();

  const app = moduleRef.createNestApplication<INestApplication<App>>();
  configureApp(app);
  await app.init();

  const jwt = app.get(JwtService);
  const withUser = (test: request.Test, userId?: string) =>
    userId
      ? test.set('Authorization', `Bearer ${jwt.sign({ sub: userId })}`)
      : test;

  return {
    app,
    prisma: app.get(PrismaService),
    as: (userId?: string) => ({
      get: (url) => withUser(request(app.getHttpServer()).get(url), userId),
      post: (url) => withUser(request(app.getHttpServer()).post(url), userId),
      put: (url) => withUser(request(app.getHttpServer()).put(url), userId),
      delete: (url) =>
        withUser(request(app.getHttpServer()).delete(url), userId),
      patch: (url) => withUser(request(app.getHttpServer()).patch(url), userId),
    }),
  };
}
