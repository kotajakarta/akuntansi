import { ConflictException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { toPageMeta, type Paginated } from '../../../common/pagination/paginate';
import type { Customer, Prisma } from '../../../generated/prisma/client';
import { AuditService } from '../../../core/audit/audit.service';
import { PrismaService } from '../../../core/prisma/prisma.service';
import { actorId } from '../shared';
import type { CreateCustomerDto, CustomerTermsDto, ListPartnersQuery, UpdateCustomerDto } from './dto/partner.dto';
import { assertPkpHasNpwp, partnerWhere } from './partner-rules';

@Injectable()
export class CustomersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(query: ListPartnersQuery): Promise<Paginated<Customer>> {
    const where = partnerWhere(query);
    const [items, total] = await this.prisma.$transaction([
      this.prisma.customer.findMany({ where, orderBy: { [query.sortBy]: query.sortOrder }, skip: query.skip, take: query.limit }),
      this.prisma.customer.count({ where }),
    ]);
    return { items, meta: toPageMeta(query.page, query.limit, total) };
  }

  async findOne(id: string, db: Prisma.TransactionClient | PrismaService = this.prisma): Promise<Customer> {
    const customer = await db.customer.findFirst({ where: { id, deletedAt: null } });
    if (!customer) throw new NotFoundException('Customer tidak ditemukan');
    return customer;
  }

  create(dto: CreateCustomerDto): Promise<Customer> {
    assertPkpHasNpwp({}, dto);
    return this.prisma.$transaction(async (tx) => {
      const customer = await tx.customer.create({ data: { ...dto, createdById: actorId(), updatedById: actorId() } });
      await this.audit.record(tx, { action: 'CREATE', entityType: 'Customer', entityId: customer.id, after: customer });
      return customer;
    });
  }

  update(id: string, dto: UpdateCustomerDto): Promise<Customer> {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.findOne(id, tx);
      assertPkpHasNpwp(before, dto);
      const after = await tx.customer.update({ where: { id }, data: { ...dto, updatedById: actorId() } });
      await this.audit.record(tx, { action: 'UPDATE', entityType: 'Customer', entityId: id, before, after });
      return after;
    });
  }

  /** Termin komersial (limit kredit, termin bayar, daftar harga): permission terpisah. */
  updateTerms(id: string, dto: CustomerTermsDto): Promise<Customer> {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.findOne(id, tx);
      if (dto.priceListId) {
        const active = await tx.priceList.count({ where: { id: dto.priceListId, deletedAt: null, isActive: true } });
        if (active === 0) throw new UnprocessableEntityException('Daftar harga tidak ditemukan atau tidak aktif');
      }
      const after = await tx.customer.update({ where: { id }, data: { ...dto, updatedById: actorId() } });
      const pick = (c: Customer): Pick<Customer, 'creditLimit' | 'paymentTermDays' | 'priceListId'> => ({
        creditLimit: c.creditLimit,
        paymentTermDays: c.paymentTermDays,
        priceListId: c.priceListId,
      });
      await this.audit.record(tx, { action: 'UPDATE', entityType: 'Customer', entityId: id, before: pick(before), after: pick(after) });
      return after;
    });
  }

  async remove(id: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const before = await this.findOne(id, tx);
      // Berurutan: satu koneksi transaksi tidak boleh menjalankan query paralel.
      const orders = await tx.salesOrder.count({ where: { customerId: id, deletedAt: null } });
      const invoices = await tx.salesInvoice.count({ where: { customerId: id, deletedAt: null } });
      if (orders > 0 || invoices > 0) throw new ConflictException('Data masih dipakai dokumen');
      await tx.customer.update({ where: { id }, data: { deletedAt: new Date(), updatedById: actorId() } });
      await this.audit.record(tx, { action: 'DELETE', entityType: 'Customer', entityId: id, before });
    });
  }
}
