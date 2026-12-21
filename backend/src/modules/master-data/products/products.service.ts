import { ConflictException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { toPageMeta, type Paginated } from '../../../common/pagination/paginate';
import { Prisma, type Product } from '../../../generated/prisma/client';
import { AuditService } from '../../../core/audit/audit.service';
import { PrismaService } from '../../../core/prisma/prisma.service';
import { actorId } from '../shared';
import type {
  CreateProductDto,
  ListProductsQuery,
  ProductUomInputDto,
  UpdateProductDto,
  UpdateProductUomDto,
} from './dto/product.dto';
import { PRODUCT_VIEW_INCLUDE, type BarcodeLookup, type ProductView } from './product.presenter';
import { isProductUomUsed } from './product-uom-usage';

type Db = Prisma.TransactionClient | PrismaService;

const BARCODE_TAKEN = 'Barcode sudah dipakai';

@Injectable()
export class ProductsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(query: ListProductsQuery): Promise<Paginated<ProductView>> {
    const where: Prisma.ProductWhereInput = { deletedAt: null, categoryId: query.categoryId, isActive: query.isActive };
    if (query.search) {
      const contains = { contains: query.search, mode: 'insensitive' as const };
      where.OR = [{ sku: contains }, { name: contains }, { barcode: contains }, { uoms: { some: { barcode: contains } } }];
    }
    const [items, total] = await this.prisma.$transaction([
      this.prisma.product.findMany({
        where,
        include: PRODUCT_VIEW_INCLUDE,
        orderBy: { [query.sortBy]: query.sortOrder },
        skip: query.skip,
        take: query.limit,
      }),
      this.prisma.product.count({ where }),
    ]);
    return { items, meta: toPageMeta(query.page, query.limit, total) };
  }

  async findOne(id: string, db: Db = this.prisma): Promise<ProductView> {
    const product = await db.product.findFirst({ where: { id, deletedAt: null }, include: PRODUCT_VIEW_INCLUDE });
    if (!product) throw new NotFoundException('Produk tidak ditemukan');
    return product;
  }

  async findByBarcode(code: string): Promise<BarcodeLookup> {
    const product = await this.prisma.product.findFirst({ where: { barcode: code, deletedAt: null }, include: PRODUCT_VIEW_INCLUDE });
    if (product) {
      return { product, uom: product.baseUom, conversionFactor: new Prisma.Decimal(1) };
    }
    const productUom = await this.prisma.productUom.findFirst({
      where: { barcode: code, product: { deletedAt: null } },
      include: { uom: { select: { id: true, code: true, name: true } } },
    });
    if (!productUom) throw new NotFoundException('Barcode tidak ditemukan');
    return {
      product: await this.findOne(productUom.productId),
      uom: productUom.uom,
      conversionFactor: productUom.conversionFactor,
    };
  }

  /** Faktor konversi satuan transaksi untuk produk aktif (dipakai dokumen transaksi). */
  async resolveUom(
    tx: Db,
    productId: string,
    uomId: string,
  ): Promise<{ conversionFactor: Prisma.Decimal; product: Product }> {
    const product = await tx.product.findFirst({ where: { id: productId, deletedAt: null, isActive: true } });
    if (!product) throw new UnprocessableEntityException('Produk tidak ditemukan atau tidak aktif');
    const productUom = await tx.productUom.findUnique({ where: { productId_uomId: { productId, uomId } } });
    if (!productUom) throw new UnprocessableEntityException('Satuan tidak terdaftar untuk produk ini');
    return { conversionFactor: productUom.conversionFactor, product };
  }

  create(dto: CreateProductDto): Promise<ProductView> {
    const alt = dto.uoms ?? [];
    return this.prisma.$transaction(async (tx) => {
      if (dto.categoryId) await this.assertCategory(tx, dto.categoryId);
      await this.assertUomsExist(tx, [dto.baseUomId, ...alt.map((u) => u.uomId)]);
      if (alt.some((u) => u.uomId === dto.baseUomId)) {
        throw new UnprocessableEntityException('Satuan alternatif tidak boleh sama dengan satuan dasar');
      }
      if (new Set(alt.map((u) => u.uomId)).size !== alt.length) throw new UnprocessableEntityException('Satuan alternatif duplikat');
      if (alt.filter((u) => u.isDefaultPurchase).length > 1 || alt.filter((u) => u.isDefaultSales).length > 1) {
        throw new UnprocessableEntityException('Hanya boleh satu satuan default pembelian dan satu default penjualan');
      }
      await this.assertBarcodesFree(tx, [dto.barcode, ...alt.map((u) => u.barcode)], null);

      const { uoms: _uoms, ...fields } = dto;
      const created = await tx.product.create({
        data: {
          ...fields,
          createdById: actorId(),
          updatedById: actorId(),
          uoms: {
            create: [
              {
                uomId: dto.baseUomId,
                conversionFactor: new Prisma.Decimal(1),
                isDefaultPurchase: !alt.some((u) => u.isDefaultPurchase),
                isDefaultSales: !alt.some((u) => u.isDefaultSales),
              },
              ...alt.map((u) => ({
                uomId: u.uomId,
                conversionFactor: new Prisma.Decimal(u.conversionFactor),
                barcode: u.barcode,
                isDefaultPurchase: u.isDefaultPurchase ?? false,
                isDefaultSales: u.isDefaultSales ?? false,
              })),
            ],
          },
        },
        include: PRODUCT_VIEW_INCLUDE,
      });
      await this.audit.record(tx, { action: 'CREATE', entityType: 'Product', entityId: created.id, after: created });
      return created;
    });
  }

  update(id: string, dto: UpdateProductDto): Promise<ProductView> {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.findOne(id, tx);
      if (dto.categoryId) await this.assertCategory(tx, dto.categoryId);
      if (dto.barcode) await this.assertBarcodesFree(tx, [dto.barcode], id);
      const after = await tx.product.update({
        where: { id },
        data: { ...dto, updatedById: actorId() },
        include: PRODUCT_VIEW_INCLUDE,
      });
      await this.audit.record(tx, { action: 'UPDATE', entityType: 'Product', entityId: id, before, after });
      return after;
    });
  }

  async remove(id: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const before = await this.findOne(id, tx);
      const withStock = await tx.stockBalance.count({
        where: { productId: id, OR: [{ qtyOnHand: { gt: 0 } }, { qtyReserved: { gt: 0 } }] },
      });
      if (withStock > 0) throw new ConflictException('Produk masih memiliki stok');
      await tx.product.update({ where: { id }, data: { deletedAt: new Date(), updatedById: actorId() } });
      await this.audit.record(tx, { action: 'DELETE', entityType: 'Product', entityId: id, before });
    });
  }

  addUom(productId: string, dto: ProductUomInputDto): Promise<ProductView> {
    return this.changeUoms(productId, async (tx, before) => {
      if (before.uoms.some((u) => u.uomId === dto.uomId)) {
        throw new UnprocessableEntityException('Satuan sudah terdaftar untuk produk ini');
      }
      await this.assertUomsExist(tx, [dto.uomId]);
      await this.assertBarcodesFree(tx, [dto.barcode], null);
      await tx.productUom.create({
        data: {
          productId,
          uomId: dto.uomId,
          conversionFactor: new Prisma.Decimal(dto.conversionFactor),
          barcode: dto.barcode,
          isDefaultPurchase: dto.isDefaultPurchase ?? false,
          isDefaultSales: dto.isDefaultSales ?? false,
        },
      });
      await this.normalizeDefaults(tx, productId, dto.uomId, dto);
    });
  }

  updateUom(productId: string, uomId: string, dto: UpdateProductUomDto): Promise<ProductView> {
    return this.changeUoms(productId, async (tx, before) => {
      if (!before.uoms.some((u) => u.uomId === uomId)) throw new NotFoundException('Satuan produk tidak ditemukan');
      if (dto.barcode) await this.assertBarcodesFree(tx, [dto.barcode], productId, uomId);
      await tx.productUom.update({
        where: { productId_uomId: { productId, uomId } },
        data: { barcode: dto.barcode, isDefaultPurchase: dto.isDefaultPurchase, isDefaultSales: dto.isDefaultSales },
      });
      await this.normalizeDefaults(tx, productId, uomId, dto);
    });
  }

  removeUom(productId: string, uomId: string): Promise<ProductView> {
    return this.changeUoms(productId, async (tx, before) => {
      if (!before.uoms.some((u) => u.uomId === uomId)) throw new NotFoundException('Satuan produk tidak ditemukan');
      if (before.baseUomId === uomId) throw new ConflictException('Satuan dasar tidak bisa dihapus');
      if (await isProductUomUsed(tx, productId, uomId)) {
        throw new ConflictException('Satuan sudah dipakai di transaksi atau daftar harga');
      }
      await tx.productUom.delete({ where: { productId_uomId: { productId, uomId } } });
      await this.normalizeDefaults(tx, productId, null, {});
    });
  }

  private changeUoms(
    productId: string,
    change: (tx: Prisma.TransactionClient, before: ProductView) => Promise<void>,
  ): Promise<ProductView> {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.findOne(productId, tx);
      await change(tx, before);
      await tx.product.update({ where: { id: productId }, data: { updatedById: actorId() } });
      const after = await this.findOne(productId, tx);
      await this.audit.record(tx, {
        action: 'UPDATE',
        entityType: 'Product',
        entityId: productId,
        before: { uoms: before.uoms },
        after: { uoms: after.uoms },
      });
      return after;
    });
  }

  /**
   * Tepat satu default pembelian & satu default penjualan per produk. Satuan yang baru
   * di-set true menggeser yang lain; bila tidak ada default tersisa, satuan dasar jadi default.
   */
  private async normalizeDefaults(
    tx: Prisma.TransactionClient,
    productId: string,
    changedUomId: string | null,
    flags: { isDefaultPurchase?: boolean; isDefaultSales?: boolean },
  ): Promise<void> {
    for (const field of ['isDefaultPurchase', 'isDefaultSales'] as const) {
      if (changedUomId && flags[field] === true) {
        await tx.productUom.updateMany({ where: { productId, uomId: { not: changedUomId } }, data: { [field]: false } });
      }
      const count = await tx.productUom.count({ where: { productId, [field]: true } });
      if (count === 0) {
        const product = await tx.product.findUniqueOrThrow({ where: { id: productId }, select: { baseUomId: true } });
        await tx.productUom.update({
          where: { productId_uomId: { productId, uomId: product.baseUomId } },
          data: { [field]: true },
        });
      }
    }
  }

  private async assertCategory(tx: Prisma.TransactionClient, id: string): Promise<void> {
    const found = await tx.category.count({ where: { id, deletedAt: null, isActive: true } });
    if (found === 0) throw new UnprocessableEntityException('Kategori tidak ditemukan atau tidak aktif');
  }

  private async assertUomsExist(tx: Prisma.TransactionClient, ids: string[]): Promise<void> {
    const unique = [...new Set(ids)];
    const found = await tx.uom.count({ where: { id: { in: unique }, deletedAt: null } });
    if (found !== unique.length) throw new UnprocessableEntityException('Satuan tidak ditemukan');
  }

  /** Barcode unik di antara barcode produk dan barcode satuan produk yang belum dihapus. */
  private async assertBarcodesFree(
    tx: Prisma.TransactionClient,
    candidates: (string | null | undefined)[],
    ownerProductId: string | null,
    ownerUomId?: string,
  ): Promise<void> {
    const barcodes = candidates.filter((b): b is string => typeof b === 'string' && b.length > 0);
    if (barcodes.length === 0) return;
    if (new Set(barcodes).size !== barcodes.length) throw new ConflictException(BARCODE_TAKEN);
    // Berurutan: satu koneksi transaksi tidak boleh menjalankan query paralel.
    const onProducts = await tx.product.count({
      where: { barcode: { in: barcodes }, deletedAt: null, ...(ownerProductId && !ownerUomId ? { id: { not: ownerProductId } } : {}) },
    });
    const onUoms = await tx.productUom.count({
      where: {
        barcode: { in: barcodes },
        product: { deletedAt: null },
        ...(ownerProductId && ownerUomId ? { NOT: { productId: ownerProductId, uomId: ownerUomId } } : {}),
      },
    });
    if (onProducts > 0 || onUoms > 0) throw new ConflictException(BARCODE_TAKEN);
  }
}
