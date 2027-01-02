import type { ConfigService } from '@nestjs/config';
import { UploadTickets } from './upload-tickets';

const config = (secret: string) =>
  ({ get: () => secret }) as unknown as ConfigService<never, true>;

describe('UploadTickets', () => {
  const tickets = new UploadTickets(
    config('a-server-secret-that-is-long-enough-123'),
  );

  it('gives back the location a ticket was issued for', () => {
    expect(tickets.verify(tickets.issue('incoming/abc'))).toBe('incoming/abc');
  });

  it('rejects expired tickets', () => {
    const issuedAt = Date.now();
    const ticket = tickets.issue('incoming/abc', 60_000, issuedAt);
    expect(tickets.verify(ticket, issuedAt + 59_000)).toBe('incoming/abc');
    expect(tickets.verify(ticket, issuedAt + 60_000)).toBeNull();
  });

  it('rejects a ticket whose location or expiry was changed', () => {
    const [, signature] = tickets.issue('incoming/abc').split('.');
    const altered = Buffer.from(
      `registration/someone-else|${Date.now() + 999_999_999}`,
    ).toString('base64url');
    expect(tickets.verify(`${altered}.${signature}`)).toBeNull();
  });

  it('rejects tickets signed with another secret, and malformed ones', () => {
    const other = new UploadTickets(
      config('a-different-secret-that-is-long-enough'),
    );
    expect(tickets.verify(other.issue('incoming/abc'))).toBeNull();
    for (const bad of ['', 'nodot', 'a.b.c', 'bad.signature'])
      expect(tickets.verify(bad)).toBeNull();
  });
});
