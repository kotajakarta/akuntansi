import { ConflictException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { toPageMeta, type Paginated } from '../../../common/pagination/paginate';
import type { Category, Prisma } from '../../../generated/prisma/client';
import { AuditService } from '../../../core/audit/audit.service';
import { PrismaService } from '../../../core/prisma/prisma.service';
import { actorId } from '../shared';
import type { CreateCategoryDto, ListCategoriesQuery, UpdateCategoryDto } from './dto/category.dto';

@Injectable()
export class CategoriesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(query: ListCategoriesQuery): Promise<Paginated<Category>> {
    const where: Prisma.CategoryWhereInput = { deletedAt: null, isActive: query.isActive, parentId: query.parentId };
    if (query.search) {
      where.OR = [
        { code: { contains: query.search, mode: 'insensitive' } },
        { name: { contains: query.search, mode: 'insensitive' } },
      ];
    }
    const [items, total] = await this.prisma.$transaction([
      this.prisma.category.findMany({ where, orderBy: { [query.sortBy]: query.sortOrder }, skip: query.skip, take: query.limit }),
      this.prisma.category.count({ where }),
    ]);
    return { items, meta: toPageMeta(query.page, query.limit, total) };
  }

  async findOne(id: string, db: Prisma.TransactionClient | PrismaService = this.prisma): Promise<Category> {
    const category = await db.category.findFirst({ where: { id, deletedAt: null } });
    if (!category) throw new NotFoundException('Kategori tidak ditemukan');
    return category;
  }

  create(dto: CreateCategoryDto): Promise<Category> {
    return this.prisma.$transaction(async (tx) => {
      if (dto.parentId) await this.assertParent(tx, dto.parentId, null);
      const category = await tx.category.create({
        data: { ...dto, createdById: actorId(), updatedById: actorId() },
      });
      await this.audit.record(tx, { action: 'CREATE', entityType: 'Category', entityId: category.id, after: category });
      return category;
    });
  }

  update(id: string, dto: UpdateCategoryDto): Promise<Category> {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.findOne(id, tx);
      if (dto.parentId) await this.assertParent(tx, dto.parentId, id);
      const after = await tx.category.update({ where: { id }, data: { ...dto, updatedById: actorId() } });
      await this.audit.record(tx, { action: 'UPDATE', entityType: 'Category', entityId: id, before, after });
      return after;
    });
  }

  async remove(id: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const before = await this.findOne(id, tx);
      // Berurutan: satu koneksi transaksi tidak boleh menjalankan query paralel.
      const children = await tx.category.count({ where: { parentId: id, deletedAt: null } });
      const products = await tx.product.count({ where: { categoryId: id, deletedAt: null } });
      if (children > 0 || products > 0) throw new ConflictException('Kategori masih dipakai');
      await tx.category.update({ where: { id }, data: { deletedAt: new Date(), updatedById: actorId() } });
      await this.audit.record(tx, { action: 'DELETE', entityType: 'Category', entityId: id, before });
    });
  }

  /** Induk harus ada dan tidak boleh kategori itu sendiri atau turunannya. */
  private async assertParent(tx: Prisma.TransactionClient, parentId: string, selfId: string | null): Promise<void> {
    let cursor: string | null = parentId;
    let first = true;
    const seen = new Set<string>();
    while (cursor) {
      if (cursor === selfId || seen.has(cursor)) throw new UnprocessableEntityException('Induk kategori membentuk siklus');
      seen.add(cursor);
      const node: { parentId: string | null } | null = await tx.category.findFirst({
        where: { id: cursor, deletedAt: null },
        select: { parentId: true },
      });
      if (!node) {
        if (first) throw new UnprocessableEntityException('Induk kategori tidak ditemukan');
        break;
      }
      first = false;
      cursor = node.parentId;
    }
  }
}
