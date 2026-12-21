import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { APP_CREATE_OPTIONS, configureApp } from './app.setup';
import { AppConfig } from './core/config/app-config';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, APP_CREATE_OPTIONS);
  const config = app.get(AppConfig);
  configureApp(app, config);
  await app.listen(config.get('PORT'));
  Logger.log(`API berjalan di port ${config.get('PORT')}`, 'Bootstrap');
}

void bootstrap();
