import { randomBytes } from 'node:crypto';
import type { PrismaClient, Product, Warehouse } from '../../src/generated/prisma/client';
import { Prisma } from '../../src/generated/prisma/client';
import type { WarehouseType } from '../../src/generated/prisma/enums';

type Db = PrismaClient | Prisma.TransactionClient;

const runTag = Date.now().toString(36).toUpperCase().slice(-6);
let counter = 0;

/** Penanda unik per pemanggilan, mis. "TK3J9QZ7A1F" (≤ 16 karakter, huruf besar). */
export function testTag(): string {
  counter += 1;
  return `T${runTag}${counter.toString(36).toUpperCase()}${randomBytes(1).toString('hex').toUpperCase()}`;
}

async function uomIdOf(db: Db, code: string): Promise<string> {
  const uom = await db.uom.findFirst({ where: { code, deletedAt: null }, select: { id: true } });
  if (!uom) throw new Error(`UOM seed ${code} tidak ditemukan`);
  return uom.id;
}

export async function createTestWarehouse(
  db: Db,
  opts: { type?: WarehouseType; isActive?: boolean } = {},
): Promise<Warehouse> {
  const code = testTag();
  return db.warehouse.create({
    data: { code, name: `Gudang ${code}`, type: opts.type ?? 'NORMAL', isActive: opts.isActive ?? true },
  });
}

export async function createTestProduct(
  db: Db,
  opts: {
    baseUomCode?: string;
    altUoms?: { code: string; factor: string }[];
    minStock?: string;
    sellPrice?: string;
    avgCost?: string;
  } = {},
): Promise<Product> {
  const sku = testTag();
  const baseUomId = await uomIdOf(db, opts.baseUomCode ?? 'PCS');
  const alt = await Promise.all(
    (opts.altUoms ?? []).map(async (u) => ({ uomId: await uomIdOf(db, u.code), conversionFactor: new Prisma.Decimal(u.factor) })),
  );
  return db.product.create({
    data: {
      sku,
      name: `Produk ${sku}`,
      baseUomId,
      minStock: new Prisma.Decimal(opts.minStock ?? '0'),
      sellPrice: new Prisma.Decimal(opts.sellPrice ?? '0'),
      avgCost: new Prisma.Decimal(opts.avgCost ?? '0'),
      uoms: {
        create: [{ uomId: baseUomId, conversionFactor: new Prisma.Decimal(1), isDefaultPurchase: true, isDefaultSales: true }, ...alt],
      },
    },
  });
}

export type TaggedIds = {
  products?: string[];
  warehouses?: string[];
  categories?: string[];
  uoms?: string[];
  suppliers?: string[];
  customers?: string[];
  priceLists?: string[];
  taxRates?: string[];
  partnerCategories?: string[];
};

/** Soft delete data master milik test (berdasarkan id) agar hilang dari daftar. */
export async function softDeleteTagged(db: Db, ids: TaggedIds): Promise<void> {
  const now = new Date();
  const where = (list?: string[]): { id: { in: string[] }; deletedAt: null } => ({ id: { in: list ?? [] }, deletedAt: null });
  const data = { deletedAt: now };
  await db.product.updateMany({ where: where(ids.products), data });
  await db.customer.updateMany({ where: where(ids.customers), data });
  await db.priceList.updateMany({ where: where(ids.priceLists), data });
  await db.supplier.updateMany({ where: where(ids.suppliers), data });
  await db.warehouse.updateMany({ where: where(ids.warehouses), data });
  await db.category.updateMany({ where: where(ids.categories), data });
  await db.uom.updateMany({ where: where(ids.uoms), data });
  await db.taxRate.updateMany({ where: where(ids.taxRates), data });
  await db.partnerCategory.updateMany({ where: where(ids.partnerCategories), data });
}
