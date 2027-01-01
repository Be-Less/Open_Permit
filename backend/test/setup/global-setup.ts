import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { Client } from 'pg';
import { resolveTestDatabaseUrl, testDatabaseName } from './test-database';

/**
 * Recreates the test database from scratch and applies all migrations, so
 * every run also verifies that the migrations apply cleanly to an empty DB.
 */
export default async function globalSetup(): Promise<void> {
  const testUrl = resolveTestDatabaseUrl();
  const name = testDatabaseName(testUrl);

  const adminUrl = new URL(testUrl);
  adminUrl.pathname = '/postgres';
  const admin = new Client({ connectionString: adminUrl.toString() });
  await admin.connect();
  try {
    // Identifier comes from our own config and is checked to end in _test.
    await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await admin.query(`CREATE DATABASE "${name}"`);
  } finally {
    await admin.end();
  }

  const backendRoot = resolve(__dirname, '../..');
  execFileSync(
    resolve(backendRoot, 'node_modules/.bin/prisma'),
    ['migrate', 'deploy'],
    {
      cwd: backendRoot,
      env: { ...process.env, DATABASE_URL: testUrl },
      stdio: 'pipe',
    },
  );
}
