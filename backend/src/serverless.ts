import { NestFactory } from '@nestjs/core';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';

type RequestHandler = (req: IncomingMessage, res: ServerResponse) => void;

let ready: Promise<RequestHandler> | undefined;

/**
 * Builds the application once per serverless instance and reuses it for the
 * requests that instance serves. A failed start is not cached, so the next
 * request tries again.
 */
function application(): Promise<RequestHandler> {
  ready ??= (async () => {
    const app = await NestFactory.create(AppModule);
    configureApp(app);
    await app.init();
    return app.getHttpAdapter().getInstance() as RequestHandler;
  })().catch((error: unknown) => {
    ready = undefined;
    throw error;
  });
  return ready;
}

/** Entry point for serverless hosting (Vercel Functions): the same API as `main.ts`. */
export default async function handler(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  const app = await application();
  app(req, res);
}
