import { randomBytes } from 'node:crypto';
import argon2 from 'argon2';
import type { PrismaClient } from '../../src/generated/prisma/client';
import type { Role } from '../../src/generated/prisma/enums';

export type TestUser = { id: string; username: string; email: string; password: string };

const runTag = `t${Date.now().toString(36)}`;
let counter = 0;

export async function createTestUser(
  prisma: PrismaClient,
  opts: { roles: Role[]; password?: string; isActive?: boolean },
): Promise<TestUser> {
  counter += 1;
  const username = `${runTag}-u${counter}-${randomBytes(2).toString('hex')}`;
  const email = `${username}@test.local`;
  const password = opts.password ?? `Pw-${randomBytes(9).toString('base64url')}`;
  const user = await prisma.user.create({
    data: {
      username,
      email,
      fullName: `Test ${username}`,
      passwordHash: await argon2.hash(password, { type: argon2.argon2id }),
      roles: opts.roles,
      isActive: opts.isActive ?? true,
    },
  });
  return { id: user.id, username, email, password };
}

/** Menghapus HANYA user test (berdasarkan id) beserta refresh token-nya. */
export async function deleteTestUsers(prisma: PrismaClient, ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await prisma.refreshToken.deleteMany({ where: { userId: { in: ids } } });
  await prisma.user.deleteMany({ where: { id: { in: ids } } });
}
