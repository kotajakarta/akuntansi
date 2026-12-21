# Fase 1 — Struktur Repo, Skema Prisma, Migrasi & Seed: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (inline, sesuai CLAUDE.md global — tanpa subagent) to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Menyediakan fondasi data Mini-ERP: workspace npm, `schema.prisma` lengkap untuk semua domain, migrasi yang sudah diterapkan ke DB `.env` (termasuk pengaman tingkat DB), ERD, dan seed idempoten.

**Architecture:** Repo npm workspaces (`backend/`, `frontend/` menyusul di Fase 5). Fase 1 hanya menyentuh `backend/prisma`, `backend/src/generated`, `backend/test`, dan `docs/erd.md`. Migrasi dibuat dengan `prisma migrate diff` lalu diterapkan dengan `prisma migrate deploy`, karena role DB tidak punya CREATEDB untuk shadow database. Pengaman yang tidak bisa diekspresikan Prisma (CHECK, trigger immutability, partial unique index) ditulis sebagai migrasi SQL mentah.

**Tech Stack:** Node 24, npm 11, TypeScript `~6.0` (bukan 7: ts-jest butuh `<7`, NestJS CLI memakai `~6.0`), Prisma `7.10.1` + `@prisma/adapter-pg` `7.10.1` (8.x masih RC), PostgreSQL 16, Jest 30 + ts-jest 29, argon2, dotenv-cli, tsx.

**Spec:** `docs/superpowers/specs/2026-12-21-mini-erp-design.md` (rev.3, disetujui)

## Global Constraints

- Hanya satu database: `DATABASE_URL` di `.env` di root repo. Jangan membuat DB atau schema baru (role tidak punya hak), jangan menyalin kredensial ke file lain yang ter-commit.
- **DILARANG** `TRUNCATE`, `DROP`, `prisma migrate reset`, `db push --force-reset`. Sebelum migrasi pertama, periksa DB masih 0 tabel; jika ada data → hentikan dan laporkan.
- `prisma migrate dev` tidak dipakai. Migrasi = `migrate diff` (schema→schema, atau `--from-empty`) + `migrate deploy`.
- Test DB hanya jalan bila `ALLOW_E2E_ON_DB=true`; test DB Fase 1 wajib di dalam transaksi yang di-rollback (tanpa residu).
- PK `String @id @default(uuid()) @db.Uuid`. Uang `Decimal @db.Decimal(18,2)`, kuantitas `Decimal @db.Decimal(18,4)`, harga satuan/HPP/faktor konversi `Decimal @db.Decimal(19,4)`. Tidak ada `Float` untuk uang/qty.
- Entitas utama (master + header dokumen) memiliki `createdAt DateTime @default(now())`, `updatedAt DateTime @updatedAt`, `deletedAt DateTime?`, `createdById String? @db.Uuid`, `updatedById String? @db.Uuid` (tanpa relasi FK, keputusan builder agar skema tidak meledak relasi; integritas dijamin service).
- Nama model PascalCase tunggal, tabel `@@map` snake_case jamak, kolom `@map` snake_case.
- Tanpa `any`; fungsi diekspor bertipe return eksplisit. Password seed via env `SEED_ADMIN_PASSWORD` (min 12 karakter), hash argon2id.
- Commit per task, pesan diakhiri `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Soft-deleted SKU dipakai ulang** — membuat produk baru dengan SKU milik produk yang sudah di-soft-delete harus berhasil; dua produk aktif dengan SKU sama harus ditolak. → test di Task 4.
2. **Stok minus / reserved melebihi on-hand lewat SQL langsung** — harus ditolak DB walau aplikasi kebobolan. → test di Task 4.
3. **Mengedit kartu stok atau jurnal yang sudah ada** — UPDATE/DELETE pada `stock_movements` dan `journal_lines` harus ditolak. → test di Task 4.
4. **Seed dijalankan ulang** (mis. saat upgrade versi produk di klien) — tidak boleh menggandakan akun, tarif, gudang, atau menimpa pengaturan perusahaan yang sudah diisi pembeli. → test di Task 6.
5. **Pemetaan akun menunjuk akun header** — jurnal ke akun non-postable akan merusak laporan; setiap `AccountMappingKey` harus menunjuk akun `isPostable = true`. → test di Task 5.

---

### Task 1: Workspace, konfigurasi Prisma 7, dan harness test

**Files:**
- Create: `package.json` (root, `"workspaces": ["backend"]`, `"private": true`)
- Create: `.env.example` (kunci: `DATABASE_URL`, `SEED_ADMIN_USERNAME`, `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`, `ALLOW_E2E_ON_DB`; nilai contoh, tanpa rahasia asli)
- Create: `backend/package.json`, `backend/tsconfig.json`, `backend/jest.config.ts`, `backend/prisma.config.ts`
- Create: `backend/test/helpers/db-guard.ts`, `backend/test/helpers/prisma-test-client.ts`, `backend/test/setup-env.ts`
- Test: `backend/test/helpers/db-guard.spec.ts`

**Interfaces:**
- Produces:
  - `assertDbTestAllowed(env: NodeJS.ProcessEnv): void` — throw `Error('ALLOW_E2E_ON_DB must be "true" to run DB tests')` bila `env.ALLOW_E2E_ON_DB !== 'true'`.
  - `createTestPrisma(): PrismaClient` — memakai `PrismaPg` adapter dengan `process.env.DATABASE_URL`.
  - `withRollback(prisma: PrismaClient, fn: (tx: Prisma.TransactionClient) => Promise<void>): Promise<void>` — menjalankan `fn` di `$transaction`, lalu selalu rollback (lempar `RollbackSignal` internal dan menelannya; error lain diteruskan).
  - npm scripts di `backend/package.json`: `prisma` (= `dotenv -e ../.env -- prisma`), `db:generate`, `db:deploy` (`migrate deploy`), `db:seed` (`tsx prisma/seed.ts` via dotenv), `test` (unit, tanpa DB), `test:db` (`ALLOW_E2E_ON_DB=true jest -c jest.config.ts --selectProjects db`), `typecheck` (`tsc --noEmit`).

- [ ] **Step 1:** Pastikan DB kosong: jalankan query `select count(*) from information_schema.tables where table_schema='public'` (lewat skrip pengecekan koneksi lokal yang membaca `.env`). Expected: `tables: '0'`. Jika bukan 0 → STOP, laporkan.
- [ ] **Step 2:** Buat `package.json` root + `backend/package.json`; install di `backend` (via workspace): `prisma@7.10.1`, `@prisma/client@7.10.1`, `@prisma/adapter-pg@7.10.1`, `pg`, `argon2`; dev: `typescript@~6.0`, `@types/node`, `@types/pg`, `jest@30`, `ts-jest@29`, `@types/jest`, `dotenv`, `dotenv-cli`, `tsx`. Lalu `npm audit --omit=dev`. Expected: 0 High/Critical.
- [ ] **Step 3:** `backend/prisma.config.ts`: `schema: 'prisma/schema.prisma'`, `migrations.path: 'prisma/migrations'`, `migrations.seed: 'tsx prisma/seed.ts'`, `datasource.url: env('DATABASE_URL')`; load env dengan `dotenv` path `../.env`. `tsconfig`: `strict: true`, `module/moduleResolution: node16`, `target: ES2023`. `jest.config.ts`: dua project — `unit` (`test/**/*.spec.ts`, kecuali `*.db-spec.ts`) dan `db` (`test/**/*.db-spec.ts`, `setupFiles: ['<rootDir>/test/setup-env.ts']`).
- [ ] **Step 4: Write the failing test** `db-guard.spec.ts`:

```ts
it('menolak bila ALLOW_E2E_ON_DB tidak "true"', () => {
  expect(() => assertDbTestAllowed({})).toThrow('ALLOW_E2E_ON_DB must be "true"');
  expect(() => assertDbTestAllowed({ ALLOW_E2E_ON_DB: '1' })).toThrow();
});
it('mengizinkan bila "true"', () => {
  expect(() => assertDbTestAllowed({ ALLOW_E2E_ON_DB: 'true' })).not.toThrow();
});
```
- [ ] **Step 5:** `npm test -w backend -- db-guard` → FAIL (modul tidak ada).
- [ ] **Step 6:** Implement `db-guard.ts`; `setup-env.ts` memuat `../.env` lalu memanggil `assertDbTestAllowed(process.env)`.
- [ ] **Step 7:** `npm test -w backend -- db-guard` → PASS; `npm run typecheck -w backend` → tanpa error.
- [ ] **Step 8: Commit** `chore: workspace npm, prisma 7 config, harness test`.

---

### Task 2: Skema — identitas, pengaturan, audit, penomoran, master data

**Files:**
- Create: `backend/prisma/schema.prisma`

**Interfaces:**
- Produces (dipakai Task 3–6 dan Fase 2–4): generator `prisma-client`, `output = "../src/generated/prisma"`, `moduleFormat = "cjs"`; datasource `postgresql` (tanpa `url`, diambil dari config). Model & enum berikut.

Enum:
- `Role`: `SUPER_ADMIN MANAGER PURCHASING WAREHOUSE SALES FINANCE`
- `AppEnvironment`: `DEVELOPMENT PRODUCTION`
- `WarehouseType`: `NORMAL DAMAGED`
- `TaxIdType`: `NPWP NIK PASPOR LAINNYA`
- `DocumentType`: `PURCHASE_ORDER GOODS_RECEIPT SUPPLIER_BILL SALES_ORDER DELIVERY_ORDER SALES_INVOICE SALES_RETURN STOCK_ADJUSTMENT STOCK_TRANSFER PAYMENT_IN PAYMENT_OUT JOURNAL`

Model (kolom audit standar = 5 kolom di Global Constraints, disingkat "+audit"):
- `CompanySetting`: `id Int @id @default(1)`, `name`, `legalName?`, `logoPath?`, `address?`, `city?`, `province?`, `postalCode?`, `phone?`, `email?`, `website?`, `npwp? (16)`, `nitku? (22)`, `isPkp Boolean @default(false)`, `bankName?`, `bankAccountNumber?`, `bankAccountName?`, `signatoryName?`, `signatoryTitle?`, `invoiceFooter?`, `timezone @default("Asia/Jakarta")`, `environment AppEnvironment @default(DEVELOPMENT)`, `defaultTaxRateId? → TaxRate`, `poApprovalThreshold Decimal(18,2) @default(0)`, `createdAt`, `updatedAt`, `updatedById?`.
- `User`: `username @unique`, `email @unique`, `fullName`, `passwordHash`, `roles Role[]`, `isActive @default(true)`, `lastLoginAt?`, `failedLoginCount Int @default(0)`, `lockedUntil?`, +audit.
- `RefreshToken`: `userId → User`, `tokenHash @unique`, `familyId @db.Uuid`, `expiresAt`, `revokedAt?`, `replacedById?`, `createdAt`, `userAgent?`, `ipAddress?`; `@@index([userId])`, `@@index([familyId])`.
- `AuditLog`: `actorId? @db.Uuid`, `action String` (mis. `CREATE`, `UPDATE`, `APPROVE`, `CANCEL`, `POST`), `entityType`, `entityId`, `before Json?`, `after Json?`, `ipAddress?`, `userAgent?`, `createdAt`; `@@index([entityType, entityId])`, `@@index([createdAt])`. Tanpa `updatedAt`/`deletedAt` (append-only).
- `DocumentNumberFormat`: `docType DocumentType @id`, `prefix`, `padding Int @default(4)`, `updatedAt`.
- `DocumentSequence`: `docType DocumentType`, `period String` (`YYYYMM`), `lastNumber Int @default(0)`; `@@id([docType, period])`.
- `Category`: `code`, `name`, `parentId? → Category`, `isActive`, +audit.
- `Uom`: `code`, `name`, +audit.
- `Warehouse`: `code`, `name`, `type WarehouseType @default(NORMAL)`, `address?`, `isActive`, +audit.
- `Product`: `sku`, `barcode?`, `name`, `description?`, `categoryId? → Category`, `baseUomId → Uom`, `avgCost Decimal(19,4) @default(0)`, `sellPrice Decimal(19,4) @default(0)`, `minStock Decimal(18,4) @default(0)`, `taxable @default(true)`, `isActive`, +audit.
- `ProductUom`: `productId → Product`, `uomId → Uom`, `conversionFactor Decimal(19,4)`, `barcode?`, `isDefaultPurchase @default(false)`, `isDefaultSales @default(false)`, `createdAt`; `@@unique([productId, uomId])`.
- `PriceList`: `code`, `name`, `validFrom?`, `validTo?`, `isActive`, +audit.
- `PriceListItem`: `priceListId → PriceList`, `productId → Product`, `uomId → Uom`, `minQty Decimal(18,4) @default(1)`, `price Decimal(19,4)`; `@@unique([priceListId, productId, uomId, minQty])`.
- `Supplier`: `code`, `name`, `address?`, `city?`, `phone?`, `email?`, `contactPerson?`, `taxIdType?`, `taxIdNumber?`, `nitku?`, `isPkp @default(false)`, `paymentTermDays Int @default(0)`, `isActive`, +audit.
- `Customer`: semua kolom `Supplier` + `creditLimit Decimal(18,2) @default(0)`, `priceListId? → PriceList`.

Catatan keunikan: `sku`, dan `code` pada Category/Uom/Warehouse/PriceList/Supplier/Customer **tidak** diberi `@unique` di Prisma; keunikannya lewat partial unique index SQL di Task 4 (beri `@@index([sku])` / `@@index([code])` biasa).

- [ ] **Step 1:** Tulis model & enum di atas ke `schema.prisma`.
- [ ] **Step 2:** `npm run prisma -w backend -- validate` → `The schema ... is valid`.
- [ ] **Step 3:** `npm run prisma -w backend -- format` lalu `npm run db:generate -w backend` → client tergenerate di `backend/src/generated/prisma` (tambahkan path ini ke `.gitignore`).
- [ ] **Step 4: Commit** `feat(db): skema identitas, pengaturan, audit, penomoran, master data`.

---

### Task 3: Skema — inventory, purchasing, sales, finance, pajak, akuntansi + ERD

**Files:**
- Modify: `backend/prisma/schema.prisma`
- Create: `docs/erd.md`

**Interfaces:**
- Consumes: model Task 2.
- Produces: enum & model berikut.

Enum:
- `StockMovementType`: `IN OUT ADJUSTMENT TRANSFER_OUT TRANSFER_IN RESERVE RELEASE`
- `StockRefType`: `OPENING GOODS_RECEIPT SALES_ORDER DELIVERY_ORDER SALES_RETURN STOCK_ADJUSTMENT STOCK_TRANSFER`
- `PurchaseOrderStatus`: `DRAFT SUBMITTED APPROVED PARTIALLY_RECEIVED RECEIVED CANCELLED`
- `SalesOrderStatus`: `DRAFT CONFIRMED PARTIALLY_SHIPPED SHIPPED COMPLETED CANCELLED`
- `ApprovalStatus` (adjustment): `DRAFT SUBMITTED APPROVED REJECTED CANCELLED`
- `TransferStatus`: `DRAFT IN_TRANSIT RECEIVED CANCELLED`
- `PostingStatus` (GRN, DO, bill, invoice, return, payment): `DRAFT POSTED CANCELLED`
- `PaymentStatus`: `UNPAID PARTIAL PAID`
- `ReturnCondition`: `GOOD DAMAGED`
- `PaymentDirection`: `IN OUT`
- `AccountType`: `ASSET LIABILITY EQUITY REVENUE EXPENSE`
- `NormalBalance`: `DEBIT CREDIT`
- `PeriodStatus`: `OPEN CLOSED`
- `JournalStatus`: `POSTED REVERSED`
- `JournalSource`: `MANUAL OPENING GOODS_RECEIPT SUPPLIER_BILL DELIVERY_ORDER SALES_INVOICE SALES_RETURN PAYMENT STOCK_ADJUSTMENT`
- `AccountMappingKey`: `INVENTORY GRNI AP AR SALES SALES_DISCOUNT SALES_RETURN COGS PPN_IN PPN_OUT INVENTORY_ADJUSTMENT ROUNDING`

Pola baris dokumen yang memakai satuan (disingkat "+uomLine"): `productId → Product`, `uomId → Uom`, `conversionFactor Decimal(19,4)`, `qty Decimal(18,4)`, `baseQty Decimal(18,4)`.
Pola nilai pajak baris (disingkat "+taxLine"): `unitPrice Decimal(19,4)`, `discountPercent Decimal(5,2) @default(0)`, `discountAmount Decimal(18,2) @default(0)`, `taxRateId? → TaxRate`, `taxRatePercent Decimal(5,2) @default(0)`, `dppNumerator Int @default(1)`, `dppDenominator Int @default(1)`, `lineSubtotal`, `dppAmount`, `taxAmount`, `lineTotal` (semua `Decimal(18,2)`).
Pola header dokumen (disingkat "+docHeader"): `number String`, `date DateTime @db.Date`, `notes?`, +audit; nomor unik via `@@unique([number])` (nomor tidak pernah dipakai ulang, jadi unique biasa cukup).

Model:
- `StockBalance`: `productId`, `warehouseId`, `qtyOnHand Decimal(18,4) @default(0)`, `qtyReserved Decimal(18,4) @default(0)`, `updatedAt`; `@@unique([productId, warehouseId])`.
- `StockMovement` (append-only, hanya `createdAt`, `createdById?`): `productId`, `warehouseId`, `type StockMovementType`, `qtyChange Decimal(18,4)`, `qtyOnHandAfter`, `qtyReservedAfter`, `unitCost Decimal(19,4)`, `totalCost Decimal(18,2)`, `avgCostAfter Decimal(19,4)`, `refType StockRefType`, `refId @db.Uuid`, `refNumber`, `movementDate DateTime`; `@@index([productId, warehouseId, createdAt])`, `@@index([refType, refId])`.
- `StockAdjustment` (+docHeader, `warehouseId`, `status ApprovalStatus`, `reason`, `approvedById?`, `approvedAt?`) + `StockAdjustmentLine` (`productId`, `systemQty`, `countedQty`, `differenceQty`, `unitCost Decimal(19,4)`).
- `StockTransfer` (+docHeader, `fromWarehouseId`, `toWarehouseId`, `status TransferStatus`, `shippedAt?`, `receivedAt?`) + `StockTransferLine` (+uomLine).
- `PurchaseOrder` (+docHeader, `supplierId`, `warehouseId`, `status PurchaseOrderStatus`, `expectedDate?`, `paymentTermDays`, `subtotal`, `discountTotal`, `dppTotal`, `taxTotal`, `grandTotal`, `submittedAt?`, `approvedById?`, `approvedAt?`, `cancelledAt?`, `cancelReason?`) + `PurchaseOrderLine` (+uomLine, +taxLine, `receivedBaseQty Decimal(18,4) @default(0)`).
- `GoodsReceipt` (+docHeader, `purchaseOrderId`, `warehouseId`, `status PostingStatus`, `supplierDeliveryNo?`, `postedAt?`) + `GoodsReceiptLine` (+uomLine, `purchaseOrderLineId`, `unitCost Decimal(19,4)` per satuan dasar, `billedBaseQty Decimal(18,4) @default(0)`).
- `SupplierBill` (+docHeader, `supplierId`, `purchaseOrderId?`, `supplierInvoiceNo`, `taxInvoiceNo?`, `dueDate`, `status PostingStatus`, `paymentStatus PaymentStatus @default(UNPAID)`, `subtotal`, `discountTotal`, `dppTotal`, `taxTotal`, `grandTotal`, `paidAmount Decimal(18,2) @default(0)`) + `SupplierBillLine` (+uomLine, +taxLine, `goodsReceiptLineId?`).
- `SalesOrder` (+docHeader, `customerId`, `warehouseId`, `status SalesOrderStatus`, `priceListId?`, `paymentTermDays`, totals seperti PO, `confirmedAt?`, `cancelledAt?`, `cancelReason?`) + `SalesOrderLine` (+uomLine, +taxLine, `shippedBaseQty @default(0)`, `reservedBaseQty @default(0)`).
- `DeliveryOrder` (+docHeader, `salesOrderId`, `warehouseId`, `status PostingStatus`, `shippingAddress?`, `vehicleNo?`, `driverName?`, `postedAt?`) + `DeliveryOrderLine` (+uomLine, `salesOrderLineId`, `unitCost Decimal(19,4)` dibekukan saat posting, `invoicedBaseQty @default(0)`).
- `SalesInvoice` (+docHeader, `customerId`, `salesOrderId?`, `dueDate`, `status PostingStatus`, `paymentStatus`, `headerDiscountAmount Decimal(18,2) @default(0)`, totals, `paidAmount @default(0)`, `taxInvoiceNo?`, `taxInvoiceDate?`) + `SalesInvoiceLine` (+uomLine, +taxLine, `deliveryOrderLineId?`).
- `SalesReturn` (+docHeader, `customerId`, `salesInvoiceId`, `status PostingStatus`, `reason`, totals) + `SalesReturnLine` (+uomLine, +taxLine, `salesInvoiceLineId`, `condition ReturnCondition`, `warehouseId`, `unitCost Decimal(19,4)`).
- `CashBankAccount`: `code`, `name`, `accountId → Account`, `bankName?`, `accountNumber?`, `isActive`, +audit.
- `Payment` (+docHeader, `direction PaymentDirection`, `cashBankAccountId`, `supplierId?`, `customerId?`, `amount Decimal(18,2)`, `status PostingStatus`, `reference?`) + `PaymentAllocation` (`paymentId`, `supplierBillId?`, `salesInvoiceId?`, `amount Decimal(18,2)`).
- `TaxRate`: `code @unique`, `name`, `ratePercent Decimal(5,2)`, `dppNumerator Int`, `dppDenominator Int`, `validFrom DateTime @db.Date`, `validTo DateTime? @db.Date`, `isActive`, +audit.
- `Account`: `code`, `name`, `type AccountType`, `normalBalance NormalBalance`, `parentId? → Account`, `isPostable Boolean`, `isActive`, `isSystem Boolean @default(false)`, +audit.
- `AccountMapping`: `key AccountMappingKey @id`, `accountId → Account`, `updatedAt`, `updatedById?`.
- `FiscalPeriod`: `year Int`, `month Int`, `status PeriodStatus @default(OPEN)`, `closedAt?`, `closedById?`; `@@unique([year, month])`.
- `JournalEntry` (+docHeader, `source JournalSource`, `refId? @db.Uuid`, `refNumber?`, `status JournalStatus @default(POSTED)`, `reversalOfId? → JournalEntry`, `fiscalPeriodId → FiscalPeriod`) + `JournalLine` (append-only: `journalEntryId`, `accountId`, `debit Decimal(18,2) @default(0)`, `credit Decimal(18,2) @default(0)`, `description?`, `createdAt`).

- [ ] **Step 1:** Tambahkan enum & model ke `schema.prisma` (relasi balik ditambahkan otomatis oleh `prisma format`, beri nama relasi eksplisit bila satu model punya >1 relasi ke model yang sama, mis. transfer `fromWarehouse`/`toWarehouse`).
- [ ] **Step 2:** `npm run prisma -w backend -- validate` → valid; `npm run db:generate -w backend` → sukses; `npm run typecheck -w backend` → tanpa error.
- [ ] **Step 3:** Tulis `docs/erd.md`: satu diagram Mermaid `erDiagram` per domain (Identitas & Pengaturan, Master Data, Inventory, Purchasing, Sales, Finance & Akuntansi), hanya kunci & relasi, plus tabel jurnal otomatis dari spec §8.1.
- [ ] **Step 4: Commit** `feat(db): skema inventory, purchasing, sales, finance, akuntansi + ERD`.

---

### Task 4: Migrasi awal + pengaman DB, diterapkan ke DB `.env`

**Files:**
- Create: `backend/prisma/migrations/20261221000001_init/migration.sql` (hasil generate)
- Create: `backend/prisma/migrations/20261221000002_db_guards/migration.sql` (tulisan tangan)
- Create: `backend/prisma/migrations/migration_lock.toml` (`provider = "postgresql"`)
- Create: `backend/scripts/new-migration.sh`
- Test: `backend/test/db/db-guards.db-spec.ts`

**Interfaces:**
- Consumes: `withRollback`, `createTestPrisma` (Task 1); skema Task 2–3.
- Produces: `scripts/new-migration.sh <nama>` — membuat folder migrasi bertimestamp berisi `prisma migrate diff --from-schema <(git show HEAD:backend/prisma/schema.prisma) --to-schema prisma/schema.prisma --script` (schema→schema, tanpa shadow DB, tidak menyentuh objek SQL mentah). Verifikasi nama flag dengan `npx prisma migrate diff --help` pada versi terpasang.

Isi `20261221000002_db_guards`:
- CHECK `stock_balances`: `qty_on_hand >= 0`, `qty_reserved >= 0`, `qty_reserved <= qty_on_hand`.
- CHECK `journal_lines`: `debit >= 0 AND credit >= 0 AND (debit = 0) <> (credit = 0)` (tepat satu sisi terisi).
- CHECK `product_uoms.conversion_factor > 0`, `tax_rates.dpp_denominator > 0`.
- Fungsi `prevent_modification()` (`RAISE EXCEPTION 'append-only table: % on %', TG_OP, TG_TABLE_NAME`) + trigger `BEFORE UPDATE OR DELETE` pada `stock_movements`, `journal_lines`, `audit_logs`.
- Partial unique index `WHERE deleted_at IS NULL`: `products(sku)`, `products(barcode) WHERE barcode IS NOT NULL AND deleted_at IS NULL`, dan `code` pada `categories`, `uoms`, `warehouses`, `price_lists`, `suppliers`, `customers`, `accounts`, `cash_bank_accounts`.

- [ ] **Step 1:** Cek ulang DB 0 tabel (perintah Task 1 Step 1). Jika bukan 0 → STOP.
- [ ] **Step 2:** Generate init: `npm run prisma -w backend -- migrate diff --from-empty --to-schema prisma/schema.prisma --script > prisma/migrations/20261221000001_init/migration.sql`. Expected: file berisi `CREATE TYPE` + `CREATE TABLE`, tanpa `DROP`.
- [ ] **Step 3:** Tulis `20261221000002_db_guards/migration.sql` sesuai daftar di atas.
- [ ] **Step 4: Write the failing test** `db-guards.db-spec.ts` (setiap kasus memakai `withRollback`; data penolong dibuat di dalam transaksi):

```ts
it('menolak qty_on_hand negatif', async () => {
  await withRollback(prisma, async (tx) => {
    const { productId, warehouseId } = await seedMinimalStock(tx); // product+uom+warehouse
    await expect(tx.stockBalance.create({ data: { productId, warehouseId, qtyOnHand: -1 } }))
      .rejects.toThrow(/check constraint/i);
  });
});
it('menolak qty_reserved > qty_on_hand', /* qtyOnHand 5, qtyReserved 6 → rejects /check constraint/ */);
it('menolak UPDATE stock_movements', /* insert 1 movement lalu $executeRaw UPDATE → rejects /append-only table: UPDATE on stock_movements/ */);
it('menolak DELETE journal_lines', /* → rejects /append-only table: DELETE on journal_lines/ */);
it('menolak journal_line debit dan kredit sama-sama > 0', /* debit 10 credit 10 → rejects /check constraint/ */);
it('SKU sama ditolak bila keduanya aktif', /* 2x product sku "T-SKU-1" → rejects /unique/i */);
it('SKU boleh dipakai ulang bila yang lama soft-deleted', /* product1 deletedAt=now, product2 sku sama → resolves */);
```
`seedMinimalStock(tx): Promise<{ productId: string; warehouseId: string; uomId: string }>` didefinisikan di file test.
- [ ] **Step 5:** `npm run test:db -w backend` → FAIL (tabel belum ada).
- [ ] **Step 6:** `npm run db:deploy -w backend` → `All migrations have been successfully applied` (2 migrasi).
- [ ] **Step 7:** `npm run test:db -w backend` → 7 PASS. Cek residu: jumlah baris `products` = 0.
- [ ] **Step 8:** Tulis `scripts/new-migration.sh` (`set -euo pipefail`, nama migrasi divalidasi `^[a-z0-9_]+$`); jalankan dengan nama `noop_check` tanpa perubahan skema → menghasilkan SQL kosong/komentar saja, lalu hapus folder hasil uji itu.
- [ ] **Step 9: Commit** `feat(db): migrasi awal dan pengaman tingkat DB`.

---

### Task 5: Data seed sebagai modul murni (COA, pemetaan akun, pajak, satuan, prefix)

**Files:**
- Create: `backend/prisma/seed-data/coa.ts`, `account-mappings.ts`, `tax-rates.ts`, `uoms.ts`, `document-formats.ts`, `warehouses.ts`, `price-lists.ts`
- Test: `backend/test/seed/seed-data.spec.ts`

**Interfaces:**
- Produces:
  - `type CoaSeed = { code: string; name: string; type: AccountType; normalBalance: NormalBalance; parentCode: string | null; isPostable: boolean }`; `export const COA_TEMPLATE: readonly CoaSeed[]`.
  - `export const ACCOUNT_MAPPING_TEMPLATE: Readonly<Record<AccountMappingKey, string>>` (kode akun).
  - `export const TAX_RATE_TEMPLATE`, `UOM_TEMPLATE`, `DOCUMENT_FORMAT_TEMPLATE: Readonly<Record<DocumentType, string>>`, `WAREHOUSE_TEMPLATE`, `PRICE_LIST_TEMPLATE`.

Nilai yang dipatok:
- Header (non-postable): `1-0000 Aset`, `1-1000 Aset Lancar`, `2-0000 Liabilitas`, `2-1000 Liabilitas Jangka Pendek`, `3-0000 Ekuitas`, `4-0000 Pendapatan`, `5-0000 Beban Pokok`, `6-0000 Beban Operasional`, `7-0000 Pendapatan & Beban Lain`.
- Postable wajib (boleh ditambah beban operasional umum `6-1xxx`): `1-1100 Kas`, `1-1200 Bank`, `1-1300 Piutang Usaha`, `1-1400 Persediaan Barang Dagang`, `1-1500 PPN Masukan`, `2-1100 Hutang Usaha`, `2-1200 Barang Diterima Belum Ditagih`, `2-1300 PPN Keluaran`, `3-1000 Modal Disetor`, `3-2000 Laba Ditahan`, `4-1000 Penjualan`, `4-2000 Retur Penjualan` (REVENUE, DEBIT), `4-3000 Potongan Penjualan` (REVENUE, DEBIT), `5-1000 Harga Pokok Penjualan`, `5-2000 Selisih Persediaan`, `7-1000 Selisih Pembulatan` (EXPENSE, DEBIT).
- Pemetaan: INVENTORY→1-1400, GRNI→2-1200, AP→2-1100, AR→1-1300, SALES→4-1000, SALES_DISCOUNT→4-3000, SALES_RETURN→4-2000, COGS→5-1000, PPN_IN→1-1500, PPN_OUT→2-1300, INVENTORY_ADJUSTMENT→5-2000, ROUNDING→7-1000.
- Pajak: `PPN12_DPP1112` (12%, 11/12, berlaku 2025-01-01, default), `PPN12_PENUH` (12%, 1/1, untuk barang mewah), `PPN11` (11%, 1/1, berlaku 2022-04-01 s.d. 2024-12-31, nonaktif).
- Prefix: PO, GRN, BILL, SO, DO, INV, SR, ADJ, TRF, RCV (PAYMENT_IN), PAY (PAYMENT_OUT), JV.
- UOM: PCS, DUS, LUSIN, PAK, KG, GRAM, LITER, METER, UNIT, SET.
- Gudang: `GU` Gudang Utama (NORMAL), `GR` Gudang Barang Rusak (DAMAGED).
- Price list: `GROSIR` Grosir, `RETAIL` Retail.

- [ ] **Step 1: Write the failing test** `seed-data.spec.ts`:

```ts
it('kode COA unik', () => expect(new Set(COA_TEMPLATE.map(a => a.code)).size).toBe(COA_TEMPLATE.length));
it('setiap parentCode ada dan merupakan akun header', () => { /* parent ditemukan && parent.isPostable === false */ });
it('anak mewarisi tipe akun induknya', () => { /* child.type === parent.type */ });
it('setiap AccountMappingKey punya pemetaan ke akun postable', () => {
  for (const key of Object.values(AccountMappingKey)) {
    const acc = COA_TEMPLATE.find(a => a.code === ACCOUNT_MAPPING_TEMPLATE[key]);
    expect(acc?.isPostable).toBe(true);
  }
});
it('setiap DocumentType punya prefix unik', () => { /* jumlah key = jumlah enum, prefix unik */ });
it('tepat satu tarif pajak default dan aktif', () => { /* PPN12_DPP1112 */ });
```
(Catatan: `7-1000` di bawah `7-0000` yang bertipe sama; header `7-0000` bertipe EXPENSE.)
- [ ] **Step 2:** `npm test -w backend -- seed-data` → FAIL.
- [ ] **Step 3:** Implement modul seed-data dengan nilai di atas.
- [ ] **Step 4:** `npm test -w backend -- seed-data` → PASS; `npm run typecheck -w backend` → bersih.
- [ ] **Step 5: Commit** `feat(seed): template COA, pemetaan akun, pajak, satuan, prefix`.

---

### Task 6: `seed.ts` idempoten + verifikasi di DB

**Files:**
- Create: `backend/prisma/seed.ts`, `backend/prisma/seed-runner.ts`
- Test: `backend/test/seed/seed.db-spec.ts`, `backend/test/seed/seed-env.spec.ts`

**Interfaces:**
- Consumes: template Task 5, `withRollback`/`createTestPrisma` Task 1.
- Produces:
  - `readSeedAdminEnv(env: NodeJS.ProcessEnv): { username: string; email: string; password: string }` — `username` default `superadmin`, `email` wajib format email, `password` wajib ≥ 12 karakter; selain itu throw `Error` dengan nama variabel yang salah (tanpa mencetak nilainya).
  - `runSeed(db: Prisma.TransactionClient, admin: { username: string; email: string; password: string }, now: Date): Promise<SeedSummary>` dengan `SeedSummary = { accounts: number; taxRates: number; uoms: number; warehouses: number; priceLists: number; documentFormats: number; fiscalPeriods: number; adminCreated: boolean }` — angka adalah **jumlah total baris** di tabel setelah seed (bukan jumlah yang baru dibuat), agar dua run bisa dibandingkan.
  - `seed.ts` = memuat env, `readSeedAdminEnv`, `runSeed` di dalam satu `$transaction`, mencetak `SeedSummary` (tanpa password/hash).

Aturan idempoten:
- Akun, pajak, UOM, gudang, price list, kategori contoh (`UMUM` Umum): cari berdasarkan `code` di antara baris `deletedAt IS NULL`; buat bila belum ada; **jangan** menimpa nama/isi yang sudah diubah pembeli.
- `AccountMapping`, `DocumentNumberFormat`: `upsert` dengan `update: {}` (tidak menimpa).
- `CompanySetting` id 1: `upsert` `update: {}`; `create` dengan `name: 'Nama Perusahaan Anda'`, `defaultTaxRateId` = `PPN12_DPP1112`.
- `FiscalPeriod`: 12 bulan tahun `now` (`upsert` per `[year, month]`).
- Admin: bila **belum ada user dengan role SUPER_ADMIN**, buat dengan `argon2.hash(password, { type: argon2id })`; bila sudah ada, tidak mengubah apa pun (`adminCreated: false`).

- [ ] **Step 1: Write the failing tests**

`seed-env.spec.ts`:
```ts
it('menolak password < 12 karakter tanpa membocorkan nilai', () => {
  expect(() => readSeedAdminEnv({ SEED_ADMIN_EMAIL: 'a@b.co', SEED_ADMIN_PASSWORD: 'pendek' }))
    .toThrow(/SEED_ADMIN_PASSWORD/);
  try { readSeedAdminEnv({ SEED_ADMIN_EMAIL: 'a@b.co', SEED_ADMIN_PASSWORD: 'pendek' }); }
  catch (e) { expect((e as Error).message).not.toContain('pendek'); }
});
it('username default superadmin', () => { /* password 12+ char → username === 'superadmin' */ });
```
`seed.db-spec.ts` (dalam `withRollback`, sehingga tidak meninggalkan data):
```ts
it('seed dua kali menghasilkan jumlah baris yang sama', async () => {
  await withRollback(prisma, async (tx) => {
    const a = await runSeed(tx, admin, new Date('2026-12-21'));
    const b = await runSeed(tx, admin, new Date('2026-12-21'));
    expect(b).toEqual({ ...a, adminCreated: false });
    expect(await tx.account.count()).toBe(COA_TEMPLATE.length);
    expect(await tx.fiscalPeriod.count({ where: { year: 2026 } })).toBe(12);
  });
});
it('tidak menimpa pengaturan perusahaan yang sudah diisi', /* runSeed → update name 'PT Contoh' → runSeed → name tetap 'PT Contoh' */);
it('password admin tersimpan sebagai argon2id', /* passwordHash startsWith '$argon2id$' && !== admin.password */);
```
- [ ] **Step 2:** `npm test -w backend -- seed-env` dan `npm run test:db -w backend -- seed` → FAIL.
- [ ] **Step 3:** Implement `seed-runner.ts` dan `seed.ts`.
- [ ] **Step 4:** Jalankan kedua test → PASS.
- [ ] **Step 5:** Minta pemilik mengisi `SEED_ADMIN_EMAIL` dan `SEED_ADMIN_PASSWORD` di `.env` root (jangan diisi oleh agent, jangan ditampilkan). Lalu `npm run db:seed -w backend` dua kali. Expected: run 1 `adminCreated: true`, run 2 `adminCreated: false` dan angka lain sama.
- [ ] **Step 6:** Verifikasi akhir: `npm test -w backend`, `npm run test:db -w backend`, `npm run typecheck -w backend`, `npm run prisma -w backend -- validate`, `npm audit --omit=dev`, `git diff --stat`. Semua harus hijau.
- [ ] **Step 7: Commit** `feat(seed): seed idempoten dengan admin argon2id`.
