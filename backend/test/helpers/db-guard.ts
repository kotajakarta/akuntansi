/**
 * Pengaman test database: test yang menyentuh DB hanya boleh jalan bila
 * ALLOW_E2E_ON_DB bernilai persis "true". Database yang dipakai adalah DB
 * aplikasi (lihat spec §5), jadi pengaman ini wajib.
 */
export function assertDbTestAllowed(env: NodeJS.ProcessEnv): void {
  if (env.ALLOW_E2E_ON_DB !== 'true') {
    throw new Error('ALLOW_E2E_ON_DB must be "true" to run DB tests');
  }
}

/**
 * Menolak menjalankan test DB bila perusahaan ditandai PRODUCTION (spec §5).
 * `readEnvironment` mengembalikan nilai company_settings.environment, atau null
 * bila belum ada baris pengaturan (DB belum di-seed).
 */
export async function assertNotProductionDb(readEnvironment: () => Promise<string | null>): Promise<void> {
  if ((await readEnvironment()) === 'PRODUCTION') {
    throw new Error('Refusing to run DB tests: company_settings.environment is PRODUCTION');
  }
}
