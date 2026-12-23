// idempotency.interceptor.ts — binds the Stripe-style Idempotency-Key behavior to
// the SYNC underwrite routes WITHOUT editing underwrite.controller.ts (Plan 09 owns
// that file this wave). Registered as a global APP_INTERCEPTOR (idempotency.module)
// that NO-OPS unless: (a) the route is a sync underwrite POST, AND (b) an
// `Idempotency-Key` header is present. So every other route + every header-less
// underwrite passes straight through (recompute, the D-20 default).
//
// On a header-carrying sync underwrite:
//   - lookup(account, key): HIT within TTL → SHORT-CIRCUIT, return the prior report
//     tier-serialized (the handler is NEVER invoked → no recompute, no new report
//     row, no double-meter).
//   - MISS/expired → next.handle(), then on the emitted report store(key → report_id)
//     so the next repeat within the TTL replays it.
//
// CONCURRENCY (WR-07, 09-REVIEW): idempotency is BEST-EFFORT, not a hard guarantee.
// The mapping store is post-hoc (fire-and-forget after compute), so two requests
// with the SAME Idempotency-Key arriving close together can both MISS before the
// first store commits and both recompute (and double-meter). The unique
// constraint prevents a duplicate MAPPING row but not the duplicate compute. The
// hard-guarantee upgrade (an upfront INSERT ... ON CONFLICT DO NOTHING reservation
// keyed by (account, key) BEFORE compute, so the second caller observes the
// reservation and waits/short-circuits) is deferred — v1 accepts best-effort.
//
// DEFERRED upgrade (flag, don't build — D-20, revisit before closing Phase 9):
// auto-dedupe by subject-ref + portfolio-hash. v1 keys ONLY on the explicit header.

import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Observable, from, of } from 'rxjs';
import { mergeMap, tap } from 'rxjs/operators';
import { IdempotencyService } from './idempotency.service';
import { readIdempotencyKey } from './idempotency-key';
import { serialize } from '../underwrite/report.serializer';
import { toFullReportRow } from '../underwrite/underwrite.service';
import type { AuthedRequest } from '../auth/api-key.decorator';

/** The sync underwrite routes the interceptor governs (NOT the bulk job lane). */
const SYNC_UNDERWRITE_PATHS = ['/v1/underwrite', '/v1/underwrite/delegated'];

@Injectable()
export class IdempotencyInterceptor implements NestInterceptor {
  constructor(private readonly idempotency: IdempotencyService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = context.switchToHttp().getRequest<
      AuthedRequest & {
        method?: string;
        path?: string;
        url?: string;
        headers?: Record<string, string | string[]>;
      }
    >();

    // No-op unless this is a sync underwrite POST carrying an Idempotency-Key.
    if (!this.isSyncUnderwrite(req)) {
      return next.handle();
    }
    const key = readIdempotencyKey(req);
    if (!key) {
      return next.handle();
    }

    const accountId = req.account?.id;
    const env = req.account?.env;
    const tier = req.outputTier;
    if (!accountId || !env || !tier) {
      return next.handle();
    }

    const scope = { accountId, env, key };

    // HIT → short-circuit to the prior report (tier-serialized). MISS → handle,
    // then store the mapping on the emitted report.
    return from(this.idempotency.lookup(scope)).pipe(
      mergeMap((prior) => {
        if (prior) {
          // Shared row → FullReport projection (Phase-9 expansion): the replayed
          // prior report carries the SAME analytics fields a fresh compute would.
          return of(serialize(toFullReportRow(prior as Parameters<typeof toFullReportRow>[0]), tier));
        }
        return next.handle().pipe(
          tap((result) => {
            const reportId = this.reportIdOf(result);
            if (reportId) {
              // Fire-and-forget: storing the mapping must not block the response.
              // BEST-EFFORT (WR-07): a fast repeat arriving before this store
              // commits will MISS again and recompute. Hardening to an upfront
              // reservation is the deferred upgrade (see file header).
              void this.idempotency.store(scope, reportId);
            }
          }),
        );
      }),
    );
  }

  /** True when the request targets a sync underwrite POST (never the bulk lane). */
  private isSyncUnderwrite(req: { method?: string; path?: string; url?: string }): boolean {
    if ((req.method ?? '').toUpperCase() !== 'POST') return false;
    const raw = req.path ?? req.url ?? '';
    const path = raw.split('?')[0].replace(/\/+$/, '');
    // Exclude the bulk lane explicitly (it has its own queue-level singletonKey).
    if (path.endsWith('/underwrite/bulk')) return false;
    return SYNC_UNDERWRITE_PATHS.some((p) => path.endsWith(p));
  }

  /** Extract a report id from a serialized handler result (envelope.report_id). */
  private reportIdOf(result: unknown): string | undefined {
    const r = result as Record<string, unknown> | null;
    const id = r && typeof r.report_id === 'string' ? r.report_id : undefined;
    return id;
  }

}
