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
