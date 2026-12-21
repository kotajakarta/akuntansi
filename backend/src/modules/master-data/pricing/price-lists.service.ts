import { ConflictException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { toPageMeta, type Paginated } from '../../../common/pagination/paginate';
import { parseDateOnly } from '../../../common/validation/date-only';
import { Prisma, type PriceList } from '../../../generated/prisma/client';
import { AuditService } from '../../../core/audit/audit.service';
import { PrismaService } from '../../../core/prisma/prisma.service';
import { ProductsService } from '../products/products.service';
import { actorId } from '../shared';
import type {
  CreatePriceListDto,
  ListPriceListItemsQuery,
  ListPriceListsQuery,
  UpdatePriceListDto,
  UpsertPriceListItemDto,
} from './dto/pricing.dto';

const ITEM_INCLUDE = {
  product: { select: { id: true, sku: true, name: true } },
  uom: { select: { id: true, code: true, name: true } },
} as const satisfies Prisma.PriceListItemInclude;

export type PriceListItemView = Prisma.PriceListItemGetPayload<{ include: typeof ITEM_INCLUDE }>;

function toDateField(value: string | null | undefined): Date | null | undefined {
  if (value === undefined) return undefined;
  return value === null ? null : parseDateOnly(value);
}

@Injectable()
export class PriceListsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly products: ProductsService,
  ) {}

  async list(query: ListPriceListsQuery): Promise<Paginated<PriceList>> {
    const where: Prisma.PriceListWhereInput = { deletedAt: null, isActive: query.isActive };
    if (query.search) {
      where.OR = [
        { code: { contains: query.search, mode: 'insensitive' } },
        { name: { contains: query.search, mode: 'insensitive' } },
      ];
    }
    const [items, total] = await this.prisma.$transaction([
      this.prisma.priceList.findMany({ where, orderBy: { [query.sortBy]: query.sortOrder }, skip: query.skip, take: query.limit }),
      this.prisma.priceList.count({ where }),
    ]);
    return { items, meta: toPageMeta(query.page, query.limit, total) };
  }

  async findOne(id: string, db: Prisma.TransactionClient | PrismaService = this.prisma): Promise<PriceList> {
    const list = await db.priceList.findFirst({ where: { id, deletedAt: null } });
    if (!list) throw new NotFoundException('Daftar harga tidak ditemukan');
    return list;
  }

  create(dto: CreatePriceListDto): Promise<PriceList> {
    const validFrom = toDateField(dto.validFrom);
    const validTo = toDateField(dto.validTo);
    this.assertRange(validFrom ?? null, validTo ?? null);
    return this.prisma.$transaction(async (tx) => {
      const list = await tx.priceList.create({
        data: { ...dto, validFrom, validTo, createdById: actorId(), updatedById: actorId() },
      });
      await this.audit.record(tx, { action: 'CREATE', entityType: 'PriceList', entityId: list.id, after: list });
      return list;
    });
  }

  update(id: string, dto: UpdatePriceListDto): Promise<PriceList> {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.findOne(id, tx);
      const validFrom = toDateField(dto.validFrom);
      const validTo = toDateField(dto.validTo);
      this.assertRange(validFrom === undefined ? before.validFrom : validFrom, validTo === undefined ? before.validTo : validTo);
      const after = await tx.priceList.update({ where: { id }, data: { ...dto, validFrom, validTo, updatedById: actorId() } });
      await this.audit.record(tx, { action: 'UPDATE', entityType: 'PriceList', entityId: id, before, after });
      return after;
    });
  }

  async remove(id: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const before = await this.findOne(id, tx);
      const customers = await tx.customer.count({ where: { priceListId: id, deletedAt: null } });
      if (customers > 0) throw new ConflictException('Daftar harga masih dipakai customer');
      await tx.priceList.update({ where: { id }, data: { deletedAt: new Date(), updatedById: actorId() } });
      await this.audit.record(tx, { action: 'DELETE', entityType: 'PriceList', entityId: id, before });
    });
  }

  async listItems(priceListId: string, query: ListPriceListItemsQuery): Promise<Paginated<PriceListItemView>> {
    await this.findOne(priceListId);
    const where: Prisma.PriceListItemWhereInput = { priceListId, productId: query.productId };
    if (query.search) {
      where.product = {
        OR: [{ sku: { contains: query.search, mode: 'insensitive' } }, { name: { contains: query.search, mode: 'insensitive' } }],
      };
    }
    const [items, total] = await this.prisma.$transaction([
      this.prisma.priceListItem.findMany({
        where,
        include: ITEM_INCLUDE,
        orderBy: [{ product: { sku: 'asc' } }, { minQty: 'asc' }],
        skip: query.skip,
        take: query.limit,
      }),
      this.prisma.priceListItem.count({ where }),
    ]);
    return { items, meta: toPageMeta(query.page, query.limit, total) };
  }

  upsertItem(priceListId: string, dto: UpsertPriceListItemDto): Promise<PriceListItemView> {
    return this.prisma.$transaction(async (tx) => {
      await this.findOne(priceListId, tx);
      await this.products.resolveUom(tx, dto.productId, dto.uomId);
      const minQty = new Prisma.Decimal(dto.minQty ?? '1');
      const key = { priceListId, productId: dto.productId, uomId: dto.uomId, minQty };
      const before = await tx.priceListItem.findUnique({ where: { priceListId_productId_uomId_minQty: key } });
      const item = await tx.priceListItem.upsert({
        where: { priceListId_productId_uomId_minQty: key },
        create: { ...key, price: new Prisma.Decimal(dto.price) },
        update: { price: new Prisma.Decimal(dto.price) },
        include: ITEM_INCLUDE,
      });
      await tx.priceList.update({ where: { id: priceListId }, data: { updatedById: actorId() } });
      await this.audit.record(tx, {
        action: 'UPDATE',
        entityType: 'PriceList',
        entityId: priceListId,
        before: before ? { item: before } : null,
        after: { item },
      });
      return item;
    });
  }

  async removeItem(priceListId: string, itemId: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await this.findOne(priceListId, tx);
      const item = await tx.priceListItem.findFirst({ where: { id: itemId, priceListId } });
      if (!item) throw new NotFoundException('Item daftar harga tidak ditemukan');
      await tx.priceListItem.delete({ where: { id: itemId } });
      await this.audit.record(tx, { action: 'UPDATE', entityType: 'PriceList', entityId: priceListId, before: { item }, after: null });
    });
  }

  private assertRange(validFrom: Date | null, validTo: Date | null): void {
    if (validFrom && validTo && validTo < validFrom) {
      throw new UnprocessableEntityException('validTo tidak boleh sebelum validFrom');
    }
  }
}
