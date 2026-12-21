import { Injectable } from '@nestjs/common';
import { toPageMeta, type Paginated } from '../../../common/pagination/paginate';
import { parseDateOnly } from '../../../common/validation/date-only';
import { Prisma } from '../../../generated/prisma/client';
import { PrismaService } from '../../../core/prisma/prisma.service';
import type { ListBalancesQuery, ListLowStockQuery, ListMovementsQuery } from './dto/inventory-queries.dto';

const BALANCE_INCLUDE = {
  product: { select: { sku: true, name: true, avgCost: true, baseUom: { select: { code: true } } } },
  warehouse: { select: { code: true, name: true } },
} as const satisfies Prisma.StockBalanceInclude;

type BalanceRow = Prisma.StockBalanceGetPayload<{ include: typeof BALANCE_INCLUDE }>;
export type BalanceView = BalanceRow & { qtyAvailable: Prisma.Decimal };

const MOVEMENT_INCLUDE = { warehouse: { select: { code: true, name: true } } } as const satisfies Prisma.StockMovementInclude;
export type MovementView = Prisma.StockMovementGetPayload<{ include: typeof MOVEMENT_INCLUDE }>;

export type LowStockRow = {
  productId: string;
  sku: string;
  name: string;
  minStock: Prisma.Decimal;
  qtyAvailable: Prisma.Decimal;
};

const ONE_DAY_MS = 86_400_000;

function likePattern(search: string): string {
  return `%${search.replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
}

@Injectable()
export class InventoryQueriesService {
  constructor(private readonly prisma: PrismaService) {}

  async balances(query: ListBalancesQuery): Promise<Paginated<BalanceView>> {
    const where: Prisma.StockBalanceWhereInput = {
      warehouseId: query.warehouseId,
      productId: query.productId,
      product: { deletedAt: null },
      warehouse: { deletedAt: null },
    };
    if (query.search) {
      const contains = { contains: query.search, mode: 'insensitive' as const };
      where.product = { deletedAt: null, OR: [{ sku: contains }, { name: contains }] };
    }
    if (query.nonZero) where.OR = [{ qtyOnHand: { gt: 0 } }, { qtyReserved: { gt: 0 } }];
    const orderBy: Prisma.StockBalanceOrderByWithRelationInput =
      query.sortBy === 'sku' ? { product: { sku: query.sortOrder } } : { qtyOnHand: query.sortOrder };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.stockBalance.findMany({ where, include: BALANCE_INCLUDE, orderBy, skip: query.skip, take: query.limit }),
      this.prisma.stockBalance.count({ where }),
    ]);
    const items = rows.map((row) => ({ ...row, qtyAvailable: row.qtyOnHand.sub(row.qtyReserved) }));
    return { items, meta: toPageMeta(query.page, query.limit, total) };
  }

  async movements(query: ListMovementsQuery): Promise<Paginated<MovementView>> {
    const where: Prisma.StockMovementWhereInput = { productId: query.productId, warehouseId: query.warehouseId };
    if (query.from || query.to) {
      where.movementDate = {
        ...(query.from ? { gte: parseDateOnly(query.from) } : {}),
        ...(query.to ? { lt: new Date(parseDateOnly(query.to).getTime() + ONE_DAY_MS) } : {}),
      };
    }
    const [items, total] = await this.prisma.$transaction([
      this.prisma.stockMovement.findMany({
        where,
        include: MOVEMENT_INCLUDE,
        orderBy: [{ createdAt: query.sortOrder }, { id: query.sortOrder }],
        skip: query.skip,
        take: query.limit,
      }),
      this.prisma.stockMovement.count({ where }),
    ]);
    return { items, meta: toPageMeta(query.page, query.limit, total) };
  }

  /** Produk aktif dengan Σ(onHand − reserved) di gudang NORMAL aktif ≤ minStock (minStock > 0). */
  async lowStock(query: ListLowStockQuery): Promise<Paginated<LowStockRow>> {
    const search = query.search
      ? Prisma.sql`AND (p."sku" ILIKE ${likePattern(query.search)} OR p."name" ILIKE ${likePattern(query.search)})`
      : Prisma.empty;
    const base = Prisma.sql`
      SELECT p."id" AS "productId", p."sku", p."name", p."min_stock" AS "minStock",
        COALESCE(SUM(b."qty_on_hand" - b."qty_reserved") FILTER (WHERE w."id" IS NOT NULL), 0) AS "qtyAvailable"
      FROM "products" p
      LEFT JOIN "stock_balances" b ON b."product_id" = p."id"
      LEFT JOIN "warehouses" w ON w."id" = b."warehouse_id"
        AND w."type" = 'NORMAL' AND w."is_active" AND w."deleted_at" IS NULL
      WHERE p."deleted_at" IS NULL AND p."is_active" AND p."min_stock" > 0 ${search}
      GROUP BY p."id"
      HAVING COALESCE(SUM(b."qty_on_hand" - b."qty_reserved") FILTER (WHERE w."id" IS NOT NULL), 0) <= p."min_stock"`;
    const [items, counted] = await Promise.all([
      this.prisma.$queryRaw<LowStockRow[]>`
        SELECT * FROM (${base}) AS low
        ORDER BY low."minStock" - low."qtyAvailable" DESC, low."sku"
        LIMIT ${query.limit} OFFSET ${query.skip}`,
      this.prisma.$queryRaw<{ total: bigint }[]>`SELECT COUNT(*) AS "total" FROM (${base}) AS low`,
    ]);
    return { items, meta: toPageMeta(query.page, query.limit, Number(counted[0]?.total ?? 0)) };
  }
}
