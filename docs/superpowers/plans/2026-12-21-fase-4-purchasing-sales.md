# Fase 4: Purchasing (PO, GRN, AP) & Sales (SO, DO, Invoice, AR, Return) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task (eksekusi inline, tanpa subagent — aturan global pemilik). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** API dokumen pembelian (PO → GRN → tagihan supplier → pembayaran) dan penjualan (SO → surat jalan → invoice → pelunasan → retur), lengkap dengan kartu stok, HPP moving average, PPN, jurnal otomatis, dan pengaman konkurensi.

**Architecture:** Modul baru `backend/src/modules/{purchasing,sales,finance}` mengikuti pola `inventory/transfers` (controller tipis → service `$transaction` → `lockForStatus` dengan `SELECT ... FOR UPDATE` → `StockEngine.apply` → `JournalPostingService.post` → `AuditService.record`). Perhitungan baris (diskon, DPP, PPN) ada di satu fungsi murni `computeLine`, dipakai semua dokumen. Satu migrasi kecil menambah `credited_amount` di invoice dan CHECK constraint untuk qty/nominal dokumen.

**Tech Stack:** NestJS 12, Prisma 7.10 (`@prisma/adapter-pg`), PostgreSQL 16, class-validator, Jest (unit/db/e2e).

**Spec:** `docs/superpowers/specs/2026-12-21-mini-erp-design.md` (§4, §8 Purchasing/Sales/Finance/Pajak, §8.1, §8.2, §9). Kebutuhan asal: `prompt.md` bagian 3 & 4.

## Global Constraints

- Semua constraint di "Global Constraints" rencana Fase 3 tetap berlaku (Decimal, pembulatan HALF_UP, satuan dasar, soft delete, 404/409/422, audit di transaksi yang sama, tanpa `any`).
- Status dokumen: hanya `DRAFT` yang bisa diedit/dihapus. Dokumen `POSTED` tidak bisa diedit, dihapus, atau dibatalkan di v1 (lihat "Batasan yang disengaja"). Transisi ilegal → 409 `INVALID_STATUS_MESSAGE` (`inventory/documents/document-rules.ts`).
- Urutan kunci per transaksi (anti-deadlock): **baris dokumen induk** (PO/SO/invoice/bill/payment) `FOR UPDATE` → baris dokumen sumber (GRN line/DO line/bill/invoice, urut id) `FOR UPDATE` → `StockEngine.apply` (produk → saldo) → jurnal → audit. Baris customer dikunci sebelum SO saat cek batas kredit.
- Engine dipanggil **sebelum** status dokumen diubah (kontrak basis moving average).
- Baris dokumen dengan qty menyimpan `uomId`, `conversionFactor` (snapshot), `qty`, `baseQty = roundQty(qty × faktor)`; `baseQty` 0 → 422 "Kuantitas dalam satuan dasar harus lebih dari 0".
- Diskon baris **hanya persen** (`discountPercent`, `^\d{1,2}(\.\d{1,2})?$|^100(\.0{1,2})?$`). Diskon header (nominal) hanya di invoice penjualan.
- PPN: snapshot `taxRateId, taxRatePercent, dppNumerator, dppDenominator` di baris. Tarif harus aktif, tidak terhapus, dan berlaku pada tanggal dokumen.
- Nomor dokumen dari `DocumentNumberService.next(tx, <DocumentType>, date)` saat **create** (sama dengan Fase 3).
- Tanggal dokumen lewat `documentDate(tx, value)` (tidak boleh di masa depan).
- Jurnal memakai `source` yang sesuai di enum `JournalSource`; nilai persediaan di jurnal = Σ `totalCost` movement (buku besar = kartu stok).

## Review Focus

1. **Pengiriman/penerimaan paralel pada baris yang sama**: dua GRN (atau dua DO) yang masing-masing sah tapi bersama-sama melebihi sisa qty: hanya satu yang boleh lolos. → test konkurensi di Task 4 dan Task 7.
2. **Pembayaran ganda pada tagihan yang sama**: dua pembayaran paralel yang jumlahnya melebihi sisa: satu ditolak 422, `paidAmount` tidak pernah > `grandTotal`. → test di Task 10.
3. **Batas kredit dilewati lewat konfirmasi SO bersamaan**: dua SO dikonfirmasi paralel, masing-masing di bawah limit tapi totalnya di atas: satu ditolak. → test di Task 6.
4. **Pembulatan PPN 11/12 dan diskon header**: Σ baris harus persis sama dengan total header, dan jurnal invoice seimbang untuk qty/harga pecahan. → test unit di Task 1 dan e2e di Task 8.
5. **Retur parsial bertahap**: retur kedua yang menghabiskan sisa qty harus mengembalikan nilai sisa persis (tanpa selisih 0,01), dan stok kembali pada HPP saat dikirim, bukan avg saat ini. → test di Task 9.

---

## File Structure

```
backend/prisma/
├── schema.prisma                                   # + SalesInvoice.creditedAmount
├── migrations/<ts>_fase4_document_guards/migration.sql  # kolom + CHECK + partial unique (SQL mentah ditambahkan manual)
└── seed-data/cash-bank-accounts.ts + seed-runner.ts    # KAS (1-1100), BANK (1-1200)
backend/src/
├── common/documents/line-amounts.ts                # computeLine, allocateHeaderDiscount, sumTotals, prorateLine
├── core/auth/permissions.ts                        # + permission fase 4
├── modules/accounting/journal-posting.service.ts   # JournalLineDraft menerima accountId
├── modules/master-data/tax-rates/tax-snapshot.ts   # resolveTaxSnapshot
├── modules/master-data/partners/credit-exposure.ts # customerExposure
├── modules/purchasing/
│   ├── purchasing.module.ts
│   ├── purchase-orders/{purchase-orders.controller,purchase-orders.service}.ts + dto/
│   ├── goods-receipts/{goods-receipts.controller,goods-receipts.service}.ts + dto/
│   └── supplier-bills/{supplier-bills.controller,supplier-bills.service}.ts + dto/
├── modules/sales/
│   ├── sales.module.ts
│   ├── sales-orders/{sales-orders.controller,sales-orders.service}.ts + dto/
│   ├── delivery-orders/{delivery-orders.controller,delivery-orders.service}.ts + dto/
│   ├── sales-invoices/{sales-invoices.controller,sales-invoices.service}.ts + dto/
│   └── sales-returns/{sales-returns.controller,sales-returns.service}.ts + dto/
└── modules/finance/
    ├── finance.module.ts
    ├── cash-bank-accounts/{cash-bank-accounts.controller,cash-bank-accounts.service}.ts + dto/
    ├── payments/{payments.controller,payments.service}.ts + dto/
    └── payment-status.ts                           # paymentStatusOf
backend/test/
├── helpers/trade-fixtures.ts                       # createTestSupplier/Customer, approvedPo, confirmedSo, ...
├── common/line-amounts.spec.ts, finance/payment-status.spec.ts
├── accounting/journal-posting.db-spec.ts (tambah kasus), db/fase4-guards.db-spec.ts
├── purchasing/purchasing-concurrency.db-spec.ts, sales/sales-concurrency.db-spec.ts, finance/payments-concurrency.db-spec.ts
└── e2e/{purchase-orders,goods-receipts,supplier-bills,sales-orders,delivery-orders,sales-invoices,sales-returns,cash-bank-accounts,payments}.e2e-spec.ts
```

---

### Task 1: Fondasi — permission, perhitungan baris, snapshot pajak

**Files:**
- Modify: `backend/src/core/auth/permissions.ts`
- Create: `backend/src/common/documents/line-amounts.ts`, `backend/src/modules/master-data/tax-rates/tax-snapshot.ts`, `backend/src/modules/finance/payment-status.ts`
- Test: `backend/test/common/line-amounts.spec.ts`, `backend/test/finance/payment-status.spec.ts`, `backend/test/core/permissions.spec.ts` (tambah kasus)

**Interfaces:**
- Produces:
  ```ts
  // line-amounts.ts (murni, tanpa DB)
  export type TaxSnapshot = { taxRateId: string; ratePercent: Prisma.Decimal; dppNumerator: number; dppDenominator: number };
  export type LineInput = { qty: Prisma.Decimal; unitPrice: Prisma.Decimal; discountPercent: Prisma.Decimal; extraDiscount?: Prisma.Decimal; tax: TaxSnapshot | null };
  export type LineAmounts = { lineSubtotal: Prisma.Decimal; discountAmount: Prisma.Decimal; dppAmount: Prisma.Decimal; taxAmount: Prisma.Decimal; lineTotal: Prisma.Decimal };
  export type DocumentTotals = { subtotal: Prisma.Decimal; discountTotal: Prisma.Decimal; dppTotal: Prisma.Decimal; taxTotal: Prisma.Decimal; grandTotal: Prisma.Decimal };
  export function computeLine(input: LineInput): LineAmounts;
  export function allocateHeaderDiscount(nets: readonly Prisma.Decimal[], amount: Prisma.Decimal): Prisma.Decimal[];
  export function sumTotals(lines: readonly LineAmounts[]): DocumentTotals;
  export function prorateLine(line: LineAmounts & { baseQty: Prisma.Decimal }, partBaseQty: Prisma.Decimal, alreadyReturned: LineAmounts & { baseQty: Prisma.Decimal }, tax: TaxSnapshot | null): LineAmounts;
  // tax-snapshot.ts
  export async function resolveTaxSnapshot(tx: Prisma.TransactionClient, taxRateId: string, date: Date): Promise<TaxSnapshot>;
  // payment-status.ts
  export function paymentStatusOf(grandTotal: Prisma.Decimal, settled: Prisma.Decimal): PaymentStatus; // settled = paid (+ credited)
  ```
- `PERMISSIONS` tambahan: `'purchasing.read','purchasing.manage','purchasing.approve','purchasing.receive','purchasing.bill','sales.read','sales.manage','sales.price_override','sales.deliver','sales.invoice','sales.return','finance.read','finance.payment','finance.cashbank'`

Aturan:
- `computeLine`:
  - `lineSubtotal = roundMoney(qty × unitPrice)`
  - `discountAmount = roundMoney(lineSubtotal × discountPercent / 100) + (extraDiscount ?? 0)`
  - `net = lineSubtotal − discountAmount`; net < 0 → `UnprocessableEntityException('Diskon melebihi nilai baris')`
  - dengan pajak: `dppAmount = roundMoney(net × dppNumerator / dppDenominator)`, `taxAmount = roundMoney(dppAmount × ratePercent / 100)`. Tanpa pajak: keduanya `0`.
  - `lineTotal = net + taxAmount`
- `allocateHeaderDiscount`: porsi per baris = `roundMoney(amount × net_i / Σnet)`. Sisa pembulatan masuk ke baris dengan net terbesar (indeks terkecil bila seri). `amount > Σnet` → 422 "Diskon melebihi nilai dokumen". `amount = 0` → semua 0.
- `sumTotals`: subtotal = Σ lineSubtotal, discountTotal = Σ discountAmount, dppTotal = Σ dpp, taxTotal = Σ tax, `grandTotal = subtotal − discountTotal + taxTotal`.
- `prorateLine` (untuk retur):
  - Jika `partBaseQty + alreadyReturned.baseQty = line.baseQty` (menghabiskan sisa): `lineSubtotal` dan `discountAmount` = nilai baris − yang sudah diretur.
  - Selain itu: masing-masing `roundMoney(nilai × partBaseQty / line.baseQty)`.
  - DPP/PPN dihitung ulang dari net dengan rumus `computeLine`. Jika menghabiskan sisa, `dppAmount`/`taxAmount` = nilai baris − yang sudah diretur, supaya Σ retur = nilai invoice persis.
- `resolveTaxSnapshot`: tarif harus `isActive`, `deletedAt null`, `validFrom ≤ date ≤ validTo` (null = terbuka) → selain itu 422 "Tarif pajak tidak berlaku pada tanggal dokumen".
- `paymentStatusOf`: settled = 0 → `UNPAID`; 0 < settled < grand → `PARTIAL`; settled ≥ grand → `PAID`. Grand 0 → `PAID`.
- Peta role:
  - SUPER_ADMIN semua; MANAGER semua kecuali `users.manage`, `settings.manage` (aturan filter yang sudah ada otomatis mencakup permission baru).
  - PURCHASING: + `purchasing.read, purchasing.manage, purchasing.receive`
  - WAREHOUSE: + `purchasing.read, purchasing.receive, sales.read, sales.deliver, sales.return`
  - SALES: + `sales.read, sales.manage, sales.invoice, sales.return`
  - FINANCE: + `purchasing.read, purchasing.bill, sales.read, sales.invoice, finance.read, finance.payment, finance.cashbank`

- [ ] **Step 1: Tulis test unit yang gagal**

```ts
// line-amounts.spec.ts
it('PPN 12% DPP 11/12 dengan diskon 10%', () => {
  const r = computeLine({ qty: d('3'), unitPrice: d('33333.3333'), discountPercent: d('10'), tax: ppn12 });
  expect([r.lineSubtotal, r.discountAmount, r.dppAmount, r.taxAmount, r.lineTotal].map(String))
    .toEqual(['100000', '10000', '82500', '9900', '99900']);
});
it('tanpa pajak: dpp & tax 0, lineTotal = net', ...);                 // qty 2 × 1500, diskon 0 → total "3000", dpp "0"
it('diskon 100% → lineTotal 0; extraDiscount melebihi net → 422', ...);
it('allocateHeaderDiscount membagi proporsional dan sisa ke baris terbesar', () =>
  expect(allocateHeaderDiscount([d('100'), d('200'), d('300')], d('100')).map(String)).toEqual(['16.67', '33.33', '50']));
it('allocateHeaderDiscount: Σ porsi selalu = amount', ...);           // nets 3 × "33.33", amount "10" → Σ "10"
it('allocateHeaderDiscount > Σnet → 422', ...);
it('sumTotals: grandTotal = subtotal − discountTotal + taxTotal', ...);
it('prorateLine: retur 1 dari 3 lalu 2 sisanya → Σ dua retur = nilai baris persis', ...);
//   baris qty 3 @ "10000" diskon 0 PPN 12% 11/12: retur 1 → subtotal "3333.33"; retur 2 (sisa) → subtotal "6666.67", tax total kedua retur = tax baris
// payment-status.spec.ts
it.each([['100','0','UNPAID'],['100','40','PARTIAL'],['100','100','PAID'],['0','0','PAID']])(...);
// permissions.spec.ts
it('WAREHOUSE boleh terima barang & kirim, tidak boleh buat PO/SO', ...);
it('SALES tidak boleh override harga, approve PO, atau bayar', ...);
it('FINANCE boleh tagihan supplier & pembayaran, tidak boleh buat PO', ...);
```

- [ ] **Step 2:** Run `npm test -w backend -- line-amounts payment-status permissions` → FAIL (modul tidak ada).
- [ ] **Step 3:** Implementasi sesuai aturan di atas.
- [ ] **Step 4:** Run `npm test -w backend` dan `npm run typecheck -w backend` → PASS.
- [ ] **Step 5: Commit** `feat(trade): permission, perhitungan baris dokumen, snapshot pajak`

---

### Task 2: Migrasi pengaman dokumen, seed kas/bank, jurnal dengan akun langsung, fixture

**Files:**
- Modify: `backend/prisma/schema.prisma` (`SalesInvoice.creditedAmount Decimal @default(0) @map("credited_amount") @db.Decimal(18, 2)`)
- Create: `backend/prisma/migrations/<ts>_fase4_document_guards/migration.sql` (via `backend/scripts/new-migration.sh fase4_document_guards`, lalu SQL mentah ditambahkan di bawah hasil diff)
- Create: `backend/prisma/seed-data/cash-bank-accounts.ts`; Modify: `backend/prisma/seed-runner.ts`
- Modify: `backend/src/modules/accounting/journal-posting.service.ts`
- Create: `backend/test/helpers/trade-fixtures.ts`
- Test: `backend/test/db/fase4-guards.db-spec.ts`, `backend/test/accounting/journal-posting.db-spec.ts` (tambah kasus), `backend/test/seed/seed.db-spec.ts` (tambah kasus)

**Interfaces:**
- Produces:
  - `JournalLineDraft = ({ key: AccountMappingKey } | { accountId: string }) & { debit?; credit?; description? }`. Untuk `accountId` berlaku validasi yang sama (aktif, postable, tidak terhapus) → 422 "Akun jurnal tidak valid".
  - Seed `CASH_BANK_TEMPLATE`: `{code:'KAS', name:'Kas', accountCode:'1-1100'}`, `{code:'BANK', name:'Bank', accountCode:'1-1200'}`, upsert idempoten berdasarkan code aktif.
  - `trade-fixtures.ts`:
    - `createTestSupplier(db, opts?: {isPkp?: boolean; paymentTermDays?: number}): Promise<Supplier>`
    - `createTestCustomer(db, opts?: {isPkp?: boolean; creditLimit?: string; paymentTermDays?: number; priceListId?: string}): Promise<Customer>`
    - `ppnTaxRateId(db): Promise<string>`: id tarif PPN seed yang berlaku hari ini

SQL mentah (setelah hasil diff):
```sql
ALTER TABLE "supplier_bills" ADD CONSTRAINT "supplier_bills_paid_range" CHECK ("paid_amount" >= 0 AND "paid_amount" <= "grand_total");
ALTER TABLE "sales_invoices" ADD CONSTRAINT "sales_invoices_settled_range" CHECK ("paid_amount" >= 0 AND "credited_amount" >= 0 AND "paid_amount" + "credited_amount" <= "grand_total");
ALTER TABLE "purchase_order_lines" ADD CONSTRAINT "po_lines_received_range" CHECK ("received_base_qty" >= 0 AND "received_base_qty" <= "base_qty");
ALTER TABLE "goods_receipt_lines" ADD CONSTRAINT "grn_lines_billed_range" CHECK ("billed_base_qty" >= 0 AND "billed_base_qty" <= "base_qty");
ALTER TABLE "sales_order_lines" ADD CONSTRAINT "so_lines_qty_range" CHECK ("reserved_base_qty" >= 0 AND "shipped_base_qty" >= 0 AND "reserved_base_qty" + "shipped_base_qty" <= "base_qty");
ALTER TABLE "delivery_order_lines" ADD CONSTRAINT "do_lines_invoiced_range" CHECK ("invoiced_base_qty" >= 0 AND "invoiced_base_qty" <= "base_qty");
ALTER TABLE "payments" ADD CONSTRAINT "payments_amount_pos" CHECK ("amount" > 0);
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_target" CHECK ("amount" > 0 AND (("supplier_bill_id" IS NULL) <> ("sales_invoice_id" IS NULL)));
CREATE UNIQUE INDEX "supplier_bills_invoice_no_active_key" ON "supplier_bills" ("supplier_id", "supplier_invoice_no") WHERE "deleted_at" IS NULL AND "status" <> 'CANCELLED';
```

- [ ] **Step 1: Cek DB sebelum migrasi** (aturan keamanan database): `SELECT count(*)` dari tabel yang diberi CHECK. Migrasi hanya `ADD COLUMN ... DEFAULT 0` + `ADD CONSTRAINT`/`CREATE INDEX` (tanpa DROP). Jika baris lama melanggar CHECK, migrasi gagal tanpa mengubah data. Bila itu terjadi, hentikan dan laporkan.
- [ ] **Step 2: Tulis db-spec yang gagal** (`withRollback`):
  - `fase4-guards`: `'paid_amount > grand_total di supplier_bills ditolak CHECK'`, `'received_base_qty > base_qty ditolak'`, `'reserved + shipped > base_qty ditolak'`, `'alokasi tanpa target atau dengan dua target ditolak'`, `'nomor faktur supplier sama untuk supplier sama → unique violation; setelah CANCELLED boleh dipakai lagi'`
  - `journal-posting`: `'baris dengan accountId akun Kas tersimpan'`, `'accountId akun induk non-postable → 422'`
  - `seed`: `'seed membuat kas/bank KAS dan BANK yang terhubung ke 1-1100/1-1200; seed kedua tidak menduplikasi'`
- [ ] **Step 3:** Run `npm run test:db -w backend -- fase4-guards journal-posting seed` → FAIL.
- [ ] **Step 4:** Buat migrasi → tinjau SQL (tidak ada DROP) → `npm run db:deploy -w backend` → `npm run db:generate -w backend` → implementasi `accountId` + seed + fixture → `npm run db:seed -w backend` dua kali.
- [ ] **Step 5:** Run test db + unit + typecheck → PASS.
- [ ] **Step 6: Commit** `feat(trade): migrasi pengaman dokumen, seed kas/bank, jurnal akun langsung`

---

### Task 3: Purchase Order + state machine + approval

**Files:**
- Create: `backend/src/modules/purchasing/purchasing.module.ts` (didaftarkan di `app.module.ts`; import `MasterDataModule`), `purchase-orders/{purchase-orders.controller,purchase-orders.service}.ts`, `purchase-orders/dto/purchase-order.dto.ts`
- Test: `backend/test/e2e/purchase-orders.e2e-spec.ts`

**Interfaces:**
- Consumes: `computeLine`, `sumTotals`, `resolveTaxSnapshot`, `ProductsService.resolveUom`, `WarehousesService.assertUsable`, `documentDate`, `invalidStatus`.
- Produces:
  - Endpoint: `GET /purchase-orders` (filter `status, supplierId, warehouseId, from, to, search`=nomor) & `GET :id` (`purchasing.read`); `POST`, `PATCH :id`, `DELETE :id` (DRAFT), `POST :id/submit`, `POST :id/cancel` (body `{reason: 1..500}`) → `purchasing.manage`; `POST :id/approve`, `POST :id/reject` (body `{reason?}`, SUBMITTED → DRAFT) → `purchasing.approve`
  - `PURCHASE_ORDER_INCLUDE` (supplier `{id,code,name,isPkp}`, warehouse ref, lines + product `{id,sku,name}` + uom ref) dan `PurchaseOrderView`
  - `PurchaseOrdersService.lockForStatus(tx, id, allowed: PurchaseOrderStatus[]): Promise<PurchaseOrderView>` (dipakai Task 4)

Aturan:
- Create DTO: `supplierId`, `warehouseId`, `date`, `expectedDate?` (≥ date → kalau tidak 422), `paymentTermDays?` (0..365, default dari supplier), `notes?` ≤ 1000, `lines` 1..200 `{productId, uomId, qty (IsPositiveQty), unitPrice (IsUnitPrice), discountPercent? (default "0"), taxRateId? (UUID)}`. Pasangan (productId, uomId) duplikat → 422.
- Supplier harus aktif & tidak terhapus → 422. `taxRateId` pada supplier non-PKP → 422 "Supplier non-PKP tidak dikenai PPN".
- Simpan hasil `computeLine` per baris + total header dari `sumTotals`.
- PATCH: field header + `lines` (ganti semua baris), hanya DRAFT, totals dihitung ulang.
- Submit (DRAFT → ...): baris dikunci; jika `grandTotal ≤ companySetting.poApprovalThreshold` dan threshold > 0 → langsung `APPROVED` (`approvedById = null`, `approvedAt = now`, audit `APPROVE` dengan after `{auto: true}`); selain itu `SUBMITTED` + `submittedAt`.
- Approve (SUBMITTED → APPROVED): maker-checker (`createdById === user.id` → 403 "Penyetuju tidak boleh pembuat dokumen"). Reject → DRAFT (audit `REJECT` dengan reason).
- Cancel: dari `DRAFT, SUBMITTED, APPROVED` saja (belum ada penerimaan); `cancelledAt`, `cancelReason`; audit CANCEL. Cancel di PARTIALLY_RECEIVED/RECEIVED → 409.

- [ ] **Step 1: Tulis test e2e yang gagal** (pola `stock-transfers.e2e-spec.ts`; supplier/produk/gudang via fixture, di-soft-delete di `afterAll`):
  - `'PURCHASING membuat PO 2 baris (DUS faktor 24, PPN 12% 11/12, diskon 10%): nomor PO-YYYYMM-NNNN, baseQty, dan total header sesuai computeLine'`
  - `'SALES POST /purchase-orders → 403; WAREHOUSE GET → 200'`
  - `'PPN pada supplier non-PKP → 422; satuan bukan milik produk → 422; baris duplikat → 422'`
  - `'PATCH lines menghitung ulang total; PATCH setelah submit → 409'`
  - `'threshold 0: submit → SUBMITTED; approve oleh pembuat → 403; MANAGER lain approve → APPROVED'`
  - `'threshold di atas grandTotal: submit langsung APPROVED'` (ubah setting di test, kembalikan di `afterAll`)
  - `'reject mengembalikan ke DRAFT; cancel dari APPROVED → CANCELLED dengan alasan'`
  - `'audit CREATE/UPDATE/APPROVE/CANCEL tercatat untuk PurchaseOrder'`
- [ ] **Step 2:** Run `npm run test:e2e -w backend -- purchase-orders` → FAIL 404.
- [ ] **Step 3:** Implementasi.
- [ ] **Step 4:** Run e2e + typecheck → PASS.
- [ ] **Step 5: Commit** `feat(purchasing): purchase order dengan approval`

---

### Task 4: Goods Receipt (GRN) — stok masuk, HPP, jurnal GRNI

**Files:**
- Create: `backend/src/modules/purchasing/goods-receipts/{goods-receipts.controller,goods-receipts.service}.ts`, `dto/goods-receipt.dto.ts`
- Test: `backend/test/e2e/goods-receipts.e2e-spec.ts`, `backend/test/purchasing/purchasing-concurrency.db-spec.ts`
- Modify: `backend/test/helpers/trade-fixtures.ts` (+ `approvedPurchaseOrder`)

**Interfaces:**
- Consumes: `PurchaseOrdersService.lockForStatus`, `StockEngine.apply` (op `IN`), `JournalPostingService.post`.
- Produces:
  - Endpoint: `GET /goods-receipts` (filter `purchaseOrderId, status, from, to, search`) & `GET :id` (`purchasing.read`); `POST`, `PATCH :id`, `DELETE :id` (DRAFT), `POST :id/post`, `POST :id/cancel` (DRAFT → CANCELLED) → `purchasing.receive`
  - `approvedPurchaseOrder(app, sessions, opts): Promise<{po: PurchaseOrderView; ...}>` di fixture (membuat PO via API lalu submit+approve)

Aturan:
- Create DTO: `purchaseOrderId`, `date`, `warehouseId?` (default gudang PO), `supplierDeliveryNo?` ≤ 100, `notes?`, `lines` 1..200 `{purchaseOrderLineId, qty (IsPositiveQty)}`. Satuan & faktor disalin dari baris PO. Baris PO harus milik PO tsb → 422. Duplikat → 422.
- PO harus `APPROVED | PARTIALLY_RECEIVED` saat create dan saat post → 409.
- `unitCost` baris = `roundCost((poLine.lineSubtotal − poLine.discountAmount) / poLine.baseQty)` (harga per satuan dasar setelah diskon, sebelum PPN).
- Post (transaksi tunggal):
  1. Kunci GRN (`FOR UPDATE`, status DRAFT), lalu PO via `lockForStatus(tx, poId, ['APPROVED','PARTIALLY_RECEIVED'])`.
  2. Per baris: `receivedBaseQty + baseQty ≤ poLine.baseQty`, kalau tidak 422 "Qty diterima melebihi sisa PO" (`errors` per SKU: `sisa X, diterima Y`).
  3. `StockEngine.apply` IN per baris (`unitCost` baris), ref `GOODS_RECEIPT`.
  4. Update `receivedBaseQty`; status PO → `RECEIVED` bila semua baris penuh, selain itu `PARTIALLY_RECEIVED`.
  5. Jurnal `GOODS_RECEIPT`: D `INVENTORY` / K `GRNI` = Σ `totalCost` movement.
  6. GRN `POSTED`, `postedAt`; audit `POST` (GRN) + `UPDATE` (PO status).

- [ ] **Step 1: Tulis test e2e yang gagal:**
  - `'terima parsial 1 dari 2 DUS: stok +24 PCS, avgCost = harga neto per PCS, PO PARTIALLY_RECEIVED, jurnal D INVENTORY / K GRNI'`
  - `'GRN kedua untuk sisa → PO RECEIVED; GRN ketiga → 409'`
  - `'qty melebihi sisa → 422 dan stok tidak berubah'`
  - `'avg lintas penerimaan: stok awal 10@1000, terima 10@2000 → avgCost "1500"'`
  - `'GRN pada PO DRAFT/CANCELLED → 409; baris PO milik PO lain → 422'`
  - `'SALES POST /goods-receipts → 403; WAREHOUSE → 201'`
  - `'cancel PO setelah ada penerimaan → 409'`
- [ ] **Step 2: Tulis db-spec konkurensi yang gagal** (data committed, master tagged):
  - `'dua GRN DRAFT masing-masing 6 dari sisa 10 di-post paralel → satu sukses, satu 422; receivedBaseQty akhir 6'`
- [ ] **Step 3:** Run → FAIL. **Step 4:** Implementasi. **Step 5:** e2e + db + typecheck PASS.
- [ ] **Step 6: Commit** `feat(purchasing): penerimaan barang dengan HPP dan jurnal GRNI`

---

### Task 5: Tagihan supplier (AP)

**Files:**
- Create: `backend/src/modules/purchasing/supplier-bills/{supplier-bills.controller,supplier-bills.service}.ts`, `dto/supplier-bill.dto.ts`
- Test: `backend/test/e2e/supplier-bills.e2e-spec.ts`

**Interfaces:**
- Consumes: `computeLine`, `sumTotals`, `resolveTaxSnapshot`, `JournalPostingService.post`.
- Produces:
  - Endpoint: `GET /supplier-bills` (filter `supplierId, status, paymentStatus, dueBefore, from, to, search`=nomor/nomor faktur supplier) & `GET :id` (`purchasing.read`); `POST`, `PATCH :id`, `DELETE :id` (DRAFT), `POST :id/post`, `POST :id/cancel` (DRAFT) → `purchasing.bill`
  - `SupplierBillsService.lockPostedForPayment(tx, ids: string[], supplierId: string): Promise<SupplierBill[]>` (urut id, `FOR UPDATE`; dipakai Task 10)

Aturan:
- Create DTO: `supplierId`, `date`, `supplierInvoiceNo` 1..100, `taxInvoiceNo?` ≤ 30, `dueDate?` (default `date + paymentTermDays` PO, atau supplier bila beda PO), `notes?`, `lines` 1..200 `{goodsReceiptLineId, qty (IsPositiveQty), unitPrice? (default harga baris PO), discountPercent? (default diskon baris PO), taxRateId? (default tarif baris PO; `null` eksplisit = tanpa PPN)}`.
- Baris GRN harus dari GRN `POSTED` milik supplier yang sama → 422. Semua baris GRN harus dari PO yang sama; `purchaseOrderId` header diisi dari situ.
- Supplier non-PKP + taxRateId → 422. Nomor faktur supplier duplikat (supplier sama, belum CANCELLED) → 409 (unique index Task 2 lewat `mapPrismaError`).
- Post:
  1. Kunci bill (DRAFT), lalu baris GRN terkait (urut id) `FOR UPDATE`.
  2. `billedBaseQty + baseQty ≤ grnLine.baseQty`, kalau tidak 422 "Qty ditagih melebihi qty diterima yang belum ditagih".
  3. Update `billedBaseQty`.
  4. Jurnal `SUPPLIER_BILL`:
     - `grniValue = Σ roundMoney(baseQty × grnLine.unitCost)`
     - D `GRNI` grniValue
     - selisih `net − grniValue`: positif → D `COGS`, negatif → K `COGS`
     - D `PPN_IN` taxTotal
     - K `AP` grandTotal
  5. Status `POSTED`, `paymentStatus UNPAID`; audit `POST`.

- [ ] **Step 1: Tulis test e2e yang gagal:**
  - `'FINANCE membuat tagihan dari GRN dengan harga PO: jurnal D GRNI + D PPN_IN = K AP, tanpa baris COGS'`
  - `'harga tagihan lebih tinggi dari PO → selisih D COGS; lebih rendah → K COGS; jurnal seimbang'`
  - `'tagih melebihi qty diterima → 422; tagihan kedua untuk sisa → OK; ketiga → 422'`
  - `'nomor faktur supplier sama untuk supplier sama → 409'`
  - `'baris GRN supplier lain → 422; GRN DRAFT → 422'`
  - `'dueDate default = date + paymentTermDays'`
  - `'PURCHASING POST /supplier-bills → 403'`
- [ ] **Step 2–4:** FAIL → implementasi → PASS.
- [ ] **Step 5: Commit** `feat(purchasing): tagihan supplier dan jurnal hutang`

---

### Task 6: Sales Order — harga, pajak, batas kredit, reservasi stok

**Files:**
- Create: `backend/src/modules/sales/sales.module.ts` (didaftarkan di `app.module.ts`), `sales-orders/{sales-orders.controller,sales-orders.service}.ts`, `dto/sales-order.dto.ts`
- Create: `backend/src/modules/master-data/partners/credit-exposure.ts`
- Test: `backend/test/e2e/sales-orders.e2e-spec.ts`, `backend/test/sales/sales-concurrency.db-spec.ts`
- Modify: `backend/test/helpers/trade-fixtures.ts` (+ `confirmedSalesOrder`)

**Interfaces:**
- Consumes: `PricingService.resolve(input, tx)`, `ProductsService.resolveUom`, `resolveTaxSnapshot`, `computeLine`, `sumTotals`, `StockEngine.apply` (RESERVE/RELEASE).
- Produces:
  - Endpoint: `GET /sales-orders` (filter `status, customerId, warehouseId, from, to, search`) & `GET :id` (`sales.read`); `POST`, `PATCH :id`, `DELETE :id` (DRAFT), `POST :id/confirm`, `POST :id/cancel` (body `{reason}`) → `sales.manage`
  - `customerExposure(tx, customerId, excludeSalesOrderId?: string): Promise<Prisma.Decimal>` = Σ (grandTotal − paidAmount − creditedAmount) invoice `POSTED` + Σ `grandTotal` SO berstatus `CONFIRMED | PARTIALLY_SHIPPED | SHIPPED` dikurangi Σ grandTotal invoice `POSTED` yang merujuk SO tsb (minimum 0 per SO)
  - `SalesOrdersService.lockForStatus(tx, id, allowed: SalesOrderStatus[]): Promise<SalesOrderView>`, `SalesOrdersService.refreshStatus(tx, id): Promise<SalesOrderStatus>` (dipakai Task 7–8)

Aturan:
- Create DTO: `customerId`, `warehouseId` (tipe `NORMAL` → kalau tidak 422), `date`, `paymentTermDays?` (default customer), `notes?`, `lines` 1..200 `{productId, uomId, qty, unitPrice? (IsUnitPrice), discountPercent?, taxRateId? (UUID | null)}`.
- Harga: `PricingService.resolve({customerId, productId, uomId, qty, date}, tx)`. `unitPrice` dikirim dan ≠ hasil resolve → butuh `sales.price_override`, kalau tidak 403 "Tidak berwenang mengubah harga". `priceListId` header = priceList customer (snapshot).
- Pajak: `taxRateId` tidak dikirim → company PKP & `product.taxable` → `companySetting.defaultTaxRateId`, selain itu tanpa pajak. Company non-PKP + taxRateId → 422 "Perusahaan non-PKP tidak memungut PPN".
- Confirm (DRAFT → CONFIRMED), dalam satu transaksi:
  1. Kunci customer `FOR UPDATE` → kunci SO (`lockForStatus ['DRAFT']`).
  2. `creditLimit > 0` dan `customerExposure(tx, customerId, soId) + grandTotal > creditLimit` → 422 "Melebihi batas kredit customer" (`errors`: limit, exposure, nilai SO). `creditLimit = 0` = tanpa batas.
  3. `StockEngine.apply` RESERVE per baris (baseQty) di gudang SO, ref `SALES_ORDER`. Stok kurang → 422 `InsufficientStockException` (tanpa backorder).
  4. `reservedBaseQty = baseQty`; `confirmedAt`; audit `CONFIRM`.
- Cancel: dari `DRAFT` (tanpa movement) atau `CONFIRMED | PARTIALLY_SHIPPED` → RELEASE `reservedBaseQty` tiap baris > 0, set 0; `cancelledAt`, `cancelReason`; audit CANCEL. `SHIPPED/COMPLETED` → 409.
- `refreshStatus`: semua baris `shippedBaseQty = baseQty` → `SHIPPED` (atau `COMPLETED` bila semua baris DO SO ini sudah `invoicedBaseQty = baseQty`); sebagian → `PARTIALLY_SHIPPED`. SO `CANCELLED` tidak diubah.

- [ ] **Step 1: Tulis test e2e yang gagal:**
  - `'SALES membuat SO tanpa unitPrice: harga dari price list customer (GROSIR) dan PPN default perusahaan PKP'`
  - `'unitPrice berbeda dari harga resolve: SALES → 403, MANAGER → 201'`
  - `'perusahaan non-PKP: taxRateId → 422; tanpa taxRateId → pajak 0'` (ubah setting di test, kembalikan di `afterAll`)
  - `'confirm: qtyReserved gudang +baseQty, movement RESERVE, status CONFIRMED'`
  - `'confirm stok kurang → 422 dan status tetap DRAFT'`
  - `'batas kredit: limit 1.000.000, invoice belum lunas 700.000 (dibuat lewat API alur penuh atau fixture), SO 400.000 → 422'`
  - `'cancel CONFIRMED → RELEASE semua reserve; cancel SHIPPED → 409'`
  - `'gudang DAMAGED → 422; PURCHASING POST → 403'`
- [ ] **Step 2: Tulis db-spec konkurensi yang gagal:**
  - `'dua SO customer yang sama (limit 1.000.000, masing-masing 600.000) dikonfirmasi paralel → tepat satu sukses'`
  - `'5 SO @3 dari stok 10 dikonfirmasi paralel → tepat 3 sukses; qtyReserved akhir 9'`
- [ ] **Step 3:** Run → FAIL. **Step 4:** Implementasi. **Step 5:** e2e + db + typecheck PASS.
- [ ] **Step 6: Commit** `feat(sales): sales order dengan harga, pajak, batas kredit, dan reservasi stok`

---

### Task 7: Delivery Order (surat jalan) — stok keluar, HPP dibekukan

**Files:**
- Create: `backend/src/modules/sales/delivery-orders/{delivery-orders.controller,delivery-orders.service}.ts`, `dto/delivery-order.dto.ts`
- Test: `backend/test/e2e/delivery-orders.e2e-spec.ts`, `backend/test/sales/sales-concurrency.db-spec.ts` (tambah kasus)

**Interfaces:**
- Consumes: `SalesOrdersService.lockForStatus`, `SalesOrdersService.refreshStatus`, `StockEngine.apply` (OUT `fromReserved: true`), `JournalPostingService.post`.
- Produces: `GET /delivery-orders` (filter `salesOrderId, status, from, to, search`) & `GET :id` (`sales.read`); `POST`, `PATCH :id`, `DELETE :id` (DRAFT), `POST :id/post`, `POST :id/cancel` (DRAFT) → `sales.deliver`

Aturan:
- Create DTO: `salesOrderId`, `date`, `shippingAddress?` ≤ 500 (default alamat customer), `vehicleNo?` ≤ 20, `driverName?` ≤ 100, `notes?`, `lines` 1..200 `{salesOrderLineId, qty}`. Satuan/faktor dari baris SO; gudang = gudang SO (tidak bisa diubah, karena reservasi ada di sana).
- SO harus `CONFIRMED | PARTIALLY_SHIPPED` saat create dan post → 409.
- Post:
  1. Kunci DO (DRAFT) → SO `lockForStatus`.
  2. Per baris: `baseQty ≤ soLine.reservedBaseQty`, kalau tidak 422 "Qty kirim melebihi sisa pesanan".
  3. `StockEngine.apply` OUT `fromReserved: true`, ref `DELIVERY_ORDER`.
  4. `unitCost` baris DO = `movement.unitCost` (HPP dibekukan).
  5. SO line: `reservedBaseQty −= baseQty`, `shippedBaseQty += baseQty`; `refreshStatus`.
  6. Jurnal `DELIVERY_ORDER`: D `COGS` / K `INVENTORY` = Σ |totalCost|.
  7. DO `POSTED`, `postedAt`; audit `POST`.

- [ ] **Step 1: Tulis test e2e yang gagal:**
  - `'kirim parsial: onHand dan reserved turun, unitCost DO = avg saat kirim, SO PARTIALLY_SHIPPED, jurnal D COGS / K INVENTORY'`
  - `'kirim sisa → SO SHIPPED; DO baru → 409'`
  - `'qty melebihi sisa reservasi → 422; stok tidak berubah'`
  - `'DO untuk SO DRAFT/CANCELLED → 409'`
  - `'cancel SO PARTIALLY_SHIPPED melepas reservasi sisa saja; barang terkirim tetap'`
  - `'SALES POST /delivery-orders → 403; WAREHOUSE → 201'`
- [ ] **Step 2: Tambah db-spec konkurensi:** `'dua DO masing-masing 6 dari sisa 10 di-post paralel → satu sukses; shippedBaseQty 6; qtyReserved tidak negatif'`
- [ ] **Step 3–5:** FAIL → implementasi → PASS (e2e + db + typecheck).
- [ ] **Step 6: Commit** `feat(sales): surat jalan dengan pemotongan stok dan jurnal HPP`

---

### Task 8: Invoice penjualan (AR)

**Files:**
- Create: `backend/src/modules/sales/sales-invoices/{sales-invoices.controller,sales-invoices.service}.ts`, `dto/sales-invoice.dto.ts`
- Test: `backend/test/e2e/sales-invoices.e2e-spec.ts`

**Interfaces:**
- Consumes: `computeLine`, `allocateHeaderDiscount`, `sumTotals`, `SalesOrdersService.refreshStatus`, `JournalPostingService.post`.
- Produces:
  - Endpoint: `GET /sales-invoices` (filter `customerId, status, paymentStatus, dueBefore, from, to, search`) & `GET :id` (`sales.read`); `POST`, `PATCH :id`, `DELETE :id` (DRAFT), `POST :id/post`, `POST :id/cancel` (DRAFT), `PATCH :id/tax-invoice` (body `{taxInvoiceNo: ^\d{13,20}$, taxInvoiceDate}`; hanya POSTED, mengganti nilai lama diaudit) → `sales.invoice`
  - `SalesInvoicesService.lockPostedForPayment(tx, ids: string[], customerId: string): Promise<SalesInvoice[]>` (urut id `FOR UPDATE`; dipakai Task 9–10)

Aturan:
- Create DTO: `salesOrderId`, `date`, `dueDate?` (default `date + SO.paymentTermDays`), `headerDiscountAmount?` (IsMoney, default "0"), `notes?`, `lines` 1..200 `{deliveryOrderLineId, qty}`. Baris DO harus dari DO `POSTED` milik SO tsb → 422.
- Harga, diskon %, dan snapshot pajak disalin dari baris SO (tidak bisa diubah di invoice). `customerId` dari SO.
- Perhitungan:
  1. Hitung `computeLine` tanpa extraDiscount untuk mendapat net per baris.
  2. `allocateHeaderDiscount(nets, headerDiscountAmount)`.
  3. Hitung ulang `computeLine` dengan `extraDiscount` = porsi baris. `discountAmount` baris sudah termasuk porsi header.
  4. `sumTotals`.
- Post:
  1. Kunci invoice (DRAFT) → kunci SO → baris DO terkait (urut id) `FOR UPDATE`.
  2. `invoicedBaseQty + baseQty ≤ doLine.baseQty`, kalau tidak 422 "Qty ditagih melebihi qty terkirim yang belum ditagih".
  3. Update `invoicedBaseQty`.
  4. Jurnal `SALES_INVOICE`: D `AR` grandTotal, D `SALES_DISCOUNT` discountTotal / K `SALES` subtotal, K `PPN_OUT` taxTotal.
  5. `refreshStatus` SO (bisa menjadi COMPLETED); invoice `POSTED`, `UNPAID`; audit `POST`.

- [ ] **Step 1: Tulis test e2e yang gagal:**
  - `'invoice dari DO: harga & pajak dari SO; jurnal D AR + D SALES_DISCOUNT = K SALES + K PPN_OUT'`
  - `'diskon header 10.000 pada 3 baris → Σ discountAmount baris = diskon baris + 10.000; Σ baris = header; jurnal seimbang'` (harga pecahan, PPN 11/12)
  - `'tagih melebihi qty terkirim → 422; invoice untuk sisa → OK'`
  - `'SO SHIPPED dan seluruh DO tertagih → COMPLETED'`
  - `'diskon header > nilai dokumen → 422'`
  - `'PATCH tax-invoice: DRAFT → 409; POSTED → tersimpan dan diaudit; format salah → 400'`
  - `'WAREHOUSE POST /sales-invoices → 403; FINANCE dan SALES → 201'`
- [ ] **Step 2–4:** FAIL → implementasi → PASS.
- [ ] **Step 5: Commit** `feat(sales): invoice penjualan dengan diskon, PPN, dan jurnal piutang`

---

### Task 9: Retur penjualan

**Files:**
- Create: `backend/src/modules/sales/sales-returns/{sales-returns.controller,sales-returns.service}.ts`, `dto/sales-return.dto.ts`
- Test: `backend/test/e2e/sales-returns.e2e-spec.ts`

**Interfaces:**
- Consumes: `prorateLine`, `sumTotals`, `SalesInvoicesService.lockPostedForPayment`, `paymentStatusOf`, `StockEngine.apply` (IN), `JournalPostingService.post`, `WarehousesService.assertUsable`.
- Produces: `GET /sales-returns` (filter `customerId, salesInvoiceId, status, from, to, search`) & `GET :id` (`sales.read`); `POST`, `PATCH :id`, `DELETE :id` (DRAFT), `POST :id/post`, `POST :id/cancel` (DRAFT) → `sales.return`

Aturan:
- Create DTO: `salesInvoiceId`, `date`, `reason` 1..500, `notes?`, `lines` 1..200 `{salesInvoiceLineId, qty, condition (GOOD|DAMAGED), warehouseId? }`.
  - GOOD: gudang = gudang DO asal (warehouseId diabaikan bila sama, beda → 422).
  - DAMAGED: `warehouseId` wajib dan bertipe `DAMAGED` → kalau tidak 422.
- Invoice harus `POSTED`. Satuan/faktor/harga/pajak dari baris invoice. `unitCost` baris = `deliveryOrderLine.unitCost`.
- Nilai baris = `prorateLine(invoiceLine, baseQty, Σ baris retur POSTED sebelumnya untuk baris invoice tsb, tax)`.
- Post:
  1. Kunci retur (DRAFT) → invoice via `lockPostedForPayment([invoiceId], customerId)`.
  2. Σ baseQty retur POSTED + baseQty ini ≤ `invoiceLine.baseQty`, kalau tidak 422 "Qty retur melebihi qty yang ditagih". Nilai dihitung ulang saat post.
  3. `grandTotal retur ≤ grandTotal − paidAmount − creditedAmount` invoice, kalau tidak 422 "Nilai retur melebihi sisa piutang invoice" (refund tunai belum didukung v1).
  4. `StockEngine.apply` IN per baris (qty dasar, `unitCost` = HPP saat kirim) ke gudang baris, ref `SALES_RETURN`.
  5. Jurnal `SALES_RETURN`:
     - D `SALES_RETURN` (subtotal − discountTotal), D `PPN_OUT` taxTotal / K `AR` grandTotal
     - D `INVENTORY` / K `COGS` = Σ totalCost movement
  6. Invoice: `creditedAmount += grandTotal`, `paymentStatus = paymentStatusOf(grand, paid + credited)`.
  7. Retur `POSTED`; audit `POST` (retur) + `UPDATE` (invoice).

- [ ] **Step 1: Tulis test e2e yang gagal:**
  - `'retur GOOD 1 dari 3: stok kembali ke gudang asal pada HPP DO (bukan avg sekarang), jurnal retur + jurnal persediaan seimbang, creditedAmount invoice bertambah'`
  - `'retur DAMAGED ke gudang DAMAGED; ke gudang NORMAL → 422'`
  - `'retur 1 lalu 2 sisanya: Σ grandTotal kedua retur = grandTotal baris invoice persis; retur berikutnya → 422'`
  - `'invoice lunas lalu retur → 422 "Nilai retur melebihi sisa piutang invoice"'`
  - `'retur penuh invoice belum dibayar → paymentStatus PAID (tertutup oleh nota kredit)'`
  - `'FINANCE POST /sales-returns → 403'`
- [ ] **Step 2–4:** FAIL → implementasi → PASS.
- [ ] **Step 5: Commit** `feat(sales): retur penjualan dengan stok kembali dan nota kredit`

---

### Task 10: Kas/bank & pembayaran (AP/AR)

**Files:**
- Create: `backend/src/modules/finance/finance.module.ts` (didaftarkan di `app.module.ts`), `cash-bank-accounts/{cash-bank-accounts.controller,cash-bank-accounts.service}.ts` + `dto/cash-bank-account.dto.ts`, `payments/{payments.controller,payments.service}.ts` + `dto/payment.dto.ts`
- Test: `backend/test/e2e/cash-bank-accounts.e2e-spec.ts`, `backend/test/e2e/payments.e2e-spec.ts`, `backend/test/finance/payments-concurrency.db-spec.ts`

**Interfaces:**
- Consumes: `SupplierBillsService.lockPostedForPayment`, `SalesInvoicesService.lockPostedForPayment`, `paymentStatusOf`, `JournalPostingService.post` (baris `accountId`).
- Produces:
  - `/cash-bank-accounts`: GET list/`:id` (`finance.read`); POST, PATCH `:id`, DELETE `:id` (`finance.cashbank`).
  - `/payments`: GET list (filter `direction, supplierId, customerId, cashBankAccountId, status, from, to, search`) & `:id` (`finance.read`); `POST`, `PATCH :id`, `DELETE :id` (DRAFT), `POST :id/post`, `POST :id/cancel` (DRAFT) → `finance.payment`
  - `GET /supplier-bills/:id` dan `GET /sales-invoices/:id` menyertakan `allocations` (payment `number, date, amount`), `outstanding` (string)

Aturan:
- Kas/bank: `code` (aturan kode master, uppercase), `name` 1..100, `accountId` (akun `ASSET`, postable, aktif, belum dipakai kas/bank lain yang aktif → 422), `bankName?`, `accountNumber?` ≤ 50, `isActive`. DELETE/nonaktif ditolak 409 bila ada payment DRAFT yang memakainya.
- Payment DTO: `direction (IN|OUT)`, `date`, `cashBankAccountId` (aktif), `supplierId` (wajib untuk OUT) / `customerId` (wajib untuk IN), pihak lain dilarang → 400/422, `amount` (IsMoney, > 0), `reference?` ≤ 100, `notes?`, `allocations` 1..100 `{supplierBillId | salesInvoiceId, amount (> 0)}`. Σ alokasi harus = `amount` → 422 "Total alokasi harus sama dengan nilai pembayaran" (uang muka/lebih bayar belum didukung v1). Target duplikat → 422. Tipe target harus sesuai arah.
- Nomor: `PAYMENT_OUT` (PAY-) / `PAYMENT_IN` (RCV-).
- Post:
  1. Kunci payment (DRAFT) → kunci bill/invoice target urut id (`lockPostedForPayment`, harus `POSTED` dan milik pihak yang sama → 422).
  2. Per alokasi: `amount ≤ grand − paid (− credited)`, kalau tidak 422 "Alokasi melebihi sisa tagihan <nomor>".
  3. `paidAmount += amount`; `paymentStatus = paymentStatusOf(...)`.
  4. Jurnal `PAYMENT`: OUT → D `AP` / K akun kas-bank; IN → D akun kas-bank / K `AR`.
  5. Payment `POSTED`; audit `POST`.

- [ ] **Step 1: Tulis test e2e yang gagal:**
  - `'kas/bank: buat BANK2 ke akun 1-1200 yang sudah dipakai BANK → 422; akun LIABILITY → 422; SALES POST → 403'`
  - `'bayar supplier cicilan 40% lalu 60%: status PARTIAL lalu PAID, jurnal D AP / K Bank'`
  - `'terima pembayaran customer untuk 2 invoice sekaligus: masing-masing paymentStatus diperbarui, jurnal D Kas / K AR'`
  - `'alokasi melebihi sisa → 422; Σ alokasi ≠ amount → 422; invoice customer lain → 422; arah OUT dengan salesInvoiceId → 422'`
  - `'invoice dengan retur: sisa = grand − paid − credited dipakai sebagai batas'`
  - `'PATCH setelah post → 409; PURCHASING POST /payments → 403'`
- [ ] **Step 2: Tulis db-spec konkurensi yang gagal:** `'dua pembayaran 70% atas tagihan yang sama di-post paralel → satu sukses, satu 422; paidAmount akhir 70%'`
- [ ] **Step 3–5:** FAIL → implementasi → PASS (e2e + db + typecheck).
- [ ] **Step 6: Commit** `feat(finance): kas/bank dan pembayaran hutang-piutang`

---

## Verifikasi akhir fase

- `npm test -w backend`, `npm run test:db -w backend`, `npm run test:e2e -w backend`, `npm run typecheck -w backend`, `npm run build -w backend`, `npm audit --audit-level=high`.
- Smoke test build (`start:prod`), alur penuh:
  - Pembelian: PO → approve (user lain) → GRN parsial → tagihan → bayar.
  - Penjualan: SO → confirm → DO → invoice → bayar sebagian → retur.
  - Cek: kartu stok, saldo, `avgCost`, dan neraca saldo jurnal (Σ debit = Σ kredit, khususnya akun GRNI, AR, dan AP sesuai sisa dokumen).
  - Swagger memuat tag `purchase-orders`, `goods-receipts`, `supplier-bills`, `sales-orders`, `delivery-orders`, `sales-invoices`, `sales-returns`, `cash-bank-accounts`, `payments`.
- Review keamanan inline (tabel audit global) + `git diff --stat`.

## Batasan yang disengaja (dicatat untuk pemilik)

- **Dokumen POSTED tidak bisa dibatalkan** (GRN, tagihan, DO, invoice, pembayaran). Koreksi penjualan lewat retur; koreksi lain menunggu fitur jurnal balik/retur pembelian.
- **Retur pembelian (ke supplier) belum ada.** Prompt tidak memintanya; bisa ditambah setelah Fase 6.
- **Selisih harga tagihan vs PO dibebankan ke HPP**, bukan ke Persediaan. Dengan begitu kartu stok tidak perlu ditulis ulang setelah barang mungkin sudah terjual (spec §8.1 mengizinkan "Persediaan/HPP").
- **Retur hanya mengurangi piutang invoice**: nilai retur tidak boleh melebihi sisa piutang. Refund tunai dan saldo kredit customer belum didukung.
- **Pembayaran harus teralokasi penuh**: uang muka (akun 2-1400) dan lebih bayar menyusul.
- **Tanpa backorder**: SO hanya bisa dikonfirmasi jika stok tersedia penuh.
- **Invoice selalu dari surat jalan**: invoice tanpa pengiriman (jasa/uang muka) belum didukung.
- **Format nomor faktur pajak** divalidasi longgar (13–20 digit); format Coretax diverifikasi di Fase 6 (spec §11).
