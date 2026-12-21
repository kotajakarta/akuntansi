import type { Role } from '../../../generated/prisma/enums';

export type AuthUser = { id: string; username: string; fullName: string; roles: Role[] };

export type AccessTokenPayload = { sub: string; username: string };

export type LoginResult = { accessToken: string; expiresIn: number; refreshToken: string; user: AuthUser };

export type ClientMeta = { ip: string | null; userAgent: string | null };
