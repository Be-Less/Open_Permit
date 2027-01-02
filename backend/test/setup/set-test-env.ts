import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolveTestDatabaseUrl } from './test-database';

// Runs in every test worker before the test framework loads. Values set here
// win over .env because ConfigModule never overrides existing variables.
process.env.DATABASE_URL = resolveTestDatabaseUrl();
process.env.NODE_ENV = 'test';
// A fixed secret so tests do not depend on a developer's .env (e.g. in CI).
process.env.JWT_SECRET = 'test-only-jwt-secret-that-is-at-least-32-characters';
// Suites make many login/register calls from one IP; rate limiting has its
// own dedicated test with a low limit.
process.env.AUTH_THROTTLE_LIMIT ??= '10000';
// Uploaded documents go to a throw-away folder, never into the project.
process.env.UPLOAD_DIR ??= mkdtempSync(join(tmpdir(), 'openpermit-uploads-'));
