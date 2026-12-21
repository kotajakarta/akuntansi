import { JwtService } from '@nestjs/jwt';
import { TokenService } from '../../src/core/auth/token.service';
import type { AppConfig } from '../../src/core/config/app-config';
import type { AppEnv } from '../../src/core/config/env.validation';

const env: Partial<AppEnv> = { JWT_ACCESS_SECRET: 's'.repeat(32), JWT_ACCESS_TTL_SECONDS: 900 };
const config = { get: <K extends keyof AppEnv>(key: K): AppEnv[K] => env[key] as AppEnv[K] } as AppConfig;

describe('TokenService', () => {
  const service = new TokenService(new JwtService(), config);

  it('refresh token 43 karakter base64url dan unik', () => {
    const a = service.generateRefreshToken();
    const b = service.generateRefreshToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(a).not.toBe(b);
  });

  it('hash refresh token deterministik, sha256 hex, berbeda dari token', () => {
    const token = service.generateRefreshToken();
    const hash = service.hashRefreshToken(token);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(service.hashRefreshToken(token)).toBe(hash);
    expect(hash).not.toBe(token);
  });

  it('access token berisi sub & username, berlaku sesuai TTL', async () => {
    const token = await service.signAccess({ id: 'u-1', username: 'budi', fullName: 'Budi', roles: ['SALES'] });
    const payload = await new JwtService().verifyAsync<{ sub: string; username: string; exp: number; iat: number }>(token, {
      secret: env.JWT_ACCESS_SECRET,
    });
    expect(payload).toMatchObject({ sub: 'u-1', username: 'budi' });
    expect(payload.exp - payload.iat).toBe(900);
  });
});
