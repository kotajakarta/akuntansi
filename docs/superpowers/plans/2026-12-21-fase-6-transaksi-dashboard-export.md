# Fase 6: UI Transaksi, Dashboard Eksekutif, Laporan & Export PDF/Excel

> **For agentic workers:** Eksekusi inline di sesi utama (tanpa subagent — aturan global pemilik).

**Goal:** Menyelesaikan seluruh antarmuka transaksi (Inventory, Purchasing, Sales, Finance), Dashboard Eksekutif (KPI & grafik tren Recharts), Neraca Saldo, cetak PDF A4 (PO, Surat Jalan, Invoice + Terbilang Rupiah), dan ekspor Excel/CSV (Stok, Penjualan, Pembelian, Faktur Keluaran Coretax).

**Spec:** `docs/superpowers/specs/2026-12-21-mini-erp-design.md` & `prompt.md`.

## Tasks
1. Backend: `GET /accounts`, `ReportingModule` (`/reporting/dashboard`, `/reporting/trial-balance`, `/reporting/exports/{stock,sales,purchases,coretax}.csv`) + proteksi CSV Formula Injection + unit & e2e tests.
2. Frontend util: `recharts`, `terbilangRupiah`, `line-calc`, `apiDownloadCsv`, `DocStatusBadge`, `PrintLayout` + `@media print`.
3. UI Persediaan: Saldo Stok, Kartu Stok, Low Stock Alert, Stock Opname, Transfer Gudang.
4. UI Pembelian: Purchase Order (dynamic line items + kalkulasi real-time + Cetak PDF), Goods Receipt, Supplier Bill.
5. UI Penjualan: Sales Order (auto-resolve harga + kalkulasi real-time), Delivery Order (+ Cetak PDF), Sales Invoice (+ diskon header + faktur pajak + Cetak PDF), Sales Return.
6. UI Keuangan: Kas & Bank, Pembayaran AP/AR multi-alokasi.
7. Dashboard Eksekutif (KPI + Recharts BarChart + Low Stock) & Pusat Laporan (`/reports` Neraca Saldo + Export CSV).
8. Verifikasi penuh Backend + Frontend, smoke test integrasi nyata, dan audit keamanan akhir.
