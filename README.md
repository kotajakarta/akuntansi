# Mini-ERP — Inventory, Purchasing, Sales, & Accounting

Aplikasi Enterprise Mini-ERP modular untuk pengelolaan **Master Data**, **Persediaan (Stock Ledger & Multi-Gudang)**, **Pembelian (PO, GRN, AP)**, **Penjualan (SO, Surat Jalan, Invoice, AR, Retur)**, **Keuangan (Kas/Bank, Pembayaran AP/AR, Double-Entry Journal)**, **Dashboard Eksekutif**, **Cetak PDF A4 (+ Terbilang Rupiah)**, dan **Export CSV/Coretax**.

## Tech Stack

- **Backend:** NestJS 12 (TypeScript), Prisma ORM 7 (`@prisma/adapter-pg`), PostgreSQL 16+, Swagger/OpenAPI, Argon2id, JWT + HttpOnly Refresh Cookie, Helmet, Throttler.
- **Frontend:** React 19, Vite 8, TypeScript 6, Tailwind CSS v4, TanStack Table v8, TanStack Query v5, React Router v7, React Hook Form + Zod v4, Zustand, Recharts, Lucide React, Sonner.

## Prasyarat

- Node.js 22+ & npm
- PostgreSQL 16+

## Setup Cepat (Lokal)

1. **Instal dependensi workspace:**
   ```bash
   npm install
   ```
2. **Siapkan environment variable:**
   ```bash
   cp .env.example .env
   ```
   Isi minimal `DATABASE_URL`, `JWT_ACCESS_SECRET` (min. 32 karakter, mis. `openssl rand -base64 48`), dan `SEED_ADMIN_PASSWORD` (min. 12 karakter).
3. **Generate Prisma client, jalankan migrasi, dan seed data awal:**
   ```bash
   npm run db:generate -w backend
   npm run db:deploy -w backend
   npm run db:seed -w backend
   ```
4. **Jalankan aplikasi lokal (Backend + Frontend sekaligus):**
   ```bash
   ./dev.sh
   ```
   - Aplikasi Web: `http://localhost:3067`
   - API (via Vite proxy): `http://localhost:3067/api/v1`
   - Swagger API Docs: `http://localhost:3067/api/docs`
   - Override port jika perlu: `FRONTEND_PORT=3067 BACKEND_PORT=3068 ./dev.sh`

## Role RBAC

| Role | Cakupan Utama |
|---|---|
| `SUPER_ADMIN` | Akses penuh seluruh modul, pengaturan perusahaan, dan manajemen pengguna |
| `MANAGER` | Persetujuan PO & Stock Opname, seluruh modul transaksi & laporan |
| `PURCHASING` | Master produk/supplier, PO, GRN, laporan |
| `WAREHOUSE` | Saldo & kartu stok, opname, transfer gudang, GRN, Surat Jalan, retur |
| `SALES` | Master customer, SO, Invoice penjualan, retur, laporan |
| `FINANCE` | Termin & batas kredit customer, Tagihan Supplier (AP), Invoice (AR), Kas/Bank, Pembayaran, Neraca Saldo & Coretax |

## Perintah Verifikasi

```bash
# Backend
npm test -w backend
./node_modules/.bin/dotenv -e .env -- npm run test:db -w backend
./node_modules/.bin/dotenv -e .env -- npm run test:e2e -w backend
npm run typecheck -w backend && npm run build -w backend

# Frontend
npm test -w frontend
npm run typecheck -w frontend && npm run build -w frontend

# Audit dependensi
npm audit --audit-level=high
```
