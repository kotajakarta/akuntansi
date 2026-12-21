import type { Customer, PrismaClient, Supplier } from '../../src/generated/prisma/client';
import { Prisma } from '../../src/generated/prisma/client';
import { testTag } from './master-fixtures';

type Db = PrismaClient | Prisma.TransactionClient;

export async function createTestSupplier(
  db: Db,
  opts: { isPkp?: boolean; paymentTermDays?: number } = {},
): Promise<Supplier> {
  const code = testTag();
  const isPkp = opts.isPkp ?? true;
  return db.supplier.create({
    data: {
      code,
      name: `Supplier ${code}`,
      isPkp,
      taxIdType: isPkp ? 'NPWP' : null,
      taxIdNumber: isPkp ? '0123456789012345' : null,
      paymentTermDays: opts.paymentTermDays ?? 30,
    },
  });
}

export async function createTestCustomer(
  db: Db,
  opts: { isPkp?: boolean; creditLimit?: string; paymentTermDays?: number; priceListId?: string } = {},
): Promise<Customer> {
  const code = testTag();
  const isPkp = opts.isPkp ?? false;
  return db.customer.create({
    data: {
      code,
      name: `Customer ${code}`,
      address: `Jl. Test ${code}`,
      isPkp,
      taxIdType: isPkp ? 'NPWP' : null,
      taxIdNumber: isPkp ? '0987654321098765' : null,
      creditLimit: new Prisma.Decimal(opts.creditLimit ?? '0'),
      paymentTermDays: opts.paymentTermDays ?? 14,
      priceListId: opts.priceListId ?? null,
    },
  });
}

/** Mengambil ID tarif PPN seed yang aktif dan berlaku hari ini. */
export async function ppnTaxRateId(db: Db): Promise<string> {
  const rate = await db.taxRate.findFirst({
    where: { code: 'PPN12_DPP1112', deletedAt: null, isActive: true },
    select: { id: true },
  });
  if (!rate) throw new Error('Tarif pajak seed PPN12_DPP1112 tidak ditemukan');
  return rate.id;
}
