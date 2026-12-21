import { Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { toPageMeta, type Paginated } from '../../../common/pagination/paginate';
import { parseDateOnly } from '../../../common/validation/date-only';
import { toDecimal } from '../../../common/validation/decimal';
import { Prisma } from '../../../generated/prisma/client';
import type { PaymentDirection, PostingStatus } from '../../../generated/prisma/enums';
import { AuditService } from '../../../core/audit/audit.service';
import { DocumentNumberService } from '../../../core/numbering/document-number.service';
import { PrismaService } from '../../../core/prisma/prisma.service';
import { JournalPostingService } from '../../accounting/journal-posting.service';
import { documentDate, invalidStatus } from '../../inventory/documents/document-rules';
import { actorId } from '../../master-data/shared';
import { SupplierBillsService } from '../../purchasing/supplier-bills/supplier-bills.service';
import { SalesInvoicesService } from '../../sales/sales-invoices/sales-invoices.service';
import { paymentStatusOf } from '../payment-status';
import type { CreatePaymentDto, ListPaymentsQuery, PaymentAllocationDto, UpdatePaymentDto } from './dto/payment.dto';

const PAYMENT_INCLUDE = {
  cashBankAccount: { select: { id: true, code: true, name: true, accountId: true } },
  supplier: { select: { id: true, code: true, name: true } },
  customer: { select: { id: true, code: true, name: true } },
  allocations: {
    include: {
      supplierBill: { select: { id: true, number: true } },
      salesInvoice: { select: { id: true, number: true } },
    },
  },
} as const satisfies Prisma.PaymentInclude;

export type PaymentView = Prisma.PaymentGetPayload<{ include: typeof PAYMENT_INCLUDE }>;

type Tx = Prisma.TransactionClient;
type BuiltAllocation = { supplierBillId: string | null; salesInvoiceId: string | null; amount: Prisma.Decimal };

const ZERO = new Prisma.Decimal(0);
const ONE_DAY_MS = 86_400_000;
const ENTITY = 'Payment';

@Injectable()
export class PaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly numbering: DocumentNumberService,
    private readonly supplierBills: SupplierBillsService,
    private readonly salesInvoices: SalesInvoicesService,
    private readonly journals: JournalPostingService,
  ) {}

  async list(query: ListPaymentsQuery): Promise<Paginated<PaymentView>> {
    const where: Prisma.PaymentWhereInput = {
      deletedAt: null,
      direction: query.direction,
      supplierId: query.supplierId,
      customerId: query.customerId,
      cashBankAccountId: query.cashBankAccountId,
      status: query.status,
    };
    if (query.search) where.number = { contains: query.search, mode: 'insensitive' };
    if (query.from || query.to) {
      where.date = {
        ...(query.from ? { gte: parseDateOnly(query.from) } : {}),
        ...(query.to ? { lt: new Date(parseDateOnly(query.to).getTime() + ONE_DAY_MS) } : {}),
      };
    }
    const [items, total] = await this.prisma.$transaction([
      this.prisma.payment.findMany({
        where,
        include: PAYMENT_INCLUDE,
        orderBy: [{ date: query.sortOrder }, { number: query.sortOrder }],
        skip: query.skip,
        take: query.limit,
      }),
      this.prisma.payment.count({ where }),
    ]);
    return { items, meta: toPageMeta(query.page, query.limit, total) };
  }

  async findOne(id: string, db: Tx | PrismaService = this.prisma): Promise<PaymentView> {
    const doc = await db.payment.findFirst({ where: { id, deletedAt: null }, include: PAYMENT_INCLUDE });
    if (!doc) throw new NotFoundException('Pembayaran tidak ditemukan');
    return doc;
  }

  create(dto: CreatePaymentDto): Promise<PaymentView> {
    return this.prisma.$transaction(async (tx) => {
      const date = await documentDate(tx, dto.date);
      await this.assertCashBankUsable(tx, dto.cashBankAccountId);
      await this.assertParty(tx, dto.direction, dto.supplierId, dto.customerId);

      const amount = toDecimal(dto.amount);
      const allocations = this.buildAllocations(dto.direction, amount, dto.allocations);
      const docType = dto.direction === 'OUT' ? 'PAYMENT_OUT' : 'PAYMENT_IN';
      const number = await this.numbering.next(tx, docType, date);
      const userId = actorId();

      const created = await tx.payment.create({
        data: {
          number,
          date,
          direction: dto.direction,
          cashBankAccountId: dto.cashBankAccountId,
          supplierId: dto.direction === 'OUT' ? dto.supplierId : null,
          customerId: dto.direction === 'IN' ? dto.customerId : null,
          amount,
          reference: dto.reference,
          notes: dto.notes,
          createdById: userId,
          updatedById: userId,
          allocations: { create: allocations },
        },
        include: PAYMENT_INCLUDE,
      });
      await this.audit.record(tx, { action: 'CREATE', entityType: ENTITY, entityId: created.id, after: created });
      return created;
    });
  }

  update(id: string, dto: UpdatePaymentDto): Promise<PaymentView> {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.lockForStatus(tx, id, ['DRAFT']);
      const date = dto.date ? await documentDate(tx, dto.date) : before.date;
      const cashBankAccountId = dto.cashBankAccountId ?? before.cashBankAccountId;
      if (dto.cashBankAccountId) await this.assertCashBankUsable(tx, cashBankAccountId);

      const amount = dto.amount ? toDecimal(dto.amount) : before.amount;
      if (dto.allocations || dto.amount) {
        const inputs: PaymentAllocationDto[] =
          dto.allocations ??
          before.allocations.map((a) => ({
            supplierBillId: a.supplierBillId ?? undefined,
            salesInvoiceId: a.salesInvoiceId ?? undefined,
            amount: a.amount.toString(),
          }));
        const built = this.buildAllocations(before.direction, amount, inputs);
        await tx.paymentAllocation.deleteMany({ where: { paymentId: id } });
        await tx.paymentAllocation.createMany({ data: built.map((a) => ({ ...a, paymentId: id })) });
      }

      await tx.payment.update({
        where: { id },
        data: {
          date,
          cashBankAccountId,
          amount,
          reference: dto.reference === undefined ? before.reference : dto.reference,
          notes: dto.notes === undefined ? before.notes : dto.notes,
          updatedById: actorId(),
        },
      });
      const after = await this.findOne(id, tx);
      await this.audit.record(tx, { action: 'UPDATE', entityType: ENTITY, entityId: id, before, after });
      return after;
    });
  }

  async remove(id: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const before = await this.lockForStatus(tx, id, ['DRAFT']);
      await tx.payment.update({ where: { id }, data: { deletedAt: new Date(), updatedById: actorId() } });
      await this.audit.record(tx, { action: 'DELETE', entityType: ENTITY, entityId: id, before });
    });
  }

  cancel(id: string): Promise<PaymentView> {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.lockForStatus(tx, id, ['DRAFT']);
      await tx.payment.update({ where: { id }, data: { status: 'CANCELLED', updatedById: actorId() } });
      const after = await this.findOne(id, tx);
      await this.audit.record(tx, {
        action: 'CANCEL',
        entityType: ENTITY,
        entityId: id,
        before: { status: before.status },
        after: { status: after.status },
      });
      return after;
    });
  }

  post(id: string): Promise<PaymentView> {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.lockForStatus(tx, id, ['DRAFT']);
      await this.assertCashBankUsable(tx, before.cashBankAccountId);

      if (before.direction === 'OUT') {
        if (!before.supplierId) throw new UnprocessableEntityException('Pembayaran keluar wajib memilih supplier');
        const billIds = before.allocations.map((a) => a.supplierBillId as string);
        const bills = await this.supplierBills.lockPostedForPayment(tx, billIds, before.supplierId);
        const byId = new Map(bills.map((b) => [b.id, b]));

        for (const alloc of before.allocations) {
          const bill = byId.get(alloc.supplierBillId as string)!;
          const remaining = bill.grandTotal.sub(bill.paidAmount);
          if (alloc.amount.gt(remaining)) {
            throw new UnprocessableEntityException(`Alokasi melebihi sisa tagihan ${bill.number}`);
          }
          const nextPaid = bill.paidAmount.add(alloc.amount);
          const nextStatus = paymentStatusOf(bill.grandTotal, nextPaid);
          await tx.supplierBill.update({
            where: { id: bill.id },
            data: { paidAmount: nextPaid, paymentStatus: nextStatus, updatedById: actorId() },
          });
          await this.audit.record(tx, {
            action: 'UPDATE',
            entityType: 'SupplierBill',
            entityId: bill.id,
            before: { paidAmount: bill.paidAmount, paymentStatus: bill.paymentStatus },
            after: { paidAmount: nextPaid, paymentStatus: nextStatus },
          });
        }

        await this.journals.post(tx, {
          date: before.date,
          source: 'PAYMENT',
          refId: id,
          refNumber: before.number,
          notes: before.notes ?? undefined,
          lines: [
            { key: 'AP', debit: before.amount, description: `Pembayaran ${before.number}` },
            { accountId: before.cashBankAccount.accountId, credit: before.amount, description: `Kas/Bank ${before.number}` },
          ],
        });
      } else {
        if (!before.customerId) throw new UnprocessableEntityException('Pembayaran masuk wajib memilih customer');
        const invIds = before.allocations.map((a) => a.salesInvoiceId as string);
        const invoices = await this.salesInvoices.lockPostedForPayment(tx, invIds, before.customerId);
        const byId = new Map(invoices.map((i) => [i.id, i]));

        for (const alloc of before.allocations) {
          const inv = byId.get(alloc.salesInvoiceId as string)!;
          const remaining = inv.grandTotal.sub(inv.paidAmount).sub(inv.creditedAmount);
          if (alloc.amount.gt(remaining)) {
            throw new UnprocessableEntityException(`Alokasi melebihi sisa tagihan ${inv.number}`);
          }
          const nextPaid = inv.paidAmount.add(alloc.amount);
          const nextStatus = paymentStatusOf(inv.grandTotal, nextPaid.add(inv.creditedAmount));
          await tx.salesInvoice.update({
            where: { id: inv.id },
            data: { paidAmount: nextPaid, paymentStatus: nextStatus, updatedById: actorId() },
          });
          await this.audit.record(tx, {
            action: 'UPDATE',
            entityType: 'SalesInvoice',
            entityId: inv.id,
            before: { paidAmount: inv.paidAmount, paymentStatus: inv.paymentStatus },
            after: { paidAmount: nextPaid, paymentStatus: nextStatus },
          });
        }

        await this.journals.post(tx, {
          date: before.date,
          source: 'PAYMENT',
          refId: id,
          refNumber: before.number,
          notes: before.notes ?? undefined,
          lines: [
            { accountId: before.cashBankAccount.accountId, debit: before.amount, description: `Penerimaan ${before.number}` },
            { key: 'AR', credit: before.amount, description: `Pelunasan ${before.number}` },
          ],
        });
      }

      await tx.payment.update({ where: { id }, data: { status: 'POSTED', updatedById: actorId() } });
      const after = await this.findOne(id, tx);
      await this.audit.record(tx, { action: 'POST', entityType: ENTITY, entityId: id, before: { status: before.status }, after });
      return after;
    });
  }

  private async lockForStatus(tx: Tx, id: string, allowed: PostingStatus[]): Promise<PaymentView> {
    await tx.$queryRaw`SELECT "id" FROM "payments" WHERE "id" = ${id}::uuid FOR UPDATE`;
    const doc = await this.findOne(id, tx);
    if (!allowed.includes(doc.status)) throw invalidStatus();
    return doc;
  }

  private async assertCashBankUsable(tx: Tx, id: string): Promise<void> {
    const cb = await tx.cashBankAccount.findFirst({
      where: { id, deletedAt: null, isActive: true },
      include: { account: { select: { deletedAt: true, isActive: true, isPostable: true } } },
    });
    if (!cb || cb.account.deletedAt || !cb.account.isActive || !cb.account.isPostable) {
      throw new UnprocessableEntityException('Akun kas/bank tidak ditemukan atau tidak aktif');
    }
  }

  private async assertParty(
    tx: Tx,
    direction: PaymentDirection,
    supplierId?: string,
    customerId?: string,
  ): Promise<void> {
    if (direction === 'OUT') {
      if (!supplierId || customerId) {
        throw new UnprocessableEntityException('Pembayaran keluar (OUT) wajib mengisi supplierId dan tanpa customerId');
      }
      const sup = await tx.supplier.findFirst({ where: { id: supplierId, deletedAt: null, isActive: true }, select: { id: true } });
      if (!sup) throw new UnprocessableEntityException('Supplier tidak ditemukan atau tidak aktif');
    } else {
      if (!customerId || supplierId) {
        throw new UnprocessableEntityException('Pembayaran masuk (IN) wajib mengisi customerId dan tanpa supplierId');
      }
      const cust = await tx.customer.findFirst({ where: { id: customerId, deletedAt: null, isActive: true }, select: { id: true } });
      if (!cust) throw new UnprocessableEntityException('Customer tidak ditemukan atau tidak aktif');
    }
  }

  private buildAllocations(
    direction: PaymentDirection,
    amount: Prisma.Decimal,
    inputs: PaymentAllocationDto[],
  ): BuiltAllocation[] {
    const seen = new Set<string>();
    let sum = ZERO;
    const built: BuiltAllocation[] = [];

    for (const input of inputs) {
      const allocAmount = toDecimal(input.amount);
      sum = sum.add(allocAmount);
      if (direction === 'OUT') {
        if (!input.supplierBillId || input.salesInvoiceId) {
          throw new UnprocessableEntityException('Alokasi pembayaran keluar wajib merujuk supplierBillId');
        }
        if (seen.has(input.supplierBillId)) throw new UnprocessableEntityException('Target tagihan duplikat dalam alokasi');
        seen.add(input.supplierBillId);
        built.push({ supplierBillId: input.supplierBillId, salesInvoiceId: null, amount: allocAmount });
      } else {
        if (!input.salesInvoiceId || input.supplierBillId) {
          throw new UnprocessableEntityException('Alokasi pembayaran masuk wajib merujuk salesInvoiceId');
        }
        if (seen.has(input.salesInvoiceId)) throw new UnprocessableEntityException('Target invoice duplikat dalam alokasi');
        seen.add(input.salesInvoiceId);
        built.push({ supplierBillId: null, salesInvoiceId: input.salesInvoiceId, amount: allocAmount });
      }
    }

    if (!sum.eq(amount)) {
      throw new UnprocessableEntityException('Total alokasi harus sama dengan nilai pembayaran');
    }
    return built;
  }
}
