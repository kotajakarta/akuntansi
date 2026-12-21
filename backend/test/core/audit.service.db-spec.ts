import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '../../src/generated/prisma/client';
import { AuditService } from '../../src/core/audit/audit.service';
import { RequestContext } from '../../src/core/request-context/request-context';
import { createTestPrisma, withRollback } from '../helpers/prisma-test-client';

describe('AuditService.record', () => {
  let prisma: PrismaClient;
  const service = new AuditService();

  beforeAll(() => {
    prisma = createTestPrisma();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('memakai actor, IP, dan user agent dari RequestContext', async () => {
    const actorId = randomUUID();
    const entityId = randomUUID();
    await withRollback(prisma, async (tx) => {
      await RequestContext.run({ requestId: 'r1', userId: actorId, ipAddress: '10.1.2.3', userAgent: 'jest-agent' }, () =>
        service.record(tx, { action: 'UPDATE', entityType: 'Test', entityId, before: { a: 1 }, after: { a: 2, passwordHash: 'x' } }),
      );
      const row = await tx.auditLog.findFirstOrThrow({ where: { entityId } });
      expect(row).toMatchObject({
        actorId,
        action: 'UPDATE',
        entityType: 'Test',
        ipAddress: '10.1.2.3',
        userAgent: 'jest-agent',
        before: { a: 1 },
        after: { a: 2 },
      });
    });
  });

  it('tanpa konteks menyimpan actorId null', async () => {
    const entityId = randomUUID();
    await withRollback(prisma, async (tx) => {
      await service.record(tx, { action: 'CREATE', entityType: 'Test', entityId });
      const row = await tx.auditLog.findFirstOrThrow({ where: { entityId } });
      expect(row.actorId).toBeNull();
      expect(row.before).toBeNull();
    });
  });
});
