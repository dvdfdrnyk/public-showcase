// Chart Stage 2 (S2-3): cardholder-scoped read surface for the live sim.
//
// Two own-scope routes under /portfolio (no :userId param — the account is the
// authenticated user, exactly like /portfolio/summary; the global
// BearerAuthGuard attaches req.userId/req.userRole). A cardholder can only ever
// see THEIR OWN sim:
//
//   GET /portfolio/sim-state   — REST snapshot { active, sessionId, speed, day,
//                                latestVerdict, forward[] }. The app polls this
//                                to detect activation + render the full forward
//                                segment on (re)load.
//   GET /portfolio/sim-stream  — SSE: replays the accumulated forward frames
//                                (so a late subscriber gets the whole future
//                                segment) then forwards live 'verdict' frames +
//                                a terminal 'lifecycle' (stopped) frame.
//
// Auth: like /risk/stream, no @Roles — any authenticated principal, scoped to
// its own userId. The native EventSource can't set an Authorization header, so
// the app opens this with a header-authenticated fetch reader (S2-5), same as
// /risk/stream's openHeaderSse.
//
// This controller lives in LiveSimModule (NOT PortfolioModule) because
// LiveSimModule imports PortfolioModule for getSummary — putting it the other
// way would be a circular import. LiveSimModule is imported by AppModule so this
// registers in every environment (the sim is simply inactive in prod).

import { Controller, Get, MessageEvent, Req, Sse } from '@nestjs/common';
import type { Request } from 'express';
import { Observable } from 'rxjs';
import type { AuthedRequest } from '../../auth/roles.decorator';
import { LiveSimService, type CardholderSimState } from './live-sim.service';

@Controller('portfolio')
export class CardholderSimController {
  constructor(private readonly liveSim: LiveSimService) {}

  @Get('sim-state')
  simState(@Req() req: Request & AuthedRequest): CardholderSimState {
    const userId = req.userId ?? '';
    return this.liveSim.cardholderState(userId);
  }

  @Sse('sim-stream')
  simStream(@Req() req: Request & AuthedRequest): Observable<MessageEvent> {
    const userId = req.userId ?? '';

    return new Observable<MessageEvent>((subscriber) => {
      const sessionId = userId ? this.liveSim.sessionIdFor(userId) : null;
      if (!sessionId) {
        // No live sim for this account — tell the client and close.
        subscriber.next({ type: 'sim_inactive', data: { active: false } } as MessageEvent);
        subscriber.complete();
        return;
      }

      // Catch-up: replay the accumulated forward segment so a late subscriber
      // renders the full projected region, not just frames from now on.
      for (const frame of this.liveSim.getForward(userId)) {
        subscriber.next({ type: 'verdict', data: frame } as MessageEvent);
      }
      // S3-5b: replay the rolling intraday buffer too, so a late subscriber's 1D
      // view has the current ~24h of sub-day points immediately.
      for (const point of this.liveSim.getIntraday(userId)) {
        subscriber.next({ type: 'sim-intraday', data: point } as MessageEvent);
      }

      const unsubs: Array<() => void> = [];
      try {
        unsubs.push(
          this.liveSim.onSessionEvent(sessionId, 'verdict', (frame) =>
            subscriber.next({ type: 'verdict', data: frame } as MessageEvent),
          ),
        );
        unsubs.push(
          this.liveSim.onSessionEvent(sessionId, 'sim-intraday', (point) =>
            subscriber.next({ type: 'sim-intraday', data: point } as MessageEvent),
          ),
        );
        unsubs.push(
          this.liveSim.onSessionEvent(sessionId, 'lifecycle', (data) => {
            subscriber.next({ type: 'lifecycle', data } as MessageEvent);
            if (data?.event === 'stopped') subscriber.complete();
          }),
        );
      } catch {
        // Session evicted between sessionIdFor and on() — tear down + close.
        for (const unsub of unsubs) {
          try {
            unsub();
          } catch {
            /* benign */
          }
        }
        subscriber.next({ type: 'sim_inactive', data: { active: false } } as MessageEvent);
        subscriber.complete();
        return;
      }

      return () => {
        for (const unsub of unsubs) {
          try {
            unsub();
          } catch {
            /* benign — session already gone */
          }
        }
      };
    });
  }
}
