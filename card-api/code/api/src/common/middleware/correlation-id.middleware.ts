import { Injectable, NestMiddleware } from '@nestjs/common';
import { Request, Response, NextFunction } from 'express';
import { resolveCorrelationId } from '../correlation-id';

@Injectable()
export class CorrelationIdMiddleware implements NestMiddleware {
  use(req: Request, res: Response, next: NextFunction) {
    // pino-http runs first and has already assigned req.id through the same
    // resolver (app.module.ts genReqId); reuse it so the log lines and the
    // response header carry the same id.
    const assigned = (req as any).id;
    const correlationId =
      typeof assigned === 'string'
        ? resolveCorrelationId(assigned)
        : resolveCorrelationId(req.headers['x-correlation-id']);
    (req as any)['correlationId'] = correlationId;
    res.setHeader('x-correlation-id', correlationId);
    next();
  }
}
