import { UnprocessableEntityException } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import type { PrismaClient } from '../../src/generated/prisma/client';
import { Prisma } from '../../src/generated/prisma/client';
import { todayIn } from '../../src/common/validation/date-only';
import { PaymentsService } from '../../src/modules/finance/payments/payments.service';
import { createE2eApp } from '../helpers/e2e-app';
import { softDeleteTagged, testTag } from '../helpers/master-fixtures';
import { createTestPrisma } from '../helpers/prisma-test-client';
import { createTestSupplier } from '../helpers/trade-fixtures';

describe('payments concurrency', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let paymentsService: PaymentsService;
  let today: string;
  let bankId: string;
  const suppliers: string[] = [];

  beforeAll(async () => {
    prisma = createTestPrisma();
    app = await createE2eApp();
    paymentsService = app.get(PaymentsService);
    const setting = await prisma.companySetting.findUniqueOrThrow({ where: { id: 1 } });
    today = todayIn(setting.timezone);
    bankId = (await prisma.cashBankAccount.findFirstOrThrow({ where: { code: 'BANK', deletedAt: null } })).id;
  });

  afterAll(async () => {
    await softDeleteTagged(prisma, { suppliers });
    await app.close();
    await prisma.$disconnect();
  });

  it('dua pembayaran 70% atas tagihan yang sama di-post paralel → satu sukses, satu 422; paidAmount akhir 70%', async () => {
    const supplier = await createTestSupplier(prisma, { isPkp: false });
    suppliers.push(supplier.id);
    const bill = await prisma.supplierBill.create({
      data: {
        number: `BILL-C-${testTag()}`,
        date: new Date(`${today}T00:00:00Z`),
        dueDate: new Date(`${today}T00:00:00Z`),
        supplierId: supplier.id,
        supplierInvoiceNo: `SUP-C-${testTag()}`,
        status: 'POSTED',
        paymentStatus: 'UNPAID',
        subtotal: new Prisma.Decimal('100000'),
        grandTotal: new Prisma.Decimal('100000'),
      },
    });

    const p1 = await paymentsService.create({
      direction: 'OUT',
      date: today,
      cashBankAccountId: bankId,
      supplierId: supplier.id,
      amount: '70000',
      allocations: [{ supplierBillId: bill.id, amount: '70000' }],
    });
    const p2 = await paymentsService.create({
      direction: 'OUT',
      date: today,
      cashBankAccountId: bankId,
      supplierId: supplier.id,
      amount: '70000',
      allocations: [{ supplierBillId: bill.id, amount: '70000' }],
    });

    const results = await Promise.allSettled([paymentsService.post(p1.id), paymentsService.post(p2.id)]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const fail = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
    expect(fail).toHaveLength(1);
    expect(fail[0]?.reason).toBeInstanceOf(UnprocessableEntityException);

    const after = await prisma.supplierBill.findUniqueOrThrow({ where: { id: bill.id } });
    expect(after.paidAmount.toString()).toBe('70000');
    expect(after.paymentStatus).toBe('PARTIAL');
  });
});
