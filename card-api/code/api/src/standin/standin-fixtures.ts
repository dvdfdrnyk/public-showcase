// Sample data for the portfolio copy's local stand-ins (PLAID_MODE=standin,
// MARKET_DATA_MODE=fixture). Nothing here is real account or market data.
//
// The three sample brokerages match the cardholder app's mock Plaid sheet
// (ids 1, 2 and 3) and its sample portfolio, so connecting one in the app's
// live mode shows the same tickers the app's sample mode shows.

export interface StandInHolding {
  ticker: string;
  quantity: number;
}

export interface StandInBrokerage {
  institutionId: string;
  name: string;
  mask: string;
  holdings: StandInHolding[];
}

export const STANDIN_BROKERAGES: Record<string, StandInBrokerage> = {
  '1': {
    institutionId: 'ins_standin_1',
    name: 'Interactive Brokers',
    mask: '4421',
    holdings: [
      { ticker: 'LLY', quantity: 20 },
      { ticker: 'PFE', quantity: 161 },
      { ticker: 'MO', quantity: 84 },
      { ticker: 'CCJ', quantity: 48 },
      { ticker: 'UUUU', quantity: 138 },
    ],
  },
  '2': {
    institutionId: 'ins_standin_2',
    name: 'Robinhood',
    mask: '8203',
    holdings: [
      { ticker: 'BA', quantity: 36 },
      { ticker: 'ITW', quantity: 36 },
      { ticker: 'PLTR', quantity: 51 },
      { ticker: 'GS', quantity: 15 },
      { ticker: 'MCD', quantity: 34 },
    ],
  },
  '3': {
    institutionId: 'ins_standin_3',
    name: 'Schwab',
    mask: '6157',
    holdings: [
      { ticker: 'D', quantity: 112 },
      { ticker: 'DUK', quantity: 55 },
      { ticker: 'CVX', quantity: 45 },
      { ticker: 'META', quantity: 25 },
      { ticker: 'KMI', quantity: 133 },
    ],
  },
};

// Latest close for each sample ticker. The fixture price feed ends every
// series at this price, so the chart, the holdings and the verdict agree.
// The roster prices (AAPL, MSFT, GOOGL, AMZN, NVDA) match seed-roster.ts.
export const ANCHOR_PRICES: Record<string, number> = {
  AAPL: 200,
  MSFT: 400,
  GOOGL: 150,
  AMZN: 180,
  NVDA: 120,
  LLY: 874,
  PFE: 26.48,
  MO: 67.8,
  CCJ: 116.31,
  UUUU: 20.59,
  BA: 230.72,
  ITW: 268.47,
  PLTR: 141.54,
  GS: 926.55,
  MCD: 292.39,
  D: 62.89,
  DUK: 127.8,
  CVX: 188.36,
  META: 671.34,
  KMI: 31.79,
};

/** Small deterministic hash, so each ticker gets its own stable series. */
export function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Price for a ticker with no anchor: stable, between 20 and 500. */
export function anchorPrice(ticker: string): number {
  return ANCHOR_PRICES[ticker] ?? 20 + (hashString(ticker) % 48000) / 100;
}
