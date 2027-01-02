import { NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import {
  DocumentStorage,
  type UploadSlot,
} from '../../src/organization-requests/storage/document-storage';

/**
 * Behaves like the private Vercel Blob store (direct uploads land under
 * incoming/, kept documents under registration/), in memory.
 */
export class FakeBlobStorage extends DocumentStorage {
  readonly driver = 'vercel-blob';
  readonly directUploads = true;
  readonly objects = new Map<string, Buffer>();

  save(bytes: Buffer): Promise<string> {
    const key = `registration/${randomUUID()}`;
    this.objects.set(key, bytes);
    return Promise.resolve(key);
  }

  read(key: string): Promise<Readable> {
    const bytes = this.objects.get(key);
    if (!bytes) throw new NotFoundException('Document file not found');
    return Promise.resolve(Readable.from(bytes));
  }

  remove(key: string): Promise<void> {
    this.objects.delete(key);
    return Promise.resolve();
  }

  createUploadSlot(): Promise<UploadSlot> {
    const pathname = `incoming/${randomUUID()}`;
    return Promise.resolve({
      pathname,
      clientToken: `fake-token:${pathname}`,
      expiresAt: Date.now() + 900_000,
    });
  }

  /** What a browser does with a slot's credential. */
  upload(pathname: string, bytes: Buffer): void {
    this.objects.set(pathname, bytes);
  }

  readUpload(pathname: string, maxBytes: number): Promise<Buffer | null> {
    const bytes = pathname.startsWith('incoming/')
      ? this.objects.get(pathname)
      : undefined;
    return Promise.resolve(bytes ? bytes.subarray(0, maxBytes + 1) : null);
  }

  adoptUpload(pathname: string): Promise<string> {
    const key = `registration/${randomUUID()}`;
    this.objects.set(key, this.objects.get(pathname)!);
    this.objects.delete(pathname);
    return Promise.resolve(key);
  }
}
