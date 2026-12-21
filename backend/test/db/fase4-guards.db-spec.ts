import type { Prisma, PrismaClient } from '../../src/generated/prisma/client';
import { createTestPrisma, withRollback } from '../helpers/prisma-test-client';

type Tx = Prisma.TransactionClient;

const tag = `T${Date.now().toString(36)}`;
const today = new Date('2026-12-21T00:00:00Z');

async function seedRefs(tx: Tx): Promise<{
  uomId: string;
  warehouseId: string;
  productId: string;
  supplierId: string;
  customerId: string;
  cashBankId: string;
}> {
  const uom = await tx.uom.create({ data: { code: `${tag}-U`, name: 'Unit' } });
  const warehouse = await tx.warehouse.create({ data: { code: `${tag}-W`, name: 'Gudang' } });
  const product = await tx.product.create({ data: { sku: `${tag}-P`, name: 'Produk', baseUomId: uom.id } });
  const supplier = await tx.supplier.create({ data: { code: `${tag}-S`, name: 'Supplier' } });
  const customer = await tx.customer.create({ data: { code: `${tag}-C`, name: 'Customer' } });
  const account = await tx.account.create({
    data: { code: `${tag}-A`, name: 'Kas Test', type: 'ASSET', normalBalance: 'DEBIT', isPostable: true },
  });
  const cashBank = await tx.cashBankAccount.create({ data: { code: `${tag}-CB`, name: 'Kas Test', accountId: account.id } });
  return { uomId: uom.id, warehouseId: warehouse.id, productId: product.id, supplierId: supplier.id, customerId: customer.id, cashBankId: cashBank.id };
}

describe('pengaman dokumen fase 4 (CHECK & partial unique)', () => {
  let prisma: PrismaClient;

  beforeAll(() => {
    prisma = createTestPrisma();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('paid_amount > grand_total di supplier_bills ditolak CHECK', async () => {
    await withRollback(prisma, async (tx) => {
      const { supplierId } = await seedRefs(tx);
      await expect(
        tx.supplierBill.create({
          data: {
            number: `${tag}-B1`,
            date: today,
            supplierId,
            supplierInvoiceNo: 'INV-1',
            dueDate: today,
            grandTotal: 100,
            paidAmount: 100.01,
          },
        }),
      ).rejects.toThrow(/check constraint/i);
    });
  });

  it('received_base_qty > base_qty di purchase_order_lines ditolak CHECK', async () => {
    await withRollback(prisma, async (tx) => {
      const { supplierId, warehouseId, productId, uomId } = await seedRefs(tx);
      const po = await tx.purchaseOrder.create({
        data: { number: `${tag}-PO1`, date: today, supplierId, warehouseId },
      });
      await expect(
        tx.purchaseOrderLine.create({
          data: {
            purchaseOrderId: po.id,
            productId,
            uomId,
            conversionFactor: 1,
            qty: 10,
            baseQty: 10,
            unitPrice: 100,
            lineSubtotal: 1000,
            dppAmount: 0,
            taxAmount: 0,
            lineTotal: 1000,
            receivedBaseQty: 10.0001,
          },
        }),
      ).rejects.toThrow(/check constraint/i);
    });
  });

  it('reserved + shipped > base_qty di sales_order_lines ditolak CHECK', async () => {
    await withRollback(prisma, async (tx) => {
      const { customerId, warehouseId, productId, uomId } = await seedRefs(tx);
      const so = await tx.salesOrder.create({
        data: { number: `${tag}-SO1`, date: today, customerId, warehouseId },
      });
      await expect(
        tx.salesOrderLine.create({
          data: {
            salesOrderId: so.id,
            productId,
            uomId,
            conversionFactor: 1,
            qty: 10,
            baseQty: 10,
            unitPrice: 100,
            lineSubtotal: 1000,
            dppAmount: 0,
            taxAmount: 0,
            lineTotal: 1000,
            reservedBaseQty: 6,
            shippedBaseQty: 5,
          },
        }),
      ).rejects.toThrow(/check constraint/i);
    });
  });

  it('alokasi tanpa target atau dengan dua target ditolak CHECK', async () => {
    await withRollback(prisma, async (tx) => {
      const { supplierId, customerId, cashBankId } = await seedRefs(tx);
      const payment = await tx.payment.create({
        data: { number: `${tag}-PAY1`, date: today, direction: 'OUT', cashBankAccountId: cashBankId, supplierId, amount: 100 },
      });
      await tx.$executeRaw`SAVEPOINT sp_alloc`;
      await expect(
        tx.paymentAllocation.create({ data: { paymentId: payment.id, amount: 100 } }),
      ).rejects.toThrow(/check constraint/i);
      await tx.$executeRaw`ROLLBACK TO SAVEPOINT sp_alloc`;

      const bill = await tx.supplierBill.create({
        data: { number: `${tag}-B2`, date: today, supplierId, supplierInvoiceNo: 'INV-2', dueDate: today, grandTotal: 100 },
      });
      const inv = await tx.salesInvoice.create({
        data: { number: `${tag}-I2`, date: today, customerId, dueDate: today, grandTotal: 100 },
      });
      await expect(
        tx.paymentAllocation.create({
          data: { paymentId: payment.id, supplierBillId: bill.id, salesInvoiceId: inv.id, amount: 100 },
        }),
      ).rejects.toThrow(/check constraint/i);
    });
  });

  it('nomor faktur supplier sama untuk supplier sama ditolak unique; setelah CANCELLED boleh dipakai lagi', async () => {
    await withRollback(prisma, async (tx) => {
      const { supplierId } = await seedRefs(tx);
      const first = await tx.supplierBill.create({
        data: { number: `${tag}-B3`, date: today, supplierId, supplierInvoiceNo: 'SUP-001', dueDate: today, grandTotal: 100 },
      });
      await tx.$executeRaw`SAVEPOINT sp_dup`;
      await expect(
        tx.supplierBill.create({
          data: { number: `${tag}-B4`, date: today, supplierId, supplierInvoiceNo: 'SUP-001', dueDate: today, grandTotal: 100 },
        }),
      ).rejects.toThrow(/unique/i);
      await tx.$executeRaw`ROLLBACK TO SAVEPOINT sp_dup`;

      await tx.supplierBill.update({ where: { id: first.id }, data: { status: 'CANCELLED' } });
      await expect(
        tx.supplierBill.create({
          data: { number: `${tag}-B5`, date: today, supplierId, supplierInvoiceNo: 'SUP-001', dueDate: today, grandTotal: 100 },
        }),
      ).resolves.toMatchObject({ supplierInvoiceNo: 'SUP-001' });
    });
  });
});
