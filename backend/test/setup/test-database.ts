import { config as loadEnv } from 'dotenv';
import { resolve } from 'node:path';

/**
 * Integration tests run against "<dev database>_test" on the same server as
 * DATABASE_URL, so they can never touch development data.
 */
export function resolveTestDatabaseUrl(): string {
  loadEnv({ path: resolve(__dirname, '../../.env'), quiet: true });

  const base = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
  if (!base) {
    throw new Error(
      'DATABASE_URL (or TEST_DATABASE_URL) must be set for e2e tests',
    );
  }

  const url = new URL(base);
  if (!process.env.TEST_DATABASE_URL) {
    url.pathname = `${url.pathname.replace(/^\//, '')}_test`;
  }

  const name = testDatabaseName(url.toString());
  if (!name.endsWith('_test')) {
    throw new Error(
      `Refusing to use "${name}" as a test database (must end with _test)`,
    );
  }
  return url.toString();
}

export function testDatabaseName(url: string): string {
  return decodeURIComponent(new URL(url).pathname.replace(/^\//, ''));
}
