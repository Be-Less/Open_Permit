import { resolveTestDatabaseUrl } from './test-database';

// Runs in every test worker before the test framework loads. Setting
// DATABASE_URL here wins over .env because ConfigModule never overrides
// variables that already exist in process.env.
process.env.DATABASE_URL = resolveTestDatabaseUrl();
process.env.NODE_ENV = 'test';
