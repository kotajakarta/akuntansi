# Kategori Partner Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (inline, sesuai CLAUDE.md user) to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Master data Kategori Partner (CRUD, bertipe CUSTOMER/SUPPLIER) yang bisa dipasang ke customer/supplier, dipakai untuk filter daftar dan laporan CSV.

**Architecture:** Tabel baru `partner_categories` + FK nullable di `customers`/`suppliers`. Modul NestJS baru `master-data/partner-categories` mengikuti pola `categories`. Frontend: halaman baru dengan tab tipe, plus field/kolom/filter di halaman partner dan filter di halaman Laporan.

**Tech Stack:** Prisma 7 + PostgreSQL, NestJS + class-validator, Jest (unit/db/e2e), React + react-hook-form + zod 4 + TanStack Query, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-21-partner-categories-design.md`

## Global Constraints

- Migrasi hanya menambah (CREATE TYPE/TABLE/INDEX, ADD COLUMN nullable). DILARANG `migrate reset`, `db push --force-reset`, DROP, TRUNCATE.
- Migrasi ditulis manual sebagai SQL lalu diterapkan dengan `npm run db:deploy -w backend`; sebelum itu jalankan `npx prisma migrate status` (via `npm run prisma -w backend -- migrate status`).
- Permission: baca `master.read`, tulis `master.manage` (endpoint `/partner-categories`).
- `type` kategori tidak bisa diubah lewat PATCH (tidak ada di UpdateDto; `forbidNonWhitelisted` global → 400 bila dikirim).
- Satu partner maksimal satu kategori; `partnerCategoryId` boleh `null`.
- Kode kategori: `MASTER_CODE_PATTERN`, unik per `(type, code)` di antara baris `deleted_at IS NULL`.
- Semua teks UI lewat `t()`/`bi()`, pesan zod lewat `vmsg()`; nama kategori ditampilkan via `TranslatedText`/`TranslatedOption`.
- Test e2e/db memakai DB dari `.env` dengan data bertag + soft delete (pola `master-fixtures.ts`); jalankan dengan `npm run test:e2e -w backend -- <file>`.

## Review Focus

1. Customer diberi kategori bertipe SUPPLIER (atau sebaliknya) → harus 422, bukan tersimpan. (Task 3)
2. Kode sama di tipe berbeda harus boleh; kode sama di tipe sama → 409. (Task 1 db-spec, Task 2 e2e)
3. Kategori dinonaktifkan setelah dipasang: update partner tanpa mengubah kategori tetap 200; memasang ke partner baru → 422. (Task 3)
4. Hapus kategori yang masih dipakai partner aktif → 409; setelah partner dihapus → boleh. (Task 2)
5. `partnerCategoryId: null` mengosongkan kategori; filter list dengan UUID tidak valid → 400. (Task 3)

---

### Task 1: Skema & migrasi

**Files:**
- Modify: `backend/prisma/schema.prisma` (enum `PartnerType`, model `PartnerCategory`, relasi di `Supplier` & `Customer`)
- Create: `backend/prisma/migrations/20261221120000_partner_categories/migration.sql`
- Modify: `backend/test/helpers/master-fixtures.ts` (`TaggedIds.partnerCategories`, soft delete di `softDeleteTagged`)
- Test: `backend/test/db/partner-categories.db-spec.ts`

**Interfaces:**
- Produces: model Prisma `PartnerCategory { id, type: PartnerType, code, name, description: string|null, isActive, createdAt, updatedAt, deletedAt, createdById, updatedById, customers, suppliers }`; `Customer.partnerCategoryId: string|null`, `Customer.partnerCategory`; sama untuk `Supplier`. Tabel `partner_categories`, kolom `partner_category_id`, index unik parsial `partner_categories_type_code_active_key`.

- [ ] **Step 1: Test db gagal** — `partner-categories.db-spec.ts` memakai `withRollback`:
  - `it('kode sama boleh di tipe berbeda, ditolak di tipe sama')`: create `{type:'CUSTOMER', code:X}` dan `{type:'SUPPLIER', code:X}` sukses; create kedua `{type:'CUSTOMER', code:X}` → rejects dengan `code: 'P2002'`.
  - `it('kode boleh dipakai ulang setelah soft delete')`: set `deletedAt` lalu create ulang kode sama → sukses.
  - `it('customer & supplier menyimpan partnerCategoryId')`.
- [ ] **Step 2:** `npm run test:db -w backend -- partner-categories` → FAIL (model belum ada / TS error).
- [ ] **Step 3: Skema** — enum `PartnerType { CUSTOMER SUPPLIER }`; model sesuai Interfaces dengan `@@index([type, code])`, `@@map("partner_categories")`, kolom snake_case via `@map`; di `Customer`/`Supplier`: `partnerCategoryId String? @map("partner_category_id") @db.Uuid`, `partnerCategory PartnerCategory? @relation(...)`, `@@index([partnerCategoryId])`.
- [ ] **Step 4: SQL migrasi manual** — `CREATE TYPE "PartnerType"`, `CREATE TABLE "partner_categories"` (kolom & default identik dengan yang dihasilkan Prisma untuk model ini), `ALTER TABLE customers/suppliers ADD COLUMN "partner_category_id" UUID` + FK `ON DELETE SET NULL ON UPDATE CASCADE` + index, dan `CREATE UNIQUE INDEX "partner_categories_type_code_active_key" ON "partner_categories" ("type","code") WHERE "deleted_at" IS NULL`.
- [ ] **Step 5:** `npm run prisma -w backend -- migrate status` (harus hanya migrasi baru yang pending) → `npm run db:deploy -w backend` → `npm run db:generate -w backend` → `npm run prisma -w backend -- migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script` harus kosong (tidak ada drift; index parsial dikecualikan bila Prisma melaporkannya, sesuai pola db_guards).
- [ ] **Step 6:** jalankan test db → PASS; `npx tsc --noEmit -p backend`.
- [ ] **Step 7: Commit** `feat(db): tabel partner_categories dan relasi ke customer/supplier`

### Task 2: Modul backend Kategori Partner

**Files:**
- Create: `backend/src/modules/master-data/partner-categories/dto/partner-category.dto.ts`
- Create: `backend/src/modules/master-data/partner-categories/partner-categories.service.ts`
- Create: `backend/src/modules/master-data/partner-categories/partner-categories.controller.ts`
- Modify: `backend/src/modules/master-data/master-data.module.ts` (controller + provider; export service)
- Test: `backend/test/e2e/partner-categories.e2e-spec.ts`

**Interfaces:**
- Consumes: model `PartnerCategory` (Task 1).
- Produces:
  - `CreatePartnerCategoryDto { type: PartnerType; code: string; name: string (1..100); description?: string (max 500); isActive?: boolean }`
  - `UpdatePartnerCategoryDto` = `PartialType(OmitType(CreatePartnerCategoryDto, ['type']))`
  - `ListPartnerCategoriesQuery extends PaginationQueryDto { sortBy: 'code'|'name'|'createdAt' = 'code'; sortOrder = 'asc'; type?: PartnerType; isActive?: boolean }` (+ `search` dari base)
  - `PartnerCategoriesService.list/findOne/create/update/remove` (pola `CategoriesService`, audit `entityType: 'PartnerCategory'`)
  - `PartnerCategoriesService.assertAssignable(tx, id: string, type: PartnerType): Promise<void>` → `UnprocessableEntityException('Kategori partner tidak ditemukan, tidak aktif, atau tipenya tidak sesuai')` bila tidak ada/terhapus/nonaktif/tipe beda.
  - REST: `GET/POST /partner-categories`, `GET/PATCH/DELETE /partner-categories/:id` (ParseUUIDPipe), `@ResponseMessage` "Kategori partner dibuat/diperbarui/dihapus".

- [ ] **Step 1: e2e gagal** (sesi MANAGER untuk tulis, SALES untuk baca):
  - `MANAGER membuat kategori CUSTOMER & SUPPLIER berkode sama → 201 keduanya; duplikat tipe sama → 409`
  - `list ?type=CUSTOMER hanya mengembalikan tipe CUSTOMER; ?search= cocok code/name`
  - `PATCH dengan type → 400; PATCH name/isActive → 200`
  - `SALES: GET 200, POST 403`
  - `DELETE kategori yang dipakai customer aktif → 409; setelah customer di-soft-delete → 200` (customer dibuat langsung via prisma dengan `partnerCategoryId`)
- [ ] **Step 2:** `npm run test:e2e -w backend -- partner-categories` → FAIL (404).
- [ ] **Step 3:** implementasi DTO/service/controller/module. `remove` menghitung `customer` + `supplier` dengan `partnerCategoryId: id, deletedAt: null` secara berurutan dalam transaksi.
- [ ] **Step 4:** test → PASS; `npx tsc --noEmit -p backend`.
- [ ] **Step 5: Commit** `feat(master-data): CRUD kategori partner`

### Task 3: Kategori di Customer & Supplier

**Files:**
- Modify: `backend/src/modules/master-data/partners/dto/partner.dto.ts` (`PartnerBaseDto.partnerCategoryId`, `ListPartnersQuery.partnerCategoryId`)
- Modify: `backend/src/modules/master-data/partners/partner-rules.ts` (`partnerWhere` filter)
- Modify: `backend/src/modules/master-data/partners/customers.service.ts`, `suppliers.service.ts`
- Test: `backend/test/e2e/partners.e2e-spec.ts` (tambah describe/it)

**Interfaces:**
- Consumes: `PartnerCategoriesService.assertAssignable` (Task 2).
- Produces: field `partnerCategoryId?: string | null` (`@IsOptional() @ValidateIf(v !== null) @IsUUID()`); list query `partnerCategoryId?: string` (`@IsUUID()`); response list & detail menyertakan `partnerCategory: { id, code, name } | null` (Prisma `include: { partnerCategory: { select: { id, code, name } } }`).

- [ ] **Step 1: e2e gagal** di `partners.e2e-spec.ts`:
  - `customer dengan kategori CUSTOMER → 201 dan response berisi partnerCategory.code`
  - `customer dengan kategori SUPPLIER → 422; supplier dengan kategori CUSTOMER → 422`
  - `kategori dinonaktifkan: PATCH customer lain-lain (name) → 200, kategori tetap; customer baru dengan kategori itu → 422`
  - `PATCH partnerCategoryId: null → 200 dan partnerCategory null`
  - `GET /customers?partnerCategoryId=<id> hanya customer berkategori itu; ?partnerCategoryId=abc → 400`
- [ ] **Step 2:** jalankan → FAIL.
- [ ] **Step 3:** service create: bila `dto.partnerCategoryId` → `assertAssignable(tx, id, 'CUSTOMER'|'SUPPLIER')` di dalam transaksi; update: hanya bila `dto.partnerCategoryId` ada, bukan null, dan berbeda dari `before.partnerCategoryId`. Inject `PartnerCategoriesService` ke kedua service. `list`/`findOne` pakai include di atas.
- [ ] **Step 4:** test partners e2e → PASS (termasuk test lama); `npx tsc --noEmit -p backend`; `npm test -w backend`.
- [ ] **Step 5: Commit** `feat(partners): kategori pada customer dan supplier`

### Task 4: Laporan CSV

**Files:**
- Modify: `backend/src/modules/reporting/reporting.controller.ts` (query `partnerCategoryId?` → `@IsOptional() @IsUUID()` di DTO baru `PartnerExportQuery extends DateRangeQuery`)
- Modify: `backend/src/modules/reporting/reporting.service.ts` (`exportSalesCsv(from, to, partnerCategoryId?)`, `exportPurchasesCsv(from, to, partnerCategoryId?)`)
- Test: `backend/test/e2e/reporting.e2e-spec.ts`

**Interfaces:**
- Produces: header CSV penjualan `Nomor,Tanggal,Customer,Kategori,Status,...`; pembelian `Nomor,Tanggal,Supplier,Kategori,NoFakturSupplier,...`; filter `where.customer = { partnerCategoryId }` / `where.supplier = { partnerCategoryId }`.

- [ ] **Step 1: e2e gagal**: header berisi `Nomor,Tanggal,Customer,Kategori` dan `Nomor,Tanggal,Supplier,Kategori`; `sales.csv?partnerCategoryId=<uuid acak>` hanya berisi baris header; `?partnerCategoryId=abc` → 400. Update assertion lama yang mengecek header.
- [ ] **Step 2:** jalankan → FAIL.
- [ ] **Step 3:** implementasi; nama kategori dari `include: { customer: { select: { code, name, partnerCategory: { select: { name } } } } }`, kosong bila null.
- [ ] **Step 4:** test → PASS; tsc.
- [ ] **Step 5: Commit** `feat(reporting): kolom dan filter kategori partner di CSV penjualan/pembelian`

### Task 5: Halaman Kategori Partner (frontend)

**Files:**
- Create: `frontend/src/features/master-data/partner-categories/pages/partner-categories-page.tsx`
- Create: `frontend/src/features/master-data/partner-categories/partner-categories-page.test.tsx`
- Modify: `frontend/src/app/router.tsx` (route `/master/partner-categories`, `PermissionRoute permission="master.read"`)
- Modify: `frontend/src/components/layout/nav-config.ts` (item `nav.partnerCategories`, ikon `Contact` dari lucide, setelah customers)
- Modify: `frontend/src/lib/i18n/translations.ts` (ID & EN: `nav.partnerCategories` "Kategori Partner"/"Partner Categories", `master.partnerCategories.title`, `.desc`, `.add`)

**Interfaces:**
- Produces: `export type PartnerCategoryItem = { id: string; type: 'CUSTOMER' | 'SUPPLIER'; code: string; name: string; description: string | null; isActive: boolean }` (diekspor dari file page untuk dipakai Task 6–7).

- [ ] **Step 1: vitest gagal** (pola `products-page.test.tsx`, fetch mock):
  - `menampilkan tab Customer & Supplier; default memanggil /partner-categories?type=CUSTOMER`
  - `klik tab Supplier memanggil ?type=SUPPLIER`
  - `role tanpa master.manage (SALES) tidak melihat tombol Tambah`
- [ ] **Step 2:** `npx vitest run src/features/master-data/partner-categories` → FAIL.
- [ ] **Step 3:** implementasi pola `categories-page.tsx`: tab (state `type`, disimpan via `lp.setParam('type')`), DataTable kolom Kode/Nama (`TranslatedText`)/Deskripsi/Status/aksi, filter status, modal form (zod: `code` regex master, `name` 1..100, `description` max 500, `type` select hanya saat create, disabled saat edit), dialog hapus; mutasi `apiPost/apiPatch/apiDelete` + invalidate `['partner-categories']`.
- [ ] **Step 4:** test → PASS; `npx tsc --noEmit` (frontend).
- [ ] **Step 5: Commit** `feat(ui): halaman master Kategori Partner`

### Task 6: Kategori di halaman Customer & Supplier

**Files:**
- Create: `frontend/src/features/master-data/partner-categories/use-partner-categories.ts`
- Modify: `frontend/src/features/master-data/partners/tax-identity.schema.ts` (`partnerCategoryId: z.string()` di `partnerBaseSchema`; `buildPartnerPayload` mengirim `partnerCategoryId: v.partnerCategoryId || null`)
- Modify: `frontend/src/features/master-data/partners/customers/pages/customers-page.tsx`, `.../suppliers/pages/suppliers-page.tsx`
- Test: `frontend/src/features/master-data/partners/partner-category-field.test.tsx`

**Interfaces:**
- Consumes: `PartnerCategoryItem` (Task 5); response partner `partnerCategory: { id, code, name } | null` (Task 3).
- Produces: `usePartnerCategories(type: 'CUSTOMER' | 'SUPPLIER'): { data: PartnerCategoryItem[]; isLoading: boolean }` (query key `['partner-categories', 'options', type]`, `GET /partner-categories?type=&limit=100&sortBy=name`, semua status).

- [ ] **Step 1: vitest gagal**:
  - `form customer hanya menampilkan kategori CUSTOMER yang aktif` (mock mengembalikan aktif+nonaktif)
  - `kategori nonaktif yang sedang terpasang tetap muncul saat edit`
  - `filter Kategori di toolbar mengirim partnerCategoryId ke /customers`
- [ ] **Step 2:** jalankan → FAIL.
- [ ] **Step 3:** form: `FormField` "Kategori" + `<Select>` dengan opsi `— Tanpa Kategori —` dan `TranslatedOption` (aktif, atau id = nilai terpasang); tabel: kolom Kategori (`TranslatedText`, `-` bila null); toolbar: `<Select aria-label={bi('Filter kategori','Category filter')}>` → `lp.setParam('partnerCategoryId')`, dikirim ke query list.
- [ ] **Step 4:** test → PASS; tsc; seluruh vitest.
- [ ] **Step 5: Commit** `feat(ui): field, kolom, dan filter kategori di customer & supplier`

### Task 7: Filter kategori di halaman Laporan

**Files:**
- Modify: `frontend/src/features/reporting/pages/reports-page.tsx` (dropdown kategori di kartu ekspor Penjualan [CUSTOMER] dan Pembelian [SUPPLIER]; nilai ditambahkan sebagai `partnerCategoryId` ke URL ekspor bila dipilih)

**Interfaces:**
- Consumes: `usePartnerCategories` (Task 6).

- [ ] **Step 1:** tambah assertion di test baru `frontend/src/features/reporting/reports-page.test.tsx`: memilih kategori lalu klik unduh Penjualan memanggil URL berisi `exports/sales.csv?` dan `partnerCategoryId=<id>`.
- [ ] **Step 2:** jalankan → FAIL. **Step 3:** implementasi. **Step 4:** test → PASS; tsc.
- [ ] **Step 5: Commit** `feat(ui): filter kategori partner pada ekspor laporan`

### Task 8: Verifikasi akhir

- [ ] `npx tsc --noEmit` di backend & frontend; `npm test -w backend`; `npm run test:e2e -w backend -- partner-categories partners reporting`; `npx vitest run` (frontend).
- [ ] `git diff` tinjau; review keamanan (tabel audit CLAUDE.md).
