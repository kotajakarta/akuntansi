import 'reflect-metadata';
import { randomInt } from 'node:crypto';
import type { INestApplication, Type } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import type { NextFunction, Request, Response } from 'express';
import { AppModule } from '../../src/app.module';
import { APP_CREATE_OPTIONS, configureApp } from '../../src/app.setup';
import { AppConfig } from '../../src/core/config/app-config';
import type { AppEnv } from '../../src/core/config/env.validation';

export type E2eAppOptions = { extraControllers?: Type[]; configOverrides?: Partial<AppEnv> };

function overriddenConfig(overrides: Partial<AppEnv>) {
  return (configService: ConfigService<AppEnv, true>): AppConfig => {
    const real = new AppConfig(configService);
    const config = Object.create(AppConfig.prototype) as AppConfig;
    Object.defineProperty(config, 'get', {
      value: <K extends keyof AppEnv>(key: K): AppEnv[K] => (key in overrides ? (overrides[key] as AppEnv[K]) : real.get(key)),
    });
    return config;
  };
}

/**
 * Hanya untuk test: setiap request tanpa X-Forwarded-For diberi IP acak agar rate
 * limit per-IP tidak saling mengganggu antar test. Test rate limit memakai IP tetap.
 */
function randomClientIp(req: Request, _res: Response, next: NextFunction): void {
  if (!req.headers['x-forwarded-for']) {
    req.headers['x-forwarded-for'] = `10.${randomInt(256)}.${randomInt(256)}.${randomInt(1, 255)}`;
  }
  next();
}

export async function createE2eApp(options: E2eAppOptions = {}): Promise<INestApplication> {
  // Test berjalan "di balik proxy" (TRUST_PROXY=1) agar IP acak dari randomClientIp terpakai.
  const overrides: Partial<AppEnv> = { TRUST_PROXY: 1, ...options.configOverrides };
  const builder = Test.createTestingModule({ imports: [AppModule], controllers: options.extraControllers ?? [] })
    .overrideProvider(AppConfig)
    .useFactory({ factory: overriddenConfig(overrides), inject: [ConfigService] });
  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication(APP_CREATE_OPTIONS);
  app.use(randomClientIp);
  configureApp(app, app.get(AppConfig));
  await app.init();
  return app;
}
