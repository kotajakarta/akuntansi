import { InternalServerErrorException, UnprocessableEntityException } from '@nestjs/common';
import type { PrismaClient } from '../../src/generated/prisma/client';
import { Prisma } from '../../src/generated/prisma/client';
import { AuditService } from '../../src/core/audit/audit.service';
import { DocumentNumberService } from '../../src/core/numbering/document-number.service';
import { JournalPostingService, type JournalDraft } from '../../src/modules/accounting/journal-posting.service';
import { createTestPrisma, withRollback } from '../helpers/prisma-test-client';

const d = (v: string): Prisma.Decimal => new Prisma.Decimal(v);
const REF_ID = '00000000-0000-4000-8000-000000000001';

function draft(date: Date, amount: string): JournalDraft {
  return {
    date,
    source: 'STOCK_ADJUSTMENT',
    refId: REF_ID,
    refNumber: 'ADJ-TEST',
    lines: [
      { key: 'INVENTORY', debit: d(amount) },
      { key: 'INVENTORY_ADJUSTMENT', credit: d(amount) },
    ],
  };
}

async function captureError(fn: () => Promise<unknown>): Promise<unknown> {
  try {
    await fn();
  } catch (error: unknown) {
    return error;
  }
  throw new Error('diharapkan melempar error');
}

describe('JournalPostingService.post', () => {
  let prisma: PrismaClient;
  const service = new JournalPostingService(new DocumentNumberService(), new AuditService());
  const today = new Date();

  beforeAll(() => {
    prisma = createTestPrisma();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('jurnal seimbang tersimpan dengan nomor JV dan 2 baris ke akun INVENTORY & INVENTORY_ADJUSTMENT', async () => {
    await withRollback(prisma, async (tx) => {
      const entry = await service.post(tx, draft(today, '1234.565'));
      expect(entry?.number).toMatch(/^JV-\d{6}-\d{4}$/);
      expect(entry?.status).toBe('POSTED');
      const lines = await tx.journalLine.findMany({ where: { journalEntryId: entry?.id }, include: { account: true } });
      const byCode = Object.fromEntries(lines.map((l) => [l.account.code, [l.debit.toString(), l.credit.toString()]]));
      expect(byCode).toEqual({ '1-1400': ['1234.57', '0'], '5-2000': ['0', '1234.57'] });
      const audit = await tx.auditLog.count({ where: { entityType: 'JournalEntry', entityId: entry?.id, action: 'POST' } });
      expect(audit).toBe(1);
    });
  });

  it('tidak seimbang → InternalServerError', async () => {
    await withRollback(prisma, async (tx) => {
      const unbalanced: JournalDraft = {
        ...draft(today, '100'),
        lines: [
          { key: 'INVENTORY', debit: d('100') },
          { key: 'INVENTORY_ADJUSTMENT', credit: d('99.99') },
        ],
      };
      await expect(service.post(tx, unbalanced)).rejects.toBeInstanceOf(InternalServerErrorException);
    });
  });

  it('periode CLOSED → 422', async () => {
    await withRollback(prisma, async (tx) => {
      await tx.fiscalPeriod.upsert({
        where: { year_month: { year: 2001, month: 1 } },
        create: { year: 2001, month: 1, status: 'CLOSED' },
        update: { status: 'CLOSED' },
      });
      const error = await captureError(() => service.post(tx, draft(new Date('2001-01-15T00:00:00Z'), '10')));
      expect(error).toBeInstanceOf(UnprocessableEntityException);
      expect((error as Error).message).toBe('Periode fiskal 2001-01 sudah ditutup');
    });
  });

  it('periode belum ada → 422', async () => {
    await withRollback(prisma, async (tx) => {
      await tx.fiscalPeriod.deleteMany({ where: { year: 2002, month: 2 } });
      const error = await captureError(() => service.post(tx, draft(new Date('2002-02-10T00:00:00Z'), '10')));
      expect((error as Error).message).toBe('Periode fiskal 2002-02 belum dibuat');
    });
  });

  it('semua nominal 0 (setelah pembulatan) → null dan tidak ada journal_entries baru', async () => {
    await withRollback(prisma, async (tx) => {
      const before = await tx.journalEntry.count();
      expect(await service.post(tx, draft(today, '0.004'))).toBeNull();
      expect(await tx.journalEntry.count()).toBe(before);
    });
  });

  it('pemetaan ke akun non-postable → 422', async () => {
    await withRollback(prisma, async (tx) => {
      const parent = await tx.account.findFirstOrThrow({ where: { isPostable: false, deletedAt: null } });
      await tx.accountMapping.update({ where: { key: 'INVENTORY_ADJUSTMENT' }, data: { accountId: parent.id } });
      const error = await captureError(() => service.post(tx, draft(today, '10')));
      expect((error as Error).message).toBe('Pemetaan akun INVENTORY_ADJUSTMENT belum diatur atau tidak valid');
    });
  });

  it('baris dengan accountId akun Kas tersimpan', async () => {
    await withRollback(prisma, async (tx) => {
      const kas = await tx.account.findFirstOrThrow({ where: { code: '1-1100', deletedAt: null } });
      const entry = await service.post(tx, {
        date: today,
        source: 'PAYMENT',
        refId: REF_ID,
        refNumber: 'RCV-TEST',
        lines: [
          { accountId: kas.id, debit: d('500') },
          { key: 'AR', credit: d('500') },
        ],
      });
      const lines = await tx.journalLine.findMany({ where: { journalEntryId: entry?.id }, include: { account: true } });
      const byCode = Object.fromEntries(lines.map((l) => [l.account.code, [l.debit.toString(), l.credit.toString()]]));
      expect(byCode).toEqual({ '1-1100': ['500', '0'], '1-1300': ['0', '500'] });
    });
  });

  it('accountId akun induk non-postable → 422', async () => {
    await withRollback(prisma, async (tx) => {
      const parent = await tx.account.findFirstOrThrow({ where: { isPostable: false, deletedAt: null } });
      const error = await captureError(() =>
        service.post(tx, {
          date: today,
          source: 'PAYMENT',
          refId: REF_ID,
          refNumber: 'RCV-BAD',
          lines: [
            { accountId: parent.id, debit: d('100') },
            { key: 'AR', credit: d('100') },
          ],
        }),
      );
      expect(error).toBeInstanceOf(UnprocessableEntityException);
      expect((error as Error).message).toBe('Akun jurnal tidak valid');
    });
  });
});
