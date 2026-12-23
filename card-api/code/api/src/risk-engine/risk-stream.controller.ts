// Scoped SSE consumer push (SPEC Req 7 live push ≤5s + Req 11 stream scope).
//
// Consumers open an EventSource on `GET /risk/stream`; on each `risk_updated`
// NOTIFY the server pushes a lightweight `{ userId }` event, and the client then
// REST-reads the full snapshot via `GET /risk/:userId` (push-then-read,
// 08-RESEARCH Pattern 2). NestJS @Sse() returns Observable<MessageEvent> and
// owns the SSE framing + heartbeat.
//
// SCOPE (T-08-15 / D-24 / Req 11): the global BearerAuthGuard (08-03) attaches
// req.userId + req.userRole. A cardholder receives ONLY its own userId events;
// devops (the cross-portfolio monitor) receives all. The rxjs filter enforces
// this per-principal — an unauthenticated/cross-user subscription sees nothing.
//
// NOTE: registered BEFORE RiskReadController in RiskBusModule so the literal
// `stream` segment resolves here, not to `:userId = 'stream'`.

import { Controller, MessageEvent, Req, Sse } from '@nestjs/common';
import type { Request } from 'express';
import { Observable } from 'rxjs';
import { filter, map } from 'rxjs/operators';
import { RiskBusService } from './risk-bus.service';
import type { AuthedRequest } from '../auth/roles.decorator';

@Controller('risk')
export class RiskStreamController {
  constructor(private readonly bus: RiskBusService) {}

  @Sse('stream')
  stream(@Req() req: Request & AuthedRequest): Observable<MessageEvent> {
    const me = req.userId;
    const role = req.userRole;
    return this.bus.updates$.pipe(
      // Cardholder own-scope; devops all-scope (D-24, Req 11).
      filter((e) => role === 'devops' || e.userId === me),
      map((e) => ({ data: { userId: e.userId } }) as MessageEvent),
    );
  }
}
