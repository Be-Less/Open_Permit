import { NotFoundException } from '@nestjs/common';
import { copy, del, get, put, setTtl } from '@vercel/blob';
import { generateClientTokenFromReadWriteToken } from '@vercel/blob/client';
import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import type { ReadableStream as WebReadableStream } from 'node:stream/web';
import {
  ACCEPTED_DOCUMENT_TYPES,
  MAX_DOCUMENT_BYTES,
} from '../registration-rules';
import { DocumentStorage, type UploadSlot } from './document-storage';

/** Browser uploads land here and expire unless a request adopts them. */
const INCOMING = 'incoming/';
/** Documents of submitted requests: kept until deleted. */
const KEPT = 'registration/';
/** How long a browser has to start an upload with its credential. */
const SLOT_MINUTES = 15;

/**
 * Keeps documents in a **private** Vercel Blob store (reads need the store's
 * token, so files are only reachable through the admin endpoint). Browsers
 * upload directly with a one-file credential; the server then verifies the
 * file and moves it from incoming/ to registration/.
 */
export class VercelBlobDocumentStorage extends DocumentStorage {
  readonly driver = 'vercel-blob';
  readonly directUploads = true;

  constructor(private readonly token: string) {
    super();
  }

  async save(bytes: Buffer, contentType: string): Promise<string> {
    const key = `${KEPT}${randomUUID()}`;
    await put(key, bytes, {
      access: 'private',
      token: this.token,
      contentType,
      addRandomSuffix: false,
    });
    return key;
  }

  async read(key: string): Promise<Readable> {
    const blob = await get(key, {
      access: 'private',
      token: this.token,
      useCache: false,
    });
    if (!blob || blob.statusCode !== 200)
      throw new NotFoundException('Document file not found');
    return Readable.fromWeb(blob.stream as WebReadableStream<Uint8Array>);
  }

  async remove(key: string): Promise<void> {
    await del(key, { token: this.token });
  }

  async createUploadSlot(): Promise<UploadSlot> {
    const pathname = `${INCOMING}${randomUUID()}`;
    const expiresAt = Date.now() + SLOT_MINUTES * 60_000;
    const clientToken = await generateClientTokenFromReadWriteToken({
      token: this.token,
      pathname,
      maximumSizeInBytes: MAX_DOCUMENT_BYTES,
      allowedContentTypes: [...ACCEPTED_DOCUMENT_TYPES],
      validUntil: expiresAt,
      addRandomSuffix: false,
      allowOverwrite: false,
      // Uploads for forms that are never sent delete themselves.
      ttlDays: 1,
    });
    return { pathname, clientToken, expiresAt };
  }

  async readUpload(pathname: string, maxBytes: number): Promise<Buffer | null> {
    if (!pathname.startsWith(INCOMING)) return null;
    const blob = await get(pathname, {
      access: 'private',
      token: this.token,
      useCache: false,
    });
    if (!blob || blob.statusCode !== 200) return null;
    const chunks: Uint8Array[] = [];
    let total = 0;
    const reader = blob.stream.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      total += value.length;
      if (total > maxBytes) {
        await reader.cancel();
        break;
      }
    }
    return Buffer.concat(chunks).subarray(0, maxBytes + 1);
  }

  async adoptUpload(pathname: string): Promise<string> {
    const key = `${KEPT}${randomUUID()}`;
    const copied = await copy(pathname, key, {
      access: 'private',
      token: this.token,
      addRandomSuffix: false,
    });
    // A kept document must never expire, whatever the copy inherited.
    if (copied.expiresAt)
      await setTtl(key, { ttlDays: null, token: this.token });
    await del(pathname, { token: this.token });
    return key;
  }
}
