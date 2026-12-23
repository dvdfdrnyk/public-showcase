import {
  Body,
  Controller,
  Delete,
  Get,
  Logger,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { UserThrottlerGuard } from '../auth/user-throttler.guard';
import { ExchangeTokenDto, RefreshHoldingsDto } from './dto/portfolio.dto';
import { PortfolioService } from './portfolio.service';
import { PortfolioChartService } from './chart/portfolio-chart.service';
import { RiskEngineService } from '../risk-engine/risk-engine.service';
import { EligibilityService } from '../eligibility/eligibility.service';
import type { EligibilityOutcome } from '@23-street/risk-core';
import type { AuthedRequest } from '../auth/roles.decorator';

/**
 * Auth (Req 11, 08-03): the global BearerAuthGuard resolves the bearer token to
 * `{ userId, role }` and attaches them onto the request. The former
 * `x-user-id` header shortcut + its header-reading helper are gone.
 *
 * Every route here operates on the authenticated principal's OWN data (userId
 * comes from `req.userId`), so there is no cross-user `:userId` param to guard
 * with `assertOwnScope` — that helper guards the `:userId`-parameterised risk
 * REST route landing in 08-04.
 */
@Controller('portfolio')
export class PortfolioController {
  private readonly logger = new Logger(PortfolioController.name);

  constructor(
    private readonly portfolio: PortfolioService,
    private readonly portfolioChart: PortfolioChartService, // Chart Stage 1
    private readonly riskEngine: RiskEngineService,
    private readonly eligibility: EligibilityService, // Phase 5.1 D-04 + D-10
  ) {}

  // D-16 #1
  @Post('link-token')
  async createLinkToken(@Req() req: AuthedRequest) {
    const userId = req.userId!;
    return this.portfolio.createLinkToken(userId);
  }

  // D-16 #2
  @Post('exchange-token')
  async exchangeToken(
    @Req() req: AuthedRequest,
    @Body() body: ExchangeTokenDto,
  ) {
    const userId = req.userId!;
    const result = await this.portfolio.exchangePublicToken(userId, body.publicToken);
    // Fix (08 sweep 2026-05-29): exchangePublicToken persists the item + holdings
    // but did NOT reassess, so a fresh connect never fired the verdict push — the
    // app's onSuccess expects the connected verdict to arrive via SSE (Req 7 /
    // D-06 connect trigger #1). Recompute + persist the verdict now so the RiskBus
    // NOTIFY fans the connected verdict to the cardholder's /risk/stream. Best-
    // effort: a reassess failure must NOT fail the already-committed exchange.
    // Eligibility is refined on the next /portfolio/refresh; the plain assess()
    // here mirrors the /portfolio/summary no-eligibility-yet branch.
    try {
      const summary = await this.portfolio.getSummary(userId);
      await this.riskEngine.assess(userId, summary);
    } catch (err) {
      this.logger.warn(
        `post-exchange reassess failed user=${userId.slice(0, 8)}...: ${
          err instanceof Error ? err.message : 'unknown'
        }`,
      );
    }
    return result;
  }

  // D-16 #3 + D-23: rate-limited 1 per 4h per user (handled by ThrottlerModule config)
  //
  // Phase 5.1 D-04 (on_demand trigger): the eligibility hook wires through
  // afterPersistInTx so the eligibility_evaluations row lands inside the
  // same prisma.$transaction as the holdings refresh.
  //
  // WR-02/WR-03: the D-09 event publish runs AFTER refreshHoldings returns
  // (i.e. AFTER the surrounding prisma.$transaction commits). The publish
  // closure captured inside the afterPersistInTx hook is invoked here so the
  // EventBridge round-trip never blocks tx commit.
  // The throttler guard must be applied for @Throttle to be ENFORCED. It is NOT
  // a global guard (only BearerAuthGuard is APP_GUARD), and a global one would
  // apply the lone 1/4h 'refresh' throttler to every route. Scoping it to this
  // method enforces the 1-per-4h cooldown here only (D-23 / T-08-26).
  // UserThrottlerGuard keys the cooldown by the authenticated cardholder; the
  // stock guard keyed it by IP, so cardholders behind one address shared it.
  @UseGuards(UserThrottlerGuard)
  @Throttle({ refresh: { limit: 1, ttl: 4 * 60 * 60 * 1000 } })
  @Post('refresh')
  async refresh(
    @Req() req: AuthedRequest,
    @Body() body: RefreshHoldingsDto,
  ) {
    const userId = req.userId!;
    let publishEligibilityEvent: (() => Promise<void>) | null = null;
    const result = await this.portfolio.refreshHoldings(userId, body.itemId, {
      afterPersistInTx: async (tx) => {
        try {
          const evalResult = await this.eligibility.evaluate(userId, 'on_demand', tx);
          publishEligibilityEvent = evalResult.publishEvent;
        } catch (err) {
          // Same atomicity-vs-availability tradeoff as PortfolioRefreshService:
          // a classifier crash MUST NOT cascade to roll back the holdings refresh.
          this.logger.warn(
            `on_demand eligibility evaluation failed user=${userId.slice(0, 8)}...: ${err instanceof Error ? err.message : 'unknown'}`,
          );
        }
      },
    });
    // Post-commit fan-out: tx has resolved. Publisher swallows its own errors
    // (D-09 best-effort) so no caller-side try/catch is required.
    if (publishEligibilityEvent) {
      await (publishEligibilityEvent as () => Promise<void>)();
    }
    return result;
  }

  // D-16 #4
  @Get('holdings')
  async holdings(@Req() req: AuthedRequest) {
    const userId = req.userId!;
    return this.portfolio.getHoldings(userId);
  }

  // D-16 #5
  @Get('accounts')
  async accounts(@Req() req: AuthedRequest) {
    const userId = req.userId!;
    return this.portfolio.getAccounts(userId);
  }

  // Chart Stage 1 — real historical portfolio-value curve (per timeframe) for the
  // authenticated cardholder's own holdings. Empty series when unconnected / no
  // priceable holdings (the frontend keeps its mock fallback for that case).
  @Get('chart')
  async chart(@Req() req: AuthedRequest) {
    const userId = req.userId!;
    return this.portfolioChart.getChart(userId);
  }

  // D-16 #6 — feeds the risk engine
  //
  // Phase 5.1 D-10 Option P: read latest eligibility outcome. For hard_reject /
  // classifier_error / soft_demote, return a synthetic RiskAssessment WITHOUT
  // invoking RiskEngineService.assess. For eligible, forward
  // filteredHoldingIds to the engine via the adapter's excludeHoldingIds
  // (Option ii — see risk-input.adapter.ts).
  //
  // D-10b: pending_classification is INTERNAL-ONLY — the controller falls
  // back to getMostRecentConfirmed so the user-visible response reflects the
  // last confirmed outcome. If no confirmed prior exists (first-ever refresh
  // was pending), the controller defensively falls through to engine assess
  // (the engine's existing unconnected_30pct path handles empty / zero-value
  // portfolios safely).
  @Get('summary')
  async summary(@Req() req: AuthedRequest) {
    const userId = req.userId!;
    const summary = await this.portfolio.getSummary(userId);

    let eligibilityOutcome: EligibilityOutcome | null = await this.eligibility.getLatest(userId);
    if (eligibilityOutcome?.outcome === 'pending_classification') {
      eligibilityOutcome = await this.eligibility.getMostRecentConfirmed(userId);
    }

    // D-10b DOCUMENTED behavior (CR-01 path B, audit-certified non-blocking):
    //
    // `eligibilityOutcome === null` reaches this branch in TWO semantically
    // distinct cases that both correctly resolve to the unconnected fallback:
    //
    //   (a) Truly empty/unconnected user — no eligibility_evaluation row has
    //       ever been written. The engine's `activeItemCount === 0` branch
    //       returns `unconnected_30pct` $1,500. Response carries
    //       `eligibility: null` which is accurate (no outcome exists).
    //
    //   (b) First-ever refresh produced `pending_classification` (a lone-leg
    //       multi-leg ambiguity observed before any prior confirmed outcome).
    //       getLatest returned pending, getMostRecentConfirmed returned null
    //       (no prior confirmed row), so we fall through here. The engine
    //       returns the same `unconnected_30pct` $1,500. Response carries
    //       `eligibility: null` because D-10b says pending is INTERNAL-ONLY
    //       and never surfaces to the user — surfacing `eligibility: null`
    //       here preserves that contract (the user sees the same shape as an
    //       unconnected user, which is semantically correct for "we can't
    //       confirm your eligibility yet").
    //
    // The Phase 5.1 security audit certified this fall-through as non-blocking:
    // no privilege escalation (limit is $1,500 same as soft_demote), no PII
    // leak (no row → no event), and the D-10b literal contract ("pending is
    // internal-only") is upheld because the response carries `eligibility:
    // null`, not `eligibility: { outcome: 'pending_classification' }`.
    //
    // No eligibility outcome tag is passed to assess() — `options.eligibilityOutcome`
    // is undefined which skips the D-10 dev-only invariant (correct: there is
    // no eligibility outcome to assert against on this fall-through path).
    if (!eligibilityOutcome) {
      const assessment = await this.riskEngine.assess(userId, summary);
      return { summary, assessment, eligibility: null };
    }

    if (
      eligibilityOutcome.outcome === 'hard_reject' ||
      eligibilityOutcome.outcome === 'classifier_error'
    ) {
      const reasonStrings = eligibilityOutcome.reasonCodes.map((r) => r.code);
      const synthetic = {
        userId,
        aprTier: 'unconnected_30pct' as const,
        aprBps: 3000,
        creditLimitRecommendation: 0,
        reasonCodes: ['eligibility_hard_reject', ...reasonStrings],
        computedAt: new Date(),
        inputs: {
          totalPortfolioValue: summary.totalValue,
          activeItemCount: summary.activeItemCount,
          lastPortfolioRefresh: summary.lastRefreshedAt,
        },
      };
      return { summary, assessment: synthetic, eligibility: eligibilityOutcome };
    }

    if (eligibilityOutcome.outcome === 'soft_demote') {
      const reasonStrings = eligibilityOutcome.reasonCodes.map((r) => r.code);
      const synthetic = {
        userId,
        // TODO(phase-6.5): canonical LendAPI demoted tier ; TODO(eligibility-Q6): Q6 default site for apr_tier
        aprTier: 'unconnected_30pct' as const,
        // TODO(phase-6.5) / TODO(eligibility-Q6): apr_bps default
        aprBps: 3000,
        creditLimitRecommendation: 1500, // D-02 fallback (engine_fallback_placeholder)
        reasonCodes: ['eligibility_soft_demote', ...reasonStrings],
        computedAt: new Date(),
        inputs: {
          totalPortfolioValue: summary.totalValue,
          activeItemCount: summary.activeItemCount,
          lastPortfolioRefresh: summary.lastRefreshedAt,
        },
      };
      return { summary, assessment: synthetic, eligibility: eligibilityOutcome };
    }

    // Eligible: invoke engine with filteredHoldingIds — Option ii pass-through
    // through RiskEngineService.assess → RiskInputAdapter.buildInput.
    //
    // (TS narrowing aid: after the soft_demote / hard_reject / classifier_error
    // returns above, the remaining union members are 'eligible' and
    // 'pending_classification'. Per D-10b, getMostRecentConfirmed only returns
    // confirmed outcomes — i.e. never pending — so reaching this point with
    // a still-pending outcome would only happen if D-10b returned null, which
    // we already handled. The narrowing below is defensive.)
    if (eligibilityOutcome.outcome !== 'eligible') {
      // Defensive fallback (should be unreachable given the D-10b filter above).
      // WR-06: tag with the actual outcome so the D-10 dev-only invariant
      // fires in dev/test if this branch is ever hit — that's a D-10b
      // regression we want to surface immediately, not let through.
      const assessment = await this.riskEngine.assess(userId, summary, {
        eligibilityOutcome: eligibilityOutcome.outcome,
      });
      return { summary, assessment, eligibility: eligibilityOutcome };
    }
    const assessment = await this.riskEngine.assess(userId, summary, {
      excludeHoldingIds: eligibilityOutcome.filteredHoldingIds,
      // WR-06: tag with 'eligible' so the D-10 dev-only invariant passes
      // (and would catch a future bug that lets non-eligible outcomes
      // accidentally reach this call site).
      eligibilityOutcome: 'eligible',
    });
    return { summary, assessment, eligibility: eligibilityOutcome };
  }

  // D-16 #7 + D-31: hard delete
  @Delete('items/:itemId')
  async removeItem(
    @Req() req: AuthedRequest,
    @Param('itemId') itemId: string,
  ) {
    const userId = req.userId!;
    await this.portfolio.removeItem(userId, itemId);
    return { ok: true };
  }
}
