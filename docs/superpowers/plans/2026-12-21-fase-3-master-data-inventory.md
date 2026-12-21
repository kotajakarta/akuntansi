# Fase 3: Master Data & Inventory Engine — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** API master data (kategori, satuan, gudang, tarif pajak, produk multi-satuan, supplier, customer, daftar harga) dan mesin persediaan (kartu stok immutable, locking anti-overselling, moving average) beserta stock opname/adjustment dengan approval dan transfer antar gudang.

**Architecture:** Modul baru di `backend/src/modules/{master-data,inventory,accounting}` mengikuti pola `core/users` (controller tipis → service dengan `$transaction` + `AuditService.record`). Semua perubahan stok lewat satu pintu `StockEngine.apply(tx, ref, ops)` yang mengunci baris `products` lalu `stock_balances` (urut id) dengan `SELECT ... FOR UPDATE`. Jurnal adjustment lewat `JournalPostingService.post(tx, ...)` minimal (Fase 4 memakainya juga).

**Tech Stack:** NestJS 12, Prisma 7.10 (`@prisma/adapter-pg`), PostgreSQL 16, class-validator, Jest (unit/db/e2e).

**Spec:** `docs/superpowers/specs/2026-12-21-mini-erp-design.md` (§4, §6, §8 Master data & Inventory, §8.1 baris Adjustment/Transfer, §8.2).

## Global Constraints

- Uang `Decimal(18,2)`, kuantitas `Decimal(18,4)`, harga satuan/HPP `Decimal(19,4)`; tidak pernah `number`/float untuk nilai ini. Input API berupa string desimal; output Decimal diserialisasi sebagai string.
- Pembulatan: kuantitas 4 desimal, harga/HPP 4 desimal, nilai uang 2 desimal, semuanya `ROUND_HALF_UP`.
- Semua stok, kartu stok, dan HPP dalam **satuan dasar**. Baris dokumen menyimpan `uomId`, `conversionFactor` (snapshot), `qty`, `baseQty = qty × faktor`.
- Moving average **per produk, seluruh gudang**: `avgBaru = (qtyTotalLama × avgLama + qtyMasuk × hargaMasuk) / (qtyTotalLama + qtyMasuk)`. Transfer tidak mengubah HPP.
- `StockMovement` dan `JournalLine` append-only (trigger DB sudah ada). Dilarang `UPDATE stock_balances` di luar `StockEngine`.
- Soft delete: setiap query master memfilter `deletedAt: null`; keunikan kode lewat partial unique index yang sudah ada (bentrok → 409 dari `mapPrismaError`).
- Dokumen hanya boleh diedit/dihapus saat `DRAFT`; setelah itu hanya transisi status. Transisi status ilegal → **409** "Status dokumen tidak mengizinkan aksi ini".
- Respons `{success, message, data, meta}`; list memakai `Paginated` + `PaginationQueryDto`. Error bisnis: 404 tidak ditemukan, 409 konflik/status, 422 aturan bisnis (stok, periode, pemetaan akun).
- Setiap create/update/delete/transisi status menulis `AuditLog` di transaksi yang sama.
- Tanpa `any`; fungsi yang diekspor bertipe return eksplisit. Tanpa migrasi skema baru di fase ini (skema Fase 1 sudah memuat semua tabel).
- Data test: master yang dibuat test diberi tag unik per run dan di-soft-delete di `afterAll`; kartu stok, saldo, dokumen, dan jurnal test tertinggal (diterima spec §5). Test DB-spec non-konkurensi memakai `withRollback`.

## Review Focus

1. **Stok dalam perjalanan saat menghitung avg**: GRN/opname positif terjadi saat ada transfer `IN_TRANSIT`; qtyTotal harus memasukkan qty in-transit, kalau tidak avg melonjak. → test di Task 6.
2. **Opname disetujui setelah stok bergerak**: selisih harus dihitung ulang dari `qtyOnHand` saat approve (terkunci), bukan dari `systemQty` saat draft dibuat; hitungan fisik di bawah `qtyReserved` ditolak 422. → test di Task 9.
3. **Approve ganda bersamaan**: dua request approve dokumen yang sama hanya boleh menghasilkan satu set movement/jurnal. → test di Task 9.
4. **Deadlock urutan kunci**: dua transaksi menyentuh produk A,B dalam urutan berlawanan harus sama-sama sukses. → test di Task 6.
5. **Satuan/konversi yang sudah dipakai**: faktor konversi tidak bisa diubah, satuan yang sudah dipakai di baris dokumen/daftar harga tidak bisa dihapus, dan baseUom produk tidak bisa diganti. → test di Task 3.

---

## File Structure

```
backend/src/
├── common/validation/decimal.ts           # IsQty/IsPositiveQty/IsUnitPrice/IsMoney + toDecimal/roundQty/roundCost/roundMoney
├── common/validation/date-only.ts         # IsDateOnly() (YYYY-MM-DD), parseDateOnly(), todayIn(tz)
├── core/auth/permissions.ts               # + permission master/inventory
├── modules/master-data/
│   ├── master-data.module.ts
│   ├── categories/{categories.controller,categories.service}.ts + dto/
│   ├── uoms/{uoms.controller,uoms.service}.ts + dto/
│   ├── warehouses/{warehouses.controller,warehouses.service}.ts + dto/
│   ├── tax-rates/{tax-rates.controller,tax-rates.service}.ts + dto/
│   ├── products/{products.controller,products.service,product-uom-usage}.ts + dto/
│   ├── partners/{tax-identity.dto,suppliers.*,customers.*}.ts + dto/
│   └── pricing/{price-lists.controller,price-lists.service,pricing.controller,pricing.service,pick-price}.ts + dto/
├── modules/accounting/
│   ├── accounting.module.ts
│   └── journal-posting.service.ts
└── modules/inventory/
    ├── inventory.module.ts
    ├── engine/{stock-math.ts,stock-engine.service.ts,insufficient-stock.exception.ts}
    ├── queries/{inventory-queries.controller,inventory-queries.service}.ts + dto/
    ├── adjustments/{stock-adjustments.controller,stock-adjustments.service}.ts + dto/
    └── transfers/{stock-transfers.controller,stock-transfers.service}.ts + dto/
backend/test/
├── helpers/master-fixtures.ts             # testTag, createTestProduct/Warehouse, softDeleteTagged
├── helpers/inventory-fixtures.ts          # seedStock(app|engine, ...)
├── common/decimal.spec.ts, common/date-only.spec.ts
├── inventory/stock-math.spec.ts, inventory/stock-engine.db-spec.ts, inventory/stock-engine-concurrency.db-spec.ts
├── accounting/journal-posting.db-spec.ts
├── master-data/pick-price.spec.ts
└── e2e/{categories-uoms-warehouses,tax-rates,products,partners,pricing,inventory-queries,stock-adjustments,stock-transfers}.e2e-spec.ts
```

---

### Task 1: Fondasi — util desimal/tanggal, permission, fixture test

**Files:**
- Create: `backend/src/common/validation/decimal.ts`, `backend/src/common/validation/date-only.ts`
- Modify: `backend/src/core/auth/permissions.ts`
- Create: `backend/test/helpers/master-fixtures.ts`
- Test: `backend/test/common/decimal.spec.ts`, `backend/test/common/date-only.spec.ts`, `backend/test/core/permissions.spec.ts` (tambah kasus)

**Interfaces:**
- Produces:
  - `toDecimal(value: string | number | Prisma.Decimal): Prisma.Decimal`
  - `roundQty(d: Prisma.Decimal): Prisma.Decimal` (4dp), `roundCost(d)` (4dp), `roundMoney(d)` (2dp), semua HALF_UP
  - Decorator: `IsQty()` (string `^\d{1,14}(\.\d{1,4})?$`, ≥ 0), `IsPositiveQty()` (sama, > 0), `IsUnitPrice()` (`^\d{1,15}(\.\d{1,4})?$`), `IsMoney()` (`^\d{1,16}(\.\d{1,2})?$`). Pesan: `"<field> harus angka ≥ 0 dengan maksimal N desimal"`; IsPositiveQty: `"<field> harus lebih dari 0"`.
  - `IsDateOnly()` (regex `^\d{4}-\d{2}-\d{2}$` + tanggal kalender valid), `parseDateOnly(s: string): Date` (UTC 00:00), `todayIn(timeZone: string, now?: Date): string` (`YYYY-MM-DD`)
  - `PERMISSIONS` tambahan: `'master.read','master.manage','products.manage','suppliers.manage','customers.manage','customers.terms','pricelists.manage','inventory.read','inventory.adjust','inventory.approve','inventory.transfer'`
  - Test helper: `testTag(): string` (mis. `T<base36 waktu><4 hex>` uppercase, ≤ 16 char), `createTestWarehouse(prisma, opts?: {type?: WarehouseType; isActive?: boolean}): Promise<Warehouse>`, `createTestProduct(prisma, opts?: {baseUomCode?: string; altUoms?: {code: string; factor: string}[]; minStock?: string; sellPrice?: string; avgCost?: string}): Promise<Product>` (selalu membuat ProductUom satuan dasar faktor 1), `softDeleteTagged(prisma, ids: {products?: string[]; warehouses?: string[]; categories?: string[]; uoms?: string[]; suppliers?: string[]; customers?: string[]; priceLists?: string[]; taxRates?: string[]}): Promise<void>`

- [ ] **Step 1: Tulis test unit yang gagal**

```ts
// decimal.spec.ts
it('roundMoney HALF_UP 2 desimal', () => expect(roundMoney(toDecimal('10.005')).toString()).toBe('10.01'));
it('roundCost HALF_UP 4 desimal', () => expect(roundCost(toDecimal('533.33335')).toString()).toBe('533.3334'));
it('IsQty menolak >4 desimal dan negatif', async () => { /* validate(plainToInstance(Probe,{q:'1.12345'})) → 1 error; '-1' → 1 error; '0' → 0 error */ });
it('IsPositiveQty menolak 0', ...);           // '0' → error "q harus lebih dari 0"; '0.0001' → ok
// date-only.spec.ts
it('IsDateOnly menolak 2026-02-30 dan 2026-1-5', ...);
it('todayIn memakai zona perusahaan', () => expect(todayIn('Asia/Jakarta', new Date('2026-12-20T18:30:00Z'))).toBe('2026-12-21'));
// permissions.spec.ts
it('WAREHOUSE boleh adjust/transfer tapi tidak approve', () => { const p = permissionsOf(['WAREHOUSE']); expect(p.has('inventory.adjust')).toBe(true); expect(p.has('inventory.approve')).toBe(false); });
it('SALES tidak boleh mengubah termin/limit customer', () => expect(permissionsOf(['SALES']).has('customers.terms')).toBe(false));
```

- [ ] **Step 2:** Run `npm test -w backend -- decimal date-only permissions` → FAIL (modul tidak ada).

- [ ] **Step 3: Implementasi.** Peta role:
  - SUPER_ADMIN: semua. MANAGER: semua permission baru + yang lama.
  - PURCHASING: `settings.read, master.read, products.manage, suppliers.manage, inventory.read`
  - WAREHOUSE: `settings.read, master.read, inventory.read, inventory.adjust, inventory.transfer`
  - SALES: `settings.read, master.read, customers.manage, inventory.read`
  - FINANCE: `settings.read, master.read, customers.terms, inventory.read`

- [ ] **Step 4:** Run `npm test -w backend` → semua PASS; `npx tsc --noEmit` bersih.

- [ ] **Step 5: Commit** `feat(master): util desimal, tanggal, dan permission fase 3`

---

### Task 2: Master sederhana — kategori, satuan, gudang, tarif pajak

**Files:**
- Create: `backend/src/modules/master-data/master-data.module.ts` (didaftarkan di `app.module.ts`), folder `categories/`, `uoms/`, `warehouses/`, `tax-rates/` (controller, service, `dto/create-*.dto.ts`, `dto/update-*.dto.ts`, `dto/list-*.query.ts`)
- Test: `backend/test/e2e/categories-uoms-warehouses.e2e-spec.ts`, `backend/test/e2e/tax-rates.e2e-spec.ts`

**Interfaces:**
- Consumes: permission Task 1, `softDeleteTagged`.
- Produces (endpoint, semua GET = `master.read`, tulis = `master.manage`):
  - `/categories` GET list (search code/name, `isActive`, `parentId`), GET `:id`, POST, PATCH `:id`, DELETE `:id`
  - `/uoms` sama; `/warehouses` sama (+filter `type`); `/tax-rates` GET list/`:id`, POST, PATCH `:id` (tanpa DELETE)
  - `WarehousesService.assertUsable(tx, id): Promise<Warehouse>` → 422 "Gudang tidak ditemukan atau tidak aktif" (dipakai Task 9–10)

Aturan:
- Kode: trim + uppercase. Kategori/gudang `^[A-Z0-9._-]{1,30}$`, satuan `^[A-Z0-9]{1,10}$`, tarif pajak `^[A-Z0-9_]{2,30}$`. Nama 1..100 (satuan 1..50). Alamat gudang ≤ 500.
- Kategori: `parentId` harus kategori aktif non-deleted; tidak boleh diri sendiri atau turunannya → 422 "Induk kategori membentuk siklus". DELETE ditolak 409 bila masih punya anak non-deleted atau produk non-deleted ("Kategori masih dipakai").
- Satuan: DELETE ditolak 409 bila dipakai produk non-deleted sebagai satuan dasar atau di `product_uoms` produk non-deleted ("Satuan masih dipakai").
- Gudang: PATCH `isActive=false`, PATCH `type`, dan DELETE ditolak 409 bila ada `stock_balances` dengan `qtyOnHand > 0` atau `qtyReserved > 0` ("Gudang masih memiliki stok").
- Tarif pajak: create `{code, name, ratePercent (^\d{1,2}(\.\d{1,2})?$), dppNumerator, dppDenominator (int 1..1000, numerator ≤ denominator), validFrom, validTo?}`; `validTo ≥ validFrom` → 422. PATCH hanya `name, validTo, isActive` (field tarif tidak bisa diubah: buat tarif baru). Menonaktifkan tarif yang menjadi `defaultTaxRateId` di pengaturan → 409 "Tarif pajak default tidak bisa dinonaktifkan".
- DELETE = soft delete (`deletedAt`, `updatedById`), audit `DELETE`.

- [ ] **Step 1: Tulis test e2e yang gagal** (pola `settings.e2e-spec.ts`: `sessionFor`, `deleteTestUsers`, kode memakai `testTag()`):
  - `'SALES boleh GET /uoms, POST → 403'`
  - `'MANAGER membuat kategori; kode di-uppercase; kode duplikat aktif → 409; setelah DELETE kode boleh dipakai lagi'`
  - `'kategori: parent = dirinya sendiri atau cucunya → 422'`
  - `'kategori dengan produk → DELETE 409'` (produk via `createTestProduct` lalu set `categoryId`)
  - `'satuan yang dipakai produk → DELETE 409'`
  - `'gudang dengan stok → nonaktifkan 409'` (stok via `prisma.stockBalance.create` langsung di test: satu-satunya pengecualian, untuk fixture)
  - `'audit CREATE/UPDATE/DELETE tercatat dengan entityType Category'`
  - tax-rates: `'POST tarif baru; PATCH ratePercent → 400 (field tidak di-whitelist)'`, `'numerator > denominator → 400/422'`, `'nonaktifkan tarif default → 409'`, `'PURCHASING POST → 403'`

- [ ] **Step 2:** Run `npm run test:e2e -w backend -- categories tax-rates` → FAIL 404.
- [ ] **Step 3:** Implementasi sesuai aturan di atas.
- [ ] **Step 4:** Run e2e penuh + `npx tsc --noEmit` → PASS.
- [ ] **Step 5: Commit** `feat(master): kategori, satuan, gudang, tarif pajak`

---

### Task 3: Produk multi-satuan

**Files:**
- Create: `backend/src/modules/master-data/products/{products.controller,products.service,product-uom-usage}.ts`, `dto/{create-product,update-product,product-uom,list-products.query}.dto.ts`, `product.presenter.ts`
- Test: `backend/test/e2e/products.e2e-spec.ts`

**Interfaces:**
- Produces:
  - Endpoint: `GET /products` (`master.read`; search sku/name/barcode produk/barcode ProductUom; filter `categoryId`, `isActive`; `sortBy` ∈ `sku|name|createdAt`), `GET /products/:id`, `GET /products/by-barcode/:code` (→ `{product, uom, conversionFactor}`), `POST /products`, `PATCH /products/:id`, `DELETE /products/:id`, `POST /products/:id/uoms`, `PATCH /products/:id/uoms/:uomId`, `DELETE /products/:id/uoms/:uomId` (tulis = `products.manage`)
  - `PRODUCT_VIEW_INCLUDE` (category `{id,code,name}`, baseUom `{id,code,name}`, uoms + uom) dan tipe `ProductView`
  - `ProductsService.resolveUom(tx, productId, uomId): Promise<{conversionFactor: Prisma.Decimal; product: Product}>` → 422 "Satuan tidak terdaftar untuk produk ini" / "Produk tidak ditemukan atau tidak aktif" (dipakai Task 5, 10, Fase 4)
  - `isProductUomUsed(tx, productId, uomId): Promise<boolean>` di `product-uom-usage.ts`: cek `price_list_items` dan semua tabel baris dokumen yang punya `productId`+`uomId` (stock_transfer_lines, purchase_order_lines, goods_receipt_lines, supplier_bill_lines, sales_order_lines, delivery_order_lines, sales_invoice_lines, sales_return_lines)

Aturan:
- Create DTO: `sku` trim, `^[A-Za-z0-9._-]{1,50}$`; `barcode?` `^[0-9A-Za-z-]{1,50}$`; `name` 1..200; `description?` ≤ 1000; `categoryId?`; `baseUomId`; `sellPrice` IsUnitPrice (default `'0'`); `minStock` IsQty (default `'0'`); `taxable` (default true); `isActive` (default true); `uoms?` maks 10 `{uomId, conversionFactor (IsPositiveQty, ≤ 4dp), barcode?, isDefaultPurchase?, isDefaultSales?}`.
- `avgCost` tidak pernah diterima dari API (400 karena whitelist).
- Satuan dasar otomatis dibuat sebagai ProductUom faktor 1. Satuan alternatif tidak boleh sama dengan satuan dasar atau duplikat → 422. Maksimal satu `isDefaultPurchase` dan satu `isDefaultSales` bernilai true; jika tidak ada, satuan dasar yang jadi default.
- Barcode unik di antara `products.barcode` dan `product_uoms.barcode` milik produk non-deleted → 409 "Barcode sudah dipakai".
- Update DTO: `sku, barcode, name, description, categoryId, sellPrice, minStock, taxable, isActive`. `baseUomId` tidak ada di DTO (400).
- PATCH ProductUom: hanya `barcode, isDefaultPurchase, isDefaultSales` (`conversionFactor` → 400). DELETE ProductUom: satuan dasar → 409 "Satuan dasar tidak bisa dihapus"; `isProductUomUsed` → 409 "Satuan sudah dipakai di transaksi atau daftar harga"; selain itu hapus fisik baris ProductUom (bukan entitas utama).
- DELETE produk: ada saldo `qtyOnHand > 0` atau `qtyReserved > 0` → 409 "Produk masih memiliki stok"; selain itu soft delete.
- Audit: CREATE/UPDATE/DELETE pada `Product`; perubahan satuan dicatat sebagai `UPDATE` Product dengan before/after daftar satuan.

- [ ] **Step 1: Tulis test e2e yang gagal:**
  - `'PURCHASING membuat produk dengan DUS=24; response memuat uoms PCS faktor "1" dan DUS faktor "24"; avgCost "0"'`
  - `'SALES POST /products → 403'`
  - `'avgCost di body → 400; baseUomId di PATCH → 400; conversionFactor di PATCH uom → 400'`
  - `'SKU duplikat → 409; barcode bentrok dengan barcode ProductUom produk lain → 409'`
  - `'GET /products/by-barcode/:code untuk barcode DUS mengembalikan uom DUS dan conversionFactor "24"'`
  - `'search menemukan produk lewat barcode satuan alternatif'`
  - `'hapus satuan dasar → 409; hapus satuan yang dipakai di price_list_items → 409; satuan tak terpakai → 200'`
  - `'produk dengan stok → DELETE 409'`
  - `'sellPrice "12.34567" → 400'`

- [ ] **Step 2:** Run → FAIL 404. **Step 3:** Implementasi. **Step 4:** e2e + tsc PASS.
- [ ] **Step 5: Commit** `feat(master): produk multi-satuan`

---

### Task 4: Supplier & customer

**Files:**
- Create: `backend/src/modules/master-data/partners/tax-identity.dto.ts`, `suppliers.{controller,service}.ts`, `customers.{controller,service}.ts`, `dto/{create-supplier,update-supplier,create-customer,update-customer,customer-terms,list-partners.query}.dto.ts`
- Test: `backend/test/e2e/partners.e2e-spec.ts`

**Interfaces:**
- Produces: `/suppliers` (GET `master.read`; tulis `suppliers.manage`), `/customers` (GET `master.read`; tulis `customers.manage`), `PATCH /customers/:id/terms` (`customers.terms`) dengan body `{creditLimit? (IsMoney), paymentTermDays? (0..365), priceListId? (UUID | null)}`.

Aturan:
- Field bersama: `code` (trim, uppercase, `^[A-Z0-9._-]{1,30}$`), `name` 1..200, `address?` ≤ 500, `city?` ≤ 100, `phone?` ≤ 30, `email?` IsEmail, `contactPerson?` ≤ 150, `taxIdType?`, `taxIdNumber?`, `nitku?` `^\d{22}$`, `isPkp`. Supplier juga `paymentTermDays` 0..365 di create/update.
- Identitas pajak (`TaxIdentityFields`): `taxIdType` dan `taxIdNumber` wajib dikirim berpasangan → 400; NPWP dan NIK `^\d{16}$`, PASPOR `^[A-Z0-9]{5,20}$`, LAINNYA ≤ 30. `isPkp = true` mewajibkan `taxIdType = NPWP` (nilai akhir setelah merge dengan data lama) → 422 "PKP wajib memiliki NPWP".
- Customer: `creditLimit`, `paymentTermDays`, `priceListId` **tidak** ada di create/update DTO (400); hanya lewat `/terms`. `priceListId` harus daftar harga aktif non-deleted → 422.
- DELETE (soft): supplier ditolak 409 bila ada purchase order atau supplier bill non-deleted yang merujuknya; customer ditolak 409 bila ada sales order atau invoice non-deleted ("Data masih dipakai dokumen").
- Audit CREATE/UPDATE/DELETE; `/terms` diaudit sebagai `UPDATE` dengan before/after field termin.

- [ ] **Step 1: Tulis test e2e yang gagal:**
  - `'PURCHASING membuat supplier PKP dengan NPWP 16 digit'`
  - `'NPWP 15 digit → 400; taxIdNumber tanpa taxIdType → 400; NIK 16 digit → 201'`
  - `'isPkp true dengan NIK → 422'`
  - `'SALES membuat customer; creditLimit di body → 400'`
  - `'SALES PATCH /customers/:id/terms → 403; FINANCE → 200 creditLimit "15000000"'`
  - `'priceListId daftar harga nonaktif → 422'`
  - `'PURCHASING POST /customers → 403'`

- [ ] **Step 2–4:** FAIL → implementasi → PASS (e2e + tsc).
- [ ] **Step 5: Commit** `feat(master): supplier dan customer`

---

### Task 5: Daftar harga & resolusi harga

**Files:**
- Create: `backend/src/modules/master-data/pricing/{pick-price.ts,price-lists.controller.ts,price-lists.service.ts,pricing.controller.ts,pricing.service.ts}`, `dto/{create-price-list,update-price-list,upsert-price-list-item,list-price-list-items.query,resolve-price.query}.dto.ts`
- Test: `backend/test/master-data/pick-price.spec.ts`, `backend/test/e2e/pricing.e2e-spec.ts`

**Interfaces:**
- Consumes: `ProductsService.resolveUom`.
- Produces:
  - `pickPriceListItem<T extends {minQty: Prisma.Decimal}>(items: readonly T[], qty: Prisma.Decimal): T | null`: item dengan `minQty` terbesar yang ≤ qty
  - `PricingService.resolve(db: Prisma.TransactionClient | PrismaService, input: {customerId?: string; productId: string; uomId: string; qty: Prisma.Decimal; date: Date}): Promise<ResolvedPrice>`, dengan `ResolvedPrice = {unitPrice: Prisma.Decimal; source: 'PRICE_LIST' | 'BASE_PRICE'; priceListId: string | null; conversionFactor: Prisma.Decimal}` (dipakai SO di Fase 4)
  - Endpoint: `/price-lists` CRUD (GET `master.read`, tulis `pricelists.manage`), `GET /price-lists/:id/items` (paginated, + product sku/name, uom code), `POST /price-lists/:id/items` (upsert pada `(priceListId, productId, uomId, minQty)`), `DELETE /price-lists/:id/items/:itemId`, `GET /pricing/resolve?customerId&productId&uomId&qty&date` (`master.read`)

Aturan:
- Daftar harga: `code` (aturan kode Task 2), `name` 1..100, `validFrom?`/`validTo?` (IsDateOnly, `validTo ≥ validFrom` → 422), `isActive`. DELETE (soft) ditolak 409 bila dirujuk customer non-deleted.
- Item: `productId`, `uomId` (harus ProductUom milik produk → 422), `minQty` IsPositiveQty (default `'1'`), `price` IsUnitPrice.
- Resolusi: customer (bila ada) → `priceListId` → daftar harga aktif, non-deleted, `validFrom ≤ date ≤ validTo` (null = terbuka) → item produk+satuan → `pickPriceListItem`. Jika tidak ada: `roundCost(product.sellPrice × conversionFactor)` dengan source `BASE_PRICE`.

- [ ] **Step 1: Tulis test unit + e2e yang gagal:**
  - unit: `'memilih minQty terbesar ≤ qty'` (items minQty 1/12/48, qty 20 → 12), `'qty di bawah semua minQty → null'`, `'qty tepat sama dengan minQty terpilih'`
  - e2e: `'tanpa customer → BASE_PRICE = sellPrice × faktor (sellPrice "1500", DUS 24 → "36000")'`, `'customer dengan GROSIR item DUS minQty 5 harga "33000": qty 5 → PRICE_LIST "33000", qty 4 → BASE_PRICE'`, `'daftar harga kedaluwarsa (validTo kemarin) → BASE_PRICE'`, `'item dengan satuan yang bukan milik produk → 422'`, `'SALES POST /price-lists → 403'`

- [ ] **Step 2–4:** FAIL → implementasi → PASS.
- [ ] **Step 5: Commit** `feat(master): daftar harga dan resolusi harga`

---

### Task 6: Stock engine — kartu stok, locking, moving average

**Files:**
- Create: `backend/src/modules/inventory/engine/{stock-math.ts,insufficient-stock.exception.ts,stock-engine.service.ts}`, `backend/src/modules/inventory/inventory.module.ts` (export `StockEngine`; didaftarkan di `app.module.ts`)
- Create: `backend/test/helpers/inventory-fixtures.ts`
- Test: `backend/test/inventory/stock-math.spec.ts`, `backend/test/inventory/stock-engine.db-spec.ts`, `backend/test/inventory/stock-engine-concurrency.db-spec.ts`

**Interfaces:**
- Produces:
  ```ts
  export type StockOperation =
    | { kind: 'IN'; productId: string; warehouseId: string; qty: Prisma.Decimal; unitCost: Prisma.Decimal }
    | { kind: 'OUT'; productId: string; warehouseId: string; qty: Prisma.Decimal; fromReserved?: boolean }
    | { kind: 'COUNT'; productId: string; warehouseId: string; countedQty: Prisma.Decimal; unitCost: Prisma.Decimal }
    | { kind: 'TRANSFER_OUT' | 'TRANSFER_IN' | 'RESERVE' | 'RELEASE'; productId: string; warehouseId: string; qty: Prisma.Decimal };
  export type StockReference = { refType: StockRefType; refId: string; refNumber: string; date: Date };
  export type AppliedMovement = {
    productId: string; warehouseId: string; type: StockMovementType;
    qtyChange: Prisma.Decimal; qtyOnHandAfter: Prisma.Decimal; qtyReservedAfter: Prisma.Decimal;
    unitCost: Prisma.Decimal; totalCost: Prisma.Decimal; avgCostAfter: Prisma.Decimal;
  };
  // stock-math.ts (murni, tanpa DB)
  export function nextAverageCost(totalQty: Prisma.Decimal, avgCost: Prisma.Decimal, inQty: Prisma.Decimal, inUnitCost: Prisma.Decimal): Prisma.Decimal;
  export function applyOperation(state: { onHand: Prisma.Decimal; reserved: Prisma.Decimal }, op: StockOperation): { onHand: Prisma.Decimal; reserved: Prisma.Decimal; qtyChange: Prisma.Decimal };
  // StockEngine (Injectable)
  apply(tx: Prisma.TransactionClient, ref: StockReference, ops: readonly StockOperation[]): Promise<AppliedMovement[]>;
  // test/helpers/inventory-fixtures.ts
  export async function seedStock(engine: StockEngine, prisma: PrismaClient, productId: string, warehouseId: string, qty: string, unitCost: string): Promise<void>; // ref OPENING, refNumber 'TEST-OPENING'
  ```
- `InsufficientStockException extends UnprocessableEntityException`: message "Stok tidak cukup", `errors: [{field: <sku>, messages: ["<kode gudang>: tersedia X, diminta Y"]}]` (bentuk `FieldError` yang sudah diteruskan filter).

Aturan `applyOperation` (melempar `InsufficientStockException`, atau `UnprocessableEntityException` "Kuantitas harus lebih dari 0" untuk qty ≤ 0):

| kind | onHand | reserved | syarat | qtyChange |
|---|---|---|---|---|
| IN, TRANSFER_IN | +q | – | – | +q |
| OUT | −q | −q bila `fromReserved` | `fromReserved`: reserved ≥ q; selain itu onHand−reserved ≥ q | −q |
| TRANSFER_OUT | −q | – | onHand−reserved ≥ q | −q |
| COUNT | = counted | – | counted ≥ reserved, kalau tidak 422 "Hitungan fisik di bawah stok yang dicadangkan" | counted−onHand (0 → tanpa movement) |
| RESERVE | – | +q | onHand−reserved ≥ q | +q (perubahan reserved) |
| RELEASE | – | −q | reserved ≥ q | −q (perubahan reserved) |

Algoritma `apply` (di dalam `tx` milik pemanggil):
1. productId unik, urut naik → `SELECT id, sku, avg_cost FROM products WHERE id = ANY(...) AND deleted_at IS NULL ORDER BY id FOR UPDATE`; jumlah baris kurang → 422 "Produk tidak ditemukan". Kunci produk ini adalah titik serialisasi semua penulis stok per produk.
2. Gudang: harus non-deleted dan `isActive` → 422 "Gudang tidak ditemukan atau tidak aktif".
3. Pasangan (productId, warehouseId) unik, urut → `INSERT INTO stock_balances ... SELECT ... FROM unnest(...) ON CONFLICT (product_id, warehouse_id) DO NOTHING`, lalu `SELECT ... FOR UPDATE ORDER BY product_id, warehouse_id`. Semua SQL lewat tagged template `$queryRaw`/`$executeRaw` (parameter, tanpa string concat).
4. Jalankan ops berurutan pada state di memori. Biaya:
   - IN: `avg = nextAverageCost(qtyTotal, avg, q, unitCost)`, dengan `qtyTotal` = Σ onHand produk di semua gudang + qty in-transit (Σ `baseQty` baris `stock_transfers` berstatus `IN_TRANSIT`, non-deleted), dihitung sekali per produk lalu diperbarui di memori.
   - COUNT positif: sama dengan IN memakai `op.unitCost`. COUNT negatif, OUT, TRANSFER_*: `unitCost = avg` saat itu.
   - `totalCost = roundMoney(qtyChange × unitCost)` (bertanda); RESERVE/RELEASE `totalCost = 0`.
5. Tulis: update tiap balance yang tersentuh, `createMany` movement (`movementDate = ref.date`, `createdById` dari RequestContext), update `products.avg_cost` yang berubah. Kembalikan `AppliedMovement[]` sesuai urutan ops (COUNT selisih 0 tidak menghasilkan entri).

- [ ] **Step 1: Tulis test unit yang gagal** (`stock-math.spec.ts`):
  - `nextAverageCost`: `(0,0,10,1000)→"1000"`, `(10,1000,10,2000)→"1500"`, `(3,1000,1,1001)→"1000.25"`, `(3,1000,7,"333.3333")→"533.3333"`
  - `applyOperation`: OUT melebihi available (onHand 10, reserved 8, q 3) → `InsufficientStockException`; OUT `fromReserved` (10/8, q 8) → onHand 2, reserved 0; RELEASE > reserved → throw; COUNT 5 dengan reserved 6 → 422; COUNT sama dengan onHand → qtyChange 0; qty 0 → 422

- [ ] **Step 2:** Run → FAIL. **Step 3:** Implementasi `stock-math.ts` + exception. **Step 4:** unit PASS.

- [ ] **Step 5: Tulis db-spec yang gagal** (`stock-engine.db-spec.ts`, semua dalam `withRollback`; produk/gudang dibuat di dalam tx):
  - `'IN dua gudang memperbarui avg lintas gudang'`: IN 10@1000 gudang A, lalu IN 10@2000 gudang B → `products.avg_cost = 1500`, movement kedua `avgCostAfter "1500"`, `qtyOnHandAfter "10"`
  - `'OUT memakai avg sebagai unitCost dan totalCost bertanda'`: setelah kasus di atas, OUT 4 dari A → `unitCost "1500"`, `totalCost "-6000"`
  - `'stok kurang → 422 dan tidak ada movement/perubahan saldo'` (savepoint: jalankan di tx terpisah dalam rollback lalu cek count)
  - `'RESERVE mengurangi available; OUT tanpa fromReserved melebihi available ditolak'`
  - `'COUNT menghasilkan ADJUSTMENT bertanda; COUNT positif memakai unitCost op untuk avg'`
  - `'produk soft-deleted atau gudang nonaktif → 422'`
  - `'qty in-transit ikut qtyTotal'`: produk stok 10@1000 di A, buat `stockTransfer` IN_TRANSIT dengan baris baseQty 10 dan saldo A di-OUT lewat TRANSFER_OUT 10; IN 10@2000 di B → avg `"1500"` (tanpa in-transit akan `"2000"`)
  - `'movement tidak bisa di-UPDATE (trigger)'` sudah ada di Fase 1; tidak diulang.

- [ ] **Step 6: Tulis db-spec konkurensi yang gagal** (`stock-engine-concurrency.db-spec.ts`, data **committed**: produk/gudang tagged dibuat lewat `createTestProduct/Warehouse`, di-soft-delete di `afterAll`):
  - `'20 OUT paralel @1 dari stok 10 → tepat 10 sukses, 10 gagal InsufficientStock, onHand akhir 0, 10 movement OUT'`
  - `'15 RESERVE paralel @1 dari stok 10 → reserved akhir 10'`
  - `'transaksi [A,B] dan [B,A] paralel ×10 → semua sukses tanpa deadlock (tidak ada error 40P01)'`

- [ ] **Step 7:** Run `npm run test:db -w backend -- stock-engine` → FAIL. **Step 8:** Implementasi `StockEngine`. **Step 9:** db + unit + tsc PASS.
- [ ] **Step 10: Commit** `feat(inventory): stock engine dengan locking dan moving average`

---

### Task 7: Posting jurnal (minimal)

**Files:**
- Create: `backend/src/modules/accounting/{accounting.module.ts,journal-posting.service.ts}` (module global, export `JournalPostingService`)
- Test: `backend/test/accounting/journal-posting.db-spec.ts`

**Interfaces:**
- Produces:
  ```ts
  export type JournalLineDraft = { key: AccountMappingKey; debit?: Prisma.Decimal; credit?: Prisma.Decimal; description?: string };
  export type JournalDraft = { date: Date; source: JournalSource; refId: string; refNumber: string; notes?: string; lines: readonly JournalLineDraft[] };
  post(tx: Prisma.TransactionClient, draft: JournalDraft): Promise<JournalEntry | null>;
  ```

Aturan:
- Nominal di-`roundMoney`; baris bernilai 0 dibuang; tidak ada baris tersisa → kembalikan `null` (tanpa nomor JV).
- Σ debit ≠ Σ kredit → `InternalServerErrorException('Jurnal tidak seimbang')` (bug pemanggil, bukan input user).
- Periode: tahun/bulan dari `periodOf(draft.date, timezone perusahaan)`; `SELECT ... FROM fiscal_periods WHERE year=? AND month=? FOR SHARE`. Tidak ada → 422 "Periode fiskal YYYY-MM belum dibuat"; `CLOSED` → 422 "Periode fiskal YYYY-MM sudah ditutup".
- Akun dari `AccountMapping[key]`; akun harus `isActive`, `isPostable`, non-deleted → kalau tidak 422 "Pemetaan akun <KEY> belum diatur atau tidak valid".
- Nomor dari `DocumentNumberService.next(tx, 'JOURNAL', date)`; entry `status POSTED`; audit `POST` pada `JournalEntry`.

- [ ] **Step 1: Tulis db-spec yang gagal** (`withRollback`):
  - `'jurnal seimbang tersimpan dengan nomor JV dan 2 baris ke akun INVENTORY & INVENTORY_ADJUSTMENT'` (tanggal hari ini; periode seed 2026 OPEN)
  - `'tidak seimbang → throw'`
  - `'periode CLOSED → 422'` (buat `fiscalPeriod` 2001-01 CLOSED di dalam tx)
  - `'periode belum ada → 422'` (tanggal 2002-02-10)
  - `'semua nominal 0 → null dan tidak ada journal_entries baru'`
  - `'pemetaan ke akun non-postable → 422'` (ubah mapping di dalam tx ke akun induk `isPostable=false`)
- [ ] **Step 2–4:** FAIL → implementasi → PASS.
- [ ] **Step 5: Commit** `feat(accounting): layanan posting jurnal otomatis`

---

### Task 8: API baca persediaan — saldo, kartu stok, low stock

**Files:**
- Create: `backend/src/modules/inventory/queries/{inventory-queries.controller,inventory-queries.service}.ts`, `dto/{list-balances,list-movements,list-low-stock}.query.ts`
- Test: `backend/test/e2e/inventory-queries.e2e-spec.ts`

**Interfaces:**
- Consumes: `StockEngine`, `seedStock`.
- Produces (semua `inventory.read`):
  - `GET /inventory/balances?warehouseId&productId&search&nonZero=true` → item `{productId, warehouseId, qtyOnHand, qtyReserved, qtyAvailable, product: {sku, name, baseUom: {code}}, warehouse: {code, name}}`; sortBy `sku|qtyOnHand` (default sku asc)
  - `GET /inventory/movements?productId (wajib)&warehouseId&from&to` → kartu stok urut `createdAt` naik secara default (`sortOrder` bisa diubah), + `warehouse {code}`
  - `GET /inventory/low-stock` → `{productId, sku, name, minStock, qtyAvailable}` untuk produk aktif non-deleted dengan `minStock > 0` dan Σ(onHand − reserved) di gudang **NORMAL** aktif ≤ minStock; paginated, urut kekurangan terbesar. Query `$queryRaw` dengan `Prisma.sql` (parameter).
  - `qtyAvailable` dihitung di service (string Decimal), tidak disimpan.

- [ ] **Step 1: Tulis test e2e yang gagal:**
  - `'saldo menampilkan qtyAvailable = onHand − reserved'` (seedStock 10, lalu engine RESERVE 3 → available "7")
  - `'kartu stok produk berisi movement urut waktu dengan refNumber'`
  - `'productId wajib di /inventory/movements → 400'`
  - `'low stock: minStock 5, available 4 → muncul; stok di gudang DAMAGED tidak dihitung'`
  - `'tanpa login → 401'` (semua role memegang `inventory.read`, jadi tidak ada kasus 403)
- [ ] **Step 2–4:** FAIL → implementasi → PASS.
- [ ] **Step 5: Commit** `feat(inventory): saldo, kartu stok, dan low stock`

---

### Task 9: Stock opname / adjustment dengan approval

**Files:**
- Create: `backend/src/modules/inventory/adjustments/{stock-adjustments.controller,stock-adjustments.service}.ts`, `dto/{create-stock-adjustment,update-stock-adjustment,list-stock-adjustments.query,reject.dto}.ts`
- Test: `backend/test/e2e/stock-adjustments.e2e-spec.ts`

**Interfaces:**
- Consumes: `StockEngine.apply` (op `COUNT`), `JournalPostingService.post`, `DocumentNumberService.next(tx,'STOCK_ADJUSTMENT',date)`, `WarehousesService.assertUsable`, `todayIn`, `parseDateOnly`.
- Produces endpoint:
  - `POST /stock-adjustments` (`inventory.adjust`), `GET /stock-adjustments` & `GET :id` (`inventory.read`), `PATCH :id` & `DELETE :id` (`inventory.adjust`, hanya DRAFT)
  - `POST :id/submit` (`inventory.adjust`, DRAFT→SUBMITTED), `POST :id/approve` (`inventory.approve`, SUBMITTED→APPROVED), `POST :id/reject` (`inventory.approve`, SUBMITTED→REJECTED, body `{reason?: string ≤ 500}`), `POST :id/cancel` (`inventory.adjust`, DRAFT/SUBMITTED→CANCELLED)

Aturan:
- Create DTO: `warehouseId`, `date` (IsDateOnly; > `todayIn(timezone)` → 422 "Tanggal tidak boleh di masa depan"), `reason` 1..500, `notes?` ≤ 1000, `lines` 1..500 `{productId, countedQty (IsQty), unitCost? (IsUnitPrice)}`; productId duplikat → 422. Produk harus aktif non-deleted.
- Simpan per baris: `systemQty` = onHand saat itu (0 bila belum ada saldo), `differenceQty = counted − system`, `unitCost` = input ?? `product.avgCost`. Nomor ADJ sesuai `date`. Audit CREATE.
- Transisi: `updateMany({where: {id, status: <asal>, deletedAt: null}})`; count 0 → 409.
- Approve, dalam satu transaksi:
  1. `SELECT ... FROM stock_adjustments WHERE id=? FOR UPDATE`; status ≠ SUBMITTED → 409.
  2. Maker-checker: `createdById === user.id` → 403 "Penyetuju tidak boleh pembuat dokumen".
  3. `StockEngine.apply` dengan op `COUNT` per baris (`unitCost` = line.unitCost), ref `{refType: STOCK_ADJUSTMENT, refId, refNumber, date}`.
  4. Perbarui baris dengan `systemQty`/`differenceQty` aktual hasil engine (selisih dihitung ulang dari saldo terkunci) dan `unitCost` yang dipakai.
  5. Jurnal: Σ nilai movement positif → D `INVENTORY` / K `INVENTORY_ADJUSTMENT`; Σ |nilai| movement negatif → D `INVENTORY_ADJUSTMENT` / K `INVENTORY`; source `STOCK_ADJUSTMENT`. Nilai jurnal = Σ `totalCost` movement (buku besar = kartu stok).
  6. Status APPROVED, `approvedById`, `approvedAt`; audit APPROVE.
- Kegagalan apa pun (periode tutup, hitungan < reserved) me-rollback semuanya; dokumen tetap SUBMITTED.

- [ ] **Step 1: Tulis test e2e yang gagal** (gudang & produk tagged; stok awal via `seedStock`; user WAREHOUSE pembuat, MANAGER penyetuju):
  - `'WAREHOUSE membuat ADJ: nomor ADJ-YYYYMM-NNNN, systemQty "10", differenceQty "-2"'`
  - `'tanggal besok → 422; produk duplikat → 422'`
  - `'PATCH setelah submit → 409; DELETE DRAFT → soft delete'`
  - `'WAREHOUSE approve → 403 (permission); MANAGER approve dokumen buatannya sendiri → 403'`
  - `'approve: stok menjadi 8, movement ADJUSTMENT -2 dengan unitCost = avg, jurnal D INVENTORY_ADJUSTMENT / K INVENTORY sebesar 2×avg'`
  - `'stok bergerak setelah draft (IN +5 via engine) → approve menghitung ulang: differenceQty akhir "-7", onHand akhir sama dengan countedQty'`
  - `'countedQty di bawah reserved → approve 422 dan status tetap SUBMITTED'`
  - `'selisih positif dengan unitCost "2000" memperbarui avg dan jurnal D INVENTORY / K INVENTORY_ADJUSTMENT'`
  - `'dua approve paralel → satu 200, satu 409; hanya satu set movement'`
  - `'reject dan cancel mengikuti state machine; approve setelah cancel → 409'`
- [ ] **Step 2–4:** FAIL → implementasi → PASS.
- [ ] **Step 5: Commit** `feat(inventory): stock opname dan adjustment dengan approval`

---

### Task 10: Transfer antar gudang

**Files:**
- Create: `backend/src/modules/inventory/transfers/{stock-transfers.controller,stock-transfers.service}.ts`, `dto/{create-stock-transfer,update-stock-transfer,list-stock-transfers.query}.ts`
- Test: `backend/test/e2e/stock-transfers.e2e-spec.ts`

**Interfaces:**
- Consumes: `StockEngine.apply` (TRANSFER_OUT/TRANSFER_IN), `ProductsService.resolveUom`, `DocumentNumberService.next(tx,'STOCK_TRANSFER',date)`, `WarehousesService.assertUsable`.
- Produces: `POST /stock-transfers`, `PATCH :id`, `DELETE :id` (DRAFT), `POST :id/ship` (DRAFT→IN_TRANSIT), `POST :id/receive` (IN_TRANSIT→RECEIVED), `POST :id/cancel` (DRAFT/IN_TRANSIT→CANCELLED): semua `inventory.transfer`; GET list/`:id` (`inventory.read`).

Aturan:
- Create DTO: `fromWarehouseId`, `toWarehouseId` (sama → 422 "Gudang asal dan tujuan harus berbeda"), `date` (bukan masa depan), `notes?`, `lines` 1..500 `{productId, uomId, qty (IsPositiveQty)}`; pasangan (productId, uomId) duplikat → 422. Snapshot `conversionFactor`, `baseQty = roundQty(qty × faktor)` (0 → 422).
- Ship: kunci dokumen `FOR UPDATE`, status DRAFT; TRANSFER_OUT per baris dari gudang asal; `shippedAt`; audit `UPDATE` dengan after `{status: 'IN_TRANSIT'}`.
- Receive: TRANSFER_IN per baris ke gudang tujuan; `receivedAt`. Penerimaan parsial tidak didukung di v1.
- Cancel IN_TRANSIT: TRANSFER_IN kembali ke **gudang asal** (barang dianggap kembali); cancel DRAFT tanpa movement. Audit CANCEL.
- Tidak ada jurnal (spec §8.1); HPP tidak berubah.

- [ ] **Step 1: Tulis test e2e yang gagal:**
  - `'transfer 2 DUS (faktor 24) dari A ke B: ship → A berkurang 48, receive → B bertambah 48; avgCost produk tetap'`
  - `'ship melebihi available → 422 "Stok tidak cukup", status tetap DRAFT'`
  - `'asal = tujuan → 422; satuan bukan milik produk → 422'`
  - `'cancel saat IN_TRANSIT mengembalikan stok ke A (movement TRANSFER_IN di A)'`
  - `'receive dua kali → 409'`
  - `'SALES POST /stock-transfers → 403'`
- [ ] **Step 2–4:** FAIL → implementasi → PASS.
- [ ] **Step 5: Commit** `feat(inventory): transfer antar gudang`

---

## Verifikasi akhir fase

- `npm test -w backend`, `npm run test:db -w backend`, `npm run test:e2e -w backend`, `npm run typecheck -w backend`, `npm run build -w backend`, `npm audit --audit-level=high`.
- Smoke test build: login admin, buat produk + gudang, opname, approve oleh user lain, cek kartu stok dan jurnal; Swagger memuat tag `products`, `inventory`, `stock-adjustments`, `stock-transfers`.
- Data test: master tagged ter-soft-delete; user test terhapus.

## Batasan yang disengaja (dicatat untuk pemilik)

- **Saldo awal** dimasukkan lewat opname (selisih positif + `unitCost`), sehingga lawan jurnalnya `INVENTORY_ADJUSTMENT`, bukan ekuitas saldo awal. Fitur saldo awal khusus (ref `OPENING`, akun ekuitas) menyusul bersama modul akuntansi.
- **Low stock alert** berupa endpoint; notifikasi di UI dikerjakan di Fase 5/6.
- **HPP terlihat** oleh semua pemegang `inventory.read`; pembatasan per role menyusul bila diminta.
