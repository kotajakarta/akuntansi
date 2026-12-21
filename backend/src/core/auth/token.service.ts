import { createHash, randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { AppConfig } from '../config/app-config';
import type { AccessTokenPayload, AuthUser } from './types/auth-user';

@Injectable()
export class TokenService {
  constructor(
    private readonly jwt: JwtService,
    private readonly config: AppConfig,
  ) {}

  signAccess(user: AuthUser): Promise<string> {
    const payload: AccessTokenPayload = { sub: user.id, username: user.username };
    return this.jwt.signAsync(payload, {
      secret: this.config.get('JWT_ACCESS_SECRET'),
      expiresIn: this.config.get('JWT_ACCESS_TTL_SECONDS'),
      algorithm: 'HS256',
    });
  }

  /** Refresh token opaque 256-bit dari CSPRNG. */
  generateRefreshToken(): string {
    return randomBytes(32).toString('base64url');
  }

  /** Yang disimpan di DB hanya hash-nya. */
  hashRefreshToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }
}
