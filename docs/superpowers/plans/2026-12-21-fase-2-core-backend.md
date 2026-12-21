# Fase 2 — Core Backend NestJS: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (inline, sesuai CLAUDE.md global — tanpa subagent) to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Backend NestJS yang bisa dijalankan dengan fondasi produksi: konfigurasi tervalidasi, format respons standar, auth JWT + refresh token rotasi via cookie HttpOnly, RBAC default-deny, audit log, penomoran dokumen anti-duplikat, pengaturan perusahaan, manajemen user, Swagger, dan hardening HTTP.

**Architecture:** Modular monolith di `backend/src`. `common/` berisi infrastruktur lintas modul (filter, interceptor, guard, decorator, pagination). `core/` berisi modul inti (config, prisma, request-context, audit, numbering, auth, users, settings, health). Semua pemasangan global (prefix, pipe, filter, interceptor, helmet, CORS, cookie, Swagger) ada di satu fungsi `configureApp(app)` yang dipakai `main.ts` **dan** test e2e, supaya test menguji konfigurasi yang sama dengan produksi.

**Tech Stack:** NestJS 12.7 (`@nestjs/common|core|platform-express|testing`), `@nestjs/config` 12, `@nestjs/jwt` 12, `@nestjs/passport` 12 + `passport-jwt`, `@nestjs/throttler` 6.8, `@nestjs/swagger` 12, `class-validator` 0.15, `class-transformer` 0.5, `helmet` 9, `cookie-parser`, `supertest` 7. Lanjutan stack Fase 1 (Prisma 7.10.1 + adapter-pg, TS ~6.0, Jest 30).

**Spec:** `docs/superpowers/specs/2026-12-21-mini-erp-design.md` (§7.2 modul inti, §5 batasan, §4 anti-tujuan)

## Global Constraints

- NestJS 12 dikemas ESM-only. Ikuti template resmi `@nestjs/schematics` 12: proyek tetap CommonJS (tanpa `"type": "module"`), `tsconfig` `module`/`moduleResolution` = `nodenext`, dan Jest dijalankan dengan `node --experimental-vm-modules`.
- Prefix API `/api/v1`. Respons sukses `{ success: true, message, data, meta }` (`meta` = `null` bila tidak ada). Respons error `{ success: false, message, data: null, meta: null, errors? }`.
- Di `NODE_ENV=production`, error 5xx berpesan generik `Terjadi kesalahan pada server` tanpa stack, nama tabel, atau path. Detailnya hanya ke logger server, tanpa body request.
- Rahasia hanya dari env: `JWT_ACCESS_SECRET` (wajib, minimal 32 karakter). Tidak ada nilai default rahasia di kode.
- Jangan log password, token, header Authorization, atau cookie.
- Default deny: semua route butuh JWT, kecuali yang diberi `@Public()`. Route ber-JWT juga wajib punya `@RequirePermissions(...)` atau `@AuthenticatedOnly()`; tanpa salah satunya → 403.
- Semua DTO memakai `class-validator`; `ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })`. Field sensitif (`roles`, `isActive`, `environment`) hanya ada di DTO yang dilindungi permission admin.
- Test DB/e2e mengikuti aturan Fase 1: dijalankan lewat `npm run test:db` (guard `ALLOW_E2E_ON_DB` + tolak `PRODUCTION`). Data milik test diberi tag unik per run. Baris non-append-only milik test boleh dihapus dengan `WHERE` spesifik (id/tag); tidak pernah TRUNCATE/DROP. Baris `audit_logs` dari test memang tertinggal (append-only), dan ini sudah diterima di spec §5.
- Tanpa `any`; fungsi yang diekspor bertipe return eksplisit. Commit per task diakhiri `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Refresh token dicuri lalu dipakai ulang** setelah pemilik asli me-refresh → seluruh family token harus dicabut, dan pemilik asli pun harus login ulang. → test di Task 5.
2. **User dinonaktifkan atau rolenya dicabut saat access token masih berlaku** → request berikutnya harus langsung ditolak (role dan status dibaca dari DB per request, bukan hanya dari JWT). → test di Task 6.
3. **SUPER_ADMIN terakhir menonaktifkan dirinya atau mencabut role SUPER_ADMIN-nya** → sistem tanpa admin; harus ditolak 409. → test di Task 7.
4. **Brute force login dan enumerasi username** → setelah 5 gagal, akun terkunci 15 menit. Respons untuk "user tidak ada" dan "password salah" identik, dan rate limit login 5/menit per IP. → test di Task 5 dan Task 9.
5. **Penomoran dokumen di bawah request paralel / pergantian bulan** → 20 transaksi paralel menghasilkan 20 nomor unik berurutan. Periode `YYYYMM` dihitung dalam zona Asia/Jakarta, sehingga 31 Jan 23:30 WIB masih masuk periode Januari. → test di Task 4.

---

### Task 1: Bootstrap NestJS, konfigurasi tervalidasi, PrismaService, health

**Files:**
- Modify: `backend/package.json` (deps + scripts), `backend/tsconfig.json` (`module`/`moduleResolution: nodenext`, `strictPropertyInitialization: false`), `backend/jest.config.ts` (tambah project `e2e` untuk `test/**/*.e2e-spec.ts`, setup env + db guard seperti project `db`)
- Create: `backend/nest-cli.json`, `backend/tsconfig.build.json`, `backend/src/main.ts`, `backend/src/app.module.ts`, `backend/src/app.setup.ts`, `backend/src/core/config/env.validation.ts`, `backend/src/core/config/app-config.ts`, `backend/src/core/prisma/prisma.service.ts`, `backend/src/core/prisma/prisma.module.ts`, `backend/src/core/health/health.controller.ts`, `backend/src/core/health/health.module.ts`
- Modify: `.env.example` (tambah `NODE_ENV`, `PORT`, `JWT_ACCESS_SECRET`, `JWT_ACCESS_TTL_SECONDS`, `REFRESH_TOKEN_TTL_DAYS`, `CORS_ORIGINS`, `COOKIE_SECURE`, `SWAGGER_ENABLED`)
- Test: `backend/test/config/env.validation.spec.ts`, `backend/test/e2e/health.e2e-spec.ts`, `backend/test/helpers/e2e-app.ts`

**Interfaces:**
- Produces:
  - `validateEnv(raw: Record<string, unknown>): AppEnv`. `AppEnv` berisi `NODE_ENV: 'development' | 'production' | 'test'` (default `development`), `PORT: number` (3000), `DATABASE_URL: string`, `JWT_ACCESS_SECRET: string` (≥ 32), `JWT_ACCESS_TTL_SECONDS: number` (900), `REFRESH_TOKEN_TTL_DAYS: number` (7), `CORS_ORIGINS: string[]` (dipisah koma; wajib tidak kosong bila production), `COOKIE_SECURE: boolean` (default `true`; `false` ditolak bila production), `SWAGGER_ENABLED: boolean` (default `true` kecuali production). Pesan error menyebut nama variabel, bukan nilainya.
  - `AppConfig` (injectable, membungkus `ConfigService<AppEnv, true>`) dengan getter bertipe untuk setiap kunci.
  - `PrismaService extends PrismaClient` (adapter `PrismaPg`, `onModuleInit` connect, `onModuleDestroy` disconnect); `PrismaModule` bersifat `@Global()`.
  - `configureApp(app: INestApplication, config: AppConfig): void`. Di Task 1 hanya `setGlobalPrefix('api/v1')`; task lain menambah isinya.
  - `createE2eApp(): Promise<INestApplication>` (test helper): `Test.createTestingModule({ imports: [AppModule] })`, lalu `configureApp`, lalu `init`.
  - `GET /api/v1/health` (`@Public()` menyusul di Task 6; di Task 1 belum ada guard) → `{ status: 'ok', database: 'up' }` setelah `SELECT 1`.
  - Scripts: `start:dev` (`nest start --watch`), `build` (`nest build`), `start:prod` (`node dist/src/main`), dan script test diubah memakai `node --experimental-vm-modules ./node_modules/jest/bin/jest.js` (lihat `node_modules` di root workspace; resolusi path diverifikasi saat implementasi). Tambah `test:e2e` (project `e2e`, `ALLOW_E2E_ON_DB=true`, `--runInBand`).

- [ ] **Step 0:** Pastikan `.env` root memiliki `JWT_ACCESS_SECRET` (≥ 32 karakter). Bila belum ada, dengan persetujuan pemilik, tambahkan nilai acak dari CSPRNG (`openssl rand -base64 48`) langsung ke `.env` tanpa mencetaknya. Tambahkan juga `CORS_ORIGINS=http://localhost:5173` dan `COOKIE_SECURE=false` untuk pengembangan lokal.
- [ ] **Step 1:** Install deps (versi di Tech Stack) + dev `@nestjs/cli@12`, `@nestjs/schematics@12`, `@types/express@5`, `@types/supertest@7`, `@types/cookie-parser`, `@types/passport-jwt`, `ts-loader`, `tsconfig-paths`, `source-map-support`. Lalu `npm audit --audit-level=high`. Expected: exit 0.
- [ ] **Step 2: Write the failing tests**

`env.validation.spec.ts`:
```ts
const base = { DATABASE_URL: 'postgresql://u:p@h:5432/d', JWT_ACCESS_SECRET: 'x'.repeat(32) };
it('mengisi default', () => {
  expect(validateEnv(base)).toMatchObject({ NODE_ENV: 'development', PORT: 3000, JWT_ACCESS_TTL_SECONDS: 900,
    REFRESH_TOKEN_TTL_DAYS: 7, COOKIE_SECURE: true, SWAGGER_ENABLED: true, CORS_ORIGINS: [] });
});
it('menolak JWT_ACCESS_SECRET < 32 tanpa membocorkan nilai', () => {
  expect(() => validateEnv({ ...base, JWT_ACCESS_SECRET: 'rahasia-pendek' })).toThrow(/JWT_ACCESS_SECRET/);
  /* pesan tidak mengandung 'rahasia-pendek' */
});
it('production mewajibkan CORS_ORIGINS dan menolak COOKIE_SECURE=false', () => { /* 2 expect toThrow /CORS_ORIGINS/, /COOKIE_SECURE/ */ });
it('production mematikan Swagger secara default', () => { /* SWAGGER_ENABLED false */ });
it('memecah CORS_ORIGINS dengan koma dan trim', () => { /* 'https://a.co, https://b.co' → ['https://a.co','https://b.co'] */ });
```
`health.e2e-spec.ts`: `GET /api/v1/health` → 200, body `data` (setelah Task 2) atau body (Task 1) `{ status: 'ok', database: 'up' }`. Di Task 1 tulis assertion terhadap body mentah; Task 2 memperbaruinya ke envelope.
- [ ] **Step 3:** `npm test -w backend -- env.validation` dan `npm run test:e2e -w backend` → FAIL (modul tidak ada).
- [ ] **Step 4:** Implement file-file di atas. `ConfigModule.forRoot({ isGlobal: true, envFilePath: <root>/.env, validate: validateEnv })`.
- [ ] **Step 5:** Kedua test → PASS. Unit/db test Fase 1 tetap PASS dengan runner baru (`npm test`, `npm run test:db`). `npm run build -w backend` → sukses. Lalu `node backend/dist/src/main.js` dengan `PORT=3999`, `curl -s localhost:3999/api/v1/health` → `status: ok`, lalu hentikan prosesnya.
- [ ] **Step 6: Commit** `feat(core): bootstrap NestJS, konfigurasi tervalidasi, prisma, health`.

---

### Task 2: Format respons standar, global exception filter, validasi, pagination

**Files:**
- Create: `backend/src/common/http/api-response.ts`, `backend/src/common/http/response.interceptor.ts`, `backend/src/common/http/response-message.decorator.ts`, `backend/src/common/http/all-exceptions.filter.ts`, `backend/src/common/http/prisma-error.mapper.ts`, `backend/src/common/pagination/pagination-query.dto.ts`, `backend/src/common/pagination/paginate.ts`
- Modify: `backend/src/app.setup.ts`, `backend/test/e2e/health.e2e-spec.ts`
- Test: `backend/test/common/prisma-error.mapper.spec.ts`, `backend/test/common/all-exceptions.filter.spec.ts`, `backend/test/common/paginate.spec.ts`, `backend/test/e2e/validation.e2e-spec.ts`

**Interfaces:**
- Produces:
  - `type ApiResponse<T> = { success: true; message: string; data: T; meta: PageMeta | null }`, `type PageMeta = { page: number; limit: number; total: number; totalPages: number }`, `type Paginated<T> = { items: T[]; meta: PageMeta }`.
  - `ResponseInterceptor`: membungkus hasil handler. Bila hasilnya `Paginated<T>`, `data = items` dan `meta = meta`. `message` diambil dari `@ResponseMessage('...')`, default `'OK'`.
  - `mapPrismaError(error: unknown): { status: number; message: string } | null`: P2002 → 409 `Data sudah ada (duplikat)`, P2025 → 404 `Data tidak ditemukan`, P2003 → 409 `Data masih dipakai oleh data lain`, pelanggaran check constraint (pesan memuat `check constraint` / kode SQL `23514`) → 422 `Data melanggar aturan integritas`, selain itu `null`.
  - `AllExceptionsFilter(isProduction: boolean)`:
    - `HttpException` memakai status dan pesannya; error `ValidationPipe` → 400 `Validasi gagal` dengan `errors: { field: string; messages: string[] }[]`.
    - Error Prisma melalui `mapPrismaError`.
    - Selain itu 500: pesan generik bila production, `error.message` bila tidak.
    - Error 5xx dicatat dengan `Logger` (nama error + stack) tanpa body/header.
  - `PaginationQueryDto`: `page` (int ≥ 1, default 1), `limit` (int 1..100, default 20), `search?` (string ≤ 100, trim), `sortOrder` (`asc|desc`, default `desc`). `sortBy` didefinisikan per modul sebagai whitelist.
  - `toPageMeta(page: number, limit: number, total: number): PageMeta` (`totalPages = max(1, ceil(total/limit))`).
  - `configureApp` menambah `ValidationPipe` (dengan `exceptionFactory` yang menghasilkan format `errors` di atas), `ResponseInterceptor`, dan `AllExceptionsFilter`.

- [ ] **Step 1: Write the failing tests**

```ts
// prisma-error.mapper.spec.ts — buat instance PrismaClientKnownRequestError dengan code
it('P2002 → 409', ...); it('P2025 → 404', ...); it('P2003 → 409', ...);
it('check constraint → 422', /* new Error('... violates check constraint "x"') dibungkus seperti error adapter */ ...);
it('error lain → null', ...);
// all-exceptions.filter.spec.ts — pakai ArgumentsHost tiruan yang merekam status & json
it('500 di production berpesan generik dan tanpa stack', /* body.message === 'Terjadi kesalahan pada server', JSON tidak memuat 'at ' */);
it('500 di development memuat error.message', ...);
it('HttpException 404 dipertahankan', ...);
// paginate.spec.ts
it('toPageMeta(2, 20, 41) → totalPages 3', ...); it('total 0 → totalPages 1', ...);
// validation.e2e-spec.ts — pakai controller uji? Tidak: uji lewat endpoint nyata yang ber-DTO di Task 5 (login). Di Task 2 uji 404 route tak dikenal:
it('route tidak dikenal → 404 berformat standar', /* body { success:false, data:null, meta:null, message: string } */);
// health.e2e-spec.ts diperbarui
it('health dibungkus envelope', /* body { success:true, message:'OK', data:{status:'ok',database:'up'}, meta:null } */);
```
- [ ] **Step 2:** Jalankan → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `npm test -w backend` dan `npm run test:e2e -w backend` → PASS.
- [ ] **Step 5: Commit** `feat(core): format respons standar, exception filter, pagination`.

---

### Task 3: Request context dan AuditService

**Files:**
- Create: `backend/src/core/request-context/request-context.ts`, `backend/src/core/request-context/request-context.middleware.ts`, `backend/src/core/request-context/request-context.module.ts`, `backend/src/core/audit/audit.service.ts`, `backend/src/core/audit/audit.module.ts`
- Modify: `backend/src/app.module.ts`
- Test: `backend/test/core/request-context.spec.ts`, `backend/test/core/audit.service.db-spec.ts`

**Interfaces:**
- Produces:
  - `type RequestContextData = { requestId: string; userId: string | null; ipAddress: string | null; userAgent: string | null }`.
  - `RequestContext` (statis, di atas `AsyncLocalStorage`): `run<T>(data: RequestContextData, fn: () => T): T`, `get(): RequestContextData | null`, `setUserId(userId: string): void`. `setUserId` dipanggil oleh JWT strategy di Task 5.
  - `RequestContextMiddleware`: `requestId = randomUUID()`, `ipAddress = req.ip`, `userAgent` dipotong maksimal 255 karakter. Middleware ini dipasang untuk semua route.
  - `type AuditAction = 'CREATE' | 'UPDATE' | 'DELETE' | 'APPROVE' | 'REJECT' | 'CANCEL' | 'POST' | 'LOGIN' | 'LOGIN_FAILED' | 'LOGOUT' | 'TOKEN_REUSE'`.
  - `AuditService.record(db: Prisma.TransactionClient | PrismaService, entry: { action: AuditAction; entityType: string; entityId: string; before?: unknown; after?: unknown; actorId?: string | null }): Promise<void>`:
    - `actorId`, `ipAddress`, dan `userAgent` diambil dari `RequestContext` bila tidak diberikan.
    - `before`/`after` disanitasi lewat `sanitizeForAudit`, yang membuang kunci `passwordHash`, `password`, `tokenHash`, `token`, `refreshToken` secara rekursif dan mengubah `Decimal`/`Date` ke string.
  - `sanitizeForAudit(value: unknown): Prisma.InputJsonValue | null` (diekspor, untuk diuji).

- [ ] **Step 1: Write the failing tests**
```ts
// request-context.spec.ts
it('get() null di luar run', ...);
it('data terisolasi antar run paralel', /* dua run dengan await setTimeout berbeda, masing-masing get() userId sendiri */);
it('setUserId mengubah konteks aktif', ...);
it('sanitizeForAudit membuang passwordHash/tokenHash bersarang dan mengubah Decimal ke string', ...);
// audit.service.db-spec.ts (withRollback)
it('record memakai actor/ip/ua dari RequestContext', /* RequestContext.run({...}, () => service.record(tx, {...})) lalu baca audit_logs di tx */);
it('record tanpa konteks menyimpan actorId null', ...);
```
- [ ] **Step 2:** Jalankan → FAIL. **Step 3:** Implement. **Step 4:** `npm test -w backend` dan `npm run test:db -w backend` → PASS.
- [ ] **Step 5: Commit** `feat(core): request context dan audit service`.

---

### Task 4: DocumentNumberService

**Files:**
- Create: `backend/src/core/numbering/period.ts`, `backend/src/core/numbering/document-number.service.ts`, `backend/src/core/numbering/numbering.module.ts`
- Test: `backend/test/core/period.spec.ts`, `backend/test/core/document-number.db-spec.ts`

**Interfaces:**
- Consumes: tabel `document_number_formats`, `document_sequences` (Fase 1).
- Produces:
  - `periodOf(date: Date, timeZone: string): string` → `YYYYMM` dalam zona yang diberikan (pakai `Intl.DateTimeFormat`, tanpa library tambahan).
  - `formatDocumentNumber(prefix: string, period: string, sequence: number, padding: number): string` → `PO-202612-0001`. Bila sequence melebihi padding, angka tetap ditulis utuh (`PO-202612-10000`).
  - `DocumentNumberService.next(tx: Prisma.TransactionClient, docType: DocumentType, date: Date): Promise<string>`:
    - prefix/padding dibaca dari `DocumentNumberFormat` (wajib ada; bila tidak ada → `InternalServerErrorException('Format nomor dokumen <docType> belum diatur')`);
    - zona waktu dari `CompanySetting.timezone`;
    - nomor diambil dengan `INSERT INTO document_sequences (doc_type, period, last_number) VALUES ($1::"DocumentType", $2, 1) ON CONFLICT (doc_type, period) DO UPDATE SET last_number = document_sequences.last_number + 1 RETURNING last_number` lewat `tx.$queryRaw` berparameter.
    - Wajib dipanggil di dalam transaksi pemilik dokumen, supaya rollback ikut membatalkan kenaikan nomor.

- [ ] **Step 1: Write the failing tests**
```ts
// period.spec.ts
it('31 Jan 2026 23:30 WIB (16:30 UTC) masih 202601', () => expect(periodOf(new Date('2026-01-31T16:30:00Z'), 'Asia/Jakarta')).toBe('202601'));
it('1 Feb 2026 00:10 WIB (31 Jan 17:10 UTC) → 202602', ...);
it('formatDocumentNumber pad 4', () => expect(formatDocumentNumber('PO', '202612', 7, 4)).toBe('PO-202612-0007'));
it('formatDocumentNumber melebihi padding', () => expect(formatDocumentNumber('PO', '202612', 12345, 4)).toBe('PO-202612-12345'));
// document-number.db-spec.ts — memakai tanggal tahun 2999 agar periodenya (2999xx) tidak pernah bentrok dengan data asli;
// afterAll menghapus baris document_sequences WHERE period LIKE '2999%'.
it('nomor berurutan dalam satu periode', /* dua transaksi berurutan → ...-0001, ...-0002 */);
it('20 transaksi paralel menghasilkan 20 nomor unik 1..20', async () => {
  const numbers = await Promise.all(Array.from({ length: 20 }, () =>
    prisma.$transaction((tx) => service.next(tx, 'SALES_ORDER', new Date('2999-03-15T03:00:00Z')))));
  expect(new Set(numbers).size).toBe(20);
  expect(numbers.map((n) => Number(n.split('-')[2])).sort((a, b) => a - b)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
});
it('rollback tidak menghabiskan nomor', /* next() di withRollback, lalu next() commit → masih 0001 untuk docType/periode baru */);
```
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS (`npm test`, `npm run test:db`).
- [ ] **Step 5: Commit** `feat(core): penomoran dokumen anti-duplikat`.

---

### Task 5: Auth — login, refresh rotasi, logout, me, lockout

**Files:**
- Create: `backend/src/core/auth/auth.module.ts`, `auth.controller.ts`, `auth.service.ts`, `token.service.ts`, `password.service.ts`, `jwt.strategy.ts`, `jwt-auth.guard.ts`, `refresh-cookie.ts`, `dto/login.dto.ts`, `types/auth-user.ts`, `decorators/current-user.decorator.ts`, `decorators/public.decorator.ts`
- Modify: `backend/src/app.module.ts`, `backend/src/app.setup.ts` (pasang `cookie-parser`), `backend/src/core/health/health.controller.ts` (`@Public()`, karena `JwtAuthGuard` global mulai berlaku di task ini)
- Test: `backend/test/core/token.service.spec.ts`, `backend/test/e2e/auth.e2e-spec.ts`, `backend/test/helpers/test-users.ts`

**Interfaces:**
- Produces:
  - `type AuthUser = { id: string; username: string; fullName: string; roles: Role[] }`.
  - `PasswordService`: `hash(plain: string): Promise<string>` (argon2id), `verify(hash: string, plain: string): Promise<boolean>`, `verifyDummy(plain: string): Promise<void>`. `verifyDummy` memverifikasi terhadap hash dummy konstan supaya waktu respons untuk user yang tidak ada setara dengan password salah.
  - `TokenService`:
    - `signAccess(user: AuthUser): Promise<string>`: HS256, `sub`, `username`, TTL `JWT_ACCESS_TTL_SECONDS`.
    - `generateRefreshToken(): string`: `randomBytes(32).toString('base64url')`.
    - `hashRefreshToken(token: string): string`: sha256 hex.
  - `AuthService`:
    - `login(username: string, password: string, meta: { ip: string | null; userAgent: string | null }): Promise<{ accessToken: string; expiresIn: number; refreshToken: string; user: AuthUser }>`.
    - `refresh(rawToken: string, meta): Promise<<sama dengan login>>`.
    - `logout(rawToken: string | undefined): Promise<void>`.
  - Aturan login:
    - `username` boleh berupa username atau email, case-insensitive untuk email.
    - User tidak aktif, ter-soft-delete, atau terkunci (`lockedUntil > now`) → 401 `Username atau password salah` (pesan identik untuk semua kasus gagal).
    - Gagal menaikkan `failedLoginCount`; begitu mencapai 5, `lockedUntil = now + 15 menit` dan counter direset ke 0.
    - Sukses mereset counter dan mengisi `lastLoginAt`.
    - Audit `LOGIN` / `LOGIN_FAILED` (`entityType 'User'`; untuk username yang tidak ada, `entityId = 'unknown'` dan tidak memuat username yang diketik).
  - Aturan refresh:
    - Token dicari berdasarkan hash.
    - Tidak ada atau kedaluwarsa → 401.
    - Token sudah `revokedAt` → reuse terdeteksi: cabut **semua** token dengan `familyId` yang sama, audit `TOKEN_REUSE`, 401.
    - Valid → token lama dicabut (`revokedAt`, `replacedById`), dibuat token baru dengan `familyId` sama; semuanya dalam satu transaksi.
  - Cookie refresh: nama `rt`, `httpOnly`, `secure = COOKIE_SECURE`, `sameSite: 'strict'`, `path: '/api/v1/auth'`, `maxAge = REFRESH_TOKEN_TTL_DAYS`. Token tidak pernah dikirim di body.
  - Endpoint (prefix `/api/v1/auth`):
    - `POST /login` (`@Public`) → `data: { accessToken, expiresIn, user }` + set cookie.
    - `POST /refresh` (`@Public`, baca cookie `rt`) → sama dengan login.
    - `POST /logout` (`@Public`, cabut token dari cookie bila ada, hapus cookie) → 200.
    - `GET /me` (`@AuthenticatedOnly`) → `AuthUser`.
  - `LoginDto`: `username` string 3..100 (trim), `password` string 1..200.
  - `JwtStrategy.validate(payload)`: memuat user dari DB per request; menolak bila tidak ada, tidak aktif, atau ter-soft-delete; mengembalikan `AuthUser` dengan roles dari DB; memanggil `RequestContext.setUserId`.
  - `JwtAuthGuard` global (via `APP_GUARD`) menghormati `@Public()`.
  - `createTestUser(prisma, opts: { roles: Role[]; password?: string; isActive?: boolean }): Promise<{ id: string; username: string; password: string }>` dan `deleteTestUsers(prisma, ids: string[]): Promise<void>` (hapus `refresh_tokens` lalu `users` WHERE id IN ...). Keduanya helper test, dengan username bertag unik.

- [ ] **Step 1: Write the failing tests**
```ts
// token.service.spec.ts
it('refresh token 43 karakter base64url dan unik', ...);
it('hashRefreshToken deterministik sha256 hex 64 karakter dan ≠ token', ...);
// auth.e2e-spec.ts
it('login sukses → accessToken, user, cookie rt HttpOnly SameSite=Strict Path=/api/v1/auth; body tanpa refreshToken', ...);
it('password salah dan user tidak ada → 401 dengan pesan identik', ...);
it('DTO tidak valid → 400 Validasi gagal dengan errors per field', /* body {} */);
it('field asing ditolak', /* { username, password, roles: ['SUPER_ADMIN'] } → 400 */);
it('5 kali gagal → akun terkunci walau password benar', ...);
it('user nonaktif tidak bisa login', ...);
it('refresh merotasi cookie; token lama tidak bisa dipakai lagi', ...);
it('reuse token lama mencabut seluruh family (token baru ikut ditolak)', ...);
it('logout mencabut refresh token', ...);
it('GET /me tanpa token → 401; dengan token → AuthUser', ...);
```
(Test rate limit login ada di Task 9. Di Task 5, `ThrottlerModule` belum dipasang.)
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS (`npm test`, `npm run test:e2e`, `npm run test:db`).
- [ ] **Step 5: Commit** `feat(auth): login, refresh token rotasi, logout, lockout`.

---

### Task 6: RBAC default-deny

**Files:**
- Create: `backend/src/core/auth/permissions.ts`, `backend/src/core/auth/decorators/require-permissions.decorator.ts`, `backend/src/core/auth/decorators/authenticated-only.decorator.ts`, `backend/src/core/auth/permissions.guard.ts`
- Modify: `backend/src/core/auth/auth.module.ts` (guard global kedua, sesudah `JwtAuthGuard`)
- Test: `backend/test/core/permissions.spec.ts`, `backend/test/e2e/rbac.e2e-spec.ts`

**Interfaces:**
- Produces:
  - `const PERMISSIONS = ['users.read', 'users.manage', 'settings.read', 'settings.manage', 'audit.read'] as const`, `type Permission = (typeof PERMISSIONS)[number]`. Fase berikutnya menambah entri baru di sini.
  - `ROLE_PERMISSIONS: Readonly<Record<Role, readonly Permission[]>>`:
    - `SUPER_ADMIN` = semua;
    - `MANAGER` = `users.read`, `settings.read`, `audit.read`;
    - `PURCHASING`, `WAREHOUSE`, `SALES`, `FINANCE` = `settings.read`.
  - `permissionsOf(roles: readonly Role[]): Set<Permission>`.
  - `@RequirePermissions(...p: Permission[])` (semua harus dimiliki), `@AuthenticatedOnly()`.
  - `PermissionsGuard`:
    - route `@Public` dilewati;
    - route tanpa `@RequirePermissions` dan tanpa `@AuthenticatedOnly` → 403 `Akses ditolak`;
    - permission kurang → 403 `Akses ditolak`.

- [ ] **Step 1: Write the failing tests**
```ts
// permissions.spec.ts
it('SUPER_ADMIN memiliki semua permission', ...);
it('MANAGER tidak punya users.manage/settings.manage', ...);
it('gabungan role menggabungkan permission', /* [SALES, MANAGER] ⊇ audit.read */);
it('setiap Role terdefinisi di ROLE_PERMISSIONS', /* Object.values(Role) */);
// rbac.e2e-spec.ts — memakai controller uji yang hanya didaftarkan di modul test (RbacProbeController: route /probe/open (tanpa decorator), /probe/me (@AuthenticatedOnly), /probe/admin (@RequirePermissions('users.manage')))
it('route tanpa decorator permission → 403 walau login', ...);
it('@AuthenticatedOnly → 200 untuk user login', ...);
it('SALES ke route users.manage → 403; SUPER_ADMIN → 200', ...);
it('user dinonaktifkan saat token masih berlaku → 401 pada request berikutnya', ...);
it('role dicabut saat token berlaku → 403 pada request berikutnya', ...);
it('health tetap bisa diakses tanpa token', ...);
```
`createE2eApp` diberi opsi `extraControllers?: Type[]` untuk memasang `RbacProbeController` (`test/helpers/rbac-probe.controller.ts`).
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS.
- [ ] **Step 5: Commit** `feat(auth): RBAC default-deny berbasis permission`.

---

### Task 7: Modul Users (manajemen user oleh admin)

**Files:**
- Create: `backend/src/core/users/users.module.ts`, `users.controller.ts`, `users.service.ts`, `dto/create-user.dto.ts`, `dto/update-user.dto.ts`, `dto/list-users.query.ts`, `dto/reset-password.dto.ts`, `user.presenter.ts`
- Test: `backend/test/e2e/users.e2e-spec.ts`

**Interfaces:**
- Consumes: `PasswordService`, `AuditService`, `PaginationQueryDto`, `toPageMeta`, decorator RBAC.
- Produces (prefix `/api/v1/users`):
  - `GET /` (`users.read`): query `PaginationQueryDto` + `sortBy` ∈ `username|fullName|createdAt|lastLoginAt` (default `createdAt`) + `isActive?`, `role?`. `search` mencari di username/email/fullName (`contains`, `insensitive`). Hanya `deletedAt: null`. Hasil `Paginated<UserView>`.
  - `GET /:id` (`users.read`, `ParseUUIDPipe`).
  - `POST /` (`users.manage`): `CreateUserDto { username (3..50, ^[a-z0-9._-]+$), email (IsEmail), fullName (1..150), password (12..200), roles (Role[], min 1, unik) }` → 201.
  - `PATCH /:id` (`users.manage`): `UpdateUserDto { email?, fullName?, roles?, isActive? }`.
  - `POST /:id/reset-password` (`users.manage`): `{ newPassword (12..200) }`. Mencabut semua refresh token user tersebut.
  - Penghapusan user tidak disediakan; penonaktifan lewat `isActive: false`.
- `UserView = { id, username, email, fullName, roles, isActive, lastLoginAt, lockedUntil, createdAt, updatedAt }` (tanpa `passwordHash`).
- Aturan:
  - Perubahan yang membuat jumlah SUPER_ADMIN aktif menjadi 0 → 409 `Minimal harus ada satu SUPER_ADMIN aktif`. Pengecekan dilakukan di transaksi dengan `SELECT ... FOR UPDATE` pada baris SUPER_ADMIN aktif.
  - Menonaktifkan user mencabut semua refresh tokennya.
  - Setiap create/update/reset memanggil `AuditService.record` dengan before/after (sudah disanitasi).
  - Pengisian `createdById`/`updatedById` diambil dari `RequestContext`.

- [ ] **Step 1: Write the failing tests**
```ts
it('SUPER_ADMIN membuat user → 201 tanpa passwordHash di respons; audit CREATE tercatat', ...);
it('username duplikat → 409', ...);
it('password < 12 → 400', ...);
it('MANAGER bisa list tapi tidak bisa create (403)', ...);
it('list mendukung search, filter role, pagination meta', ...);
it('menonaktifkan user mencabut refresh tokennya (refresh → 401)', ...);
it('SUPER_ADMIN terakhir tidak bisa menonaktifkan diri / mencabut role-nya → 409', /* di dalam test: pastikan user uji adalah satu-satunya SUPER_ADMIN aktif dengan menonaktifkan sementara admin asli? DILARANG mengubah data asli → gunakan pengecekan relatif: jumlah SUPER_ADMIN aktif dihitung; test membuat 1 SUPER_ADMIN uji, lalu meminta service menonaktifkan SEMUA SUPER_ADMIN aktif lewat unit test service dengan transaksi rollback (users.service.db-spec.ts) */ ...);
it('reset password mencabut refresh token dan password baru bisa dipakai login', ...);
```
Catatan: kasus "admin terakhir" diuji di `backend/test/core/users.service.db-spec.ts` memakai `withRollback`. Di dalam transaksi itu, semua SUPER_ADMIN lain dinonaktifkan dulu (ikut di-rollback, jadi data asli aman), lalu dipastikan `update(isActive:false)` pada admin uji ditolak 409.
- [ ] **Step 2:** FAIL. **Step 3:** Implement (`UsersService` menerima `db?: Prisma.TransactionClient` opsional pada operasi ubah agar bisa diuji dalam transaksi). **Step 4:** PASS.
- [ ] **Step 5: Commit** `feat(users): manajemen user oleh admin`.

---

### Task 8: Pengaturan perusahaan & pembacaan audit log

**Files:**
- Create: `backend/src/core/settings/settings.module.ts`, `settings.controller.ts`, `settings.service.ts`, `dto/update-company-setting.dto.ts`, `backend/src/core/audit/audit.controller.ts`, `backend/src/core/audit/dto/list-audit-logs.query.ts`
- Test: `backend/test/e2e/settings.e2e-spec.ts`, `backend/test/e2e/audit.e2e-spec.ts`

**Interfaces:**
- Produces:
  - `GET /api/v1/settings/company` (`settings.read`) → seluruh field `CompanySetting` + `defaultTaxRate { id, code, name }`.
  - `PATCH /api/v1/settings/company` (`settings.manage`), `UpdateCompanySettingDto` (semua opsional):
    - `name` (1..200);
    - teks opsional: `legalName`, `address`, `city`, `province`, `postalCode` (≤10), `phone` (≤30), `email` (IsEmail), `website` (IsUrl, `require_protocol`);
    - `npwp` (`^\d{16}$`), `nitku` (`^\d{22}$`), `isPkp`;
    - `bankName`, `bankAccountNumber` (`^[0-9-]{3,30}$`), `bankAccountName`, `signatoryName`, `signatoryTitle`, `invoiceFooter` (≤1000);
    - `timezone` (∈ `Asia/Jakarta|Asia/Makassar|Asia/Jayapura`), `environment` (`AppEnvironment`), `defaultTaxRateId` (UUID, harus `TaxRate` aktif, bila tidak → 422), `poApprovalThreshold` (desimal string ≥ 0, maks 2 digit desimal).
    - Audit `UPDATE` dengan before/after.
    - `logoPath` **tidak** bisa diubah lewat DTO ini; upload logo menyusul di fase frontend dengan validasi file.
  - `GET /api/v1/audit-logs` (`audit.read`): `PaginationQueryDto` + `entityType?`, `entityId?`, `actorId?` (UUID), `action?`, `from?`/`to?` (ISO date). Urutan `createdAt desc`.

- [ ] **Step 1: Write the failing tests**
```ts
it('semua role bisa GET settings; SALES tidak bisa PATCH (403)', ...);
it('PATCH oleh SUPER_ADMIN menyimpan dan mencatat audit before/after', /* kembalikan nilai awal di akhir test lewat PATCH lagi */ ...);
it('NPWP 15 digit → 400; NITKU 22 digit diterima', ...);
it('logoPath / id ditolak sebagai field asing (400)', ...);
it('defaultTaxRateId tarif nonaktif → 422', /* PPN11 nonaktif dari seed */ ...);
it('audit-logs: MANAGER bisa baca, SALES 403, filter entityType bekerja', ...);
```
Test PATCH yang mengubah data asli `company_settings` wajib mengembalikan nilai awal di `afterAll`.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS.
- [ ] **Step 5: Commit** `feat(core): pengaturan perusahaan dan audit log`.

---

### Task 9: Hardening HTTP & Swagger

**Files:**
- Modify: `backend/src/app.setup.ts`, `backend/src/app.module.ts`, `backend/src/core/auth/auth.controller.ts`
- Create: `backend/src/common/http/swagger.ts`
- Test: `backend/test/e2e/security.e2e-spec.ts`

**Interfaces:**
- Produces:
  - `configureApp` menambah:
    - `helmet()` (CSP default helmet; Swagger hanya aktif di non-production, jadi CSP tidak perlu dilonggarkan untuk produksi);
    - `app.enableCors({ origin: CORS_ORIGINS, credentials: true })`; origin di luar daftar tidak mendapat header `Access-Control-Allow-Origin`;
    - body limit JSON 1 MB (`app.useBodyParser('json', { limit: '1mb' })`);
    - `app.set('trust proxy', 1)` untuk IP di balik reverse proxy;
    - `app.enableShutdownHooks()`.
  - `ThrottlerModule.forRoot([{ name: 'default', ttl: 60_000, limit: 100 }])` + `ThrottlerGuard` global (didaftarkan paling awal). `@Throttle({ default: { limit: 5, ttl: 60_000 } })` pada `POST /auth/login` dan `/auth/refresh`.
  - `setupSwagger(app: INestApplication): void` di `/api/docs`, dengan bearer auth dan cookie auth `rt`, hanya bila `SWAGGER_ENABLED`. Semua controller diberi `@ApiTags`, dan DTO memakai `@ApiProperty` (plugin CLI `@nestjs/swagger` di `nest-cli.json` boleh dipakai untuk mengurangi dekorator manual).

- [ ] **Step 1: Write the failing tests**
```ts
it('header keamanan ada: x-content-type-options nosniff, x-frame-options, strict-transport-security', ...);
it('CORS: origin terdaftar mendapat Access-Control-Allow-Origin + credentials; origin asing tidak', ...);
it('login ke-6 dalam semenit dari IP sama → 429 berformat standar', ...);
it('body JSON > 1MB → 413', ...);
it('Swagger /api/docs tersedia saat SWAGGER_ENABLED=true dan 404 saat false', /* dua app instance dengan override AppConfig */);
```
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS seluruh suite: `npm test -w backend`, `npm run test:db -w backend`, `npm run test:e2e -w backend`, `npm run typecheck -w backend`, `npm run build -w backend`, `npm audit --audit-level=high`.
- [ ] **Step 5:** Smoke manual: jalankan `node backend/dist/src/main.js` di port 3999, login dengan admin seed (kredensial dibaca dari `.env` oleh skrip, tidak dicetak), panggil `/auth/me`, lalu matikan proses.
- [ ] **Step 6: Commit** `feat(core): hardening HTTP, rate limit, Swagger`.
