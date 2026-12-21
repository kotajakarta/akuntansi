import type { INestApplication, NestApplicationOptions } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import helmet from 'helmet';
import { AllExceptionsFilter } from './common/http/all-exceptions.filter';
import { ResponseInterceptor } from './common/http/response.interceptor';
import { setupSwagger, SWAGGER_PATH } from './common/http/swagger';
import { createValidationPipe } from './common/http/validation';
import type { AppConfig } from './core/config/app-config';

/** bodyParser bawaan dimatikan agar batas ukuran body diatur di configureApp. */
export const APP_CREATE_OPTIONS: NestApplicationOptions = { bodyParser: false };

const BODY_LIMIT = '1mb';

/** Helmet untuk semua path kecuali UI Swagger (hanya aktif di non-production). */
function helmetExceptSwagger(swaggerEnabled: boolean): RequestHandler {
  const secure = helmet();
  return (req: Request, res: Response, next: NextFunction): void => {
    if (swaggerEnabled && req.path.startsWith(`/${SWAGGER_PATH}`)) {
      next();
      return;
    }
    secure(req, res, next);
  };
}

/**
 * Semua pemasangan global aplikasi. Dipakai main.ts dan test e2e agar test
 * menguji konfigurasi yang sama dengan produksi.
 */
export function configureApp(app: INestApplication, config: AppConfig): void {
  const expressApp = app as NestExpressApplication;
  expressApp.set('trust proxy', config.get('TRUST_PROXY'));
  expressApp.disable('x-powered-by');
  expressApp.useBodyParser('json', { limit: BODY_LIMIT });
  expressApp.useBodyParser('urlencoded', { limit: BODY_LIMIT, extended: false });

  app.use(helmetExceptSwagger(config.get('SWAGGER_ENABLED')));
  app.enableCors({ origin: config.get('CORS_ORIGINS'), credentials: true });
  app.use(cookieParser());

  app.setGlobalPrefix('api/v1');
  app.useGlobalPipes(createValidationPipe());
  app.useGlobalInterceptors(new ResponseInterceptor(app.get(Reflector)));
  app.useGlobalFilters(new AllExceptionsFilter(config.isProduction));
  app.enableShutdownHooks();

  if (config.get('SWAGGER_ENABLED')) {
    setupSwagger(app);
  }
}
