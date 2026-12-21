# ROLE & OBJECTIVE
Bertindaklah sebagai Principal Software Architect & Senior Full-Stack Engineer. Tugas Anda adalah merancang dan membangun aplikasi **Enterprise Inventory, Purchasing, & Sales Management System (Mini-ERP)** secara komplit, modular, aman, dan siap produksi (*production-ready*).

# TECH STACK (WAJIB)
- **Backend:** NestJS (TypeScript, Modular Monolith), Prisma ORM, PostgreSQL.
- **Frontend:** React + Vite (TypeScript), Tailwind CSS, Ant Design (atau Shadcn UI untuk komponen enterprise), TanStack Query (React Query), React Hook Form + Zod, Zustand (client state), Recharts.
- **Package Manager:** npm.
- **Dokumentasi API:** Swagger / OpenAPI (`@nestjs/swagger`).

# CORE ENTERPRISE PRINCIPLES (WAJIB DITERAPKAN)
1. **Immutable Stock Ledger (Kartu Stok):** DILARANG mengubah angka stok secara langsung tanpa jejak. Setiap perubahan stok (`IN`, `OUT`, `ADJUSTMENT`, `TRANSFER`, `RESERVE`, `RELEASE`) wajib mencatat baris baru pada tabel `StockMovement` di dalam Prisma `$transaction`.
2. **Concurrency & Anti-Overselling:** Gunakan *atomic transaction* dan *row-level locking* (`SELECT ... FOR UPDATE` atau validasi kondisi atomik) saat konfirmasi penjualan/pengeluaran barang agar tidak terjadi stok minus akibat *race condition*.
3. **COGS / HPP Otomatis:** Hitung Harga Pokok Penjualan menggunakan metode **Moving Average Cost** yang diperbarui otomatis setiap kali barang diterima dari Purchase Order (GRN).
4. **Auto Document Numbering:** Sistem penomoran dokumen otomatis, berurutan, dan aman dari duplikasi (contoh: `PO-YYYYMM-0001`, `GRN-YYYYMM-0001`, `SO-YYYYMM-0001`, `DO-YYYYMM-0001`, `INV-YYYYMM-0001`).
5. **Audit Trail & Soft Delete:** Semua entitas utama wajib memiliki `createdAt`, `updatedAt`, `deletedAt` (soft delete), `createdBy`, dan `updatedBy`. Catat aktivitas kritis (create/update/approve/cancel) ke tabel `AuditLog` (menyimpan `before` dan `after` dalam format JSONB).
6. **Keamanan & Standar API:**
   - Autentikasi JWT (Access Token + Refresh Token via HttpOnly Cookie).
   - RBAC (Role-Based Access Control): `SUPER_ADMIN`, `MANAGER`, `PURCHASING`, `WAREHOUSE`, `SALES`, `FINANCE`.
   - Validasi ketat menggunakan `class-validator` & `class-transformer` pada semua DTO.
   - Global Exception Filter dengan format respons API yang terstandarisasi (`success`, `message`, `data`, `meta`).
   - Rate limiting (`@nestjs/throttler`), Helmet, dan CORS.

# MODUL & FITUR UTAMA

## 1. Master Data
- **Produk / Item:** SKU (unik), Barcode, Nama, Kategori, Satuan (UOM), Harga Beli (HPP/Moving Avg), Harga Jual, Minimum Stok (*Reorder Point*), Status Aktif.
- **Multi-Warehouse (Gudang):** Dukungan stok terpisah per lokasi gudang.
- **Supplier & Customer:** Data kontak, NPWP/Tax ID, termin pembayaran (*payment terms*), batas kredit (*credit limit* untuk customer).

## 2. Persediaan Barang (Inventory)
- Monitoring stok *real-time* per gudang (`qtyOnHand`, `qtyReserved`, `qtyAvailable`).
- **Kartu Stok (Stock Ledger):** Riwayat keluar-masuk barang lengkap dengan referensi nomor dokumen.
- **Stock Opname / Adjustment:** Penyesuaian stok dengan alur persetujuan (*approval* Manager).
- **Stock Transfer:** Pemindahan stok antar gudang (`IN_TRANSIT` -> `RECEIVED`).
- **Low Stock Alert:** Notifikasi otomatis jika `qtyAvailable <= minStock`.

## 3. Pemesanan Barang (Purchasing)
- **Purchase Order (PO):** State machine: `DRAFT` -> `SUBMITTED` -> `APPROVED` -> `PARTIALLY_RECEIVED` -> `RECEIVED` -> `CANCELLED`.
- **Goods Receipt Note (GRN / Penerimaan Barang):** Mendukung penerimaan parsial (*partial delivery*). Saat GRN disahkan, stok gudang otomatis bertambah dan HPP (Moving Average) otomatis dihitung ulang.
- **Supplier Bill / Hutang (AP):** Pencatatan tagihan supplier dan status pembayaran (`UNPAID`, `PARTIAL`, `PAID`).

## 4. Penjualan Barang (Sales)
- **Sales Order (SO):** State machine: `DRAFT` -> `CONFIRMED` (otomatis *reserve* stok) -> `PARTIALLY_SHIPPED` -> `SHIPPED` -> `COMPLETED` -> `CANCELLED`.
- **Delivery Order (Surat Jalan):** Pemotongan stok fisik dari `qtyReserved` dan `qtyOnHand` saat barang dikirim.
- **Invoicing & Piutang (AR):** Pembuatan invoice penjualan (support PPN/diskon), pencatatan pembayaran cicilan/lunas.
- **Retur Penjualan (Sales Return):** Pengembalian barang yang otomatis mengembalikan stok ke gudang (kondisi baik/rusak).

## 5. Dashboard & Laporan (Reporting)
- Dashboard eksekutif: Total Omzet, Estimasi Laba Kotor (Gross Profit), Nilai Valuasi Aset Stok, Jumlah PO/SO Pending, dan daftar barang *Low Stock*.
- Grafik tren Penjualan vs Pembelian (bulanan).
- Fitur cetak/export PDF (PO, Surat Jalan, Invoice) dan export Excel/CSV untuk laporan stok dan transaksi.

# FRONTEND UX STANDARDS
- Layout dashboard enterprise yang bersih: Collapsible Sidebar, Topbar dengan pencarian cepat, Breadcrumbs, dan Dark/Light mode.
- Semua tabel data wajib mendukung **Server-Side Pagination, Sorting, Filtering, dan Search** (debounce).
- Form transaksi (PO/SO) menggunakan *dynamic line items* dengan kalkulasi subtotal, diskon, pajak (PPN), dan grand total secara *real-time*.
- Tampilkan *status badge* yang konsisten dan *confirmation modal* untuk aksi destruktif atau perubahan status dokumen.

# INSTRUKSI EKSEKUSI (KERJAKAN BERTAHAP)
Jangan langsung menulis semua kode dalam satu respons. Kerjakan secara terstruktur per fase dan tunggu konfirmasi saya sebelum lanjut ke fase berikutnya:
- **Fase 1:** Desain Arsitektur Folder (`backend/` & `frontend/`), ERD, dan file `prisma/schema.prisma` lengkap beserta `seed.ts`.
- **Fase 2:** Setup Core Backend NestJS (Auth, RBAC, AuditLog, Global Filter, Swagger, Document Numbering Service).
- **Fase 3:** Implementasi Modul Backend: Master Data & Inventory Engine (termasuk Stock Ledger & Concurrency Locking).
- **Fase 4:** Implementasi Modul Backend: Purchasing (PO, GRN, AP) & Sales (SO, DO, Invoice, AR, Return).
- **Fase 5:** Setup Frontend React Vite + Layout Enterprise + Integrasi Auth & Master Data.
- **Fase 6:** Implementasi UI Transaksi (Inventory, PO/GRN, SO/Invoice) + Dashboard & Export PDF/Excel.

Mulai sekarang dengan **Fase 1**.