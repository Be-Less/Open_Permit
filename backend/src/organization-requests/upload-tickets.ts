import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type { EnvironmentVariables } from '../config/env.validation';

/** How long after an upload slot is issued its file may be used in a request. */
export const TICKET_HOURS = 6;

/**
 * Signs the storage location of each direct upload. A request can then only
 * use files uploaded to locations this server handed out: a ticket cannot be
 * forged, altered, pointed at another file, or used after it expires.
 */
@Injectable()
export class UploadTickets {
  private readonly key: Buffer;

  constructor(config: ConfigService<EnvironmentVariables, true>) {
    // A key of its own, derived from the server secret, so tickets and sign-in tokens never mix.
    this.key = createHash('sha256')
      .update(
        `openpermit-upload-ticket:${config.get('JWT_SECRET', { infer: true })}`,
      )
      .digest();
  }

  issue(
    pathname: string,
    validForMs = TICKET_HOURS * 3_600_000,
    now = Date.now(),
  ): string {
    const payload = `${pathname}|${now + validForMs}`;
    return `${Buffer.from(payload).toString('base64url')}.${this.sign(payload)}`;
  }

  /** The storage location a ticket was issued for, or null if it is forged, altered or expired. */
  verify(ticket: string, now = Date.now()): string | null {
    const parts = ticket.split('.');
    if (parts.length !== 2) return null;
    const payload = Buffer.from(parts[0], 'base64url').toString();
    const given = Buffer.from(parts[1]);
    const expected = Buffer.from(this.sign(payload));
    if (given.length !== expected.length || !timingSafeEqual(given, expected))
      return null;
    const [pathname, expires] = payload.split('|');
    return pathname && Number(expires) > now ? pathname : null;
  }

  private sign(payload: string): string {
    return createHmac('sha256', this.key).update(payload).digest('base64url');
  }
}
