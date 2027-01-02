import type { Readable } from 'node:stream';

/** A place a browser may upload one file to directly, with its credential. */
export interface UploadSlot {
  /** Where the browser must upload the file. */
  pathname: string;
  /** Short-lived credential valid for that one upload only. */
  clientToken: string;
  /** When the credential expires (ms since epoch). */
  expiresAt: number;
}

/**
 * Where registration documents are kept. The disk driver suits a single
 * server. The Vercel Blob driver suits serverless hosting, where a request
 * cannot carry large files, so browsers upload straight to storage and the
 * server verifies each file before accepting it.
 */
export abstract class DocumentStorage {
  abstract readonly driver: 'disk' | 'vercel-blob';
  /** True when browsers upload directly (createUploadSlot / readUpload / adoptUpload). */
  abstract readonly directUploads: boolean;

  /** Stores the bytes under a new random key and returns that key. */
  abstract save(bytes: Buffer, contentType: string): Promise<string>;
  abstract read(key: string): Promise<Readable>;
  abstract remove(key: string): Promise<void>;

  createUploadSlot(): Promise<UploadSlot> {
    return Promise.reject(
      new Error(`${this.driver} storage does not support direct uploads`),
    );
  }

  /**
   * The bytes a browser uploaded to `pathname`, or null if nothing is there.
   * Reads at most `maxBytes + 1` bytes, so an oversized file shows as too long.
   */
  readUpload(_pathname: string, _maxBytes: number): Promise<Buffer | null> {
    return Promise.reject(
      new Error(`${this.driver} storage does not support direct uploads`),
    );
  }

  /** Moves a verified direct upload to permanent storage and returns its key. */
  adoptUpload(_pathname: string): Promise<string> {
    return Promise.reject(
      new Error(`${this.driver} storage does not support direct uploads`),
    );
  }
}
