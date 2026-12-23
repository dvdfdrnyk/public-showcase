import { Injectable, Logger } from '@nestjs/common';
import type { PortfolioSummary } from '../portfolio/portfolio.service';
import { PrismaService } from '../prisma/prisma.service';
import { MarketDataService, type TickerPayload } from '../market-data/market-data.service';
import { RiskBusService } from './risk-bus.service';
import { RiskInputAdapter, type RiskInputResult } from './risk-input.adapter';
import {
  RiskComputeService,
  type RiskComputeHolding,
  type RiskComputeResult,
} from './risk-compute.service';

export type AprTier = 'connected_12pct' | 'unconnected_30pct';

export interface RiskAssessmentInputs {
  totalPortfolioValue: number;
  activeItemCount: number;
  lastPortfolioRefresh: Date | null;
}

export interface RiskAssessment {
  userId: string;
  aprTier: AprTier;
  aprBps: number; // 1200 or 3000 (for downstream LendAPI custom-attribute compat)
  creditLimitRecommendation: number; // USD whole dollars
  reasonCodes: string[];
  /**
   * Utilisation-adjusted loan-to-value (decimal 0..~0.65) from the engine's
   * blended-credit pipeline (compute.credit.adjustedLTV — the figure that
   * bounds the credit limit; 08-RESEARCH A5/Open-Q1). `null` when the engine
   * path didn't run (coverage missed / market-data failed) or the user is
   * unconnected. Surfaced for SPEC Req 4 (credit limit + LTV + APR tier).
   */
  ltv: number | null;
  computedAt: Date;
  inputs: RiskAssessmentInputs;
}

/**
 * Output contract is the 23-street -> LendAPI custom-attribute payload per
 * PLAID-LENDAPI-BOUNDARY.md §3.1 row 14. It does NOT change with this commit —
 * only the math behind `creditLimitRecommendation` changes when the post-MVP
 * engine is reachable (RiskInputAdapter coverage threshold met + market-data
 * available for every position). Everything else falls back to the placeholder
 * ladder.
 */
@Injectable()
export class RiskEngineService {
  private readonly logger = new Logger(RiskEngineService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly inputAdapter: RiskInputAdapter,
    private readonly compute: RiskComputeService,
    private readonly marketData: MarketDataService,
    private readonly riskBus: RiskBusService,
  ) {}

  // Placeholder ladder — used when the engine path can't run. NO upper credit
  // cap: the original $25k ceiling was an MVP-scaffold placeholder (commit
  // 8b20194; no risk/product rationale) that pinned sizeable portfolios — removed
  // so the credit line equals the raw engine output (clampCreditLimit is now
  // floor-only). Floor = $1k connected, $1.5k unconnected default.
  private static readonly CONNECTED_LIMIT_FLOOR = 1_000;
  private static readonly UNCONNECTED_DEFAULT_LIMIT = 1_500;

  async assess(
    userId: string,
    input: PortfolioSummary,
    options: {
      excludeHoldingIds?: Set<string>;
      /**
       * Phase 5.1 D-10 (Option Q-lite, WR-06): the controller tags every
       * `assess()` call with the upstream eligibility outcome that decided this
       * call was safe to make. In dev/test builds the assertion below fires
       * when a non-eligible outcome reaches the engine — catches D-10b
       * regressions before they ship.
       *
       * Pass `'eligible'` on the eligible path, omit on the empty/unconnected
       * fall-through (no eligibility outcome exists yet), and pass the
       * non-eligible outcome string on any defensive fallback that
       * intentionally invokes the engine for ergonomic reasons.
       */
      eligibilityOutcome?: string;
    } = {},
  ): Promise<RiskAssessment> {
    // Phase 5.1 D-10 (Option Q-lite, WR-06): dev-only invariant. Production
    // builds short-circuit at the env check (zero runtime cost). Controller
    // MUST gate non-eligible outcomes upstream. See 5.1-CONTEXT.md D-10 verbatim.
    //
    // WR-03 (08 REVIEW): this is a LOG-only correctness guard, NOT a throw. The
    // controller's defensive fallback (portfolio.controller.ts) intentionally
    // tags this call with a non-eligible outcome so a D-10b regression is
    // SURFACED — but the original `throw new Error(...)` converted that
    // should-be-unreachable defensive branch into a hard 500 on a real
    // cardholder request in dev/staging (an unmapped Error → 500 from inside the
    // verdict path). A guard must not degrade a defensive fallback into an
    // outage. Logging at `error` keeps the regression loud + metric-able while
    // letting the engine still compute a usable verdict.
    if (
      process.env.NODE_ENV !== 'production' &&
      options.eligibilityOutcome &&
      options.eligibilityOutcome !== 'eligible'
    ) {
      this.logger.error(
        `D-10 INVARIANT VIOLATION: RiskEngineService.assess invoked with non-eligible context: ${options.eligibilityOutcome} (user=${userId.slice(0, 8)}...). This indicates a D-10b regression upstream — investigate; the engine continues with a computed verdict so the request does not 500.`,
      );
    }
    const summary = input;
    const reasonCodes: string[] = [];
    let aprTier: AprTier;
    let creditLimit: number;
    // LTV is only known on the clean engine path; stays null on the
    // placeholder-fallback and unconnected branches (SPEC Req 4).
    let ltv: number | null = null;

    const isConnected = summary.activeItemCount > 0 && summary.totalValue > 0;
    let engineRanCleanly = false;

    if (isConnected) {
      aprTier = 'connected_12pct';

      const engineResult = await this.tryRunEngine(userId, summary, reasonCodes, options);
      if (engineResult) {
        creditLimit = clampCreditLimit(engineResult.compute.credit.creditLim);
        // Utilisation-adjusted LTV — the figure that bounds the credit limit
        // (08-RESEARCH A5/Open-Q1). Already computed in compute/credit.ts; just
        // surfaced here, not re-derived.
        ltv = engineResult.compute.credit.adjustedLTV;
        engineRanCleanly = true;
        reasonCodes.push('engine_v1_blended_ltv', 'plaid_connected', 'portfolio_present');
        if (summary.totalValue < 25_000)
          reasonCodes.push('portfolio_below_25k_threshold');
      } else {
        // Coverage missed, market-data unavailable, or no usable holdings.
        // Fall back to the placeholder ladder so the connected_12pct user
        // still gets a number while reason codes capture why.
        creditLimit = clampCreditLimit(Math.floor(summary.totalValue * 0.3));
        reasonCodes.push('engine_fallback_placeholder', 'plaid_connected', 'portfolio_present');
        if (summary.totalValue < 25_000)
          reasonCodes.push('portfolio_below_25k_threshold');
      }
    } else {
      aprTier = 'unconnected_30pct';
      creditLimit = RiskEngineService.UNCONNECTED_DEFAULT_LIMIT;
      reasonCodes.push('plaid_not_connected', 'unsecured_default_tier');
    }

    if (!summary.lastRefreshedAt) {
      reasonCodes.push('no_recent_portfolio_refresh');
    } else {
      const ageMs = Date.now() - summary.lastRefreshedAt.getTime();
      if (ageMs > 25 * 60 * 60 * 1000) reasonCodes.push('portfolio_stale_25h_plus');
    }

    const inputs: RiskAssessmentInputs = {
      totalPortfolioValue: summary.totalValue,
      activeItemCount: summary.activeItemCount,
      lastPortfolioRefresh: summary.lastRefreshedAt,
    };

    const aprBps = aprTier === 'connected_12pct' ? 1200 : 3000;

    // ── CR-02 (08 REVIEW): write-on-read de-dupe ──────────────────────────────
    //
    // `assess()` is invoked from the GET /portfolio/summary read path on every
    // poll — including the unconnected/empty fall-through, which is the demo's
    // most-hit state. Unconditionally `create()`-ing a row + firing a
    // `risk_updated` NOTIFY on every read created a self-amplifying loop:
    //   read → write → NOTIFY → SSE event → client invalidates → re-read → …
    // leaking unbounded rows and flooding the bus.
    //
    // A risk verdict is fully determined by (aprTier, aprBps, creditLimit, ltv,
    // reasonCodes, inputs). When a re-assess produces a verdict IDENTICAL to the
    // latest persisted snapshot, there is nothing new to persist or push — we
    // return the existing row unchanged. Only a genuine CHANGE (or first-ever
    // assessment) persists a new row and publishes the NOTIFY. This preserves
    // the persist-then-publish contract for real verdict changes (connect /
    // webhook / manual refresh) while making the read path idempotent. It does
    // NOT alter a connected user's verdict math — only suppresses redundant
    // duplicate inserts/pushes.
    const latest = await this.findLatest(userId);
    if (latest && this.sameVerdict(latest, { aprTier, aprBps, creditLimit, ltv, reasonCodes, inputs })) {
      // Identical to the persisted snapshot — no write, no publish. Return the
      // existing row (its computedAt is the authoritative timestamp).
      return latest;
    }

    const persisted = await this.prisma.riskAssessment.create({
      data: {
        userId,
        aprTier,
        aprBps,
        creditLimitRecommendation: creditLimit,
        ltv,
        reasonCodes,
        inputs: {
          totalPortfolioValue: inputs.totalPortfolioValue,
          activeItemCount: inputs.activeItemCount,
          lastPortfolioRefresh: inputs.lastPortfolioRefresh
            ? inputs.lastPortfolioRefresh.toISOString()
            : null,
        },
      },
    });

    const assessment: RiskAssessment = {
      userId,
      aprTier,
      aprBps,
      creditLimitRecommendation: creditLimit,
      ltv,
      reasonCodes,
      computedAt: persisted.computedAt,
      inputs,
    };

    this.logger.log(
      `risk assessment: id=${persisted.id} user=${userId} tier=${aprTier} limit=$${creditLimit} engine=${engineRanCleanly} reasons=[${reasonCodes.join(',')}]`,
    );

    // DB-as-bus (SPEC Req 6/7): persist-then-publish. The row is committed
    // above, so a consumer that REST-reads on receiving the NOTIFY sees this
    // snapshot. NEVER publish before the create resolves (08-PATTERNS).
    await this.riskBus.publish(userId);

    return assessment;
  }

  /**
   * CR-02 (08 REVIEW): structural equality of two verdicts on the fields that
   * define the snapshot. Used to suppress redundant write-on-read inserts +
   * NOTIFY storms when a re-assess produces a verdict identical to the latest
   * persisted one. `computedAt`/`id` are intentionally excluded (timestamps are
   * not part of the verdict identity).
   */
  private sameVerdict(
    a: RiskAssessment,
    b: {
      aprTier: AprTier;
      aprBps: number;
      creditLimit: number;
      ltv: number | null;
      reasonCodes: string[];
      inputs: RiskAssessmentInputs;
    },
  ): boolean {
    if (a.aprTier !== b.aprTier) return false;
    if (a.aprBps !== b.aprBps) return false;
    if (a.creditLimitRecommendation !== b.creditLimit) return false;
    if (a.ltv !== b.ltv) return false;
    if (a.inputs.totalPortfolioValue !== b.inputs.totalPortfolioValue) return false;
    if (a.inputs.activeItemCount !== b.inputs.activeItemCount) return false;
    const aRefresh = a.inputs.lastPortfolioRefresh
      ? a.inputs.lastPortfolioRefresh.getTime()
      : null;
    const bRefresh = b.inputs.lastPortfolioRefresh
      ? b.inputs.lastPortfolioRefresh.getTime()
      : null;
    if (aRefresh !== bRefresh) return false;
    if (a.reasonCodes.length !== b.reasonCodes.length) return false;
    for (let i = 0; i < a.reasonCodes.length; i++) {
      if (a.reasonCodes[i] !== b.reasonCodes[i]) return false;
    }
    return true;
  }

  async findLatest(userId: string): Promise<RiskAssessment | null> {
    const row = await this.prisma.riskAssessment.findFirst({
      where: { userId },
      orderBy: { computedAt: 'desc' },
    });
    if (!row) return null;

    const stored = row.inputs as {
      totalPortfolioValue: number;
      activeItemCount: number;
      lastPortfolioRefresh: string | null;
    };

    return {
      userId: row.userId,
      aprTier: row.aprTier as AprTier,
      aprBps: row.aprBps,
      creditLimitRecommendation: row.creditLimitRecommendation,
      ltv: row.ltv,
      reasonCodes: row.reasonCodes,
      computedAt: row.computedAt,
      inputs: {
        totalPortfolioValue: stored.totalPortfolioValue,
        activeItemCount: stored.activeItemCount,
        lastPortfolioRefresh: stored.lastPortfolioRefresh
          ? new Date(stored.lastPortfolioRefresh)
          : null,
      },
    };
  }

  /**
   * Attempt the post-MVP engine path. Returns null when any pre-condition isn't
   * met — coverage threshold missed, market-data fetch failed for any required
   * symbol, or no holdings made it into the engine input. Caller falls back to
   * the placeholder ladder. Reason codes are appended for the audit trail
   * regardless of which branch ultimately produces the limit.
   */
  private async tryRunEngine(
    userId: string,
    summary: PortfolioSummary,
    reasonCodes: string[],
    options: { excludeHoldingIds?: Set<string> } = {},
  ): Promise<{ adapter: RiskInputResult; compute: RiskComputeResult } | null> {
    const adapter = await this.inputAdapter.buildInput(userId, { cashValue: summary.cashValue, asOf: new Date() }, options);

    // Surface excluded reasons so audit can see what the engine couldn't use.
    const uniqueExcludedReasons = Array.from(
      new Set(adapter.coverage.excluded.map((e) => e.reasonCode)),
    );
    reasonCodes.push(...uniqueExcludedReasons);

    if (!adapter.coverage.meetsThreshold) {
      reasonCodes.push('coverage_below_80pct');
      return null;
    }
    if (adapter.input.holdings.length === 0) {
      reasonCodes.push('no_engine_eligible_holdings');
      return null;
    }

    // Fetch market data per symbol INDEPENDENTLY (Promise.allSettled, not all):
    // a single un-priceable holding — a delisted ticker, an expired option, a
    // transient Yahoo blip — must NOT null the whole batch. The old all-or-nothing
    // fetch silently dropped the connected user to the placeholder ladder the
    // moment any one position failed. Un-priceable holdings instead fold into the
    // coverage report and the existing 80% gate decides whether the verdict stands.
    const { priced, failed } = await this.fetchTickerData(
      adapter.input.holdings.map((h) => h.symbol),
    );

    const priceable = adapter.input.holdings.filter((h) => priced[h.symbol]);
    if (priceable.length === 0) {
      reasonCodes.push('market_data_fetch_failed');
      return null;
    }

    if (failed.length > 0) {
      reasonCodes.push('holding_excluded_market_data');
      // Move the un-priceable holdings' value from covered → excluded and re-test
      // the coverage threshold on what we can actually value. If too much of the
      // portfolio can't be priced, coverage drops below 80% and the engine bails.
      const lostValue = adapter.input.holdings
        .filter((h) => !priced[h.symbol])
        .reduce((sum, h) => sum + h.marketValue, 0);
      const cov = adapter.coverage;
      cov.coveredValueUsd = Math.max(0, cov.coveredValueUsd - lostValue);
      cov.excludedValueUsd += lostValue;
      cov.coveragePct =
        cov.securitiesValueUsd > 0 ? cov.coveredValueUsd / cov.securitiesValueUsd : 1;
      cov.meetsThreshold = cov.coveragePct >= cov.thresholdPct;
      if (!cov.meetsThreshold) {
        reasonCodes.push('coverage_below_80pct');
        return null;
      }
    }

    const computeHoldings: RiskComputeHolding[] = priceable.map((h, i) => ({
      id: `${userId}_${i}`,
      symbol: h.symbol,
      quantity: h.quantity,
      marketValue: h.marketValue,
      vol: priced[h.symbol].vol,
      logReturns: priced[h.symbol].logReturns,
    }));

    const compute = this.compute.compute({
      holdings: computeHoldings,
      cashValue: adapter.input.cashValue,
    });

    return { adapter, compute };
  }

  /**
   * Fetch market data for each symbol INDEPENDENTLY. Returns the payloads that
   * priced plus the symbols that did not, so one un-priceable holding can't null
   * the whole portfolio (which silently drops the user to the placeholder ladder).
   * getTicker is cached (5-min TTL), so duplicate symbols across accounts are cheap.
   */
  private async fetchTickerData(
    symbols: string[],
  ): Promise<{ priced: Record<string, TickerPayload>; failed: string[] }> {
    const settled = await Promise.allSettled(
      symbols.map((symbol) => this.marketData.getTicker(symbol, '2y')),
    );
    const priced: Record<string, TickerPayload> = {};
    const failed: string[] = [];
    settled.forEach((r, i) => {
      const symbol = symbols[i];
      if (r.status === 'fulfilled') {
        priced[symbol] = r.value;
      } else if (!failed.includes(symbol)) {
        failed.push(symbol);
        this.logger.warn(
          `engine market-data: ${symbol} unpriceable — ${(r.reason as Error)?.message ?? 'unknown'}`,
        );
      }
    });
    return { priced, failed };
  }
}

// Exported so the Chart Stage 2 live-sim verdict mapper (live-sim/sim-verdict.ts)
// clamps the sim's per-day credit through the EXACT same bound the production
// verdict uses — single source of truth. Floor-only ($1k); NO upper cap, so the
// credit line equals the raw engine output.
export function clampCreditLimit(raw: number): number {
  if (!Number.isFinite(raw) || raw <= 0)
    return RiskEngineService['CONNECTED_LIMIT_FLOOR'];
  return Math.max(RiskEngineService['CONNECTED_LIMIT_FLOOR'], Math.floor(raw));
}
