# Kategori Partner (Customer & Supplier) — Design

Tanggal: 2026-12-21
Status: menunggu persetujuan

## Intent

Customer dan supplier perlu dikelompokkan dengan kategori yang dikelola sendiri oleh pengguna (CRUD), dipakai untuk
menyaring data, dasar laporan, dan keperluan lain yang terkait customer/supplier.

## Goals

- Master data baru **Kategori Partner** dengan CRUD lengkap (buat, lihat, ubah, nonaktifkan, hapus).
- Setiap kategori bertipe `CUSTOMER` atau `SUPPLIER`; form Customer hanya menawarkan kategori Customer, form Supplier
  hanya kategori Supplier.
- Field **Kategori** (opsional, satu per partner) di Customer dan Supplier.
- Filter kategori di daftar Customer dan Supplier, plus kolom Kategori di tabel.
- Laporan: kolom `Kategori` di ekspor CSV Penjualan dan Pembelian, serta filter opsional per kategori di halaman Laporan.
- Seluruh teks UI dwibahasa (pola `t()`/`bi()`/`vmsg()` yang sudah ada).

## Non-goals

- Banyak kategori per partner (tag). Ditolak karena laporan per kategori akan menghitung ganda.
- Kategori bertingkat (induk/anak) seperti kategori produk.
- Aturan bisnis otomatis berdasarkan kategori (harga, termin, limit kredit).
- Laporan agregat baru (mis. total penjualan per kategori di dashboard); cukup lewat kolom + filter CSV.

## Anti-goals

- Tidak boleh mencampur dengan tabel `categories` (kategori produk).
- Tidak boleh menghapus atau mengubah data customer/supplier yang ada; migrasi hanya menambah tabel dan kolom nullable.

## Approaches

| | Pendekatan | Trade-off |
|---|---|---|
| **A (dipilih)** | Satu tabel `partner_categories` dengan kolom `type` (CUSTOMER/SUPPLIER), satu halaman dengan tab | Satu modul & satu pola; kategori yang sama untuk dua tipe harus dibuat dua kali |
| B | Dua tabel `customer_categories` & `supplier_categories`, dua halaman | Hasil sama, kode & menu dobel |
| C | Satu tabel tanpa tipe | Paling sederhana, tapi semua kategori muncul di kedua form → rawan salah pilih, laporan rancu |

Pengguna memilih **A**.

## Desain

### Database (Prisma + migrasi baru)

- Enum baru `PartnerType { CUSTOMER SUPPLIER }`.
- Model `PartnerCategory` → tabel `partner_categories`:
  `id uuid`, `type PartnerType`, `code`, `name`, `description String?`, `isActive` (default true),
  `createdAt`, `updatedAt`, `deletedAt`, `createdById`, `updatedById` — mengikuti pola `Category`.
- Kolom baru nullable `partner_category_id uuid` (FK → `partner_categories.id`) di `customers` dan `suppliers`, plus index.
- Unik: `CREATE UNIQUE INDEX ... ON partner_categories (type, code) WHERE deleted_at IS NULL` (pola sama dengan
  `categories_code_active_key` di migrasi `db_guards`).
- Migrasi dibuat dengan `prisma migrate dev --create-only`, ditinjau, lalu diterapkan dengan `db:deploy`.
  Tidak ada perintah reset/drop.

### Backend (NestJS, modul `master-data/partner-categories`)

- Endpoint `/partner-categories`: `GET` (list + paginasi, filter `type`, `isActive`, `search`), `GET :id`, `POST`,
  `PATCH :id`, `DELETE :id`. Permission `master.read` untuk baca, `master.manage` untuk tulis (sama dengan categories).
- DTO whitelist: create = `type, code, name, description?, isActive?`; update = `code?, name?, description?, isActive?`.
  **`type` tidak bisa diubah** setelah dibuat, supaya partner yang sudah memakai kategori itu tidak jadi tidak cocok.
- Hapus = soft delete; ditolak `409 Conflict` bila masih dipakai customer/supplier yang belum dihapus.
- Setiap create/update/delete dicatat ke `AuditService` (pola yang ada).
- Customer & Supplier:
  - `PartnerBaseDto` menerima `partnerCategoryId?: string | null` (UUID atau null untuk mengosongkan).
  - Service memvalidasi: kategori ada, belum dihapus, aktif, dan `type` cocok (CUSTOMER untuk customer, SUPPLIER untuk
    supplier); jika tidak → `422`. Saat update, kategori yang sudah terpasang tetap boleh dipertahankan walau kemudian
    dinonaktifkan (validasi hanya bila nilainya berubah).
  - `ListPartnersQuery` mendapat filter `partnerCategoryId`.
  - Response list/detail menyertakan `partnerCategory: { id, code, name } | null`.
- Laporan: `exports/sales.csv` dan `exports/purchases.csv` menerima query opsional `partnerCategoryId` dan menambah
  kolom `Kategori` (nama kategori, kosong bila tidak ada) setelah kolom Customer/Supplier.

### Frontend (React)

- Halaman baru **Master Data → Kategori Partner** (`/master/partner-categories`), pola `categories-page`/`uoms-page`:
  tab Customer | Supplier (memakai filter `type`), DataTable dengan pencarian & filter status, modal tambah/ubah,
  dialog hapus. Tipe hanya dipilih saat membuat (dikunci saat edit).
- Halaman Customer & Supplier: dropdown Kategori di form (hanya kategori aktif sesuai tipe; kategori lama yang sudah
  nonaktif tetap ditampilkan bila sedang terpasang), kolom Kategori di tabel, filter Kategori di toolbar.
  Nama kategori ditampilkan lewat `TranslatedText`/`TranslatedOption`.
- Halaman Laporan: dropdown kategori opsional pada kartu ekspor Penjualan (kategori Customer) dan Pembelian
  (kategori Supplier).
- Navigasi & router: entri menu baru, mengikuti permission `master.read`.
- Semua teks lewat `t()`/`bi()`, pesan validasi lewat `vmsg()`.

### Testing (TDD)

- Unit backend: validasi kategori partner (tipe cocok, nonaktif, terhapus), larangan hapus bila dipakai, filter list.
- Unit/DB test sesuai pola `test/` yang ada untuk service; kolom & filter CSV.
- Frontend: vitest untuk halaman Kategori Partner (render, tab tipe) dan field kategori di form partner.
- Verifikasi: `npx tsc --noEmit` (backend & frontend), test unit, `git diff`.

## Diserahkan ke builder

- Nama key i18n dan teks persis.
- Ikon menu.
- Detail struktur test sesuai konvensi folder `test/` backend.
