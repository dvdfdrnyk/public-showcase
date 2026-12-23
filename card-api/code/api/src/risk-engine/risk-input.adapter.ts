// Tier 1 task 4 of the refactor-v1 risk-engine lift. Implements the
// Plaid → engine-input mapping table from RISK-ENGINE-INPUTS.md §2c
// + the fallback policy from §2d. Stays static + DB-only — does NOT
// call Yahoo or OpenFIGI. Consumers (the Tier 2 engine port) decide
// whether the resulting coverage clears the 80% threshold.

import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

export interface RiskHoldingInput {
  symbol: string;
  quantity: number;
  marketValue: number;
  costBasis?: number;
}

export interface RiskPortfolioInput {
  holdings: RiskHoldingInput[];
  totalValue: number; // securities (covered only) + cashValue
  cashValue: number;
  asOf: Date;
}

export type ExcludedReasonCode =
  | 'holding_excluded_no_ticker'
  | 'holding_excluded_non_usd'
  | 'holding_excluded_no_value'
  | 'holding_excluded_eligibility' // Phase 5.1 D-10 (Option ii): excluded by eligibility gate's filteredHoldingIds
  | 'holding_excluded_market_data'; // live price unavailable at assess time (delisted / expired / transient upstream) — folded in post-fetch by RiskEngineService

export interface ExcludedHolding {
  holdingId: string;
  securityName: string | null;
  symbol: string | null;
  marketValue: number;
  reasonCode: ExcludedReasonCode;
}

export interface CoverageReport {
  securitiesValueUsd: number;
  coveredValueUsd: number;
  excludedValueUsd: number;
  coveragePct: number; // coveredValueUsd / securitiesValueUsd; 1 when securitiesValueUsd === 0
  thresholdPct: number;
  meetsThreshold: boolean;
  excluded: ExcludedHolding[];
}

export interface RiskInputResult {
  input: RiskPortfolioInput;
  coverage: CoverageReport;
}

export interface RiskInputContext {
  cashValue: number;
  asOf: Date;
}

// Per RISK-ENGINE-INPUTS.md §2d: "assessment fails (returns
// unconnected_30pct tier) if < 80% of securitiesValue is covered by
// usable price data." Tier 3 may revisit; not load-bearing for the
// adapter itself, just the default consumers see.
export const MIN_COVERAGE_PCT = 0.8;

@Injectable()
export class RiskInputAdapter {
  private readonly logger = new Logger(RiskInputAdapter.name);

  constructor(private readonly prisma: PrismaService) {}

  async buildInput(
    userId: string,
    ctx: RiskInputContext,
    options: {
      // Phase 5.1 D-10 (Option ii): when eligible-with-position-drops, the
      // controller passes the gate's filteredHoldingIds here so the engine's
      // input universe matches the gate's eligible set.
      excludeHoldingIds?: Set<string>;
    } = {},
  ): Promise<RiskInputResult> {
    const holdings = await this.prisma.portfolioHolding.findMany({
      where: { userId },
      include: { security: true },
    });

    const included: RiskHoldingInput[] = [];
    const excluded: ExcludedHolding[] = [];
    let coveredValueUsd = 0;
    let excludedValueUsd = 0;

    for (const h of holdings) {
      // Phase 5.1 D-10 (Option ii): eligibility-gate position-drops filter out here.
      if (options.excludeHoldingIds?.has(h.id)) {
        const mv = h.institutionValue !== null ? Number(h.institutionValue) : 0;
        excluded.push({
          holdingId: h.id,
          securityName: h.security.name,
          symbol: h.security.tickerSymbol?.trim() || null,
          marketValue: mv,
          reasonCode: 'holding_excluded_eligibility',
        });
        excludedValueUsd += mv;
        continue;
      }

      const symbol = h.security.tickerSymbol?.trim() || null;
      const quantity = Number(h.quantity);

      // marketValue: prefer institutionValue; fall back to qty * closePrice.
      const institutionValue =
        h.institutionValue != null ? Number(h.institutionValue) : null;
      const closePrice = h.security.closePrice != null ? Number(h.security.closePrice) : null;
      const fallbackValue =
        closePrice != null && Number.isFinite(closePrice) ? quantity * closePrice : null;
      const marketValue = institutionValue ?? fallbackValue;

      // Currency: holding-level wins; security-level is the fallback.
      const currency =
        h.isoCurrencyCode?.toUpperCase() ?? h.security.isoCurrencyCode?.toUpperCase() ?? null;

      if (marketValue == null || !Number.isFinite(marketValue)) {
        excluded.push({
          holdingId: h.id,
          securityName: h.security.name,
          symbol,
          marketValue: 0,
          reasonCode: 'holding_excluded_no_value',
        });
        continue;
      }

      // Currency check before symbol check: a non-USD holding with a ticker is
      // still ineligible for the v1 USD-only engine.
      if (currency != null && currency !== 'USD') {
        excluded.push({
          holdingId: h.id,
          securityName: h.security.name,
          symbol,
          marketValue,
          reasonCode: 'holding_excluded_non_usd',
        });
        excludedValueUsd += marketValue;
        continue;
      }

      if (symbol == null) {
        // OpenFIGI cusip→ticker lookup is intentionally a stub (todo §Tier 1
        // notes). For now: no ticker → exclude.
        excluded.push({
          holdingId: h.id,
          securityName: h.security.name,
          symbol: null,
          marketValue,
          reasonCode: 'holding_excluded_no_ticker',
        });
        excludedValueUsd += marketValue;
        continue;
      }

      const costBasis = h.costBasis != null ? Number(h.costBasis) : undefined;
      included.push({ symbol, quantity, marketValue, ...(costBasis != null ? { costBasis } : {}) });
      coveredValueUsd += marketValue;
    }

    const securitiesValueUsd = coveredValueUsd + excludedValueUsd;
    const coveragePct =
      securitiesValueUsd > 0 ? coveredValueUsd / securitiesValueUsd : 1;

    const coverage: CoverageReport = {
      securitiesValueUsd,
      coveredValueUsd,
      excludedValueUsd,
      coveragePct,
      thresholdPct: MIN_COVERAGE_PCT,
      meetsThreshold: coveragePct >= MIN_COVERAGE_PCT,
      excluded,
    };

    const input: RiskPortfolioInput = {
      holdings: included,
      totalValue: coveredValueUsd + ctx.cashValue,
      cashValue: ctx.cashValue,
      asOf: ctx.asOf,
    };

    if (excluded.length > 0) {
      this.logger.log(
        `risk input: user=${userId} included=${included.length} excluded=${excluded.length} coverage=${(coveragePct * 100).toFixed(1)}%`,
      );
    }

    return { input, coverage };
  }
}
