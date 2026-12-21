import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { map, type Observable } from 'rxjs';
import { isPaginated } from '../pagination/paginate';
import type { ApiResponse } from './api-response';
import { RESPONSE_MESSAGE_KEY } from './response-message.decorator';

@Injectable()
export class ResponseInterceptor implements NestInterceptor {
  constructor(private readonly reflector: Reflector) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<ApiResponse<unknown>> {
    const message =
      this.reflector.getAllAndOverride<string | undefined>(RESPONSE_MESSAGE_KEY, [context.getHandler(), context.getClass()]) ??
      'OK';
    return next.handle().pipe(
      map((result: unknown): ApiResponse<unknown> => {
        if (isPaginated(result)) {
          return { success: true, message, data: result.items, meta: result.meta };
        }
        return { success: true, message, data: result ?? null, meta: null };
      }),
    );
  }
}
