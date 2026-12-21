import { ConflictException } from '@nestjs/common';
import type { PrismaClient } from '../../src/generated/prisma/client';
import { AuditService } from '../../src/core/audit/audit.service';
import { PasswordService } from '../../src/core/auth/password.service';
import type { PrismaService } from '../../src/core/prisma/prisma.service';
import { UsersService } from '../../src/core/users/users.service';
import { createTestPrisma, withRollback } from '../helpers/prisma-test-client';

describe('UsersService — SUPER_ADMIN terakhir', () => {
  let prisma: PrismaClient;
  let service: UsersService;

  beforeAll(() => {
    prisma = createTestPrisma();
    service = new UsersService(prisma as unknown as PrismaService, new AuditService(), new PasswordService());
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  /**
   * Di dalam transaksi yang di-rollback: buat satu SUPER_ADMIN uji, nonaktifkan
   * semua SUPER_ADMIN lain (ikut di-rollback, data asli aman).
   */
  async function onlyAdmin(tx: Parameters<Parameters<typeof withRollback>[1]>[0]): Promise<string> {
    const user = await tx.user.create({
      data: { username: `last-admin-${Date.now()}`, email: `last-admin-${Date.now()}@test.local`, fullName: 'Admin Uji', passwordHash: 'x', roles: ['SUPER_ADMIN'] },
    });
    await tx.user.updateMany({ where: { id: { not: user.id }, roles: { has: 'SUPER_ADMIN' } }, data: { isActive: false } });
    return user.id;
  }

  it('menolak menonaktifkan SUPER_ADMIN aktif terakhir', async () => {
    await withRollback(prisma, async (tx) => {
      const id = await onlyAdmin(tx);
      await expect(service.update(id, { isActive: false }, tx)).rejects.toThrow(ConflictException);
    });
  });

  it('menolak mencabut role SUPER_ADMIN dari admin terakhir', async () => {
    await withRollback(prisma, async (tx) => {
      const id = await onlyAdmin(tx);
      await expect(service.update(id, { roles: ['MANAGER'] }, tx)).rejects.toThrow('Minimal harus ada satu SUPER_ADMIN aktif');
    });
  });

  it('mengizinkan bila masih ada SUPER_ADMIN aktif lain', async () => {
    await withRollback(prisma, async (tx) => {
      const id = await onlyAdmin(tx);
      await tx.user.create({
        data: { username: `second-admin-${Date.now()}`, email: `second-admin-${Date.now()}@test.local`, fullName: 'Admin 2', passwordHash: 'x', roles: ['SUPER_ADMIN'] },
      });
      await expect(service.update(id, { isActive: false }, tx)).resolves.toMatchObject({ isActive: false });
    });
  });
});
