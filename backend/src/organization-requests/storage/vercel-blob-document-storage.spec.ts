import { copy, del, get, put, setTtl } from '@vercel/blob';
import { generateClientTokenFromReadWriteToken } from '@vercel/blob/client';
import { VercelBlobDocumentStorage } from './vercel-blob-document-storage';

jest.mock('@vercel/blob', () => ({
  copy: jest.fn(),
  del: jest.fn(),
  get: jest.fn(),
  put: jest.fn(),
  setTtl: jest.fn(),
}));
jest.mock('@vercel/blob/client', () => ({
  generateClientTokenFromReadWriteToken: jest.fn(),
}));

const TOKEN = 'vercel_blob_rw_test_token_0123456789';
const mocked = <T extends (...args: never[]) => unknown>(fn: T) =>
  fn as unknown as jest.Mock;
const streamOf = (...parts: string[]) =>
  new ReadableStream<Uint8Array>({
    start(controller) {
      for (const part of parts)
        controller.enqueue(new TextEncoder().encode(part));
      controller.close();
    },
  });

describe('VercelBlobDocumentStorage', () => {
  const storage = new VercelBlobDocumentStorage(TOKEN);

  beforeEach(() => jest.clearAllMocks());

  it('stores documents privately under a random key', async () => {
    const key = await storage.save(Buffer.from('%PDF-1.4'), 'application/pdf');
    expect(key).toMatch(/^registration\/[0-9a-f-]{36}$/);
    expect(put).toHaveBeenCalledWith(key, expect.any(Buffer), {
      access: 'private',
      token: TOKEN,
      contentType: 'application/pdf',
      addRandomSuffix: false,
    });
  });

  it('issues a one-file upload credential limited in size, type and lifetime', async () => {
    mocked(generateClientTokenFromReadWriteToken).mockResolvedValue(
      'client-token',
    );
    const before = Date.now();
    const slot = await storage.createUploadSlot();

    expect(slot.pathname).toMatch(/^incoming\/[0-9a-f-]{36}$/);
    expect(slot.clientToken).toBe('client-token');
    expect(slot.expiresAt).toBeGreaterThanOrEqual(before + 15 * 60_000);
    expect(generateClientTokenFromReadWriteToken).toHaveBeenCalledWith({
      token: TOKEN,
      pathname: slot.pathname,
      maximumSizeInBytes: 5 * 1024 * 1024,
      allowedContentTypes: ['application/pdf', 'image/jpeg', 'image/png'],
      validUntil: slot.expiresAt,
      addRandomSuffix: false,
      allowOverwrite: false,
      ttlDays: 1,
    });
  });

  it('reads an upload privately, and cuts off an oversized one', async () => {
    mocked(get).mockResolvedValue({
      statusCode: 200,
      stream: streamOf('%PDF', '-1.4 rest'),
    });
    await expect(storage.readUpload('incoming/abc', 100)).resolves.toEqual(
      Buffer.from('%PDF-1.4 rest'),
    );
    expect(get).toHaveBeenCalledWith('incoming/abc', {
      access: 'private',
      token: TOKEN,
      useCache: false,
    });

    mocked(get).mockResolvedValue({
      statusCode: 200,
      stream: streamOf('0123456789', 'abcdef'),
    });
    await expect(storage.readUpload('incoming/big', 5)).resolves.toHaveLength(
      6,
    ); // max + 1 marks "too big"
  });

  it('finds nothing where nothing was uploaded, or outside the incoming area', async () => {
    mocked(get).mockResolvedValue(null);
    await expect(
      storage.readUpload('incoming/missing', 100),
    ).resolves.toBeNull();
    await expect(
      storage.readUpload('registration/someone-elses-document', 100),
    ).resolves.toBeNull();
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('adopting moves the upload to kept storage and clears any expiry', async () => {
    mocked(copy).mockResolvedValue({ expiresAt: new Date() });
    const key = await storage.adoptUpload('incoming/abc');

    expect(key).toMatch(/^registration\/[0-9a-f-]{36}$/);
    expect(copy).toHaveBeenCalledWith('incoming/abc', key, {
      access: 'private',
      token: TOKEN,
      addRandomSuffix: false,
    });
    expect(setTtl).toHaveBeenCalledWith(key, { ttlDays: null, token: TOKEN });
    expect(del).toHaveBeenCalledWith('incoming/abc', { token: TOKEN });

    mocked(copy).mockResolvedValue({});
    await storage.adoptUpload('incoming/def');
    expect(setTtl).toHaveBeenCalledTimes(1); // nothing to clear the second time
  });
});
