# Fase 5: Setup Frontend React Vite + Layout Enterprise + Integrasi Auth & Master Data

> **For agentic workers:** Eksekusi inline di sesi utama (tanpa subagent — aturan global pemilik).

**Goal:** Membangun workspace `frontend/` dengan React + Vite + TypeScript + Tailwind CSS v4, layout enterprise (collapsible sidebar, topbar breadcrumbs, command palette, dark/light mode), autentikasi JWT + refresh cookie HttpOnly, serta seluruh modul Master Data, Pengaturan Perusahaan, dan Manajemen Pengguna.

**Architecture:** SPA modular di `frontend/src/{app,components,features,lib,stores}` mengikuti standar Enterprise React UI dan Modern Web Guidance (`dark-mode`, `dark-mode-toggle`, `dialog`, `responsive-table`, `autofill-sign-in-form`). Access token disimpan hanya di memori (Zustand); refresh token dikelola browser via cookie HttpOnly `rt` pada `/api/v1/auth`. Semua list memakai server-side pagination/sort/filter yang tersinkronisasi dengan URL query string.

**Tech Stack:** React 19, Vite 6, TypeScript (strict), Tailwind CSS v4, React Router v7, TanStack Query v5, TanStack Table v8, React Hook Form + Zod, Zustand, Lucide React, Sonner, Vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-21-mini-erp-design.md` & `prompt.md`.

## Tasks
1. Scaffold workspace `frontend/` (Vite, TS strict, Tailwind v4 design tokens, Vitest, proxy `/api`).
2. Util format IDR/tanggal, tema dark/light (`color-scheme` + `light-dark()`), peta permission, Zustand auth store, dan API client dengan single-flight refresh.
3. UI primitives (termasuk native `<dialog>` `ModalDialog`/`ConfirmDialog`), `DataTable` server-side + URL state, dan `AppShell` (Sidebar, Topbar, CommandPalette).
4. Integrasi Auth (`/login`, `AuthBootstrap`, `ProtectedRoute`, `PermissionRoute`), Dashboard awal, dan placeholder route Fase 6.
5. Master Data sederhana: Kategori, Satuan (UOM), Gudang, Tarif Pajak.
6. Master Produk & manajemen multi-satuan (`ProductUom`).
7. Supplier, Customer (termasuk modal terpisah Termin & Batas Kredit), dan Daftar Harga + resolusi harga.
8. Pengaturan Perusahaan (`/settings/company`) dan Manajemen Pengguna (`/settings/users`).
9. Verifikasi penuh (`test`, `typecheck`, `build`, `npm audit`), smoke test integrasi terhadap backend, dan audit keamanan.
