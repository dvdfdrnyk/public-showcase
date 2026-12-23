import { Injectable, Optional } from '@nestjs/common';
import { PRICING } from './pricing.config';
import type { Tier } from '../auth/api-key.decorator';
// VALUE import (not `import type`): NestJS resolves this constructor dependency
// from the emitted design:paramtypes metadata, which `import type` would erase —
// leaving @Optional() to inject undefined and silently no-op the F-13 persist.
import { UsageCallRepository } from './usage-call.repository';

/**
 * MeteringService — the usage + cost SHADOW meter (Req 11, D-14).
 *
 * On every request, callers invoke `increment(...)` once. The meter bumps per-key + per-tier
 * counters and accrues a SIMULATED cost across all D-14 dimensions (per-request, per-underwrite
 * compute, market-data, would-be overage, per-tier output premium). `query(...)` returns the
 * counts + the simulated cost + the per-dimension breakdown.
 *
 * NO real billing: there is no payment SDK and no payment/charge/billing call anywhere — the
 * cost is a computed number only (T-09-29).
 *
 * STORAGE CHOICE: in-memory accumulators (a Map keyed by apiKeyId and a Map keyed by tier). This
 * is correct for the single-instance demo (D-09 only mandates persistence for reports/audit, not
 * the shadow meter). A periodic flush to a `meter` table is the documented production upgrade —
 * flagged here, not built. The dashboard cost view (Plan 13) reads the persisted per-call rows
 * (UsageCallRepository, F-13) for both its summary and its list, so the two always agree.
 *
 * WHAT IS METERED: one increment per underwrite that runs (sync, delegated, the Hosted Link
 * webhook's report, each bulk job when the worker computes it) and per report fetch that
 * returns a report. A call refused before that (401 key, 403 tenancy, 429 rate limit, 422
 * validation, 413 body cap, 400 Plaid token) never reaches a call site, so it is never metered.
 *
 * IN-04 (09-REVIEW): the meter RESETS on restart and is NOT multi-instance safe, so it must be
 * persisted BEFORE it ever drives a real charge. Tracked as a launch-blocking item (#2) in
 * `3. Compliance/policies/pre-launch-checklist.md` so the deferred flush gates real billing.
 *
 * STABLE PUBLIC SURFACE (do not change the signature — Plan 05 report-fetch + Plan 06 underwrite
 * call increment() once per request):
 *
 *   increment({ apiKeyId, accountId, tier, endpoint, isUnderwrite?, marketDataCalls?, isOverage? })
 */

/** What a single request contributes to the meter. */
export interface MeterEvent {
  apiKeyId: string;
  accountId: string;
  /** The account/output tier the cost dimensions are priced against. */
  tier: Tier;
  /** The route that was served (e.g. 'POST /v1/underwrite', 'GET /v1/reports/:id'). */
  endpoint: string;
  /** True when the request ran a full underwrite (adds the compute dimension). */
  isUnderwrite?: boolean;
  /** Count of outbound market-data provider calls made servicing this request. */
  marketDataCalls?: number;
  /** True when this request is over the tier's included quota (adds the overage dimension). */
  isOverage?: boolean;
}

/** Per-dimension simulated cost breakdown (USD). */
export interface CostBreakdown {
  perRequest: number;
  perUnderwriteCompute: number;
  marketData: number;
  overage: number;
  outputTierPremium: number;
}

/** The accumulator stored per key and per tier. */
interface Accumulator {
  count: number;
  simulatedCostUsd: number;
  breakdown: CostBreakdown;
}

export interface MeterQuery {
  apiKeyId?: string;
  tier?: Tier;
}

export interface MeterResult {
  counts: number;
  simulatedCostUsd: number;
  breakdown: CostBreakdown;
}

/** A single recorded call for the usage-history feed (F-8). */
export interface MeterCall {
  /** Epoch ms when the call was metered. */
  at: number;
  accountId: string;
  /** The key that made the call — resolved to a prefix for display (F-11). */
  apiKeyId: string;
  endpoint: string;
  tier: Tier;
  simulatedCostUsd: number;
}

/** Usage-history retention — in-memory like the meter itself (resets on restart). */
const CALL_LOG_TTL_MS = 31 * 24 * 60 * 60 * 1000; // 1 month — the widest window the UI offers
const CALL_LOG_MAX = 5000; // hard cap so the in-memory log stays bounded

function zeroBreakdown(): CostBreakdown {
  return {
    perRequest: 0,
    perUnderwriteCompute: 0,
    marketData: 0,
    overage: 0,
    outputTierPremium: 0,
  };
}

function zeroAccumulator(): Accumulator {
  return { count: 0, simulatedCostUsd: 0, breakdown: zeroBreakdown() };
}

/** Round to 6 decimals to keep floating-point sums deterministic for the spec. */
function round6(n: number): number {
  return Math.round(n * 1e6) / 1e6;
}

@Injectable()
export class MeteringService {
  private readonly byKey = new Map<string, Accumulator>();
  private readonly byTier = new Map<Tier, Accumulator>();
  /** Bounded, in-memory per-call log backing the usage-history feed (F-8). */
  private readonly callLog: MeterCall[] = [];

  /**
   * Optional DB-backed per-call store (F-13). When injected (the live app), every
   * metered call is ALSO persisted to `usage_calls` fire-and-forget so the
   * usage-history feed survives restarts. The dependency is OPTIONAL so the unit
   * specs that construct `new MeteringService()` with no args keep working — with
   * no repo, persistence is a no-op and only the in-memory log is kept. The cost
   * AGGREGATE (query()) is unaffected either way.
   */
  constructor(@Optional() private readonly usageRepo?: UsageCallRepository) {}

  /**
   * Record one request. Computes the simulated cost across every applicable D-14 dimension and
   * folds it into both the per-key and per-tier accumulators. Returns the per-request cost so a
   * caller can log/inspect it. NO charge is made.
   */
  increment(event: MeterEvent): { simulatedCostUsd: number; breakdown: CostBreakdown } {
    const breakdown = this.computeCost(event);
    const simulatedCostUsd = round6(
      breakdown.perRequest +
        breakdown.perUnderwriteCompute +
        breakdown.marketData +
        breakdown.overage +
        breakdown.outputTierPremium,
    );

    this.fold(this.byKey, event.apiKeyId, simulatedCostUsd, breakdown);
    this.fold(this.byTier, event.tier, simulatedCostUsd, breakdown);
    this.recordCall({
      at: Date.now(),
      accountId: event.accountId,
      apiKeyId: event.apiKeyId,
      endpoint: event.endpoint,
      tier: event.tier,
      simulatedCostUsd,
    });

    // Persist the call fire-and-forget (F-13) so the usage-history feed survives
    // restarts. NEVER awaited and errors are swallowed: a DB hiccup must never
    // block the hot path or break an underwrite. No-op when no repo is injected.
    void this.usageRepo?.record({
      accountId: event.accountId,
      apiKeyId: event.apiKeyId,
      endpoint: event.endpoint,
      tier: event.tier,
      simulatedCostUsd,
      breakdown,
    }).catch(() => {});

    return { simulatedCostUsd, breakdown };
  }

  /**
   * Return counts + simulated cost + breakdown. Filter by apiKeyId, by tier, or (no filter) the
   * grand total across every key.
   */
  query(filter: MeterQuery = {}): MeterResult {
    if (filter.apiKeyId !== undefined) {
      return this.toResult(this.byKey.get(filter.apiKeyId));
    }
    if (filter.tier !== undefined) {
      return this.toResult(this.byTier.get(filter.tier));
    }
    // Grand total across all keys.
    const total = zeroAccumulator();
    for (const acc of this.byKey.values()) {
      total.count += acc.count;
      total.simulatedCostUsd = round6(total.simulatedCostUsd + acc.simulatedCostUsd);
      for (const dim of Object.keys(total.breakdown) as (keyof CostBreakdown)[]) {
        total.breakdown[dim] = round6(total.breakdown[dim] + acc.breakdown[dim]);
      }
    }
    return this.toResult(total);
  }

  /** Compute the SIMULATED per-request cost from the central PRICING constants. */
  private computeCost(event: MeterEvent): CostBreakdown {
    const b = zeroBreakdown();
    b.perRequest = PRICING.perRequestUsd;
    if (event.isUnderwrite) b.perUnderwriteCompute = PRICING.perUnderwriteComputeUsd;
    if (event.marketDataCalls && event.marketDataCalls > 0) {
      b.marketData = round6(PRICING.marketDataPerCallUsd * event.marketDataCalls);
    }
    if (event.isOverage) b.overage = PRICING.overagePerRequestUsd[event.tier];
    b.outputTierPremium = PRICING.outputTierPremiumUsd[event.tier];
    return b;
  }

  private fold<K>(
    map: Map<K, Accumulator>,
    key: K,
    cost: number,
    breakdown: CostBreakdown,
  ): void {
    const acc = map.get(key) ?? zeroAccumulator();
    acc.count += 1;
    acc.simulatedCostUsd = round6(acc.simulatedCostUsd + cost);
    for (const dim of Object.keys(acc.breakdown) as (keyof CostBreakdown)[]) {
      acc.breakdown[dim] = round6(acc.breakdown[dim] + breakdown[dim]);
    }
    map.set(key, acc);
  }

  private toResult(acc?: Accumulator): MeterResult {
    const a = acc ?? zeroAccumulator();
    return {
      counts: a.count,
      simulatedCostUsd: a.simulatedCostUsd,
      breakdown: { ...a.breakdown },
    };
  }

  /** Append a call to the bounded history log (F-8), pruning by age then count. */
  private recordCall(call: MeterCall): void {
    this.callLog.push(call);
    const cutoff = Date.now() - CALL_LOG_TTL_MS;
    while (this.callLog.length > 0 && this.callLog[0].at < cutoff) {
      this.callLog.shift();
    }
    if (this.callLog.length > CALL_LOG_MAX) {
      this.callLog.splice(0, this.callLog.length - CALL_LOG_MAX);
    }
  }

  /** Recent metered calls for an account, newest-first — the F-8 history feed. */
  history(accountId: string): MeterCall[] {
    return this.callLog.filter((c) => c.accountId === accountId).reverse();
  }
}
