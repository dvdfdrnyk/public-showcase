// Massive market-data adapter — Polygon.io-compatible aggregates source.
//
// Role (08-07 D-21 gate, recorded in MASSIVE-CAPABILITIES.md § Decision):
//   supplement-fallback. Yahoo stays PRIMARY (yahoo-finance.service.ts);
//   Massive is exercised only on Yahoo failure as the middle tier of the
//   Yahoo → Massive → cache fallback chain (D-23). The demo done-state must
//   NOT depend on Massive (Req 14) — a key-gated smoke test is the proof it works.
//
// Scope (Req 14): parse Massive into the EXISTING TickerPayload outputs ONLY.
//   Massive yields a daily-close array → the EXISTING computeReturns(closes)
//   → an identical TickerPayload {drift, vol, lastClose, logReturns, ...}.
//   No new Massive-derived output fields this phase.
//
// Polygon-API compatibility (MASSIVE-CAPABILITIES.md):
//   GET /v2/aggs/ticker/{ticker}/range/1/day/{from}/{to}
//   → { status, results: [{ o, h, l, c, v, vw, t, n }] }  (c = close, t = epoch ms)
//   Bearer auth: Authorization: Bearer <MASSIVE_API_KEY>  (server-side only — T-08-25).
//   Findings are MEDIUM confidence (no live key at adapter-build time, T-08-20);
//   built to the documented Polygon-compatible shape.

import { HttpException } from '@nestjs/common';
import { computeReturns } from './compute-returns';
import type { TickerPayload, TickerRange } from './market-data.service';

const BASE = 'https://api.massive.com/v2/aggs/ticker';

// Lookback windows (calendar days) matching the engine's TickerRange. Massive
// daily history goes back to 2003, so these are always satisfiable.
const RANGE_LOOKBACK_DAYS: Record<TickerRange, number> = {
  '1y': 365,
  '2y': 365 * 2,
  '5y': 365 * 5,
};

type FetchLike = (
  input: string,
  init?: { headers?: Record<string, string>; signal?: AbortSignal },
) => Promise<{ ok: boolean; status?: number; json: () => Promise<unknown> }>;

export interface MassiveAdapterOptions {
  /** Injected fetch — defaults to the global fetch. Tests pass a mock. */
  fetch?: FetchLike;
  /** Massive API key — defaults to process.env.MASSIVE_API_KEY. Never logged. */
  apiKey?: string;
}

interface PolygonAggsResponse {
  status?: string;
  results?: Array<{ c?: number; t?: number }>;
}

/**
 * Massive (Polygon-compatible) market-data adapter producing the EXISTING
 * TickerPayload. Constructed two ways:
 *   - Plain options (tests / smoke): `new MassiveMarketDataService({ fetch })`.
 *   - Nest DI: via the MASSIVE_MARKET_DATA factory in market-data.module.ts,
 *     which reads MASSIVE_API_KEY from ConfigService.
 */
export class MassiveMarketDataService {
  private readonly fetchFn: FetchLike;
  private readonly apiKey: string | undefined;

  constructor(options: MassiveAdapterOptions = {}) {
    // Default to the global fetch (Node 18+/undici). Tests inject a mock so the
    // adapter is exercised without a live key (Req 14 — Massive non-critical-path).
    this.fetchFn = options.fetch ?? (globalThis.fetch as unknown as FetchLike);
    this.apiKey = options.apiKey ?? process.env.MASSIVE_API_KEY;
  }

  /** True iff a Massive key is configured — gates the live smoke + real use. */
  hasKey(): boolean {
    return typeof this.apiKey === 'string' && this.apiKey.length > 0;
  }

  /**
   * Fetch Polygon-shape daily bars and return the close (`c`) series.
   * Throws the existing HttpException {code, message} shape on upstream
   * failure so the caller's fallback chain can catch it (T-08-27).
   */
  async fetchDailyCloses(symbol: string, from: string, to: string): Promise<number[]> {
    const url = `${BASE}/${encodeURIComponent(symbol)}/range/1/day/${from}/${to}`;
    const headers: Record<string, string> = {};
    // Bearer auth — server-side only; the key value is NEVER logged (T-08-25).
    if (this.apiKey) headers.Authorization = `Bearer ${this.apiKey}`;

    let res: Awaited<ReturnType<FetchLike>>;
    try {
      res = await this.fetchFn(url, { headers, signal: AbortSignal.timeout(10_000) });
    } catch {
      // Network/timeout — surface as the existing upstream error shape (no key in msg).
      throw new HttpException(
        { code: 'UPSTREAM_ERROR', message: `Massive request failed for ${symbol}` },
        502,
      );
    }
    if (!res.ok) {
      const status = res.status ?? 502;
      // 429 (free tier 5 req/min — Pitfall 5) and other upstream errors map to the
      // existing shape so the verdict-path fallback catches them.
      throw new HttpException(
        { code: 'UPSTREAM_ERROR', message: `Massive ${status} for ${symbol}` },
        status === 404 ? 404 : 502,
      );
    }

    const json = (await res.json()) as PolygonAggsResponse;
    const closes = (json.results ?? [])
      .map((r) => r.c)
      .filter((v): v is number => v != null && Number.isFinite(v));
    return closes;
  }

  /**
   * Produce the EXISTING TickerPayload from Massive bars. Mirrors the Yahoo
   * path in market-data.service.ts: fetch closes → computeReturns → payload.
   * Reuses the imported computeReturns — NO local stats re-implementation.
   */
  async getTicker(symbol: string, range: TickerRange = '2y'): Promise<TickerPayload> {
    const cleanSymbol = symbol.trim().toUpperCase();
    if (!cleanSymbol) {
      throw new HttpException({ code: 'BAD_SYMBOL', message: 'symbol required' }, 400);
    }

    const lookbackDays = RANGE_LOOKBACK_DAYS[range] ?? RANGE_LOOKBACK_DAYS['2y'];
    const toMs = Date.now();
    const fromMs = toMs - lookbackDays * 86_400_000;
    const to = new Date(toMs).toISOString().slice(0, 10);
    const from = new Date(fromMs).toISOString().slice(0, 10);

    const closes = await this.fetchDailyCloses(cleanSymbol, from, to);
    if (closes.length < 20) {
      throw new HttpException(
        { code: 'INSUFFICIENT_DATA', message: 'Not enough valid closes (need ≥20)' },
        422,
      );
    }

    // Reuse the EXISTING stats fn — identical math to the Yahoo path (Req 14).
    const { drift, vol, logReturns } = computeReturns(closes);
    const payload: TickerPayload = {
      drift,
      vol,
      lastClose: closes[closes.length - 1],
      logReturns,
      // adjClose/timestamps kept for shape-parity with the Yahoo payload.
      adjClose: closes,
      timestamps: [],
    };
    return payload;
  }
}
