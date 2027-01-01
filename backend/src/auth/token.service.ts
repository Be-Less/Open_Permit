import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import type { EnvironmentVariables } from '../config/env.validation';

export const JWT_ISSUER = 'openpermit';
export const JWT_AUDIENCE = 'openpermit-api';

interface AccessTokenPayload {
  sub: string;
}

export interface IssuedToken {
  accessToken: string;
  expiresIn: number;
}

/**
 * Access tokens carry only the user id. Roles and status are re-read from
 * the database on every request, so suspensions and revocations apply
 * immediately rather than when the token expires.
 */
@Injectable()
export class TokenService {
  constructor(
    private readonly jwt: JwtService,
    private readonly config: ConfigService<EnvironmentVariables, true>,
  ) {}

  async issue(userId: string): Promise<IssuedToken> {
    const payload: AccessTokenPayload = { sub: userId };
    return {
      accessToken: await this.jwt.signAsync(payload),
      expiresIn: this.config.get('JWT_EXPIRES_IN_SECONDS', { infer: true }),
    };
  }

  /** The user id for a valid token, or null (bad signature, expired, wrong issuer/audience, ...). */
  async verify(token: string): Promise<string | null> {
    try {
      const payload =
        await this.jwt.verifyAsync<Partial<AccessTokenPayload>>(token);
      return typeof payload.sub === 'string' ? payload.sub : null;
    } catch {
      return null;
    }
  }
}
