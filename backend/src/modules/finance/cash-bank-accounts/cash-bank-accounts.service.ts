import { ConflictException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { toPageMeta, type Paginated } from '../../../common/pagination/paginate';
import type { Prisma } from '../../../generated/prisma/client';
import { AuditService } from '../../../core/audit/audit.service';
import { PrismaService } from '../../../core/prisma/prisma.service';
import { actorId } from '../../master-data/shared';
import type {
  CreateCashBankAccountDto,
  ListCashBankAccountsQuery,
  UpdateCashBankAccountDto,
} from './dto/cash-bank-account.dto';

const CASH_BANK_INCLUDE = {
  account: { select: { id: true, code: true, name: true, type: true } },
} as const satisfies Prisma.CashBankAccountInclude;

export type CashBankAccountView = Prisma.CashBankAccountGetPayload<{ include: typeof CASH_BANK_INCLUDE }>;

type Tx = Prisma.TransactionClient;
const ENTITY = 'CashBankAccount';

@Injectable()
export class CashBankAccountsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(query: ListCashBankAccountsQuery): Promise<Paginated<CashBankAccountView>> {
    const where: Prisma.CashBankAccountWhereInput = { deletedAt: null, isActive: query.isActive };
    if (query.search) {
      where.OR = [
        { code: { contains: query.search, mode: 'insensitive' } },
        { name: { contains: query.search, mode: 'insensitive' } },
      ];
    }
    const [items, total] = await this.prisma.$transaction([
      this.prisma.cashBankAccount.findMany({
        where,
        include: CASH_BANK_INCLUDE,
        orderBy: { code: query.sortOrder },
        skip: query.skip,
        take: query.limit,
      }),
      this.prisma.cashBankAccount.count({ where }),
    ]);
    return { items, meta: toPageMeta(query.page, query.limit, total) };
  }

  async findOne(id: string, db: Tx | PrismaService = this.prisma): Promise<CashBankAccountView> {
    const row = await db.cashBankAccount.findFirst({ where: { id, deletedAt: null }, include: CASH_BANK_INCLUDE });
    if (!row) throw new NotFoundException('Akun kas/bank tidak ditemukan');
    return row;
  }

  create(dto: CreateCashBankAccountDto): Promise<CashBankAccountView> {
    return this.prisma.$transaction(async (tx) => {
      await this.assertAccountUsable(tx, dto.accountId);
      const userId = actorId();
      const created = await tx.cashBankAccount.create({
        data: {
          code: dto.code,
          name: dto.name,
          accountId: dto.accountId,
          bankName: dto.bankName,
          accountNumber: dto.accountNumber,
          isActive: dto.isActive ?? true,
          createdById: userId,
          updatedById: userId,
        },
        include: CASH_BANK_INCLUDE,
      });
      await this.audit.record(tx, { action: 'CREATE', entityType: ENTITY, entityId: created.id, after: created });
      return created;
    });
  }

  update(id: string, dto: UpdateCashBankAccountDto): Promise<CashBankAccountView> {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.findOne(id, tx);
      if (dto.isActive === false && before.isActive) {
        await this.assertNoDraftPayments(tx, id);
      }
      if (dto.accountId && dto.accountId !== before.accountId) {
        await this.assertAccountUsable(tx, dto.accountId, id);
      }
      const after = await tx.cashBankAccount.update({
        where: { id },
        data: {
          code: dto.code,
          name: dto.name,
          accountId: dto.accountId,
          bankName: dto.bankName === undefined ? before.bankName : dto.bankName,
          accountNumber: dto.accountNumber === undefined ? before.accountNumber : dto.accountNumber,
          isActive: dto.isActive,
          updatedById: actorId(),
        },
        include: CASH_BANK_INCLUDE,
      });
      await this.audit.record(tx, { action: 'UPDATE', entityType: ENTITY, entityId: id, before, after });
      return after;
    });
  }

  async remove(id: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const before = await this.findOne(id, tx);
      await this.assertNoDraftPayments(tx, id);
      await tx.cashBankAccount.update({ where: { id }, data: { deletedAt: new Date(), updatedById: actorId() } });
      await this.audit.record(tx, { action: 'DELETE', entityType: ENTITY, entityId: id, before });
    });
  }

  private async assertAccountUsable(tx: Tx, accountId: string, excludeId?: string): Promise<void> {
    const account = await tx.account.findFirst({
      where: { id: accountId, deletedAt: null, isActive: true, isPostable: true, type: 'ASSET' },
      select: { id: true },
    });
    if (!account) throw new UnprocessableEntityException('Akun COA harus bertipe ASSET, aktif, dan postable');

    const conflict = await tx.cashBankAccount.findFirst({
      where: {
        accountId,
        deletedAt: null,
        isActive: true,
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
      select: { id: true },
    });
    if (conflict) throw new UnprocessableEntityException('Akun COA sudah dipakai oleh akun kas/bank aktif lain');
  }

  private async assertNoDraftPayments(tx: Tx, id: string): Promise<void> {
    const count = await tx.payment.count({ where: { cashBankAccountId: id, status: 'DRAFT', deletedAt: null } });
    if (count > 0) throw new ConflictException('Akun kas/bank masih dipakai oleh pembayaran berstatus DRAFT');
  }
}
