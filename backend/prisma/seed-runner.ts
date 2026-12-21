import argon2 from 'argon2';
import type { Prisma } from '../src/generated/prisma/client';
import type { AccountMappingKey, DocumentType } from '../src/generated/prisma/enums';
import { ACCOUNT_MAPPING_TEMPLATE } from './seed-data/account-mappings';
import { CASH_BANK_TEMPLATE } from './seed-data/cash-bank-accounts';
import { COA_TEMPLATE } from './seed-data/coa';
import { DOCUMENT_FORMAT_TEMPLATE } from './seed-data/document-formats';
import { PRICE_LIST_TEMPLATE } from './seed-data/price-lists';
import { TAX_RATE_TEMPLATE } from './seed-data/tax-rates';
import { UOM_TEMPLATE } from './seed-data/uoms';
import { WAREHOUSE_TEMPLATE } from './seed-data/warehouses';

export type SeedAdmin = { username: string; email: string; password: string };

export type SeedSummary = {
  accounts: number;
  taxRates: number;
  uoms: number;
  warehouses: number;
  priceLists: number;
  documentFormats: number;
  fiscalPeriods: number;
  cashBankAccounts: number;
  adminCreated: boolean;
};

const MIN_PASSWORD_LENGTH = 12;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DEFAULT_COMPANY_NAME = 'Nama Perusahaan Anda';
const SAMPLE_CATEGORY = { code: 'UMUM', name: 'Umum' } as const;

/**
 * Membaca kredensial admin awal dari env. Pesan error hanya menyebut nama
 * variabel, tidak pernah nilainya.
 */
export function readSeedAdminEnv(env: NodeJS.ProcessEnv): SeedAdmin {
  const username = env.SEED_ADMIN_USERNAME?.trim() || 'superadmin';
  const email = env.SEED_ADMIN_EMAIL?.trim() ?? '';
  const password = env.SEED_ADMIN_PASSWORD ?? '';

  if (!EMAIL_PATTERN.test(email)) {
    throw new Error('SEED_ADMIN_EMAIL wajib diisi dengan alamat email yang valid');
  }
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`SEED_ADMIN_PASSWORD wajib diisi, minimal ${MIN_PASSWORD_LENGTH} karakter`);
  }
  return { username, email, password };
}

/**
 * Seed idempoten: membuat data awal yang belum ada, tanpa menimpa data yang
 * sudah diubah pembeli. Dijalankan di dalam transaksi oleh pemanggil.
 */
export async function runSeed(db: Prisma.TransactionClient, admin: SeedAdmin, now: Date): Promise<SeedSummary> {
  const taxRateIds = await seedTaxRates(db);
  await seedCompanySetting(db, taxRateIds);
  await seedAccounts(db);
  await seedAccountMappings(db);
  await seedCashBankAccounts(db);
  await seedDocumentFormats(db);
  await seedByCode(db.uom, UOM_TEMPLATE);
  await seedByCode(db.warehouse, WAREHOUSE_TEMPLATE);
  await seedByCode(db.priceList, PRICE_LIST_TEMPLATE);
  await seedByCode(db.category, [SAMPLE_CATEGORY]);
  await seedFiscalPeriods(db, now.getUTCFullYear());
  const adminCreated = await seedAdmin(db, admin);

  return {
    accounts: await db.account.count({ where: { deletedAt: null } }),
    taxRates: await db.taxRate.count(),
    uoms: await db.uom.count({ where: { deletedAt: null } }),
    warehouses: await db.warehouse.count({ where: { deletedAt: null } }),
    priceLists: await db.priceList.count({ where: { deletedAt: null } }),
    documentFormats: await db.documentNumberFormat.count(),
    fiscalPeriods: await db.fiscalPeriod.count(),
    cashBankAccounts: await db.cashBankAccount.count({ where: { deletedAt: null } }),
    adminCreated,
  };
}

async function seedTaxRates(db: Prisma.TransactionClient): Promise<Map<string, string>> {
  const ids = new Map<string, string>();
  for (const rate of TAX_RATE_TEMPLATE) {
    const row = await db.taxRate.upsert({
      where: { code: rate.code },
      update: {},
      create: {
        code: rate.code,
        name: rate.name,
        ratePercent: rate.ratePercent,
        dppNumerator: rate.dppNumerator,
        dppDenominator: rate.dppDenominator,
        validFrom: new Date(`${rate.validFrom}T00:00:00Z`),
        validTo: rate.validTo === null ? null : new Date(`${rate.validTo}T00:00:00Z`),
        isActive: rate.isActive,
      },
    });
    ids.set(rate.code, row.id);
  }
  return ids;
}

async function seedCompanySetting(db: Prisma.TransactionClient, taxRateIds: Map<string, string>): Promise<void> {
  const defaultRate = TAX_RATE_TEMPLATE.find((rate) => rate.isDefault);
  await db.companySetting.upsert({
    where: { id: 1 },
    update: {},
    create: {
      id: 1,
      name: DEFAULT_COMPANY_NAME,
      defaultTaxRateId: defaultRate ? (taxRateIds.get(defaultRate.code) ?? null) : null,
    },
  });
}

async function seedAccounts(db: Prisma.TransactionClient): Promise<void> {
  const idByCode = new Map<string, string>();
  // COA_TEMPLATE tersusun induk lebih dulu, sehingga parentId selalu sudah ada.
  for (const account of COA_TEMPLATE) {
    const existing = await db.account.findFirst({ where: { code: account.code, deletedAt: null } });
    if (existing) {
      idByCode.set(account.code, existing.id);
      continue;
    }
    const parentId = account.parentCode === null ? null : idByCode.get(account.parentCode);
    if (parentId === undefined) {
      throw new Error(`Akun induk ${account.parentCode ?? ''} untuk ${account.code} tidak ditemukan`);
    }
    const created = await db.account.create({
      data: {
        code: account.code,
        name: account.name,
        type: account.type,
        normalBalance: account.normalBalance,
        parentId,
        isPostable: account.isPostable,
        isSystem: true,
      },
    });
    idByCode.set(account.code, created.id);
  }
}

async function seedAccountMappings(db: Prisma.TransactionClient): Promise<void> {
  const entries = Object.entries(ACCOUNT_MAPPING_TEMPLATE) as [AccountMappingKey, string][];
  for (const [key, code] of entries) {
    const account = await db.account.findFirstOrThrow({ where: { code, deletedAt: null } });
    await db.accountMapping.upsert({ where: { key }, update: {}, create: { key, accountId: account.id } });
  }
}

async function seedCashBankAccounts(db: Prisma.TransactionClient): Promise<void> {
  for (const item of CASH_BANK_TEMPLATE) {
    const existing = await db.cashBankAccount.findFirst({ where: { code: item.code, deletedAt: null } });
    if (existing) continue;
    const account = await db.account.findFirstOrThrow({ where: { code: item.accountCode, deletedAt: null } });
    await db.cashBankAccount.create({ data: { code: item.code, name: item.name, accountId: account.id } });
  }
}

async function seedDocumentFormats(db: Prisma.TransactionClient): Promise<void> {
  const entries = Object.entries(DOCUMENT_FORMAT_TEMPLATE) as [DocumentType, string][];
  for (const [docType, prefix] of entries) {
    await db.documentNumberFormat.upsert({ where: { docType }, update: {}, create: { docType, prefix } });
  }
}

type CodeDelegate<T> = {
  findFirst(args: { where: { code: string; deletedAt: null } }): Promise<unknown>;
  create(args: { data: T }): Promise<unknown>;
};

async function seedByCode<T extends { code: string }>(delegate: CodeDelegate<T>, rows: readonly T[]): Promise<void> {
  for (const row of rows) {
    const existing = await delegate.findFirst({ where: { code: row.code, deletedAt: null } });
    if (!existing) {
      await delegate.create({ data: { ...row } });
    }
  }
}

async function seedFiscalPeriods(db: Prisma.TransactionClient, year: number): Promise<void> {
  for (let month = 1; month <= 12; month += 1) {
    await db.fiscalPeriod.upsert({
      where: { year_month: { year, month } },
      update: {},
      create: { year, month },
    });
  }
}

async function seedAdmin(db: Prisma.TransactionClient, admin: SeedAdmin): Promise<boolean> {
  const existing = await db.user.findFirst({ where: { roles: { has: 'SUPER_ADMIN' }, deletedAt: null } });
  if (existing) {
    return false;
  }
  const passwordHash = await argon2.hash(admin.password, { type: argon2.argon2id });
  await db.user.create({
    data: {
      username: admin.username,
      email: admin.email,
      fullName: 'Super Admin',
      passwordHash,
      roles: ['SUPER_ADMIN'],
    },
  });
  return true;
}
