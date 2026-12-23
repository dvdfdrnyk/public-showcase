// 23-street port of refactor-v1's market-data layer. Wraps Yahoo fetch + cache + computeReturns
// behind a single service the future RiskInputAdapter (Tier 1 task 4) consumes.
//
// Source: 4. Code/risk-engine/backend/src/routes/{tickers,rfr}.js + services/yahooFinance.js.
// Beta-6 refs are preserved on each ported module's top-of-file comment (a
// risk-engine architecture decision).

import { HttpException, Inject, Injectable, Logger, Optional } from '@nestjs/common';
import {
  YahooFinanceService,
  YahooUpstreamError,
  type YahooChartResponse,
} from './yahoo-finance.service';
import { computeReturns } from './compute-returns';
import { MARKET_DATA_CACHE, type MarketDataCache } from './market-data.cache.tokens';
import { MASSIVE_MARKET_DATA } from './market-data.cache.tokens';
import type { MassiveMarketDataService } from './massive-market-data.service';

export type TickerRange = '1y' | '2y' | '5y';
export const VALID_RANGES: ReadonlySet<TickerRange> = new Set(['1y', '2y', '5y']);

/**
 * A ticker as the feeds spell it: letters and digits with `.`, `-` or `=`
 * (BRK.B, BTC-USD, ES=F), an optional leading `^` for an index (^GSPC), up to
 * 32 characters (an OCC option symbol is 21). Anything else is rejected before
 * the upstream fetch, so a request cannot put an arbitrary string into the
 * upstream URL or the in-memory caches.
 */
const VALID_SYMBOL = /^\^?[A-Z0-9][A-Z0-9.=-]{0,31}$/;

export function isValidSymbol(cleanSymbol: string): boolean {
  return VALID_SYMBOL.test(cleanSymbol);
}

/** Coerce an arbitrary lookback value (e.g. a session `histLookback`) to a valid range. */
export function normalizeTickerRange(range: unknown): TickerRange {
  return VALID_RANGES.has(range as TickerRange) ? (range as TickerRange) : '2y';
}

export interface TickerPayload {
  drift: number;
  vol: number;
  lastClose: number;
  logReturns: number[];
  adjClose: Array<number | null>;
  timestamps: number[];
}

export interface RfrPayload {
  rate: number; // decimal (^IRX is quoted in percent → /100)
  asOf: string; // ISO timestamp
}

@Injectable()
export class MarketDataService {
  private readonly logger = new Logger(MarketDataService.name);

  // Last-known good payloads per cache key — the FINAL tier of the D-23
  // Yahoo→Massive→cache fallback. Unlike the TTL cache (which drops entries on
  // expiry), this keeps the most recent successful payload so the verdict path
  // NEVER throws when both live feeds fail (D-09 reliability is load-bearing;
  // the demo has no scripted fallback). Out-of-budget concern is moot — this is
  // an in-memory lookup, hit only when Yahoo AND Massive both fail.
  private readonly lastKnown = new Map<string, TickerPayload>();

  constructor(
    private readonly yahoo: YahooFinanceService,
    @Inject(MARKET_DATA_CACHE)
    private readonly cache: MarketDataCache<TickerPayload>,
    // Supplemental Massive fallback (08-07 role = supplement-fallback). Optional
    // so the service still constructs if the provider is absent (tests/early DI).
    @Optional()
    @Inject(MASSIVE_MARKET_DATA)
    private readonly massive?: MassiveMarketDataService,
  ) {}

  async getTicker(symbol: string, range: TickerRange): Promise<TickerPayload> {
    const cleanSymbol = String(symbol ?? '').trim().toUpperCase();
    if (!cleanSymbol) {
      throw new HttpException({ code: 'BAD_SYMBOL', message: 'symbol required' }, 400);
    }
    if (!isValidSymbol(cleanSymbol)) {
      throw new HttpException({ code: 'BAD_SYMBOL', message: 'symbol is not a valid ticker' }, 400);
    }
    if (!VALID_RANGES.has(range)) {
      throw new HttpException(
        { code: 'BAD_RANGE', message: `range must be one of ${[...VALID_RANGES].join(', ')}` },
        400,
      );
    }

    const cacheKey = `${cleanSymbol}_${range}`;
    const hit = await this.cache.get(cacheKey);
    if (hit) return hit;

    // D-23 graceful degradation: Yahoo (PRIMARY) → Massive (supplement) → cache.
    // Yahoo is ALWAYS attempted first (Pitfall 5: Massive free tier 5 req/min
    // would throttle a multi-position assessment within the ~5s budget).
    try {
      return await this.getTickerFromYahoo(cleanSymbol, range, cacheKey);
    } catch (yahooErr) {
      // Tier 2: Massive supplemental fallback (only if a key is configured).
      if (this.massive?.hasKey()) {
        try {
          const payload = await this.massive.getTicker(cleanSymbol, range);
          await this.cache.set(cacheKey, payload);
          this.lastKnown.set(cacheKey, payload);
          this.logger.warn(`yahoo failed for ${cleanSymbol}; served Massive fallback`);
          return payload;
        } catch (massiveErr) {
          this.logger.warn(`massive fallback also failed for ${cleanSymbol}`);
        }
      }
      // Tier 3: last-known good payload — never throw out of the verdict path.
      const stale = this.lastKnown.get(cacheKey);
      if (stale) {
        this.logger.warn(`live feeds failed for ${cleanSymbol}; served last-known cache`);
        return stale;
      }
      // No fallback available — surface the original Yahoo error (cold start only).
      throw yahooErr;
    }
  }

  /**
   * Fetch per-unique-ticker historical log returns in parallel, keyed by the
   * cleaned (trimmed, upper-cased) symbol. A failed single-ticker fetch is
   * NON-FATAL — that ticker is simply omitted from the map so the caller can
   * fall back (buildCorrMatrix → `rho` for the pair; the position keeps any
   * caller-supplied csvReturns). Used by the 2026-06-18 reconstruction: sim-start
   * (correlation matrix + per-position csvReturns) and the correlation-heatmap
   * endpoint, so neither reads per-position returns out of the request body.
   */
  async getReturnsByTicker(
    symbols: string[],
    range: TickerRange,
  ): Promise<Map<string, number[]>> {
    const cleaned = [
      ...new Set(symbols.map((s) => (s ?? '').trim().toUpperCase()).filter(Boolean)),
    ];
    const map = new Map<string, number[]>();
    await Promise.all(
      cleaned.map(async (sym) => {
        try {
          const payload = await this.getTicker(sym, range);
          if (payload?.logReturns?.length) map.set(sym, payload.logReturns);
        } catch {
          // non-fatal — see method JSDoc
        }
      }),
    );
    return map;
  }

  // Yahoo PRIMARY path — builds the TickerPayload and records it as last-known.
  private async getTickerFromYahoo(
    cleanSymbol: string,
    range: TickerRange,
    cacheKey: string,
  ): Promise<TickerPayload> {
    const raw = await this.fetchUpstream(cleanSymbol, range);
    const result = raw?.chart?.result?.[0];
    const adjClose = result?.indicators?.adjclose?.[0]?.adjclose;
    const lastClose = result?.meta?.regularMarketPrice;
    const mktTime = result?.meta?.regularMarketTime;

    if (!adjClose || lastClose == null || !Number.isFinite(lastClose)) {
      throw new HttpException(
        { code: 'INVALID_TICKER', message: 'Invalid ticker or no data returned' },
        422,
      );
    }
    if (mktTime && (Date.now() / 1000 - mktTime) / 86400 > 30) {
      throw new HttpException({ code: 'DELISTED', message: 'Ticker has been delisted' }, 410);
    }

    const closes = adjClose.filter(
      (v): v is number => v != null && Number.isFinite(v),
    );
    if (closes.length < 20) {
      throw new HttpException(
        { code: 'INSUFFICIENT_DATA', message: 'Not enough valid closes (need ≥20)' },
        422,
      );
    }

    const { drift, vol, logReturns } = computeReturns(closes);
    const payload: TickerPayload = {
      drift,
      vol,
      lastClose,
      logReturns,
      adjClose,
      timestamps: result?.timestamp ?? [],
    };
    await this.cache.set(cacheKey, payload);
    this.lastKnown.set(cacheKey, payload); // record for the D-23 final fallback tier
    return payload;
  }

  async getRfr(): Promise<RfrPayload> {
    const data = await this.fetchUpstream('^IRX', '5d', '1d');
    const result = data?.chart?.result?.[0];
    const closeArr = result?.indicators?.quote?.[0]?.close ?? [];
    const last = closeArr.filter(
      (v): v is number => v != null && Number.isFinite(v),
    ).pop();
    if (last == null || !result?.meta?.regularMarketTime) {
      throw new HttpException(
        { code: 'RFR_UNAVAILABLE', message: 'Could not fetch ^IRX' },
        502,
      );
    }
    return {
      rate: last / 100,
      asOf: new Date(result.meta.regularMarketTime * 1000).toISOString(),
    };
  }

  private async fetchUpstream(
    symbol: string,
    range: string,
    interval = '1d',
  ): Promise<YahooChartResponse> {
    try {
      return await this.yahoo.fetchChart(symbol, range, interval);
    } catch (err) {
      if (err instanceof YahooUpstreamError) {
        this.logger.warn(`yahoo upstream: symbol=${symbol} status=${err.status}`);
        throw new HttpException({ code: err.code, message: err.message }, err.status);
      }
      throw err;
    }
  }
}
