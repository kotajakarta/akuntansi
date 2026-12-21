import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import type { Response } from 'express';
import type { ApiErrorResponse, FieldError } from './api-response';
import { mapPrismaError } from './prisma-error.mapper';

const GENERIC_SERVER_ERROR = 'Terjadi kesalahan pada server';

function isFieldErrors(value: unknown): value is FieldError[] {
  return (
    Array.isArray(value) &&
    value.every(
      (item: unknown) =>
        typeof item === 'object' && item !== null && typeof (item as FieldError).field === 'string' && Array.isArray((item as FieldError).messages),
    )
  );
}

function messageOfHttpException(exception: HttpException): { message: string; errors?: FieldError[] } {
  const body = exception.getResponse();
  if (typeof body === 'string') return { message: body };
  const record = body as Record<string, unknown>;
  const rawMessage = record.message;
  const message = Array.isArray(rawMessage) ? rawMessage.join(', ') : typeof rawMessage === 'string' ? rawMessage : exception.message;
  return isFieldErrors(record.errors) ? { message, errors: record.errors } : { message };
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('ExceptionFilter');

  constructor(private readonly isProduction: boolean) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();
    const { status, message, errors } = this.resolve(exception);

    if (status >= 500) {
      // Hanya nama & stack error; body request, header, dan cookie tidak pernah dicatat.
      const error = exception instanceof Error ? exception : new Error(String(exception));
      this.logger.error(`${error.name}: ${error.message}`, error.stack);
    }

    const body: ApiErrorResponse = { success: false, message, data: null, meta: null };
    if (errors) body.errors = errors;
    response.status(status).json(body);
  }

  private resolve(exception: unknown): { status: number; message: string; errors?: FieldError[] } {
    if (exception instanceof HttpException) {
      return { status: exception.getStatus(), ...messageOfHttpException(exception) };
    }
    const mapped = mapPrismaError(exception);
    if (mapped) return mapped;
    const status = HttpStatus.INTERNAL_SERVER_ERROR;
    if (this.isProduction) return { status, message: GENERIC_SERVER_ERROR };
    return { status, message: exception instanceof Error ? exception.message : GENERIC_SERVER_ERROR };
  }
}
