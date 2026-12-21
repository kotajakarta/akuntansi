import 'reflect-metadata';
import type { INestApplication, Type } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/app.setup';
import { AppConfig } from '../../src/core/config/app-config';

export type E2eAppOptions = { extraControllers?: Type[] };

export async function createE2eApp(options: E2eAppOptions = {}): Promise<INestApplication> {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
    controllers: options.extraControllers ?? [],
  }).compile();
  const app = moduleRef.createNestApplication();
  configureApp(app, app.get(AppConfig));
  await app.init();
  return app;
}
