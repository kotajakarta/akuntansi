# Desain: Mini-ERP Inventory, Purchasing, Sales & Akuntansi (Produk Komersial)

Tanggal: 2026-12-21
Status: DISETUJUI rev.3 (2026-12-21)
Sumber kebutuhan: `prompt.md` + percakapan brainstorming.

Penanda: **[Diputuskan]** = keputusan pemilik produk. **[Usulan]** = keputusan builder/arsitek yang boleh dikoreksi.

---

## 1. Maksud & Alasan

Aplikasi ini **dijual sebagai produk** ke perusahaan di Indonesia. Setiap pembeli memasang
aplikasi di server mereka sendiri dan mengatur identitas perusahaannya (nama, logo, alamat,
NPWP) lewat **Pengaturan Perusahaan**, tanpa mengubah kode. Kualitas yang dituju setara ERP
yang dipakai perusahaan Indonesia: pajak sesuai aturan terbaru, jurnal akuntansi otomatis,
stok tidak bisa minus, dan setiap angka punya jejak audit.

## 2. Tujuan

1. Menangani alur barang dari pembelian (PO → GRN → tagihan supplier → bayar) sampai
   penjualan (SO → surat jalan → invoice → pelunasan → retur) di banyak gudang.
2. Setiap transaksi yang memengaruhi barang atau uang otomatis membuat **kartu stok** dan
   **jurnal double-entry**, sehingga Laba Rugi, Neraca, Buku Besar, dan Neraca Saldo keluar
   langsung dari sistem. **[Usulan, tidak dibantah]**
3. Mematuhi format perpajakan Indonesia: PPN dengan tarif yang bisa diatur, PKP, NPWP 16 digit,
   NITKU, dan nomor faktur pajak, plus ekspor data faktur untuk diimpor ke Coretax.
4. Identitas perusahaan, prefix nomor dokumen, tarif pajak, dan pemetaan akun bisa diatur
   dari UI. **[Diputuskan]**
5. Siap produksi: aman (OWASP), teruji, dan terdokumentasi (Swagger).

## 3. Non-tujuan (versi 1)

- Multi-tenant/SaaS. Satu instalasi untuk satu perusahaan. **[Diputuskan: model A]**
- Multi-mata uang (hanya IDR).
- Manufaktur/BOM, POS kasir, payroll, aset tetap & penyusutan, budgeting.
- Approval berjenjang yang bisa dikonfigurasi. V1 memakai satu level approval berbasis role
  dan ambang nilai.
- Integrasi API langsung ke Coretax/DJP. V1 hanya ekspor file untuk diimpor manual.
- Pelacakan batch/lot, nomor seri, dan tanggal kedaluwarsa (FEFO). **[Diputuskan: belum di v1]**
  Skema dibiarkan terbuka: `StockMovement` dan `StockBalance` nanti bisa diberi kolom `batchId`
  nullable tanpa mengubah alur yang sudah ada.
- Sistem lisensi/aktivasi produk (dicatat sebagai pekerjaan terpisah, lihat §11).

## 4. Anti-tujuan (gagal walau "jalan")

- Stok bisa minus, atau `qtyReserved` > `qtyOnHand`, akibat request bersamaan.
- Uang dihitung dengan float, sehingga selisih pembulatan muncul di invoice atau jurnal.
- Dokumen yang sudah diposting bisa diedit atau dihapus. Koreksi hanya lewat
  pembatalan atau jurnal balik.
- Jurnal tidak seimbang (debit ≠ kredit), atau ada transaksi di periode yang sudah ditutup.
- Nomor dokumen dobel atau melompat karena race condition.
- Data perusahaan pembeli A terlihat di dokumen pembeli B (misalnya karena nama perusahaan
  ter-hardcode).

## 5. Batasan

- Stack wajib sesuai `prompt.md`: NestJS + Prisma + PostgreSQL 16; React + Vite + TS,
  Tailwind, Ant Design, TanStack Query, RHF + Zod, Zustand, Recharts; npm; Swagger.
- Database pengembangan: server PostgreSQL 16 yang ditunjuk `DATABASE_URL` di `.env` (masih kosong saat desain).
  Kredensial hanya lewat `.env`, tidak di-commit.
- **Satu database saja, dari `.env`** **[Diputuskan]**. Hasil cek hak akses role database di `.env`:
  bisa membuat tabel di schema `public`, tapi **tidak bisa** membuat database baru (CREATEDB)
  maupun schema baru. Konsekuensinya:
  - `prisma migrate dev` tidak bisa dipakai karena butuh shadow database. Alur migrasi
    **[Usulan]**:
    - migrasi awal: `prisma migrate diff --from-empty --to-schema-datamodel --script`;
    - migrasi berikutnya: `--from-url $DATABASE_URL`;
    - file disimpan di `prisma/migrations/<timestamp>_<nama>/migration.sql`;
    - diterapkan dengan `prisma migrate deploy`.
  - Test integrasi/e2e berjalan di database yang sama. Pengaman **[Usulan]**:
    - Test tidak pernah memakai TRUNCATE/DROP/reset. Setiap test membuat datanya sendiri dengan
      penanda unik per run (misalnya SKU `T<runId>-...`) dan hanya membaca/menegaskan data itu.
    - Test e2e hanya jalan bila `ALLOW_E2E_ON_DB=true` di env. Sebelum mulai, runner mengecek
      `CompanySetting.environment`: bila bernilai `PRODUCTION`, runner berhenti.
    - Unit test (logika HPP, pajak, terbilang, state machine) tidak menyentuh DB.
    - Data test yang tertinggal (kartu stok dan jurnal memang tidak bisa dihapus) adalah
      konsekuensi yang diterima selama masa pengembangan. Sebelum go-live, database dikosongkan
      **hanya dengan konfirmasi eksplisit pemilik**, setelah isinya dicek.
- Standar keamanan global: tanpa `any`, argon2id/bcrypt, cookie HttpOnly + Secure + SameSite,
  rate limit, CORS spesifik, error generik di produksi, tanpa log data sensitif.
- Dikerjakan per fase (1–6), menunggu konfirmasi pemilik di setiap akhir fase.

## 6. Pendekatan yang dipertimbangkan

| Pendekatan | Ringkasan | Trade-off |
|---|---|---|
| **A. Install per klien (single-tenant)** | Satu server + satu DB per pembeli, satu baris data perusahaan | Skema sederhana, data terisolasi total, cocok untuk klien enterprise yang ingin on-premise. Update di-deploy per klien. |
| B. SaaS multi-tenant | Satu server, `tenantId` di semua tabel | Mudah dijual dan di-update, tapi risiko kebocoran data antar tenant dan butuh modul langganan. |

**Dipilih: A** oleh pemilik produk. Alasannya: klien enterprise Indonesia umumnya ingin data
di server sendiri, dan pekerjaannya lebih realistis.

Keputusan teknis turunan **[Usulan]**:
- **Moving average per produk (seluruh gudang)**, bukan per gudang. Ini praktik umum software
  akuntansi lokal, dan transfer antar gudang tidak mengubah HPP.
- **Akun perantara "Barang Diterima Belum Ditagih" (GRNI)** supaya GRN dan tagihan supplier bisa
  terjadi di waktu berbeda dan jurnal tetap benar (3-way match PO–GRN–Bill).
- **Penguncian di level DB** sebagai pertahanan kedua: CHECK constraint stok ≥ 0 dan trigger
  yang menolak UPDATE/DELETE pada `StockMovement` dan `JournalLine`.

## 7. Arsitektur

### 7.1 Struktur repo **[Usulan]**

```
akuntansi/
├── package.json            # npm workspaces: backend, frontend
├── .env.example
├── docs/
│   ├── superpowers/specs/  # dokumen desain
│   └── erd.md              # ERD (Mermaid)
├── backend/
│   ├── prisma/
│   │   ├── schema.prisma
│   │   ├── migrations/     # termasuk SQL mentah: CHECK, trigger, partial unique index
│   │   └── seed.ts
│   ├── src/
│   │   ├── main.ts, app.module.ts
│   │   ├── common/         # filter, interceptor, guard, decorator, dto pagination, util Decimal/terbilang
│   │   ├── core/           # prisma, config, auth, users, audit, numbering, settings
│   │   └── modules/
│   │       ├── master-data/   # product, category, uom, warehouse, supplier, customer
│   │       ├── inventory/     # balance, ledger engine, adjustment/opname, transfer, alert
│   │       ├── purchasing/    # PO, GRN, supplier bill
│   │       ├── sales/         # SO, delivery order, invoice, return
│   │       ├── finance/       # payment AP/AR, cash/bank account
│   │       ├── accounting/    # COA, journal, fiscal period, account mapping, laporan keuangan
│   │       ├── tax/           # tax rate, ekspor Coretax
│   │       └── reporting/     # dashboard, export PDF/Excel
│   └── test/               # e2e + concurrency
└── frontend/
    └── src/{app,components,features/<modul>,lib,stores,routes}
```

### 7.2 Modul inti backend
- **Settings**: tabel singleton `CompanySetting` (id tetap = 1). Isinya nama/legal name, logo,
  alamat, kontak, NPWP, NITKU, status PKP, info rekening bank untuk invoice, penandatangan
  dokumen, zona waktu (default Asia/Jakarta), prefix dokumen, dan `environment`
  (`DEVELOPMENT | PRODUCTION`, pengaman test). Semua dokumen cetak membaca
  dari sini.
- **Auth**: access token JWT (15 menit) di header Authorization, dan refresh token (7 hari) di
  cookie HttpOnly + Secure + SameSite=Strict. Refresh token dirotasi; hash-nya disimpan di DB
  bersama `familyId` untuk mendeteksi penggunaan ulang. Password di-hash dengan argon2id.
- **RBAC**: role `SUPER_ADMIN, MANAGER, PURCHASING, WAREHOUSE, SALES, FINANCE`. Satu user boleh
  punya **beberapa role**, karena di perusahaan kecil satu orang sering merangkap. Peta
  permission ada di kode (`@Permissions()` + guard, default deny).
- **AuditLog**: actor, aksi, entitas, id, `before`/`after` JSONB, IP, user agent, dan waktu.
  Ditulis di transaksi yang sama dengan perubahan datanya.
- **Numbering**: tabel `DocumentSequence(docType, period, lastNumber)` unique. Nomor diambil
  dengan `INSERT ... ON CONFLICT DO UPDATE SET lastNumber = lastNumber + 1 RETURNING` di dalam
  transaksi dokumen, sehingga nomor tidak dobel. Lompatan nomor hanya terjadi bila transaksi
  rollback. Format default `PREFIX-YYYYMM-0001`; prefix bisa diatur.
- **Respons API**: `{ success, message, data, meta }`, dengan global exception filter. Di
  produksi pesan error generik; detailnya hanya ke log server tanpa data sensitif.

## 8. Model data (ringkasan untuk Fase 1)

Konvensi **[Usulan]**:
- PK UUID (`@db.Uuid`).
- Uang `Decimal(18,2)`, kuantitas `Decimal(18,4)`, harga satuan/HPP `Decimal(19,4)`.
- Entitas utama memiliki `createdAt, updatedAt, deletedAt, createdById, updatedById`.
- Soft delete via Prisma client extension. Keunikan (SKU, kode) memakai partial unique index
  `WHERE deletedAt IS NULL`.
- Dokumen transaksi hanya boleh dihapus saat `DRAFT`. Setelah itu hanya bisa `CANCELLED`.

**Identitas & pengaturan**: `CompanySetting`, `User` (roles: `Role[]`), `RefreshToken`, `AuditLog`,
`DocumentSequence`.

**Master data**:
- `Category`, `Uom`, `Warehouse` (tipe `NORMAL | DAMAGED` untuk barang retur rusak).
- `Product`: sku, barcode, nama, kategori, `baseUomId` (satuan terkecil), `avgCost` (per satuan
  dasar), `sellPrice` (harga dasar per satuan dasar), `minStock` (dalam satuan dasar), aktif, `taxable`.
- **Multi-satuan [Diputuskan]**: `ProductUom(productId, uomId, conversionFactor, barcode?,
  isDefaultPurchase, isDefaultSales)`. Contoh: 1 DUS = 24 PCS. Aturannya:
  - Semua stok, kartu stok, dan HPP disimpan dalam **satuan dasar**.
  - Baris dokumen menyimpan satuan transaksi, `conversionFactor` (snapshot), qty dalam satuan
    transaksi, dan `baseQty` (= qty × faktor).
  - Faktor konversi bersifat tetap setelah dipakai di transaksi. Mengubahnya berarti membuat
    satuan baru.
- **Daftar harga [Diputuskan]**:
  - `PriceList` (kode, nama, aktif, berlaku dari/sampai) dan `PriceListItem(priceListId,
    productId, uomId, price, minQty)`.
  - `Customer.priceListId` bersifat opsional.
  - Urutan pencarian harga di SO: price list customer (cocok produk + satuan + minQty
    terbesar ≤ qty) → `sellPrice` × faktor konversi. Harga di baris SO tetap bisa diedit sesuai
    permission, dan menjadi snapshot.
- `Supplier` dan `Customer`: kode, nama, alamat, kontak, `taxIdType` (NPWP/NIK/PASPOR/LAINNYA),
  `taxIdNumber`, `nitku`, `isPkp`, `paymentTermDays`; khusus customer ada `creditLimit` dan
  `priceListId`.

**Inventory**:
- `StockBalance(productId, warehouseId)` unique, berisi `qtyOnHand` dan `qtyReserved`.
  `qtyAvailable = onHand − reserved` dihitung, tidak disimpan. CHECK: `qtyOnHand ≥ 0`,
  `qtyReserved ≥ 0`, `qtyReserved ≤ qtyOnHand`.
- `StockMovement` (immutable):
  - tipe: `IN, OUT, ADJUSTMENT, TRANSFER_OUT, TRANSFER_IN, RESERVE, RELEASE`;
  - qty: `qtyChange`, `qtyOnHandAfter`, `qtyReservedAfter`;
  - biaya: `unitCost`, `totalCost`, `avgCostAfter`;
  - referensi: `refType`, `refId`, `refNumber`, tanggal, user.
- `StockAdjustment` + baris: `DRAFT → SUBMITTED → APPROVED/REJECTED`. Approval oleh MANAGER;
  saat approve dibuat movement dan jurnal.
- `StockTransfer` + baris: `DRAFT → IN_TRANSIT → RECEIVED / CANCELLED`. Saat kirim dicatat
  `TRANSFER_OUT`, saat terima `TRANSFER_IN`.

**Purchasing**:
- `PurchaseOrder` + baris: `DRAFT → SUBMITTED → APPROVED → PARTIALLY_RECEIVED → RECEIVED`, dan
  `CANCELLED` bila belum ada penerimaan.
- `GoodsReceipt` + baris: qty diterima per baris PO; penerimaan parsial didukung.
- `SupplierBill` + baris: status bayar `UNPAID | PARTIAL | PAID`, nomor faktur pajak supplier,
  jatuh tempo.

**Sales**:
- `SalesOrder` + baris: `DRAFT → CONFIRMED (reserve) → PARTIALLY_SHIPPED → SHIPPED → COMPLETED`,
  dan `CANCELLED` (release sisa reserve). Saat confirm, batas kredit customer dicek.
- `DeliveryOrder` + baris: mengurangi `qtyReserved` dan `qtyOnHand`, dan HPP dibekukan per baris.
- `SalesInvoice` + baris: diskon per baris dan per dokumen, DPP, PPN, total, jatuh tempo, nomor
  faktur pajak, status bayar.
- `SalesReturn` + baris: kondisi `GOOD → gudang asal` atau `DAMAGED → gudang tipe DAMAGED`.
  Membuat nota retur/kredit ke piutang.

**Finance**:
- `CashBankAccount`, terhubung ke akun COA.
- `Payment` (arah `IN | OUT`) dan `PaymentAllocation` ke bill/invoice, untuk cicilan dan
  pelunasan.

**Pajak**: `TaxRate` (kode, tarif, `dppFactor` misalnya 11/12, berlaku dari/sampai). Baris
dokumen menyimpan snapshot tarif dan nilai DPP/PPN, sehingga perubahan tarif tidak mengubah
dokumen lama.

**Akuntansi**:
- `Account`: kode, nama, tipe `ASSET/LIABILITY/EQUITY/REVENUE/EXPENSE`, saldo normal, parent,
  `isPostable`.
- `FiscalPeriod`: tahun, bulan, `OPEN/CLOSED`.
- `JournalEntry`: nomor `JV-`, tanggal, sumber `refType/refId`, `POSTED/REVERSED`.
- `JournalLine` (immutable): akun, debit, kredit. Debit = kredit divalidasi di service.
- `AccountMapping`: kunci sistem → akun. Kuncinya INVENTORY, GRNI, AP, AR, SALES,
  SALES_DISCOUNT, SALES_RETURN, COGS, PPN_IN, PPN_OUT, INVENTORY_ADJUSTMENT, ROUNDING.

### 8.1 Jurnal otomatis **[Usulan]**

| Kejadian | Debit | Kredit |
|---|---|---|
| GRN disahkan | Persediaan | Barang Diterima Belum Ditagih (GRNI) |
| Tagihan supplier | GRNI (+ selisih harga ke Persediaan/HPP), PPN Masukan | Hutang Usaha |
| Bayar supplier | Hutang Usaha | Kas/Bank |
| Surat jalan | HPP | Persediaan |
| Invoice penjualan | Piutang Usaha, Potongan Penjualan | Penjualan, PPN Keluaran |
| Terima pembayaran | Kas/Bank | Piutang Usaha |
| Retur penjualan | Retur Penjualan, PPN Keluaran | Piutang Usaha |
| Retur — barang kembali | Persediaan | HPP |
| Adjustment (+/−) | Persediaan / Selisih Persediaan | Selisih Persediaan / Persediaan |
| Transfer gudang | — (tanpa jurnal, akun persediaan sama) | — |

### 8.2 Alur kritis stok (anti-overselling)
Di dalam satu `prisma.$transaction`:
1. Kunci baris `StockBalance` terkait dengan `SELECT ... FOR UPDATE`, diurutkan menurut
   `(productId, warehouseId)` agar tidak deadlock.
2. Validasi ketersediaan.
3. Update balance.
4. Insert `StockMovement`.
5. Update `Product.avgCost` (khusus IN dari GRN):
   `avgBaru = (qtyTotalLama × avgLama + qtyMasuk × hargaMasuk) / (qtyTotalLama + qtyMasuk)`,
   dengan qtyTotal dijumlah dari semua gudang dan dikunci juga.
6. Insert jurnal.
7. Insert audit log.

CHECK constraint DB adalah jaring terakhir bila validasi aplikasi kebobolan.

## 9. Fitur Indonesia

- PPN: tarif dan faktor DPP bisa diatur (mendukung 12% × DPP 11/12 sesuai PMK 131/2024, atau 11%).
  Hanya perusahaan PKP yang memungut PPN.
- Identitas pajak: NPWP 16 digit, NITKU 22 digit, dan NIK untuk pembeli orang pribadi.
  Formatnya divalidasi.
- Ekspor faktur keluaran ke format impor Coretax. Spesifikasi format dicek ulang di Fase 6,
  karena format DJP bisa berubah. Nomor faktur dari Coretax diinput balik ke invoice.
- Rupiah dengan format id-ID, terbilang di invoice, dan tanggal WIB.
- Template COA standar perusahaan dagang Indonesia di seed. Bisa diubah oleh pengguna.

## 10. Lingkup Fase 1 (yang dikerjakan setelah dokumen ini disetujui)

1. Struktur folder dan npm workspaces, `.env.example`, `.gitignore`.
2. `docs/erd.md`: ERD Mermaid per domain.
3. `backend/prisma/schema.prisma` lengkap untuk seluruh model di §8.
4. Migrasi awal + migrasi SQL mentah (CHECK constraint, trigger immutability, partial unique index).
5. `seed.ts`:
   - default `CompanySetting` (placeholder, diisi pembeli);
   - user SUPER_ADMIN dengan password dari env `SEED_ADMIN_PASSWORD` (tanpa hardcode);
   - template COA dan `AccountMapping`;
   - tarif PPN;
   - gudang utama dan gudang rusak;
   - UOM (PCS, DUS, LUSIN, KG, dll.) dan kategori contoh, plus contoh price list "Grosir" dan "Retail";
   - periode fiskal tahun berjalan.
   Seed idempoten (upsert).
6. Verifikasi: `prisma validate`, buat migrasi via `migrate diff` lalu `migrate deploy` ke DB kosong, seed dua kali tanpa error,
   dan `tsc --noEmit`.

## 11. Yang diserahkan ke builder / masih terbuka

- **Database test**: diputuskan memakai DB `.env` (lihat §5).
- **Lisensi produk** (kunci aktivasi, batas user): di luar v1, dirancang terpisah.
- **Format impor Coretax**: diverifikasi dari sumber resmi DJP di Fase 6.
- Detail UI (warna, logo produk): diputuskan di Fase 5.
- Git: folder belum menjadi repo. Builder menjalankan `git init` setelah disetujui pemilik.
