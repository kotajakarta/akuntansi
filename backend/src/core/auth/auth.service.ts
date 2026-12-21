import { randomUUID } from 'node:crypto';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { AppConfig } from '../config/app-config';
import { PrismaService } from '../prisma/prisma.service';
import { PasswordService } from './password.service';
import { TokenService } from './token.service';
import type { AuthUser, ClientMeta, LoginResult } from './types/auth-user';

const INVALID_CREDENTIALS = 'Username atau password salah';
const INVALID_SESSION = 'Sesi tidak valid, silakan login ulang';
const MAX_FAILED_ATTEMPTS = 5;
const LOCK_DURATION_MS = 15 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

type UserRow = { id: string; username: string; fullName: string; roles: AuthUser['roles'] };

function toAuthUser(user: UserRow): AuthUser {
  return { id: user.id, username: user.username, fullName: user.fullName, roles: user.roles };
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
    private readonly tokens: TokenService,
    private readonly audit: AuditService,
    private readonly config: AppConfig,
  ) {}

  async login(identifier: string, password: string, meta: ClientMeta): Promise<LoginResult> {
    const user = await this.prisma.user.findFirst({
      where: {
        deletedAt: null,
        OR: [{ username: identifier.toLowerCase() }, { email: { equals: identifier, mode: 'insensitive' } }],
      },
    });

    if (!user) {
      await this.passwords.verifyDummy(password);
      await this.audit.record(this.prisma, { action: 'LOGIN_FAILED', entityType: 'User', entityId: 'unknown', after: { reason: 'UNKNOWN_USER' } });
      throw new UnauthorizedException(INVALID_CREDENTIALS);
    }

    const now = new Date();
    if (!user.isActive || (user.lockedUntil && user.lockedUntil > now)) {
      await this.passwords.verifyDummy(password);
      const reason = user.isActive ? 'LOCKED' : 'INACTIVE';
      await this.audit.record(this.prisma, { action: 'LOGIN_FAILED', entityType: 'User', entityId: user.id, after: { reason } });
      throw new UnauthorizedException(INVALID_CREDENTIALS);
    }

    if (!(await this.passwords.verify(user.passwordHash, password))) {
      await this.registerFailedAttempt(user.id, now);
      throw new UnauthorizedException(INVALID_CREDENTIALS);
    }

    const authUser = toAuthUser(user);
    const refreshToken = this.tokens.generateRefreshToken();
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: user.id }, data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: now } });
      await tx.refreshToken.create({
        data: {
          userId: user.id,
          tokenHash: this.tokens.hashRefreshToken(refreshToken),
          familyId: randomUUID(),
          expiresAt: this.refreshExpiry(now),
          ipAddress: meta.ip,
          userAgent: meta.userAgent,
        },
      });
      await this.audit.record(tx, { action: 'LOGIN', entityType: 'User', entityId: user.id, actorId: user.id });
    });
    return this.issue(authUser, refreshToken);
  }

  async refresh(rawToken: string | undefined, meta: ClientMeta): Promise<LoginResult> {
    if (!rawToken) throw new UnauthorizedException(INVALID_SESSION);
    const now = new Date();
    const stored = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: this.tokens.hashRefreshToken(rawToken) },
      include: { user: true },
    });
    if (!stored) throw new UnauthorizedException(INVALID_SESSION);
    if (stored.revokedAt) {
      await this.revokeFamilyForReuse(stored.familyId, stored.userId, now);
      throw new UnauthorizedException(INVALID_SESSION);
    }
    const { user } = stored;
    if (stored.expiresAt <= now || !user.isActive || user.deletedAt) {
      throw new UnauthorizedException(INVALID_SESSION);
    }

    const nextToken = this.tokens.generateRefreshToken();
    await this.prisma.$transaction(async (tx) => {
      const replacement = await tx.refreshToken.create({
        data: {
          userId: user.id,
          tokenHash: this.tokens.hashRefreshToken(nextToken),
          familyId: stored.familyId,
          expiresAt: this.refreshExpiry(now),
          ipAddress: meta.ip,
          userAgent: meta.userAgent,
        },
      });
      // Bersyarat: bila token ini sudah dipakai request lain secara bersamaan, count = 0.
      const { count } = await tx.refreshToken.updateMany({
        where: { id: stored.id, revokedAt: null },
        data: { revokedAt: now, replacedById: replacement.id },
      });
      if (count === 0) throw new UnauthorizedException(INVALID_SESSION);
    }).catch(async (error: unknown) => {
      if (error instanceof UnauthorizedException) {
        await this.revokeFamilyForReuse(stored.familyId, stored.userId, now);
      }
      throw error;
    });
    return this.issue(toAuthUser(user), nextToken);
  }

  async logout(rawToken: string | undefined): Promise<void> {
    if (!rawToken) return;
    const stored = await this.prisma.refreshToken.findUnique({ where: { tokenHash: this.tokens.hashRefreshToken(rawToken) } });
    if (!stored) return;
    await this.prisma.$transaction(async (tx) => {
      await tx.refreshToken.updateMany({ where: { id: stored.id, revokedAt: null }, data: { revokedAt: new Date() } });
      await this.audit.record(tx, { action: 'LOGOUT', entityType: 'User', entityId: stored.userId, actorId: stored.userId });
    });
  }

  private async issue(user: AuthUser, refreshToken: string): Promise<LoginResult> {
    return {
      accessToken: await this.tokens.signAccess(user),
      expiresIn: this.config.get('JWT_ACCESS_TTL_SECONDS'),
      refreshToken,
      user,
    };
  }

  private refreshExpiry(now: Date): Date {
    return new Date(now.getTime() + this.config.get('REFRESH_TOKEN_TTL_DAYS') * DAY_MS);
  }

  private async registerFailedAttempt(userId: string, now: Date): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const updated = await tx.user.update({ where: { id: userId }, data: { failedLoginCount: { increment: 1 } } });
      const lock = updated.failedLoginCount >= MAX_FAILED_ATTEMPTS;
      if (lock) {
        await tx.user.update({
          where: { id: userId },
          data: { failedLoginCount: 0, lockedUntil: new Date(now.getTime() + LOCK_DURATION_MS) },
        });
      }
      await this.audit.record(tx, {
        action: 'LOGIN_FAILED',
        entityType: 'User',
        entityId: userId,
        after: { reason: lock ? 'INVALID_PASSWORD_LOCKED' : 'INVALID_PASSWORD' },
      });
    });
  }

  private async revokeFamilyForReuse(familyId: string, userId: string, now: Date): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await tx.refreshToken.updateMany({ where: { familyId, revokedAt: null }, data: { revokedAt: now } });
      await this.audit.record(tx, { action: 'TOKEN_REUSE', entityType: 'User', entityId: userId, after: { familyId } });
    });
  }
}
