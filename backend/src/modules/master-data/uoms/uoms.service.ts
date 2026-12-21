import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { toPageMeta, type Paginated } from '../../../common/pagination/paginate';
import type { Prisma, Uom } from '../../../generated/prisma/client';
import { AuditService } from '../../../core/audit/audit.service';
import { PrismaService } from '../../../core/prisma/prisma.service';
import { actorId } from '../shared';
import type { CreateUomDto, ListUomsQuery, UpdateUomDto } from './dto/uom.dto';

@Injectable()
export class UomsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(query: ListUomsQuery): Promise<Paginated<Uom>> {
    const where: Prisma.UomWhereInput = { deletedAt: null };
    if (query.search) {
      where.OR = [
        { code: { contains: query.search, mode: 'insensitive' } },
        { name: { contains: query.search, mode: 'insensitive' } },
      ];
    }
    const [items, total] = await this.prisma.$transaction([
      this.prisma.uom.findMany({ where, orderBy: { [query.sortBy]: query.sortOrder }, skip: query.skip, take: query.limit }),
      this.prisma.uom.count({ where }),
    ]);
    return { items, meta: toPageMeta(query.page, query.limit, total) };
  }

  async findOne(id: string, db: Prisma.TransactionClient | PrismaService = this.prisma): Promise<Uom> {
    const uom = await db.uom.findFirst({ where: { id, deletedAt: null } });
    if (!uom) throw new NotFoundException('Satuan tidak ditemukan');
    return uom;
  }

  create(dto: CreateUomDto): Promise<Uom> {
    return this.prisma.$transaction(async (tx) => {
      const uom = await tx.uom.create({ data: { ...dto, createdById: actorId(), updatedById: actorId() } });
      await this.audit.record(tx, { action: 'CREATE', entityType: 'Uom', entityId: uom.id, after: uom });
      return uom;
    });
  }

  update(id: string, dto: UpdateUomDto): Promise<Uom> {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.findOne(id, tx);
      const after = await tx.uom.update({ where: { id }, data: { ...dto, updatedById: actorId() } });
      await this.audit.record(tx, { action: 'UPDATE', entityType: 'Uom', entityId: id, before, after });
      return after;
    });
  }

  async remove(id: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const before = await this.findOne(id, tx);
      // Berurutan: satu koneksi transaksi tidak boleh menjalankan query paralel.
      const asBase = await tx.product.count({ where: { baseUomId: id, deletedAt: null } });
      const asAlt = await tx.productUom.count({ where: { uomId: id, product: { deletedAt: null } } });
      if (asBase > 0 || asAlt > 0) throw new ConflictException('Satuan masih dipakai');
      await tx.uom.update({ where: { id }, data: { deletedAt: new Date(), updatedById: actorId() } });
      await this.audit.record(tx, { action: 'DELETE', entityType: 'Uom', entityId: id, before });
    });
  }
}
