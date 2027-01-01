import { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ConfigService } from '@nestjs/config';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { EnvironmentVariables, NodeEnv } from './config/env.validation';

export const API_PREFIX = 'api/v1';
export const DOCS_PATH = 'api/docs';

/**
 * Largest accepted JSON body. A permit may carry 20 work sites of up to
 * 5000 points each (about 2.4 MB of GeoJSON); the framework default of
 * 100 KB would reject a single detailed route.
 */
export const JSON_BODY_LIMIT = '4mb';

/**
 * HTTP-level configuration shared by main.ts and the e2e tests.
 * (Validation and the exception filter are registered in AppModule.)
 */
export function configureApp(app: INestApplication): void {
  const config = app.get(ConfigService<EnvironmentVariables, true>);

  const express = app as NestExpressApplication;
  express.useBodyParser('json', { limit: JSON_BODY_LIMIT });

  const trustProxy = config.get('TRUST_PROXY', { infer: true });
  if (trustProxy) {
    express.set('trust proxy', parseTrustProxy(trustProxy));
  }

  app.use(helmet());
  app.setGlobalPrefix(API_PREFIX);

  const origins = config.get('CORS_ORIGINS', { infer: true });
  if (origins) {
    app.enableCors({
      origin: origins.split(',').map((origin) => origin.trim()),
      credentials: true,
    });
  }

  const swaggerEnabled =
    config.get('SWAGGER_ENABLED', { infer: true }) ??
    config.get('NODE_ENV', { infer: true }) !== NodeEnv.Production;

  if (swaggerEnabled) {
    const document = SwaggerModule.createDocument(
      app,
      new DocumentBuilder()
        .setTitle('OpenPermit API')
        .setDescription(
          'Right-of-Way permit management with spatial and temporal conflict detection.',
        )
        .setVersion('1.0')
        .addBearerAuth()
        .build(),
    );
    SwaggerModule.setup(DOCS_PATH, app, document);
  }
}

/** "2" -> 2 hops, "true"/"false" -> boolean, anything else -> Express list. */
export function parseTrustProxy(value: string): number | boolean | string {
  if (/^\d+$/.test(value)) return Number(value);
  if (value === 'true') return true;
  if (value === 'false') return false;
  return value;
}
