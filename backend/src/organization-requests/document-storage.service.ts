import { Injectable, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { isAbsolute, join, resolve } from 'node:path';
import type { Readable } from 'node:stream';
import type { EnvironmentVariables } from '../config/env.validation';

const KEY_PATTERN = /^[0-9a-f-]{36}$/;

/**
 * Keeps uploaded documents on the server's disk, in a folder that is not
 * served to the web. Files are stored under random names (never the name the
 * uploader chose) and can only be read back through the admin endpoint.
 */
@Injectable()
export class DocumentStorage implements OnModuleInit {
  private readonly root: string;

  constructor(config: ConfigService<EnvironmentVariables, true>) {
    const dir = config.get('UPLOAD_DIR', { infer: true });
    this.root = isAbsolute(dir) ? dir : resolve(process.cwd(), dir);
  }

  async onModuleInit(): Promise<void> {
    // Readable and writable by the server's own user only.
    await mkdir(this.root, { recursive: true, mode: 0o700 });
  }

  /** Saves the bytes and returns the key to read them back, plus a checksum. */
  async save(bytes: Buffer): Promise<{ key: string; sha256: string }> {
    const key = randomUUID();
    await writeFile(this.path(key), bytes, { mode: 0o600, flag: 'wx' });
    return { key, sha256: createHash('sha256').update(bytes).digest('hex') };
  }

  read(key: string): Readable {
    return createReadStream(this.path(key));
  }

  async remove(key: string): Promise<void> {
    await rm(this.path(key), { force: true });
  }

  private path(key: string): string {
    // Keys are generated here; refuse anything else so a path can never escape the folder.
    if (!KEY_PATTERN.test(key)) throw new Error('Invalid document key');
    return join(this.root, key);
  }
}
