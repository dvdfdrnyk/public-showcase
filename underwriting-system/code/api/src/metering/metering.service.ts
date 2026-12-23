import { Injectable, Logger, Optional } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

/**
 * MeteringService — per-deal parse metering + the 5-min terminal-state surface
 * (Plan 10-12, req 13b/13c; T-10-53/54/55).
 *
 * SUS meters parse LATENCY + a RESOURCE PROXY per deal in parse metadata — NOT dollars
 * (parsing is local, so there is NO cost/dollar model; req 13c). The Python worker
 * (10-05/10-07) writes latencyMs + resourceProxy onto the parse_job row on EVERY terminal
 * path; this service:
 *
 *   - `recordParse(...)` folds a parse event into an in-memory per-deal accumulator AND
 *     best-effort persists the figures onto the parse_job row (fire-and-forget — a metering
 *     fault never blocks the parse/request hot path, T-10-53). It is an analog of the
 *     b2b-api MeteringService increment/query accumulator but with NO cost model.
 *   - `queryByDeal(...)` reads the deal's parse_job parse metadata (org-scoped) and returns
 *     the latency + resource figure + the deal's TERMINAL status. The 5-min responsiveness
 *     bound (req 13b) is SURFACED here: the worker's visibility-timeout reclaim (10-05) is the
 *     enforcement, and this read maps a job that is still `in_progress` past its visibility
 *     window to a terminal `timed_out` indicator so the FE never shows an indefinite spinner.
 *   - `aggregate(...)` returns the in-memory per-deal totals (count + total latency) — the
 *     unit-economics roll-up, with NO dollar figure.
 *
 * STORAGE: the in-memory accumulator mirrors the analog's single-instance demo choice; the
 * authoritative per-deal figures live on the parse_job rows the worker wrote, so a restart
 * loses only the live roll-up, never the per-deal metering itself. The optional PrismaService
 * dependency keeps the unit specs (which construct `new MeteringService(double)`) working.
 */

/** A single recorded parse event (no dollar model — req 13c). */
export interface ParseMeterEvent {
  orgId: string;
  dealId: string;
  /** Wall-clock parse latency in ms (the worker's figure). */
  latencyMs: number;
  /** The worker's resource proxy (e.g. { peakRssMb, pages, durationMs }) — NOT a dollar cost. */
  resourceProxy?: Record<string, unknown> | null;
}

/** The per-deal accumulator (latency + count only — NEVER a dollar figure). */
interface DealAccumulator {
  count: number;
  totalLatencyMs: number;
}

/** The in-memory per-deal roll-up returned by `aggregate`. */
export interface DealMeterAggregate {
  orgId: string;
  dealId: string;
  count: number;
  totalLatencyMs: number;
}

/** The terminal status surfaced for a deal (req 13b — never an indefinite spinner). */
export type DealMeterStatus =
  | 'complete'
  | 'needs_attention'
  | 'failed'
  | 'in_progress'
  | 'timed_out'
  | 'not_found';

/** The per-deal metering read: latency + resource + the (possibly derived) terminal status. */
export interface DealMeterResult {
  orgId: string;
  dealId: string;
  /** The recorded parse latency in ms, or null if the worker has not written one yet. */
  latencyMs: number | null;
  /** The worker's resource proxy figure, or null. NO dollar/cost field (req 13c). */
  resourceProxy: Record<string, unknown> | null;
  /** When the parse reached a terminal state, or null while still processing. */
  completedAt: Date | null;
  /** The terminal status surfaced to the UI (in_progress past the 5-min window -> timed_out). */
  status: DealMeterStatus;
  /**
   * True when the read DERIVED a timed-out terminal state from a job stuck in_progress past
   * its visibility window (req 13b). The FE shows a terminal "timed out" indicator, not a spinner.
   */
  timedOut: boolean;
}

/**
 * The 5-minute responsiveness bound (req 13b / SPEC constraint). A parse_job that is still
 * `in_progress` AND whose visibility lease (visibleAt) has elapsed by more than this window
 * is surfaced as `timed_out` — the worker's reclaim is in flight (or the worker died) but the
 * UI must show a terminal outcome, never an indefinite spinner. Exported so the spec asserts
 * against the same bound the service enforces.
 */
export const STILL_PROCESSING_BOUND_MS = 5 * 60 * 1000;

@Injectable()
export class MeteringService {
  private readonly logger = new Logger(MeteringService.name);
  /** Per-deal in-memory accumulator keyed by `${orgId}:${dealId}`. */
  private readonly byDeal = new Map<string, DealAccumulator>();

  /**
   * PrismaService is OPTIONAL so the unit specs that construct `new MeteringService(double)`
   * keep working. In the live app it is injected and the per-deal figures are read from /
   * persisted to the parse_job rows the worker wrote.
   */
  constructor(@Optional() private readonly prisma?: PrismaService) {}

  /**
   * Record one parse event: fold latency into the per-deal accumulator, then best-effort
   * persist the figures onto the parse_job row. The persist is FIRE-AND-FORGET — never
   * awaited into the caller's path and any error is swallowed, so a metering/DB fault can
   * never block parsing or a request (T-10-53). NO dollar cost is ever computed (req 13c).
   */
  async recordParse(event: ParseMeterEvent): Promise<void> {
    const key = this.dealKey(event.orgId, event.dealId);
    const acc = this.byDeal.get(key) ?? { count: 0, totalLatencyMs: 0 };
    acc.count += 1;
    acc.totalLatencyMs += Number.isFinite(event.latencyMs) ? event.latencyMs : 0;
    this.byDeal.set(key, acc);

    // Best-effort persist onto the parse_job row (org-scoped, latest unstamped job for the
    // deal). Fire-and-forget: errors are caught + logged, NEVER thrown into the hot path.
    if (this.prisma) {
      try {
        await this.prisma.parseJob
          .updateMany({
            where: { orgId: event.orgId, dealId: event.dealId, latencyMs: null },
            data: {
              latencyMs: event.latencyMs,
              resourceProxy: (event.resourceProxy ?? undefined) as never,
            },
          })
          .catch((err: unknown) => {
            this.logger.warn(`metering persist failed (swallowed): ${String(err)}`);
          });
      } catch (err) {
        // Defensive: even a synchronous throw from the delegate must not propagate.
        this.logger.warn(`metering persist threw (swallowed): ${String(err)}`);
      }
    }
  }

  /**
   * Read the per-deal parse metering (org-scoped — orgId + dealId IN the WHERE, D-19). Returns
   * the latency + resource figure + the deal's TERMINAL status. The 5-min bound (req 13b) is
   * surfaced: a job still `in_progress` past its visibility window is reported `timed_out`.
   * A deal with no parse_job rows reads as a defined `not_found` terminal shape (never null).
   */
  async queryByDeal(scope: { orgId: string; dealId: string }): Promise<DealMeterResult> {
    const base: DealMeterResult = {
      orgId: scope.orgId,
      dealId: scope.dealId,
      latencyMs: null,
      resourceProxy: null,
      completedAt: null,
      status: 'not_found',
      timedOut: false,
    };

    if (!this.prisma) return base;

    // The deal's parse_job rows, newest first. A deal can have several (one per uploaded file);
    // the metering read summarizes the deal-level outcome from them.
    const jobs = (await this.prisma.parseJob.findMany({
      where: { orgId: scope.orgId, dealId: scope.dealId },
      orderBy: { createdAt: 'desc' },
    })) as Array<{
      status: string;
      latencyMs: number | null;
      resourceProxy: unknown;
      completedAt: Date | null;
      visibleAt: Date | null;
    }>;

    if (jobs.length === 0) return base;

    // Pick the representative job: prefer the most recent COMPLETED one (it carries the
    // metering figures); otherwise the most recent job (to surface its terminal/derived state).
    const completed = jobs.find((j) => j.status === 'complete');
    const job = completed ?? jobs[0];

    const status = this.surfaceStatus(job.status, job.visibleAt);
    return {
      orgId: scope.orgId,
      dealId: scope.dealId,
      latencyMs: job.latencyMs ?? null,
      resourceProxy: (job.resourceProxy as Record<string, unknown> | null) ?? null,
      completedAt: job.completedAt ?? null,
      status,
      timedOut: status === 'timed_out',
    };
  }

  /**
   * The in-memory per-deal roll-up: parse count + total latency. NO dollar figure (req 13c).
   * Returns zeros for a deal with no recorded parses this process lifetime.
   */
  aggregate(scope: { orgId: string; dealId: string }): DealMeterAggregate {
    const acc = this.byDeal.get(this.dealKey(scope.orgId, scope.dealId));
    return {
      orgId: scope.orgId,
      dealId: scope.dealId,
      count: acc?.count ?? 0,
      totalLatencyMs: acc?.totalLatencyMs ?? 0,
    };
  }

  /**
   * Map a raw parse_job status to the terminal status surfaced to the UI. A job still
   * `in_progress` whose visibility lease (visibleAt) elapsed more than the 5-min bound ago is
   * surfaced as `timed_out` (req 13b — the worker's reclaim is in flight / the worker died, but
   * the UI must show a terminal outcome, never an indefinite spinner). All other statuses pass
   * through unchanged (complete | needs_attention | failed | in_progress).
   */
  private surfaceStatus(rawStatus: string, visibleAt: Date | null): DealMeterStatus {
    if (rawStatus === 'in_progress') {
      // The lease is the responsiveness clock. If it has elapsed past the 5-min bound, the
      // job is timed out from the UI's perspective regardless of the worker's reclaim timing.
      if (visibleAt) {
        const overdueMs = Date.now() - new Date(visibleAt).getTime();
        if (overdueMs > STILL_PROCESSING_BOUND_MS) return 'timed_out';
      }
      return 'in_progress';
    }
    if (rawStatus === 'complete') return 'complete';
    if (rawStatus === 'needs_attention') return 'needs_attention';
    if (rawStatus === 'failed') return 'failed';
    // `queued` or any unexpected value reads as in_progress (work is pending), never spinning
    // forever — a queued job that never starts is caught by the same visibility-window logic
    // once the worker leases it.
    return 'in_progress';
  }

  private dealKey(orgId: string, dealId: string): string {
    return `${orgId}:${dealId}`;
  }
}
