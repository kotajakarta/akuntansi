import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { PrismaClient } from '../../src/generated/prisma/client';
import type { Role } from '../../src/generated/prisma/enums';
import { createTestUser, type TestUser } from './test-users';

export type Session = TestUser & { token: string };

/** Membuat user test lalu login; id dicatat di `created` untuk dibersihkan. */
export async function sessionFor(
  app: INestApplication,
  prisma: PrismaClient,
  roles: Role[],
  created: string[],
): Promise<Session> {
  const user = await createTestUser(prisma, { roles });
  created.push(user.id);
  const res = await request(app.getHttpServer())
    .post('/api/v1/auth/login')
    .send({ username: user.username, password: user.password })
    .expect(200);
  return { ...user, token: res.body.data.accessToken as string };
}
