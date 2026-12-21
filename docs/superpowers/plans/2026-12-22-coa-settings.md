# Setting COA Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Halaman Keuangan → Bagan Akun untuk CRUD akun COA dan mengatur pemetaan akun sistem.

**Architecture:** `AccountsService` + `AccountMappingsController` baru di `backend/src/modules/accounting`; `AccountsController` diperluas. Frontend satu halaman `features/finance/pages/coa-page.tsx` dengan dua tab.

**Tech Stack:** NestJS, Prisma 7, class-validator; React, TanStack Query, react-hook-form + zod, vitest.

**Spec:** `docs/superpowers/specs/2026-12-22-coa-settings-design.md`

## Global Constraints
- Tanpa migrasi skema. Soft delete via `deletedAt`. Semua mutasi dalam `$transaction` + `AuditService.record`.
- Permission baru `finance.coa` disinkronkan di backend `core/auth/permissions.ts` dan frontend `lib/permissions.ts`; diberikan ke FINANCE.
- `GET /accounts` tetap mengembalikan array (kompatibel dengan halaman Kas/Bank).
- Teks UI dwibahasa; tanpa `any`; fungsi diekspor bertipe return eksplisit.

## Review Focus
- Induk siklik (jadikan keturunan sebagai induk) → 422.
- Menonaktifkan akun yang dipetakan → 422 (kalau lolos, posting dokumen gagal).
- Kode duplikat dengan akun terhapus boleh dipakai ulang (unik hanya di antara yang belum terhapus).
- PATCH tanpa perubahan tipe pada akun berjurnal tetap 200 (mis. hanya ganti nama).
- Role tanpa `finance.coa` (SALES, PURCHASING) → 403 untuk mutasi; FINANCE boleh.

---

### Task 1: Permission `finance.coa`
**Files:** `backend/src/core/auth/permissions.ts`, `backend/test/core/permissions.spec.ts`, `frontend/src/lib/permissions.ts`
- [ ] Test: `FINANCE punya finance.coa, SALES/PURCHASING tidak` di permissions.spec → RED.
- [ ] Tambah `'finance.coa'` ke PERMISSIONS (setelah `finance.cashbank`) dan role FINANCE, di backend & frontend → GREEN. Commit.

### Task 2: Backend CRUD akun
**Files:** Create `backend/src/modules/accounting/dto/account.dto.ts`, `backend/src/modules/accounting/accounts.service.ts`; Modify `accounts.controller.ts`, `accounting.module.ts`; Test `backend/test/e2e/accounts.e2e-spec.ts`
**Interfaces (Produces):** `AccountListItem = { id, code, name, type, normalBalance, parentId, isPostable, isActive, isSystem, hasJournals }`; `AccountsService.list(query)`, `create(dto)`, `update(id, dto)`, `remove(id)`; `normalBalanceOf(type: AccountType): NormalBalance`.
- [ ] e2e tests (RED): create header+child (normalBalance default), duplikat kode 409, induk postable/tipe beda/siklik 422, akun berjurnal ganti tipe 422 tapi ganti nama 200, nonaktifkan akun terpetakan 422, hapus akun berjurnal/terpetakan/punya anak 409, hapus akun bebas 200, SALES POST 403 / GET 200, FINANCE POST 201.
- [ ] Implementasi DTO + service + controller (`finance.coa`) → GREEN. Commit.

### Task 3: Backend pemetaan akun
**Files:** Create `backend/src/modules/accounting/account-mappings.controller.ts` (service method di `accounts.service.ts`); Test tambahan di `accounts.e2e-spec.ts`
**Interfaces:** `AccountMappingItem = { key: AccountMappingKey; account: { id, code, name } | null }`
- [ ] Tests (RED): GET 12 baris; PATCH ke akun header/nonaktif 422; key tak dikenal 400; PATCH valid 200 lalu dikembalikan; SALES PATCH 403.
- [ ] Implementasi → GREEN. Commit.

### Task 4: Frontend halaman COA
**Files:** Create `frontend/src/features/finance/pages/coa-page.tsx`, `frontend/src/features/finance/coa-tree.ts` (+ `coa-tree.test.ts`), `frontend/src/features/finance/coa-page.test.tsx`; Modify `app/router.tsx`, `components/layout/nav-config.ts`, `lib/i18n/translations.ts`
**Interfaces:** `buildCoaTree(items: AccountListItem[]): { item: AccountListItem; depth: number }[]` (urut kode, anak tepat di bawah induk, yatim di akar).
- [ ] Test `buildCoaTree` (RED) → implementasi → GREEN.
- [ ] Test halaman (RED): baris pohon tampil berurutan dengan indentasi; tombol Tambah hanya untuk role ber-`finance.coa`; tab Pemetaan memuat `/account-mappings` dan PATCH saat dropdown diubah.
- [ ] Implementasi halaman + route `/finance/coa` + nav `nav.coa` + i18n → GREEN. Commit.

### Task 5: Verifikasi menyeluruh
- [ ] backend tsc, unit, e2e penuh; frontend tsc, lint, vitest. Self-review keamanan.
