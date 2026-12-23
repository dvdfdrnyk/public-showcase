import { Controller, MessageEvent, Sse } from '@nestjs/common';
import { map } from 'rxjs/operators';
import type { Observable } from 'rxjs';
import { CurrentUser, type AuthPrincipal } from '../auth/current-user.decorator';
import { DealEventsService } from './deal-events.service';

/**
 * DealsSseController — the SSE EMIT side of the D-02 push-then-read contract
 * (Plan 10-08, Task 1). NET-NEW: there is NO server-side @Sse in the repo; the
 * only analog is the FE consumer (standard-card useVerdict.ts). This uses NestJS's
 * built-in @Sse() returning an Observable<MessageEvent>.
 *
 * AUTH (T-10-38): the route is NOT @Public, so the global JwtAuthGuard requires a
 * verified Bearer token (in the Authorization HEADER — the FE uses
 * @microsoft/fetch-event-source precisely because native EventSource cannot set
 * headers; a ?token= query param would leak into access logs, T-10-39) and
 * attaches req.user. An unauthenticated request -> 401.
 *
 * ORG SCOPE (T-10-37): the stream is FILTERED to req.user.orgId — org A never
 * receives org B's events. The orgId comes from the verified JWT, NEVER the URL.
 * This mirrors useVerdict's "the server filters by the bearer's scope".
 *
 * The emitted event is an INVALIDATION SIGNAL, not a data carrier: { event, dealId }
 * only (D-02). The FE re-reads GET /deals/:id on each event.
 */
@Controller('deals')
export class DealsSseController {
  constructor(private readonly dealEvents: DealEventsService) {}

  /**
   * GET /deals/stream — open the org-scoped SSE invalidation stream. NestJS marks
   * the response text/event-stream and serializes each emitted MessageEvent.data
   * as the SSE `data:` payload. We carry ONLY { event, dealId } (no statement/txn
   * data); `type` sets the SSE event name so the FE can listen by name if desired.
   */
  @Sse('stream')
  stream(@CurrentUser() user: AuthPrincipal): Observable<MessageEvent> {
    return this.dealEvents.streamForOrg(user.orgId).pipe(
      map(
        (ev): MessageEvent => ({
          type: ev.event,
          // Invalidation signal only — the FE re-reads the REST snapshot (D-02).
          data: { event: ev.event, dealId: ev.dealId },
        }),
      ),
    );
  }
}
