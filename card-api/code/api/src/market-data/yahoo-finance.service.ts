// Ports refactor-v1's server-side Yahoo v8 chart fetch
// (4. Code/risk-engine/backend/src/services/yahooFinance.js).
// Beta-6 ref: SBLOC_Portfolio_Risk_Engine_Beta_6.html line 3127 (fetchTickerData).
// We are the server, so no CORS proxy chain is needed.

import { Injectable } from '@nestjs/common';

const BASE = 'https://query1.finance.yahoo.com/v8/finance/chart';

export interface YahooChartResponse {
  chart?: {
    result?: Array<{
      meta?: {
        regularMarketPrice?: number;
        regularMarketTime?: number;
      };
      timestamp?: number[];
      indicators?: {
        adjclose?: Array<{ adjclose?: Array<number | null> }>;
        quote?: Array<{ close?: Array<number | null> }>;
      };
    }>;
  };
}

export class YahooUpstreamError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code: 'UPSTREAM_ERROR' = 'UPSTREAM_ERROR',
  ) {
    super(message);
    this.name = 'YahooUpstreamError';
  }
}

/**
 * Map an internal/Plaid ticker to Yahoo's symbol convention. Yahoo uses a DASH
 * for share-class suffixes — `BRK.B` → `BRK-B`, `BF.B` → `BF-B` — and the dotted
 * form 404s (or returns an empty result with no regularMarketPrice → our 422).
 * Index/quote symbols start with `^` (e.g. `^IRX`) and carry no class dot, so
 * they pass through untouched.
 *
 * Provider-specific ON PURPOSE: Polygon/Massive uses the DOTTED form, so its
 * adapter must NOT apply this transform (see massive-market-data.service.ts).
 */
export function toYahooSymbol(symbol: string): string {
  const s = symbol.trim().toUpperCase();
  return s.startsWith('^') ? s : s.replace(/\./g, '-');
}

@Injectable()
export class YahooFinanceService {
  async fetchChart(
    symbol: string,
    range = '2y',
    interval = '1d',
  ): Promise<YahooChartResponse> {
    const ySym = toYahooSymbol(symbol);
    const url = `${BASE}/${encodeURIComponent(ySym)}?interval=${interval}&range=${range}`;

    // Yahoo intermittently returns a transient 429/5xx/4xx blip even for a valid,
    // liquid symbol (observed: a clean BRK-B 400 between two 200s). A single short
    // retry keeps a momentary blip from dropping an otherwise-priceable holding.
    // A 404 is a genuine "no such symbol" — surface it immediately, never retry.
    let lastErr: unknown;
    for (let attempt = 0; attempt < 2; attempt++) {
      if (attempt > 0) await new Promise((r) => setTimeout(r, 300));
      let res: Awaited<ReturnType<typeof fetch>>;
      try {
        res = await fetch(url, {
          headers: { 'User-Agent': 'Mozilla/5.0 (23-street-risk-engine)' },
          signal: AbortSignal.timeout(10_000),
        });
      } catch (e) {
        lastErr = e; // network error / timeout → retry once
        continue;
      }
      if (res.ok) return (await res.json()) as YahooChartResponse;
      if (res.status === 404) {
        throw new YahooUpstreamError(`Yahoo 404 for ${ySym}`, 404);
      }
      lastErr = new YahooUpstreamError(`Yahoo ${res.status} for ${ySym}`, 502); // transient → retry
    }
    throw lastErr instanceof YahooUpstreamError
      ? lastErr
      : new YahooUpstreamError(`Yahoo request failed for ${ySym}`, 502);
  }
}
