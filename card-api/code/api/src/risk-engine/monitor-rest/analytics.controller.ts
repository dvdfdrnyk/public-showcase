// Analytics REST surface — NestJS port of the Express analytics router
// (`4. Code/risk-engine/backend/src/routes/analytics.js`, slices A.4a/A.4b).
//
// RESTORES 08-11 monitor parity. 08-05 ported only `/api/sim/*`, so the
// repointed dev/ops monitor's on-demand analytics POSTs (correlation heatmap,
// SBLOC-util card, sensitivity table) 404'd. This controller reproduces the
// `/api/analytics/*` paths + request/response shapes VERBATIM so the monitor's
// `lib/api/analytics.js` client works against NestJS with no change.
//
// AUTH: the whole monitor surface is devops-gated (D-11, same as SimController);
// the global BearerAuthGuard + class-level `@Roles('devops')` 403s cardholders.
// (The Express original had no auth — 23-street adds the devops bearer gate per the
// locked threat model, exactly as documented on sim.controller.ts.)
//
// Reuses the existing NestJS compute (computeConcentration / computePerfMetrics
// / computeRollingMetrics / computeSensTableRows) and the 08-11-lifted
// computeCorrHeatmapData / computeSBLOCUtil / computeVarTermScaling. Validation
// mirrors the Express routes: bad input → 400 { code, message }.

import { Controller, Post, Body, HttpCode, HttpException, HttpStatus } from '@nestjs/common';
import { Roles } from '../../auth/roles.decorator';
import { computeConcentration } from '@23-street/risk-core';
import { buildCorrMatrix } from '@23-street/risk-core/math/correlation';
import { computeCorrHeatmapData } from '../analytics/correlation';
import { computePerfMetrics, computeRollingMetrics } from '../analytics/perfMetrics';
import { computeSensTableRows, computeSBLOCUtil, computeVarTermScaling } from '../compute/sensitivity';
import { MarketDataService, normalizeTickerRange } from '../../market-data/market-data.service';
import { normalizeReturns } from '../sim/normalize-returns';

const bad = (message: string, code = 'INVALID_INPUT'): never => {
  throw new HttpException({ code, message }, HttpStatus.BAD_REQUEST);
};

@Roles('devops')
@Controller('api/analytics')
export class AnalyticsController {
  constructor(private readonly marketData: MarketDataService) {}

  /** POST /api/analytics/sbloc-util */
  @HttpCode(200)
  @Post('sbloc-util')
  sblocUtil(@Body() body: any) {
    const { outstanding, ratePct, portfolioMV, haircut10d, cash, smoothedCredit } = body || {};
    if (typeof outstanding !== 'number' || !Number.isFinite(outstanding)) {
      bad('outstanding must be a finite number');
    }
    if (ratePct !== undefined && (typeof ratePct !== 'number' || !Number.isFinite(ratePct))) {
      bad('ratePct (when present) must be a finite number');
    }
    if (portfolioMV != null && (typeof portfolioMV !== 'number' || !Number.isFinite(portfolioMV))) {
      bad('portfolioMV must be null or a finite number');
    }
    if (haircut10d != null && (typeof haircut10d !== 'number' || !Number.isFinite(haircut10d))) {
      bad('haircut10d must be null or a finite number');
    }
    if (typeof cash !== 'number' || !Number.isFinite(cash) || cash < 0) {
      bad('cash must be a non-negative finite number');
    }
    if (
      smoothedCredit != null &&
      (typeof smoothedCredit !== 'number' || !Number.isFinite(smoothedCredit))
    ) {
      bad('smoothedCredit must be null or a finite number');
    }
    return computeSBLOCUtil({
      outstanding,
      ratePct,
      portfolioMV: portfolioMV ?? null,
      haircut10d: haircut10d ?? null,
      cash,
      smoothedCredit: smoothedCredit ?? null,
    });
  }

  /** POST /api/analytics/concentration */
  @HttpCode(200)
  @Post('concentration')
  concentration(@Body() body: any) {
    const { positions, prices, params, pVar99 } = body || {};
    if (!Array.isArray(positions)) bad('positions must be an array');
    this.assertParams(params);
    return computeConcentration({
      positions,
      prices: Array.isArray(prices) ? prices : null,
      params: { corrMatrix: params.corrMatrix ?? null, rho: params.rho },
      pVar99: pVar99 ?? null,
    });
  }

  /**
   * POST /api/analytics/correlation
   *
   * When the caller supplies an explicit `corrMatrix`, it's used verbatim
   * (backward compatible). Otherwise the matrix is rebuilt server-side so the
   * heatmap shows REAL pairwise correlations instead of degenerating to the
   * equicorrelation `rho` fallback. Per-position precedence: a CUSTOM CSV-uploaded
   * series carried on the position wins; tickers without one are fetched from the
   * market-data layer (at `params.histLookback`, default 2y). Pairs with no data
   * either way fall back to `rho` (buildCorrMatrix's per-pair fallback); when
   * NOTHING is available the matrix is left null (equicorrelation render).
   */
  @HttpCode(200)
  @Post('correlation')
  async correlation(@Body() body: any) {
    const { positions, params } = body || {};
    if (!Array.isArray(positions)) bad('positions must be an array');
    this.assertParams(params);

    let corrMatrix: number[][] | null = params.corrMatrix ?? null;
    if (!corrMatrix && positions.length > 0) {
      const supplied: Array<number[] | null> = positions.map((p: any) => normalizeReturns(p?.csvReturns));
      const map = supplied.some((s) => !s)
        ? await this.marketData.getReturnsByTicker(
            positions.map((p: any) => p?.ticker ?? ''),
            normalizeTickerRange(params.histLookback),
          )
        : new Map<string, number[]>();
      if (supplied.some(Boolean) || map.size > 0) {
        corrMatrix = buildCorrMatrix(
          positions.map((p: any) => ({ ticker: p?.ticker ?? '' })),
          (ticker: string, i: number) =>
            supplied[i] ?? map.get((ticker ?? '').trim().toUpperCase()) ?? null,
          params.rho,
        );
      }
    }

    return computeCorrHeatmapData({
      positions,
      params: { corrMatrix, rho: params.rho },
    });
  }

  /** POST /api/analytics/perf-metrics */
  @HttpCode(200)
  @Post('perf-metrics')
  perfMetrics(@Body() body: any) {
    const { dailyRows, params, benchDailyLogReturns } = body || {};
    if (!Array.isArray(dailyRows)) bad('dailyRows must be an array');
    if (!params || typeof params !== 'object') bad('params object is required');
    if (benchDailyLogReturns !== undefined && !Array.isArray(benchDailyLogReturns)) {
      bad('benchDailyLogReturns (when present) must be an array');
    }
    return computePerfMetrics(dailyRows, params, benchDailyLogReturns ?? []);
  }

  /** POST /api/analytics/rolling-metrics */
  @HttpCode(200)
  @Post('rolling-metrics')
  rollingMetrics(@Body() body: any) {
    const { pRets, window, rfr, dailyRows } = body || {};
    if (!Array.isArray(pRets)) bad('pRets must be an array');
    if (typeof window !== 'number' || !Number.isInteger(window) || window < 1) {
      bad('window must be a positive integer');
    }
    if (typeof rfr !== 'number' || !Number.isFinite(rfr)) bad('rfr must be a finite number');
    if (dailyRows !== undefined && !Array.isArray(dailyRows)) {
      bad('dailyRows (when present) must be an array');
    }
    return computeRollingMetrics(pRets, window, rfr, dailyRows ?? []);
  }

  /** POST /api/analytics/sens-table */
  @HttpCode(200)
  @Post('sens-table')
  sensTable(@Body() body: any) {
    const { equityMV, cash, haircut10d, blendedLTV, prevDayUtil } = body || {};
    if (equityMV != null && (typeof equityMV !== 'number' || !Number.isFinite(equityMV))) {
      bad('equityMV must be null or a finite number');
    }
    if (typeof cash !== 'number' || !Number.isFinite(cash) || cash < 0) {
      bad('cash must be a non-negative finite number');
    }
    if (haircut10d != null && (typeof haircut10d !== 'number' || !Number.isFinite(haircut10d))) {
      bad('haircut10d must be null or a finite number');
    }
    if (blendedLTV != null && (typeof blendedLTV !== 'number' || !Number.isFinite(blendedLTV))) {
      bad('blendedLTV must be null or a finite number');
    }
    if (prevDayUtil !== undefined && (typeof prevDayUtil !== 'number' || !Number.isFinite(prevDayUtil))) {
      bad('prevDayUtil (when present) must be a finite number');
    }
    return computeSensTableRows({
      equityMV: equityMV ?? null,
      cash,
      haircut10d: haircut10d ?? null,
      blendedLTV: blendedLTV ?? null,
      prevDayUtil: prevDayUtil ?? 0,
    });
  }

  /** POST /api/analytics/var-term-scaling */
  @HttpCode(200)
  @Post('var-term-scaling')
  varTermScaling(@Body() body: any) {
    const { varValues, horizon } = body || {};
    if (varValues != null && (typeof varValues !== 'object' || Array.isArray(varValues))) {
      bad('varValues must be null or an object');
    }
    if (typeof horizon !== 'number' || !Number.isFinite(horizon)) {
      bad('horizon must be a finite number');
    }
    return computeVarTermScaling(varValues ?? null, horizon);
  }

  /** Shared {corrMatrix, rho} param validation for concentration + correlation. */
  private assertParams(params: any): void {
    if (!params || typeof params !== 'object') bad('params object is required');
    if (typeof params.rho !== 'number') bad('params.rho must be a number');
    if (params.corrMatrix != null && !Array.isArray(params.corrMatrix)) {
      bad('params.corrMatrix must be null or a 2D array');
    }
  }
}
