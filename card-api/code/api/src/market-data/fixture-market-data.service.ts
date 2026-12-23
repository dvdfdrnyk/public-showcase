// Fixture price feed for the portfolio copy (MARKET_DATA_MODE=fixture).
//
// Stands in for YahooFinanceService with the same fetchChart() contract and a
// Yahoo-shaped response, so MarketDataService, the risk engine, the chart and
// the live sim all run unchanged with no network calls. Each ticker gets a
// deterministic random walk (seeded by its symbol) that ends at its anchor
// price in standin-fixtures.ts, on today's date.

import { Injectable } from '@nestjs/common';
import type { YahooChartResponse } from './yahoo-finance.service';
import { anchorPrice, hashString } from '../standin/standin-fixtures';

const TRADING_DAYS: Record<string, number> = {
  '1d': 2,
  '5d': 5,
  '1mo': 21,
  '3mo': 63,
  '6mo': 126,
  '1y': 252,
  '2y': 504,
  '5y': 1260,
  '10y': 2520,
  max: 2520,
};

/** mulberry32: a tiny seeded PRNG. */
function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Standard normal draw (Box-Muller). */
function normal(rand: () => number): number {
  const u = Math.max(rand(), 1e-12);
  const v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/** Unix-second timestamps for the last `n` weekdays, at the 20:00 UTC close. */
function tradingTimestamps(n: number): number[] {
  const out: number[] = [];
  const d = new Date();
  d.setUTCHours(20, 0, 0, 0);
  while (out.length < n) {
    const day = d.getUTCDay();
    if (day !== 0 && day !== 6) out.push(Math.floor(d.getTime() / 1000));
    d.setUTCDate(d.getUTCDate() - 1);
  }
  return out.reverse();
}

@Injectable()
export class FixtureMarketDataService {
  async fetchChart(symbol: string, range = '2y', _interval = '1d'): Promise<YahooChartResponse> {
    const sym = symbol.trim().toUpperCase();
    const n = TRADING_DAYS[range] ?? 504;
    const timestamps = tradingTimestamps(n);

    // ^IRX (13-week T-bill yield, in percent) feeds the risk-free rate.
    if (sym === '^IRX') {
      const close = timestamps.map(() => 4.2);
      return this.response(4.2, timestamps, close);
    }

    // One ten-year walk per symbol, sliced, so every range of a ticker shows
    // the same history.
    const full = this.walk(sym, 2520);
    const closes = full.slice(-n);
    return this.response(closes[closes.length - 1], timestamps, closes);
  }

  private walk(sym: string, n: number): number[] {
    const rand = prng(hashString(sym));
    const vol = 0.01 + (hashString(sym + ':vol') % 1500) / 100000; // 1.0%-2.5% daily
    const drift = 0.0003;
    const logPrices = [0];
    for (let i = 1; i < n; i++) {
      logPrices.push(logPrices[i - 1] + drift - (vol * vol) / 2 + vol * normal(rand));
    }
    // Shift the walk so it ends exactly at the anchor price.
    const shift = Math.log(anchorPrice(sym)) - logPrices[n - 1];
    return logPrices.map((lp) => Math.round(Math.exp(lp + shift) * 100) / 100);
  }

  private response(last: number, timestamps: number[], closes: number[]): YahooChartResponse {
    return {
      chart: {
        result: [
          {
            meta: {
              regularMarketPrice: last,
              regularMarketTime: timestamps[timestamps.length - 1],
            },
            timestamp: timestamps,
            indicators: {
              adjclose: [{ adjclose: closes }],
              quote: [{ close: closes }],
            },
          },
        ],
      },
    };
  }
}
