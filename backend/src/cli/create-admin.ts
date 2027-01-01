/**
 * Creates an OpenPermit administrator.
 *
 *   npm run admin:create -- --email admin@example.org --name "Platform Admin"
 *
 * The password is read from ADMIN_PASSWORD if set, otherwise prompted for
 * (input hidden). Passing it as a command-line argument is deliberately not
 * supported: arguments end up in shell history and process listings.
 */
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { createInterface } from 'node:readline';
import { parseArgs } from 'node:util';
import { AppModule } from '../app.module';
import { AdminBootstrapService } from '../auth/admin-bootstrap.service';

function promptHidden(question: string): Promise<string> {
  const rl = createInterface({
    input: process.stdin,
    output: process.stdout,
    terminal: true,
  });
  // Suppress echo of typed characters (readline has no public option for this).
  const internals = rl as unknown as { _writeToOutput: (text: string) => void };
  let muted = false;
  internals._writeToOutput = (text) => {
    if (!muted) process.stdout.write(text);
  };

  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      rl.close();
      process.stdout.write('\n');
      resolve(answer);
    });
    muted = true;
  });
}

async function readPassword(): Promise<string> {
  if (process.env.ADMIN_PASSWORD) {
    return process.env.ADMIN_PASSWORD;
  }
  if (!process.stdin.isTTY) {
    throw new Error(
      'Set ADMIN_PASSWORD when not running in an interactive terminal',
    );
  }
  const password = await promptHidden('Password: ');
  const confirmation = await promptHidden('Confirm password: ');
  if (password !== confirmation) {
    throw new Error('Passwords do not match');
  }
  return password;
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      email: { type: 'string' },
      name: { type: 'string' },
    },
  });
  if (!values.email || !values.name) {
    throw new Error(
      'Usage: npm run admin:create -- --email <email> --name "<full name>"',
    );
  }

  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn'],
  });
  try {
    const bootstrap = app.get(AdminBootstrapService);
    const input = {
      email: values.email,
      name: values.name,
      password: await readPassword(),
    };

    const problems = bootstrap.validate(input);
    if (problems.length > 0) {
      throw new Error(`Invalid input:\n  - ${problems.join('\n  - ')}`);
    }

    const admin = await bootstrap.createAdmin(input);
    console.log(`Administrator created: ${admin.email} (${admin.id})`);
  } finally {
    await app.close();
  }
}

main().catch((error: unknown) => {
  new Logger('admin:create').error(
    error instanceof Error ? error.message : String(error),
  );
  process.exitCode = 1;
});
