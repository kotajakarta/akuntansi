import { randomUUID } from 'node:crypto';
import { Injectable, NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { RequestContext } from './request-context';

const MAX_USER_AGENT_LENGTH = 255;

@Injectable()
export class RequestContextMiddleware implements NestMiddleware {
  use(req: Request, _res: Response, next: NextFunction): void {
    const userAgent = req.get('user-agent');
    RequestContext.run(
      {
        requestId: randomUUID(),
        userId: null,
        ipAddress: req.ip ?? null,
        userAgent: userAgent ? userAgent.slice(0, MAX_USER_AGENT_LENGTH) : null,
      },
      next,
    );
  }
}
