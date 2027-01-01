import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/app.setup';
import { AuthenticationGuard } from '../../src/auth/guards/authentication.guard';
import { PrismaService } from '../../src/prisma/prisma.service';
import { TEST_USER_HEADER, TestAuthenticationGuard } from './test-auth.guard';

export interface TestApp {
  app: INestApplication<App>;
  prisma: PrismaService;
  /** Supertest agent authenticated as the given user (or anonymous). */
  as(userId?: string): {
    get(url: string): request.Test;
    post(url: string): request.Test;
    patch(url: string): request.Test;
  };
}

/** The full application with token authentication replaced by TestAuthenticationGuard. */
export async function createTestApp(): Promise<TestApp> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(AuthenticationGuard)
    .useClass(TestAuthenticationGuard)
    .compile();

  const app = moduleRef.createNestApplication<INestApplication<App>>();
  configureApp(app);
  await app.init();

  const withUser = (test: request.Test, userId?: string) =>
    userId ? test.set(TEST_USER_HEADER, userId) : test;

  return {
    app,
    prisma: app.get(PrismaService),
    as: (userId?: string) => ({
      get: (url) => withUser(request(app.getHttpServer()).get(url), userId),
      post: (url) => withUser(request(app.getHttpServer()).post(url), userId),
      patch: (url) => withUser(request(app.getHttpServer()).patch(url), userId),
    }),
  };
}
