import { Injectable, InternalServerErrorException, UnprocessableEntityException } from '@nestjs/common';
import { roundMoney } from '../../common/validation/decimal';
import { Prisma, type JournalEntry } from '../../generated/prisma/client';
import type { AccountMappingKey, JournalSource } from '../../generated/prisma/enums';
import { AuditService } from '../../core/audit/audit.service';
import { DocumentNumberService } from '../../core/numbering/document-number.service';
import { periodOf } from '../../core/numbering/period';
import { RequestContext } from '../../core/request-context/request-context';

export type JournalLineDraft = ({ key: AccountMappingKey } | { accountId: string }) & {
  debit?: Prisma.Decimal;
  credit?: Prisma.Decimal;
  description?: string;
};

export type JournalDraft = {
  date: Date;
  source: JournalSource;
  refId: string;
  refNumber: string;
  notes?: string;
  lines: readonly JournalLineDraft[];
};

const ZERO = new Prisma.Decimal(0);
const DEFAULT_TIMEZONE = 'Asia/Jakarta';

/**
 * Posting jurnal otomatis dari dokumen sumber. Dipanggil di dalam transaksi dokumen,
 * sehingga gagal posting (periode tutup, pemetaan akun) membatalkan seluruh dokumen.
 */
@Injectable()
export class JournalPostingService {
  constructor(
    private readonly numbering: DocumentNumberService,
    private readonly audit: AuditService,
  ) {}

  async post(tx: Prisma.TransactionClient, draft: JournalDraft): Promise<JournalEntry | null> {
    const lines = draft.lines
      .map((line) => ({ ...line, debit: roundMoney(line.debit ?? ZERO), credit: roundMoney(line.credit ?? ZERO) }))
      .filter((line) => !line.debit.isZero() || !line.credit.isZero());
    if (lines.length === 0) return null;

    for (const line of lines) {
      if (line.debit.isNeg() || line.credit.isNeg() || (!line.debit.isZero() && !line.credit.isZero())) {
        throw new InternalServerErrorException('Baris jurnal harus tepat satu sisi bernilai positif');
      }
    }
    const totalDebit = lines.reduce((sum, line) => sum.add(line.debit), ZERO);
    const totalCredit = lines.reduce((sum, line) => sum.add(line.credit), ZERO);
    if (!totalDebit.eq(totalCredit)) throw new InternalServerErrorException('Jurnal tidak seimbang');

    const fiscalPeriodId = await this.lockOpenPeriod(tx, draft.date);
    const keys = [...new Set(lines.filter((l): l is Extract<typeof l, { key: AccountMappingKey }> => 'key' in l).map((l) => l.key))];
    const directIds = [...new Set(lines.filter((l): l is Extract<typeof l, { accountId: string }> => 'accountId' in l).map((l) => l.accountId))];
    const mappedAccounts = keys.length > 0 ? await this.resolveMappedAccounts(tx, keys) : new Map<AccountMappingKey, string>();
    if (directIds.length > 0) await this.assertDirectAccounts(tx, directIds);
    const number = await this.numbering.next(tx, 'JOURNAL', draft.date);
    const actorId = RequestContext.get()?.userId ?? null;

    const entry = await tx.journalEntry.create({
      data: {
        number,
        date: draft.date,
        notes: draft.notes,
        source: draft.source,
        refId: draft.refId,
        refNumber: draft.refNumber,
        fiscalPeriodId,
        createdById: actorId,
        updatedById: actorId,
        lines: {
          create: lines.map((line) => ({
            accountId: 'accountId' in line ? line.accountId : (mappedAccounts.get(line.key) as string),
            debit: line.debit,
            credit: line.credit,
            description: line.description,
          })),
        },
      },
      include: { lines: true },
    });
    await this.audit.record(tx, { action: 'POST', entityType: 'JournalEntry', entityId: entry.id, after: entry });
    return entry;
  }

  /** Periode harus ada dan OPEN; FOR SHARE agar penutupan periode menunggu transaksi ini. */
  private async lockOpenPeriod(tx: Prisma.TransactionClient, date: Date): Promise<string> {
    const setting = await tx.companySetting.findUnique({ where: { id: 1 }, select: { timezone: true } });
    const period = periodOf(date, setting?.timezone ?? DEFAULT_TIMEZONE);
    const year = Number(period.slice(0, 4));
    const month = Number(period.slice(4, 6));
    const label = `${period.slice(0, 4)}-${period.slice(4, 6)}`;
    const rows = await tx.$queryRaw<{ id: string; status: string }[]>`
      SELECT "id", "status"::text AS "status" FROM "fiscal_periods"
      WHERE "year" = ${year} AND "month" = ${month}
      FOR SHARE`;
    const row = rows[0];
    if (!row) throw new UnprocessableEntityException(`Periode fiskal ${label} belum dibuat`);
    if (row.status !== 'OPEN') throw new UnprocessableEntityException(`Periode fiskal ${label} sudah ditutup`);
    return row.id;
  }

  private async resolveMappedAccounts(tx: Prisma.TransactionClient, keys: AccountMappingKey[]): Promise<Map<AccountMappingKey, string>> {
    const mappings = await tx.accountMapping.findMany({ where: { key: { in: keys } }, include: { account: true } });
    const result = new Map<AccountMappingKey, string>();
    for (const key of keys) {
      const account = mappings.find((m) => m.key === key)?.account;
      if (!account || !account.isActive || !account.isPostable || account.deletedAt) {
        throw new UnprocessableEntityException(`Pemetaan akun ${key} belum diatur atau tidak valid`);
      }
      result.set(key, account.id);
    }
    return result;
  }

  private async assertDirectAccounts(tx: Prisma.TransactionClient, ids: string[]): Promise<void> {
    const accounts = await tx.account.findMany({
      where: { id: { in: ids }, deletedAt: null, isActive: true, isPostable: true },
      select: { id: true },
    });
    if (accounts.length !== ids.length) throw new UnprocessableEntityException('Akun jurnal tidak valid');
  }
}
