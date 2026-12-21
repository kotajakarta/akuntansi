import { ConflictException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { toPageMeta, type Paginated } from '../../../common/pagination/paginate';
import type { PartnerCategory, Prisma } from '../../../generated/prisma/client';
import type { PartnerType } from '../../../generated/prisma/enums';
import { AuditService } from '../../../core/audit/audit.service';
import { PrismaService } from '../../../core/prisma/prisma.service';
import { actorId } from '../shared';
import type { CreatePartnerCategoryDto, ListPartnerCategoriesQuery, UpdatePartnerCategoryDto } from './dto/partner-category.dto';

@Injectable()
export class PartnerCategoriesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(query: ListPartnerCategoriesQuery): Promise<Paginated<PartnerCategory>> {
    const where: Prisma.PartnerCategoryWhereInput = { deletedAt: null, type: query.type, isActive: query.isActive };
    if (query.search) {
      where.OR = [
        { code: { contains: query.search, mode: 'insensitive' } },
        { name: { contains: query.search, mode: 'insensitive' } },
      ];
    }
    const [items, total] = await this.prisma.$transaction([
      this.prisma.partnerCategory.findMany({ where, orderBy: { [query.sortBy]: query.sortOrder }, skip: query.skip, take: query.limit }),
      this.prisma.partnerCategory.count({ where }),
    ]);
    return { items, meta: toPageMeta(query.page, query.limit, total) };
  }

  async findOne(id: string, db: Prisma.TransactionClient | PrismaService = this.prisma): Promise<PartnerCategory> {
    const category = await db.partnerCategory.findFirst({ where: { id, deletedAt: null } });
    if (!category) throw new NotFoundException('Kategori partner tidak ditemukan');
    return category;
  }

  create(dto: CreatePartnerCategoryDto): Promise<PartnerCategory> {
    return this.prisma.$transaction(async (tx) => {
      const category = await tx.partnerCategory.create({ data: { ...dto, createdById: actorId(), updatedById: actorId() } });
      await this.audit.record(tx, { action: 'CREATE', entityType: 'PartnerCategory', entityId: category.id, after: category });
      return category;
    });
  }

  update(id: string, dto: UpdatePartnerCategoryDto): Promise<PartnerCategory> {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.findOne(id, tx);
      const after = await tx.partnerCategory.update({ where: { id }, data: { ...dto, updatedById: actorId() } });
      await this.audit.record(tx, { action: 'UPDATE', entityType: 'PartnerCategory', entityId: id, before, after });
      return after;
    });
  }

  async remove(id: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const before = await this.findOne(id, tx);
      // Berurutan: satu koneksi transaksi tidak boleh menjalankan query paralel.
      const customers = await tx.customer.count({ where: { partnerCategoryId: id, deletedAt: null } });
      const suppliers = await tx.supplier.count({ where: { partnerCategoryId: id, deletedAt: null } });
      if (customers > 0 || suppliers > 0) throw new ConflictException('Kategori partner masih dipakai');
      await tx.partnerCategory.update({ where: { id }, data: { deletedAt: new Date(), updatedById: actorId() } });
      await this.audit.record(tx, { action: 'DELETE', entityType: 'PartnerCategory', entityId: id, before });
    });
  }

  /** Kategori yang dipasang ke partner wajib ada, aktif, dan bertipe sama dengan partnernya. */
  async assertAssignable(tx: Prisma.TransactionClient, id: string, type: PartnerType): Promise<void> {
    const found = await tx.partnerCategory.count({ where: { id, type, isActive: true, deletedAt: null } });
    if (found === 0) throw new UnprocessableEntityException('Kategori partner tidak ditemukan, tidak aktif, atau tipenya tidak sesuai');
  }
}
