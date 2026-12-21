import { ConflictException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { toPageMeta, type Paginated } from '../../../common/pagination/paginate';
import type { Prisma, Warehouse } from '../../../generated/prisma/client';
import { AuditService } from '../../../core/audit/audit.service';
import { PrismaService } from '../../../core/prisma/prisma.service';
import { actorId } from '../shared';
import type { CreateWarehouseDto, ListWarehousesQuery, UpdateWarehouseDto } from './dto/warehouse.dto';

const HAS_STOCK_MESSAGE = 'Gudang masih memiliki stok';

@Injectable()
export class WarehousesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(query: ListWarehousesQuery): Promise<Paginated<Warehouse>> {
    const where: Prisma.WarehouseWhereInput = { deletedAt: null, isActive: query.isActive, type: query.type };
    if (query.search) {
      where.OR = [
        { code: { contains: query.search, mode: 'insensitive' } },
        { name: { contains: query.search, mode: 'insensitive' } },
      ];
    }
    const [items, total] = await this.prisma.$transaction([
      this.prisma.warehouse.findMany({ where, orderBy: { [query.sortBy]: query.sortOrder }, skip: query.skip, take: query.limit }),
      this.prisma.warehouse.count({ where }),
    ]);
    return { items, meta: toPageMeta(query.page, query.limit, total) };
  }

  async findOne(id: string, db: Prisma.TransactionClient | PrismaService = this.prisma): Promise<Warehouse> {
    const warehouse = await db.warehouse.findFirst({ where: { id, deletedAt: null } });
    if (!warehouse) throw new NotFoundException('Gudang tidak ditemukan');
    return warehouse;
  }

  /** Gudang yang boleh dipakai dokumen baru: ada, tidak dihapus, aktif. */
  async assertUsable(tx: Prisma.TransactionClient, id: string): Promise<Warehouse> {
    const warehouse = await tx.warehouse.findFirst({ where: { id, deletedAt: null, isActive: true } });
    if (!warehouse) throw new UnprocessableEntityException('Gudang tidak ditemukan atau tidak aktif');
    return warehouse;
  }

  create(dto: CreateWarehouseDto): Promise<Warehouse> {
    return this.prisma.$transaction(async (tx) => {
      const warehouse = await tx.warehouse.create({ data: { ...dto, createdById: actorId(), updatedById: actorId() } });
      await this.audit.record(tx, { action: 'CREATE', entityType: 'Warehouse', entityId: warehouse.id, after: warehouse });
      return warehouse;
    });
  }

  update(id: string, dto: UpdateWarehouseDto): Promise<Warehouse> {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.findOne(id, tx);
      const deactivating = dto.isActive === false && before.isActive;
      const retyping = dto.type !== undefined && dto.type !== before.type;
      if ((deactivating || retyping) && (await this.hasStock(tx, id))) throw new ConflictException(HAS_STOCK_MESSAGE);
      const after = await tx.warehouse.update({ where: { id }, data: { ...dto, updatedById: actorId() } });
      await this.audit.record(tx, { action: 'UPDATE', entityType: 'Warehouse', entityId: id, before, after });
      return after;
    });
  }

  async remove(id: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const before = await this.findOne(id, tx);
      if (await this.hasStock(tx, id)) throw new ConflictException(HAS_STOCK_MESSAGE);
      await tx.warehouse.update({ where: { id }, data: { deletedAt: new Date(), updatedById: actorId() } });
      await this.audit.record(tx, { action: 'DELETE', entityType: 'Warehouse', entityId: id, before });
    });
  }

  private async hasStock(tx: Prisma.TransactionClient, id: string): Promise<boolean> {
    const count = await tx.stockBalance.count({
      where: { warehouseId: id, OR: [{ qtyOnHand: { gt: 0 } }, { qtyReserved: { gt: 0 } }] },
    });
    return count > 0;
  }
}
