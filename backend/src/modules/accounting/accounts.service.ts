import { ConflictException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import type { Account, Prisma } from '../../generated/prisma/client';
import { AccountMappingKey, type AccountType, type NormalBalance } from '../../generated/prisma/enums';
import { AuditService } from '../../core/audit/audit.service';
import { PrismaService } from '../../core/prisma/prisma.service';
import { actorId } from '../master-data/shared';
import type { CreateAccountDto, ListAccountsQuery, UpdateAccountDto } from './dto/account.dto';

export type AccountListItem = {
  id: string;
  code: string;
  name: string;
  type: AccountType;
  normalBalance: NormalBalance;
  parentId: string | null;
  isPostable: boolean;
  isActive: boolean;
  isSystem: boolean;
  hasJournals: boolean;
};

export type AccountMappingItem = {
  key: AccountMappingKey;
  account: { id: string; code: string; name: string } | null;
};

type Db = Prisma.TransactionClient | PrismaService;

const ITEM_SELECT = {
  id: true,
  code: true,
  name: true,
  type: true,
  normalBalance: true,
  parentId: true,
  isPostable: true,
  isActive: true,
  isSystem: true,
  _count: { select: { journalLines: true } },
} as const;

type SelectedAccount = Omit<AccountListItem, 'hasJournals'> & { _count: { journalLines: number } };

/** Batas penelusuran induk: mencegah loop tak berujung bila data lama sudah siklik. */
const MAX_TREE_DEPTH = 50;

export function normalBalanceOf(type: AccountType): NormalBalance {
  return type === 'ASSET' || type === 'EXPENSE' ? 'DEBIT' : 'CREDIT';
}

function toItem({ _count, ...account }: SelectedAccount): AccountListItem {
  return { ...account, hasJournals: _count.journalLines > 0 };
}

@Injectable()
export class AccountsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(query: ListAccountsQuery): Promise<AccountListItem[]> {
    const accounts = await this.prisma.account.findMany({
      where: { deletedAt: null, type: query.type, isPostable: query.isPostable, isActive: query.isActive },
      select: ITEM_SELECT,
      orderBy: { code: 'asc' },
    });
    return accounts.map(toItem);
  }

  create(dto: CreateAccountDto): Promise<AccountListItem> {
    return this.prisma.$transaction(async (tx) => {
      await this.assertCodeFree(tx, dto.code);
      const parentId = dto.parentId ?? null;
      if (parentId) await this.assertParent(tx, parentId, dto.type);
      const account = await tx.account.create({
        data: {
          code: dto.code,
          name: dto.name,
          type: dto.type,
          normalBalance: dto.normalBalance ?? normalBalanceOf(dto.type),
          parentId,
          isPostable: dto.isPostable,
          isActive: dto.isActive ?? true,
          createdById: actorId(),
          updatedById: actorId(),
        },
      });
      await this.audit.record(tx, { action: 'CREATE', entityType: 'Account', entityId: account.id, after: account });
      return this.findItem(tx, account.id);
    });
  }

  update(id: string, dto: UpdateAccountDto): Promise<AccountListItem> {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.findActive(tx, id);
      const type = dto.type ?? before.type;
      const typeChanged = type !== before.type;
      const next = {
        code: dto.code ?? before.code,
        name: dto.name ?? before.name,
        type,
        normalBalance: dto.normalBalance ?? (typeChanged ? normalBalanceOf(type) : before.normalBalance),
        parentId: dto.parentId === undefined ? before.parentId : dto.parentId,
        isPostable: dto.isPostable ?? before.isPostable,
        isActive: dto.isActive ?? before.isActive,
      };

      if (next.code !== before.code) await this.assertCodeFree(tx, next.code);

      // Berurutan: satu koneksi transaksi tidak boleh menjalankan query paralel.
      const journalLines = await tx.journalLine.count({ where: { accountId: id } });
      if (journalLines > 0) {
        if (typeChanged || next.normalBalance !== before.normalBalance) {
          throw new UnprocessableEntityException('Tipe dan saldo normal akun yang sudah berjurnal tidak bisa diubah');
        }
        if (before.isPostable && !next.isPostable) {
          throw new UnprocessableEntityException('Akun yang sudah berjurnal tidak bisa dijadikan akun header');
        }
      }

      const usedBySystem = await this.usageCount(tx, id);
      if (usedBySystem > 0 && (!next.isActive || !next.isPostable || typeChanged)) {
        throw new UnprocessableEntityException(
          'Akun dipakai pemetaan akun atau kas/bank: tidak bisa dinonaktifkan, dijadikan header, atau diganti tipenya',
        );
      }

      const children = await tx.account.count({ where: { parentId: id, deletedAt: null } });
      if (children > 0 && next.isPostable) {
        throw new UnprocessableEntityException('Akun yang punya sub-akun harus menjadi akun header');
      }
      if (children > 0 && typeChanged) {
        throw new UnprocessableEntityException('Tipe akun yang punya sub-akun tidak bisa diubah');
      }

      if (next.parentId && (next.parentId !== before.parentId || typeChanged)) {
        await this.assertParent(tx, next.parentId, next.type, id);
      }

      const after = await tx.account.update({ where: { id }, data: { ...next, updatedById: actorId() } });
      await this.audit.record(tx, { action: 'UPDATE', entityType: 'Account', entityId: id, before, after });
      return this.findItem(tx, id);
    });
  }

  async remove(id: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const before = await this.findActive(tx, id);
      const journalLines = await tx.journalLine.count({ where: { accountId: id } });
      if (journalLines > 0) throw new ConflictException('Akun sudah berjurnal dan tidak bisa dihapus; nonaktifkan saja');
      if ((await this.usageCount(tx, id)) > 0) throw new ConflictException('Akun masih dipakai pemetaan akun atau kas/bank');
      const children = await tx.account.count({ where: { parentId: id, deletedAt: null } });
      if (children > 0) throw new ConflictException('Akun masih punya sub-akun');
      await tx.account.update({ where: { id }, data: { deletedAt: new Date(), updatedById: actorId() } });
      await this.audit.record(tx, { action: 'DELETE', entityType: 'Account', entityId: id, before });
    });
  }

  async listMappings(): Promise<AccountMappingItem[]> {
    const mappings = await this.prisma.accountMapping.findMany({
      include: { account: { select: { id: true, code: true, name: true, deletedAt: true } } },
    });
    return Object.values(AccountMappingKey).map((key) => {
      const account = mappings.find((m) => m.key === key)?.account;
      return { key, account: account && !account.deletedAt ? { id: account.id, code: account.code, name: account.name } : null };
    });
  }

  updateMapping(key: AccountMappingKey, accountId: string): Promise<AccountMappingItem> {
    return this.prisma.$transaction(async (tx) => {
      const account = await tx.account.findFirst({
        where: { id: accountId, deletedAt: null, isActive: true, isPostable: true },
        select: { id: true, code: true, name: true },
      });
      if (!account) throw new UnprocessableEntityException('Akun pemetaan harus akun posting yang aktif');
      const before = await tx.accountMapping.findUnique({ where: { key } });
      await tx.accountMapping.upsert({
        where: { key },
        update: { accountId, updatedById: actorId() },
        create: { key, accountId, updatedById: actorId() },
      });
      await this.audit.record(tx, {
        action: 'UPDATE',
        entityType: 'AccountMapping',
        entityId: key,
        before: before ? { accountId: before.accountId } : null,
        after: { accountId },
      });
      return { key, account };
    });
  }

  private async findActive(db: Db, id: string): Promise<Account> {
    const account = await db.account.findFirst({ where: { id, deletedAt: null } });
    if (!account) throw new NotFoundException('Akun tidak ditemukan');
    return account;
  }

  private async findItem(db: Db, id: string): Promise<AccountListItem> {
    return toItem(await db.account.findUniqueOrThrow({ where: { id }, select: ITEM_SELECT }));
  }

  private async assertCodeFree(db: Db, code: string): Promise<void> {
    const taken = await db.account.count({ where: { code, deletedAt: null } });
    if (taken > 0) throw new ConflictException(`Kode akun ${code} sudah dipakai`);
  }

  /** Jumlah pemakaian akun oleh pemetaan akun sistem dan kas/bank yang belum terhapus. */
  private async usageCount(db: Db, id: string): Promise<number> {
    const mappings = await db.accountMapping.count({ where: { accountId: id } });
    const cashBanks = await db.cashBankAccount.count({ where: { accountId: id, deletedAt: null } });
    return mappings + cashBanks;
  }

  private async assertParent(db: Db, parentId: string, type: AccountType, selfId?: string): Promise<void> {
    const parent = await db.account.findFirst({ where: { id: parentId, deletedAt: null } });
    if (!parent) throw new UnprocessableEntityException('Akun induk tidak ditemukan');
    if (parent.isPostable) throw new UnprocessableEntityException('Akun induk harus akun header (bukan akun posting)');
    if (parent.type !== type) throw new UnprocessableEntityException('Tipe akun induk harus sama');
    if (!selfId) return;
    let cursor: { id: string; parentId: string | null } | null = parent;
    for (let depth = 0; cursor && depth < MAX_TREE_DEPTH; depth += 1) {
      if (cursor.id === selfId) throw new UnprocessableEntityException('Akun induk tidak boleh akun itu sendiri atau sub-akunnya');
      cursor = cursor.parentId ? await db.account.findUnique({ where: { id: cursor.parentId }, select: { id: true, parentId: true } }) : null;
    }
  }
}
