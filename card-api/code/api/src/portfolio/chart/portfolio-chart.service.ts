import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { MarketDataService } from '../../market-data/market-data.service';

// Phase 08 resume — Chart Stage 1: REAL historical portfolio-value reconstruction.
//
// Rebuilds the cardholder chart from real data instead of the bundled mock CSV:
// for each priceable holding (stocks/ETFs — the asset classes the engine prices)
// fetch daily closes from the market-data layer, sum `qty × close` per trading
// day, and overlay the credit line. The result matches the frontend's
// `ChartPoint[]` shape so OverlayGraph can consume it directly.
//
// Stage-1 scope (per agreed defaults):
//   - CURRENT holdings assumed held across the window (no holdings_history table).
//   - Credit overlay uses the latest verdict's EFFECTIVE LTV (creditLimit /
//     current MV) so credit[today] == the headline credit limit and scales
//     proportionally backward — honest for the window, exact at the right edge.
//   - utilization left 0 (the cardholder's card balance is a frontend concern;
//     it overlays its own balance when rendering).
//   - compute-on-demand; getTicker is cached (5-min TTL) so repeats are cheap.
// Stage 2 (separate) appends forward-sim points for simulated-time accounts.

export type TimeFrame = '1D' | '1W' | '1M' | '3M' | '1Y' | 'ALL';

// Trading-day windows — mirrors standard-card mockData TRADING_DAYS_FOR.
const TRADING_DAYS: Record<'1W' | '1M' | '3M' | '1Y', number> = {
  '1W': 5,
  '1M': 22,
  '3M': 63,
  '1Y': 252,
};

export interface ChartPoint {
  index: number;
  portfolio: number;
  credit: number;
  utilization: number;
  date: string;
}

export type ChartSeries = Record<TimeFrame, ChartPoint[]>;

const EMPTY_SERIES: ChartSeries = {
  '1D': [],
  '1W': [],
  '1M': [],
  '3M': [],
  '1Y': [],
  ALL: [],
};

@Injectable()
export class PortfolioChartService {
  private readonly logger = new Logger(PortfolioChartService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly marketData: MarketDataService,
  ) {}

  async getChart(userId: string): Promise<ChartSeries> {
    const holdings = await this.prisma.portfolioHolding.findMany({
      where: { userId },
      include: { security: true },
    });

    // Only stocks/ETFs carry priceable history (the asset classes the engine
    // handles). Options / fixed income / cash are skipped from the value curve.
    const priceable = holdings.filter(
      (h) =>
        h.security?.tickerSymbol &&
        (h.security.type === 'equity' || h.security.type === 'etf' || h.security.type === null),
    );
    if (priceable.length === 0) return { ...EMPTY_SERIES };

    // Aggregate quantity per ticker across accounts (multi-account → one curve).
    const qtyByTicker = new Map<string, number>();
    for (const h of priceable) {
      const t = h.security!.tickerSymbol!;
      qtyByTicker.set(t, (qtyByTicker.get(t) ?? 0) + Number(h.quantity));
    }
    const tickers = [...qtyByTicker.keys()];

    // Fetch 2y daily closes per ticker (cached). A ticker that fails to resolve
    // is dropped from the curve rather than failing the whole chart.
    const payloads = await Promise.all(
      tickers.map(async (t) => {
        try {
          return { ticker: t, data: await this.marketData.getTicker(t, '2y') };
        } catch (err) {
          this.logger.warn(
            `chart: market data unavailable for ${t}: ${err instanceof Error ? err.message : 'unknown'}`,
          );
          return { ticker: t, data: null };
        }
      }),
    );

    // Per ticker: a timestamp→close map (skipping null closes) + its sorted ts.
    const series = payloads
      .filter((p) => p.data)
      .map((p) => {
        const byTs = new Map<number, number>();
        const ts: number[] = [];
        const { adjClose, timestamps } = p.data!;
        for (let i = 0; i < timestamps.length; i++) {
          const c = adjClose[i];
          if (c != null && Number.isFinite(c)) {
            byTs.set(timestamps[i], c);
            ts.push(timestamps[i]);
          }
        }
        return { ticker: p.ticker, qty: qtyByTicker.get(p.ticker)!, byTs, ts };
      })
      .filter((s) => s.ts.length > 0);

    if (series.length === 0) return { ...EMPTY_SERIES };

    // Master timeline = union of all trading days, ascending. Carry the last
    // known close forward per ticker so a missing day (holiday / late listing)
    // doesn't drop the whole portfolio value for that day.
    const allTs = [...new Set(series.flatMap((s) => s.ts))].sort((a, b) => a - b);
    const lastClose = new Map<string, number>();
    const full: Array<{ ts: number; portfolio: number }> = allTs.map((ts) => {
      let portfolio = 0;
      for (const s of series) {
        const c = s.byTs.get(ts);
        if (c != null) lastClose.set(s.ticker, c);
        const held = lastClose.get(s.ticker);
        if (held != null) portfolio += s.qty * held;
      }
      return { ts, portfolio };
    });

    // Credit overlay: effective LTV = latest creditLimit / current MV, so the
    // credit line equals the headline limit at the right edge and scales back.
    const verdict = await this.prisma.riskAssessment.findFirst({
      where: { userId },
      orderBy: { computedAt: 'desc' },
    });
    const currentMV = full[full.length - 1]?.portfolio ?? 0;
    const creditLimit = verdict?.creditLimitRecommendation ?? 0;
    const effectiveLTV = currentMV > 0 ? creditLimit / currentMV : 0;

    const toPoints = (rows: Array<{ ts: number; portfolio: number }>): ChartPoint[] =>
      rows.map((r, i) => ({
        index: i,
        portfolio: Number(r.portfolio.toFixed(2)),
        credit: Number((effectiveLTV * r.portfolio).toFixed(2)),
        utilization: 0,
        date: new Date(r.ts < 1e12 ? r.ts * 1000 : r.ts).toISOString(),
      }));

    const sliceN = (n: number) => full.slice(-n);

    return {
      // Yahoo is daily-only; 1D is the last two trading days here. The frontend
      // may synthesize a richer intraday from the real latest value (Step 3).
      '1D': toPoints(sliceN(2)),
      '1W': toPoints(sliceN(TRADING_DAYS['1W'])),
      '1M': toPoints(sliceN(TRADING_DAYS['1M'])),
      '3M': toPoints(sliceN(TRADING_DAYS['3M'])),
      '1Y': toPoints(sliceN(TRADING_DAYS['1Y'])),
      ALL: toPoints(full),
    };
  }
}
