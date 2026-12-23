import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Observable, Subject } from 'rxjs';
import { PrismaService } from '../prisma/prisma.service';

/**
 * DealEventsService — the SSE EMIT side of the D-02 push-then-read contract
 * (Plan 10-08, Task 1; NET-NEW — the repo has only the FE consumer useVerdict.ts).
 *
 * THE D-02 / D-07 CONTRACT: when the Python parse-worker (10-05/10-07) flips a
 * `parse_job` row to a TERMINAL state (complete | needs_attention | failed), the
 * API emits a LIGHTWEIGHT INVALIDATION SIGNAL — `{ event, dealId, orgId }`, NO row
 * data. The FE re-reads the REST snapshot (GET /deals/:id). The event is an
 * invalidation signal, not a data carrier; the DB is the bus (D-07).
 *
 * HOW THE API LEARNS OF A WORKER WRITE (Ph10, RESEARCH A1 single-worker scale):
 *   a short DB POLL on parse_job rows whose `completedAt` advanced past the last
 *   watermark, pushed into an RxJS Subject. This is deliberately the simplest
 *   mechanism that works at single-worker scale.
 *
 * Ph11 UPGRADE (D-07 — DO NOT pull forward): replace the poll with Postgres
 * LISTEN/NOTIFY on parse_job updates (a dedicated non-pooled pg.Client) or a
 * Redis pub/sub bus once there is more than one worker / API instance. The
 * Subject + the controller's org filter stay identical; only this poll loop
 * changes. The b2b-api / apps/api Phase-8 SSE analog used pg NOTIFY + a dedicated
 * LISTEN client — that is the reuse target, reimplemented standalone (D-04).
 *
 * The emitted event is ORG-STAMPED so the controller can filter the stream to the
 * bearer's org (T-10-37 cross-org isolation). Filtering happens in the controller,
 * not here, so a single shared Subject fans out to every connected client.
 */

/** A terminal-status invalidation signal. Carries NO statement/transaction data. */
export interface DealEvent {
  /** The invalidation event name the FE listens for. */
  event: 'deal_updated' | 'file_parsed';
  /** Which deal changed — the FE re-reads GET /deals/:id for this id. */
  dealId: string;
  /** The owning org — the controller filters the stream to the bearer's org. */
  orgId: string;
}

/** parse_job statuses that are TERMINAL (the worker's end states — 10-05/10-07). */
const TERMINAL_STATUSES = ['complete', 'needs_attention', 'failed'] as const;

/** Default poll interval (ms). Env-overridable via SUS_SSE_POLL_MS. */
const DEFAULT_POLL_MS = 1000;

@Injectable()
export class DealEventsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DealEventsService.name);

  /** The single fan-out bus. Every connected SSE client subscribes (filtered by org). */
  private readonly events$ = new Subject<DealEvent>();

  /** Watermark: only parse_job rows completed AFTER this are new since the last poll. */
  private watermark = new Date(0);

  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Start the poll loop. Seeds the watermark to "now" so we only emit for jobs that
   * reach a terminal state AFTER startup (we never replay history). Disabled when
   * SUS_SSE_POLL_DISABLE=true (the e2e drives emit() directly for determinism, and
   * unit/compile tests must not open a DB poll without a live connection).
   */
  onModuleInit(): void {
    if (process.env.SUS_SSE_POLL_DISABLE === 'true') return;
    this.watermark = new Date();
    const intervalMs = Number(process.env.SUS_SSE_POLL_MS) || DEFAULT_POLL_MS;
    this.timer = setInterval(() => {
      void this.poll();
    }, intervalMs);
    // Do not keep the process alive solely for the poll (clean shutdown / tests).
    this.timer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.events$.complete();
  }

  /**
   * The org-filtered stream the controller hands to NestJS @Sse(). A subscriber
   * receives ONLY its own org's events — org A never sees org B's (T-10-37). The
   * caller (controller) supplies the bearer's orgId from the verified JWT.
   */
  streamForOrg(orgId: string): Observable<DealEvent> {
    return new Observable<DealEvent>((subscriber) => {
      const sub = this.events$.subscribe({
        next: (ev) => {
          if (ev.orgId === orgId) subscriber.next(ev);
        },
        error: (err) => subscriber.error(err),
        complete: () => subscriber.complete(),
      });
      return () => sub.unsubscribe();
    });
  }

  /**
   * Push an invalidation signal onto the bus. Called by the poll loop on a detected
   * terminal flip; exposed (public) so the e2e can drive a deterministic emit
   * without racing the poll interval against a worker write.
   */
  emit(ev: DealEvent): void {
    this.events$.next(ev);
  }

  /**
   * One poll tick: find parse_job rows that reached a TERMINAL state since the last
   * watermark and emit one invalidation signal per changed deal. The event carries
   * NO row data (D-02 invalidation). A poll failure is logged, never thrown — a
   * transient DB hiccup must not crash the API; the next tick recovers.
   */
  private async poll(): Promise<void> {
    const since = this.watermark;
    try {
      const rows = await this.prisma.parseJob.findMany({
        where: {
          status: { in: [...TERMINAL_STATUSES] },
          completedAt: { gt: since },
        },
        select: { dealId: true, orgId: true, completedAt: true },
        orderBy: { completedAt: 'asc' },
      });
      if (rows.length === 0) return;

      // Advance the watermark to the newest completedAt we observed so the next
      // tick does not re-emit the same rows.
      let maxCompleted = since;
      const seen = new Set<string>();
      for (const row of rows) {
        if (row.completedAt && row.completedAt > maxCompleted) {
          maxCompleted = row.completedAt;
        }
        // De-dupe to one event per deal per tick (multiple files of one deal
        // completing in the same window only need a single invalidation).
        const key = `${row.orgId}:${row.dealId}`;
        if (seen.has(key)) continue;
        seen.add(key);
        this.emit({ event: 'deal_updated', dealId: row.dealId, orgId: row.orgId });
      }
      this.watermark = maxCompleted;
    } catch (err) {
      this.logger.warn(
        `parse_job poll failed (will retry next tick): ${(err as Error).message}`,
      );
    }
  }
}
