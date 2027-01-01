/**
 * Loads demonstration data into an EMPTY database.
 *
 *   npm run db:seed
 *
 * All demo accounts share one password: DEMO_PASSWORD if set, otherwise a
 * default printed at the end. Never use this against a production database
 * (it refuses when NODE_ENV=production).
 */
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module';
import { seedDemoData } from '../seed/demo-seed';

const DEFAULT_DEMO_PASSWORD = 'OpenPermit-Demo-2027';

async function main(): Promise<void> {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Refusing to load demo data with NODE_ENV=production');
  }

  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn'],
  });
  try {
    const summary = await seedDemoData(
      app,
      process.env.DEMO_PASSWORD ?? DEFAULT_DEMO_PASSWORD,
    );

    console.log('\nDemo data loaded.\n');
    console.log(`Password for every account: ${summary.password}\n`);
    console.table(summary.accounts);
    console.table(summary.permits);
    console.log(`Conflicts detected: ${summary.conflicts}\n`);
  } finally {
    await app.close();
  }
}

main().catch((error: unknown) => {
  new Logger('db:seed').error(
    error instanceof Error ? error.message : String(error),
  );
  process.exitCode = 1;
});
