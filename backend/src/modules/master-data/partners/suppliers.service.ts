import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { toPageMeta, type Paginated } from '../../../common/pagination/paginate';
import type { Prisma, Supplier } from '../../../generated/prisma/client';
import { AuditService } from '../../../core/audit/audit.service';
import { PrismaService } from '../../../core/prisma/prisma.service';
import { actorId } from '../shared';
import type { CreateSupplierDto, ListPartnersQuery, UpdateSupplierDto } from './dto/partner.dto';
import { PartnerCategoriesService } from '../partner-categories/partner-categories.service';
import { assertPkpHasNpwp, partnerWhere, withPartnerCategory } from './partner-rules';

@Injectable()
export class SuppliersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly partnerCategories: PartnerCategoriesService,
  ) {}

  async list(query: ListPartnersQuery): Promise<Paginated<Supplier>> {
    const where = partnerWhere(query);
    const [items, total] = await this.prisma.$transaction([
      this.prisma.supplier.findMany({ where, include: withPartnerCategory, orderBy: { [query.sortBy]: query.sortOrder }, skip: query.skip, take: query.limit }),
      this.prisma.supplier.count({ where }),
    ]);
    return { items, meta: toPageMeta(query.page, query.limit, total) };
  }

  async findOne(id: string, db: Prisma.TransactionClient | PrismaService = this.prisma): Promise<Supplier> {
    const supplier = await db.supplier.findFirst({ where: { id, deletedAt: null }, include: withPartnerCategory });
    if (!supplier) throw new NotFoundException('Supplier tidak ditemukan');
    return supplier;
  }

  create(dto: CreateSupplierDto): Promise<Supplier> {
    assertPkpHasNpwp({}, dto);
    return this.prisma.$transaction(async (tx) => {
      if (dto.partnerCategoryId) await this.partnerCategories.assertAssignable(tx, dto.partnerCategoryId, 'SUPPLIER');
      const supplier = await tx.supplier.create({
        data: { ...dto, createdById: actorId(), updatedById: actorId() },
        include: withPartnerCategory,
      });
      await this.audit.record(tx, { action: 'CREATE', entityType: 'Supplier', entityId: supplier.id, after: supplier });
      return supplier;
    });
  }

  update(id: string, dto: UpdateSupplierDto): Promise<Supplier> {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.findOne(id, tx);
      assertPkpHasNpwp(before, dto);
      // Hanya divalidasi bila berubah: kategori lama yang kini nonaktif tetap boleh dipertahankan.
      if (dto.partnerCategoryId && dto.partnerCategoryId !== before.partnerCategoryId) {
        await this.partnerCategories.assertAssignable(tx, dto.partnerCategoryId, 'SUPPLIER');
      }
      const after = await tx.supplier.update({ where: { id }, data: { ...dto, updatedById: actorId() }, include: withPartnerCategory });
      await this.audit.record(tx, { action: 'UPDATE', entityType: 'Supplier', entityId: id, before, after });
      return after;
    });
  }

  async remove(id: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const before = await this.findOne(id, tx);
      // Berurutan: satu koneksi transaksi tidak boleh menjalankan query paralel.
      const orders = await tx.purchaseOrder.count({ where: { supplierId: id, deletedAt: null } });
      const bills = await tx.supplierBill.count({ where: { supplierId: id, deletedAt: null } });
      if (orders > 0 || bills > 0) throw new ConflictException('Data masih dipakai dokumen');
      await tx.supplier.update({ where: { id }, data: { deletedAt: new Date(), updatedById: actorId() } });
      await this.audit.record(tx, { action: 'DELETE', entityType: 'Supplier', entityId: id, before });
    });
  }
}
