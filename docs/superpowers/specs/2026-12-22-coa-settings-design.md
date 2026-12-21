# Halaman Setting COA (Bagan Akun & Pemetaan Akun)

## Intent
Tim keuangan perlu mengatur Bagan Akun (COA) dan pemetaan akun sistem dari aplikasi, tanpa mengedit file seed. Halaman baru di grup menu **Keuangan**.

## Goals
- Tab **Bagan Akun**: daftar akun berbentuk pohon (indentasi menurut induk, urut kode), filter tipe/status + cari kode/nama; tambah/ubah via modal; hapus.
- Tab **Pemetaan Akun**: 12 kunci `AccountMappingKey`, masing-masing dropdown akun aktif & bisa diposting; simpan per baris; tercatat di audit log.
- Permission baru `finance.coa` (kelola). Lihat memakai `finance.read`. Default: SUPER_ADMIN, MANAGER (otomatis), FINANCE.

## Non-goals
- Tidak ada migrasi skema (tabel `accounts` & `account_mappings` sudah lengkap).
- Tidak ada import/export COA, saldo awal, atau laporan per akun.

## Anti-goals (gagal walau "jalan")
- Laporan/jurnal lama berubah makna karena tipe/saldo normal akun yang sudah berjurnal diubah.
- Posting dokumen gagal karena akun yang dipetakan/dipakai kas-bank dinonaktifkan atau dihapus.

## Aturan bisnis (backend, sumber kebenaran)
- Kode: `TrimUpper` + `MASTER_CODE_PATTERN`, unik di antara akun belum terhapus → 409.
- Saldo normal default dari tipe: ASSET/EXPENSE → DEBIT, lainnya → CREDIT (boleh dikirim eksplisit).
- Induk (opsional): harus ada, belum terhapus, **bukan akun posting**, tipe sama, bukan dirinya/keturunannya → 422.
- Akun yang punya anak aktif tidak boleh menjadi akun posting → 422.
- Akun berjurnal: tipe & saldo normal tidak bisa diubah, dan tidak bisa diubah menjadi non-posting → 422.
- Akun yang dipakai pemetaan atau kas/bank (belum terhapus): tidak boleh dinonaktifkan / dijadikan non-posting / diganti tipe → 422.
- Hapus (soft delete) ditolak 409 jika: berjurnal, dipakai pemetaan, dipakai kas/bank, atau punya anak belum terhapus.
- Pemetaan: `PATCH /account-mappings/:key` `{accountId}`; akun harus aktif, posting, belum terhapus → 422; key tak dikenal → 400.

## API
- `GET /accounts` (finance.read) — tetap array tanpa paginasi (dipakai halaman Kas/Bank); field ditambah `normalBalance, parentId, isSystem, hasJournals`.
- `POST /accounts`, `PATCH /accounts/:id`, `DELETE /accounts/:id` (finance.coa), audit CREATE/UPDATE/DELETE entity `Account`.
- `GET /account-mappings` (finance.read) — 12 baris `{ key, account: {id, code, name} | null }`.
- `PATCH /account-mappings/:key` (finance.coa), audit UPDATE entity `AccountMapping`.

## Approaches
1. **Satu halaman, dua tab (Bagan Akun + Pemetaan) di Keuangan** — dipilih: pemetaan paling sering disesuaikan dan menentukan posting jurnal.
2. CRUD akun saja — ditolak: pemetaan tetap hanya lewat seed.
3. Di menu Pengaturan — ditolak: user meminta di Keuangan.

## Keputusan builder
- Pohon dihitung di frontend dari `parentId` (COA kecil, tanpa paginasi); akun yatim (induk tidak terlihat) tampil di level akar.
- Field tipe & saldo normal di modal edit dikunci bila `hasJournals`.
- Teks UI dwibahasa (`bi`/`t`, `vmsg`).
