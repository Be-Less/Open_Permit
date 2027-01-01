import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../src/generated/prisma/client';

export function createTestPrisma(): PrismaClient {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString?.includes('_test')) {
    throw new Error(
      'Test Prisma client requires the _test database (see set-test-env.ts)',
    );
  }
  return new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
}

/** Empties every application table (migrations history is kept). */
export async function truncateAll(prisma: PrismaClient): Promise<void> {
  const rows = await prisma.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables
    WHERE schemaname = 'public'
      AND tablename NOT IN ('_prisma_migrations', 'spatial_ref_sys')
  `;
  if (rows.length === 0) return;
  const tables = rows
    .map(({ tablename }) => `"public"."${tablename}"`)
    .join(', ');
  await prisma.$executeRawUnsafe(
    `TRUNCATE TABLE ${tables} RESTART IDENTITY CASCADE`,
  );
}

interface DriverErrorCause {
  originalCode?: string;
  originalMessage?: string;
}

/**
 * Asserts that a database call failed with the given SQLSTATE and, when
 * given, that the named constraint is the one that fired.
 */
export async function expectDbError(
  promise: Promise<unknown>,
  sqlState: string,
  constraint?: string,
): Promise<void> {
  let caught: unknown;
  try {
    await promise;
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeDefined();

  const cause = (
    caught as { meta?: { driverAdapterError?: { cause?: DriverErrorCause } } }
  ).meta?.driverAdapterError?.cause;
  expect(cause?.originalCode).toBe(sqlState);
  if (constraint) {
    expect(cause?.originalMessage).toContain(constraint);
  }
}
