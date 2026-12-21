import fs from 'node:fs';
import path from 'node:path';
import { Global, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AppConfig } from './app-config';
import { validateEnv } from './env.validation';

/**
 * Mencari .env terdekat ke atas dari folder modul ini (src/ saat test, dist/src/
 * saat build), sehingga .env di root repo terbaca dari keduanya. Bila tidak ada,
 * env proses (mis. dari systemd/docker) tetap dipakai.
 */
function findEnvFile(startDir: string, maxLevels = 6): string | undefined {
  let dir = startDir;
  for (let level = 0; level <= maxLevels; level += 1) {
    const candidate = path.join(dir, '.env');
    if (fs.existsSync(candidate)) return candidate;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return undefined;
}

@Global()
@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      // .env di root repo (spec §5: satu sumber kredensial).
      envFilePath: findEnvFile(__dirname),
      validate: validateEnv,
    }),
  ],
  providers: [AppConfig],
  exports: [AppConfig],
})
export class AppConfigModule {}
