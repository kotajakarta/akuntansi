import type { PrismaClient } from '../../src/generated/prisma/client';
import { DocumentNumberService } from '../../src/core/numbering/document-number.service';
import { createTestPrisma, withRollback } from '../helpers/prisma-test-client';

// Tahun 2999 → periode 2999xx yang tidak pernah bentrok dengan data asli.
const TEST_PERIOD_PREFIX = '2999';

describe('DocumentNumberService.next', () => {
  let prisma: PrismaClient;
  const service = new DocumentNumberService();

  beforeAll(async () => {
    prisma = createTestPrisma();
    await prisma.documentSequence.deleteMany({ where: { period: { startsWith: TEST_PERIOD_PREFIX } } });
  });

  afterAll(async () => {
    await prisma.documentSequence.deleteMany({ where: { period: { startsWith: TEST_PERIOD_PREFIX } } });
    await prisma.$disconnect();
  });

  it('berurutan dalam satu periode memakai prefix dari pengaturan', async () => {
    const date = new Date('2999-01-10T03:00:00Z');
    const first = await prisma.$transaction((tx) => service.next(tx, 'PURCHASE_ORDER', date));
    const second = await prisma.$transaction((tx) => service.next(tx, 'PURCHASE_ORDER', date));
    expect([first, second]).toEqual(['PO-299901-0001', 'PO-299901-0002']);
  });

  it('20 transaksi paralel menghasilkan 20 nomor unik 1..20', async () => {
    const date = new Date('2999-03-15T03:00:00Z');
    const numbers = await Promise.all(
      Array.from({ length: 20 }, () => prisma.$transaction((tx) => service.next(tx, 'SALES_ORDER', date))),
    );
    expect(new Set(numbers).size).toBe(20);
    const sequences = numbers.map((n) => Number(n.split('-')[2])).sort((a, b) => a - b);
    expect(sequences).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
  });

  it('rollback tidak menghabiskan nomor', async () => {
    const date = new Date('2999-05-20T03:00:00Z');
    await withRollback(prisma, async (tx) => {
      expect(await service.next(tx, 'SALES_INVOICE', date)).toBe('INV-299905-0001');
    });
    const committed = await prisma.$transaction((tx) => service.next(tx, 'SALES_INVOICE', date));
    expect(committed).toBe('INV-299905-0001');
  });
});
