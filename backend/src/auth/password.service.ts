import { Injectable } from '@nestjs/common';
import * as argon2 from 'argon2';

export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 128;

// OWASP Password Storage Cheat Sheet: Argon2id, 19 MiB, 2 iterations.
const HASH_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
} as const;

@Injectable()
export class PasswordService {
  private dummyHash?: Promise<string>;

  hash(password: string): Promise<string> {
    return argon2.hash(password, HASH_OPTIONS);
  }

  /** False for a wrong password or a malformed hash; never throws. */
  async verify(hash: string, password: string): Promise<boolean> {
    try {
      return await argon2.verify(hash, password);
    } catch {
      return false;
    }
  }

  /**
   * Spends the same time as a real verification. Used when the email is
   * unknown so response timing does not reveal which accounts exist.
   */
  async verifyDummy(password: string): Promise<void> {
    this.dummyHash ??= this.hash('openpermit-timing-equalizer');
    await this.verify(await this.dummyHash, password);
  }
}
