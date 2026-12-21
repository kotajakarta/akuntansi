import type { INestApplication } from '@nestjs/common';
import type { AppConfig } from './core/config/app-config';

/**
 * Semua pemasangan global aplikasi. Dipakai main.ts dan test e2e agar test
 * menguji konfigurasi yang sama dengan produksi.
 */
export function configureApp(app: INestApplication, _config: AppConfig): void {
  app.setGlobalPrefix('api/v1');
}
