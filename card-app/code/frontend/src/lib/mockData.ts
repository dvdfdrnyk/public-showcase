// 23 STREET — The Standard Card Mock Data
// Consistent sample data across the application.
//
// **Portfolio + chart figures are CSV-driven.** Holdings live in
// `./portfolioHistory.ts` (single source of truth) — every total, daily
// delta, credit limit, and chart series here derives from `holdings × close`
// against `portfolio-history.csv`. Card figures (balance, statements,
// activity, payment due) come from the card scenario in `./cardScenario.ts`.

import userProfile from "@/lib/userProfile";
import { buildCardScenario } from "@/lib/cardScenario";
import {
  LTV,
  holdings,
  tickerNames,
  dailySeries,
  priceHistory,
  latestValue,
  priorValue,
  firstValue,
  latestDate,
  type DailyValuePoint,
} from "@/lib/portfolioHistory";

// Timeframe enum shared across the chart, hero, and per-position % displays.
// Defined here (the data layer) so UI consumers import a stable contract.
export type TimeFrame = "1D" | "1W" | "1M" | "3M" | "1Y" | "ALL";
export const TIMEFRAMES: TimeFrame[] = ["1D", "1W", "1M", "3M", "1Y", "ALL"];

// US trading-day approximations: ~5/wk, ~22/mo, ~63/qtr, ~252/yr.
// 1D is special — it represents prior-close → latest-close (2 trading days).
// ALL spans the full CSV.
const TRADING_DAYS_FOR: Record<TimeFrame, number> = {
  "1D": 2,
  "1W": 5,
  "1M": 22,
  "3M": 63,
  "1Y": 252,
  ALL: priceHistory.length,
};

// Latest-close index into priceHistory. Used by per-account subset helpers
// (below), portfolioData totals, and the per-position changes builder. Hoisted
// here so the helpers above accounts can reference it.
export const lastIdx = priceHistory.length - 1;

// Sum of (holdings[ticker] × prices[ticker]) across an arbitrary ticker subset
// on a specific historical day index. Used to compute per-brokerage balances
// and the start/end values that drive per-brokerage % changes.
export function subsetValueAt(symbols: string[], dayIdx: number): number {
  let total = 0;
  for (const symbol of symbols) {
    total += holdings[symbol] * priceHistory[dayIdx].prices[symbol];
  }
  return total;
}

// Per-timeframe % change for a ticker subset, weighted by the user's actual
// share counts (not equal-weighted). Mirrors `windowChange()` below but for
// portfolios rather than single tickers.
export function changesForSubset(symbols: string[]): Record<TimeFrame, number> {
  const out = {} as Record<TimeFrame, number>;
  for (const tf of TIMEFRAMES) {
    const tradingDays = TRADING_DAYS_FOR[tf];
    const startIdx = Math.max(0, priceHistory.length - tradingDays);
    const start = subsetValueAt(symbols, startIdx);
    const end = subsetValueAt(symbols, lastIdx);
    out[tf] = start === 0 ? 0 : ((end - start) / start) * 100;
  }
  return out;
}

// Re-exported for the dynamic portfolio hook (`usePortfolioData`).
export { TRADING_DAYS_FOR };

// ─── LTV bucket table (DEPRECATED with v2) ───────────────────────────────────
// Commented out per direction: v2 reads LTV directly from the sim engine's
// per-row Credit_Limit_Smoothed / Portfolio_MV ratio (≈55% in current data)
// rather than mapping balance → bucket. Preserved here as the v1 fallback
// path; `usePortfolioData.ts` carries an inlined duplicate (`V1_LTV_BUCKETS`)
// for the v1 toggle so this file no longer needs to export it. Restore by
// un-commenting the block + wiring `getAccountLTV` back into `buildAccount`.
//
// const LTV_BUCKETS: Array<{ max: number; ltv: number }> = [
//   { max: 100_000,     ltv: 0.20 },
//   { max: 250_000,     ltv: 0.25 },
//   { max: 500_000,     ltv: 0.30 },
//   { max: 1_000_000,   ltv: 0.35 },
//   { max: 2_000_000,   ltv: 0.40 },
//   { max: 5_000_000,   ltv: 0.45 },
//   { max: 10_000_000,  ltv: 0.50 },
//   { max: Infinity,    ltv: 0.55 },
// ];
//
// export function getAccountLTV(balance: number): number {
//   for (const b of LTV_BUCKETS) {
//     if (balance < b.max) return b.ltv;
//   }
//   return LTV_BUCKETS[LTV_BUCKETS.length - 1].ltv;
// }

// ─── The card ────────────────────────────────────────────────────────────────
// The card's identity and terms. Every figure that depends on spending
// (balance, statements, activity, minimum due, cashback) comes from the card
// scenario (`cardScenario.ts`), which `usePortfolioData` builds against the
// current credit line, so those figures always reconcile.
export const cardProfile = {
  autopayEnabled: false,
  autopayAmount: "Statement Balance",
  purchaseAPR: "11.99%",
  cashAdvanceAPR: "14.99%",
  rewardsPoints: 100000,
  lastFour: "8842",
  cardholderName: userProfile.fullName.toUpperCase(),
  expiryDate: "12/28",
  fullPan: "4929 4321 5678 8842",
  cvv: "742",
};

// Credit limit fallback for the static exports below: the static `LTV` × the
// full portfolio. `usePortfolioData` recomputes the live line from the linked
// accounts (or takes it from the card API).
const CREDIT_LIMIT = LTV * latestValue;
// The sample statement's balance, for the static chart series' utilization.
const CARD_BALANCE = buildCardScenario("sample", CREDIT_LIMIT).balance;

const dayChange = latestValue - priorValue;
const dayChangePercent = (dayChange / priorValue) * 100;
const totalChange = latestValue - firstValue;
const totalChangePercent = (totalChange / firstValue) * 100;

// Per-timeframe % change for the whole portfolio. Lets the Invest page Total
// Portfolio Value row track the chart's active timeframe pill.
const portfolioChanges: Record<TimeFrame, number> = changesForSubset(
  Object.keys(holdings),
);

// Linked accounts — three brokerages, each holding a non-overlapping subset
// of `holdings`. Per-brokerage balance + per-timeframe % change derive from
// the subset against `priceHistory`, so the Accounts dropdown always reads
// consistently with the master portfolio totals (and with the Positions list).
export const ACCOUNT_HOLDINGS: Record<string, string[]> = {
  "1": ["LLY", "PFE", "MO", "CCJ", "UUUU"],
  "2": ["BA", "ITW", "PLTR", "GS", "MCD"],
  "3": ["D", "DUK", "CVX", "META", "KMI"],
};

export const portfolioData = {
  totalValue: latestValue,
  dayChange,
  dayChangePercent,
  totalChange,
  totalChangePercent,
  changes: portfolioChanges,
  linkedAccounts: Object.keys(ACCOUNT_HOLDINGS).length,
  borrowingPower: CREDIT_LIMIT, // = LTV × totalValue
  collateralCoverage: 1 / LTV,  // = totalValue / creditLimit
};

// Per-account institution/ownership/mask/LTV metadata. The Invest dropdown
// surfaces "{ownership} {type} · {institution} •••• {accountMask}" beneath
// the row title — fintech-standard idiom. Account 2 is Joint Taxable for
// narrative variation.
//
// `baseLTV` is the per-brokerage credit-line ratio. Drives both the
// per-account LTV displayed in the Accounts dropdown and the headline
// "Your Average LTV" on the Dashboard (balance-weighted across linked).
// Values reflect each platform's relative margin/SBLOC posture: IB high
// (sophisticated margin platform), Robinhood low (retail), Schwab mid
// (full-service institutional). Pre-MVP placeholder — final tier values
// land with Phase 6 risk engine.
export interface AccountMeta {
  name: string;
  institution: string;
  ownership: string;
  accountMask: string;
  baseLTV: number;
}

export const ACCOUNT_META: Record<string, AccountMeta> = {
  "1": { name: "Interactive Brokers", institution: "Interactive Brokers", ownership: "Individual", accountMask: "4421", baseLTV: 0.60 },
  "2": { name: "Robinhood",           institution: "Robinhood",           ownership: "Joint",      accountMask: "8203", baseLTV: 0.35 },
  "3": { name: "Schwab",              institution: "Schwab",              ownership: "Individual", accountMask: "6157", baseLTV: 0.50 },
};

// Static `accounts[]` — kept for backwards compat (PlaidModal pulls the
// institution list from here). `ltv` is no longer attached at module load;
// reactive consumers should pull from `usePortfolioData(linkedIds).accounts`
// or `.allAccounts`, which derive ltv from the active data source.
function buildAccount(id: string) {
  const balance = subsetValueAt(ACCOUNT_HOLDINGS[id], lastIdx);
  const meta = ACCOUNT_META[id];
  return {
    id,
    type: "Taxable",
    name: meta.name,
    shortName: meta.name,
    institution: meta.institution,
    ownership: meta.ownership,
    accountMask: meta.accountMask,
    holdings: ACCOUNT_HOLDINGS[id],
    balance,
    changes: changesForSubset(ACCOUNT_HOLDINGS[id]),
    status: "active" as const,
  };
}

export const accounts = [
  buildAccount("1"),
  buildAccount("2"),
  buildAccount("3"),
];

// Positions — derived from holdings × latest CSV close, sorted by value desc.
// `value` always reflects the latest close. `changes` carries pre-computed
// % moves across all six timeframes so the UI can update per-position deltas
// in lockstep with the chart's active timeframe pill.
// `lastIdx` is hoisted above the per-account subset helpers (top of file).

function windowChange(symbol: string, tf: TimeFrame): number {
  const tradingDays = TRADING_DAYS_FOR[tf];
  const startIdx = Math.max(0, priceHistory.length - tradingDays);
  const start = priceHistory[startIdx].prices[symbol];
  const end = priceHistory[lastIdx].prices[symbol];
  return ((end - start) / start) * 100;
}

// Allocation viz colors — *provisional placeholder*. Each ticker gets a
// unique HSL hue evenly spaced around the wheel, with a random rotation per
// page load so the demo doesn't always paint the same segment first. Even
// spacing guarantees adjacent bar segments stay perceptually distinct (pure
// `Math.random()` hues collide too often with 15 entries). Replace with the
// brand-sanctioned palette (likely sector- or asset-class-keyed) once that
// palette is defined.
//
// S/L deliberately kept low — the brand is heavily desaturated (its loudest
// sanctioned accent, Positive #5FB682, sits at ~S=36% / L=54%). Tuning the
// placeholders below that floor lets them read as data, not as a competing
// brand element.
const PLACEHOLDER_SATURATION = 30; // %, sits below the brand's loudest accent
const PLACEHOLDER_LIGHTNESS = 50; // %, mid so colors stay legible on Charcoal
const tickerColors: Record<string, string> = (() => {
  const tickers = Object.keys(holdings);
  const hueOffset = Math.random() * 360;
  const out: Record<string, string> = {};
  tickers.forEach((t, i) => {
    const hue = (hueOffset + (i * 360) / tickers.length) % 360;
    out[t] = `hsl(${hue.toFixed(1)} ${PLACEHOLDER_SATURATION}% ${PLACEHOLDER_LIGHTNESS}%)`;
  });
  return out;
})();

// Reverse map ticker → owning brokerage. Built from ACCOUNT_HOLDINGS so the
// Positions list and the Accounts dropdown always agree on which account
// holds which symbol.
const SYMBOL_TO_ACCOUNT_ID: Record<string, string> = {};
for (const [accountId, symbols] of Object.entries(ACCOUNT_HOLDINGS)) {
  for (const symbol of symbols) SYMBOL_TO_ACCOUNT_ID[symbol] = accountId;
}
const ACCOUNTS_BY_ID = new Map(accounts.map(a => [a.id, a]));

export const positions = Object.entries(holdings)
  .map(([symbol, shares]) => {
    const latest = priceHistory[lastIdx].prices[symbol];
    // Store raw precision; let the display layer choose decimal formatting.
    const changes: Record<TimeFrame, number> = {
      "1D": windowChange(symbol, "1D"),
      "1W": windowChange(symbol, "1W"),
      "1M": windowChange(symbol, "1M"),
      "3M": windowChange(symbol, "3M"),
      "1Y": windowChange(symbol, "1Y"),
      ALL: windowChange(symbol, "ALL"),
    };
    const accountId = SYMBOL_TO_ACCOUNT_ID[symbol];
    const account = ACCOUNTS_BY_ID.get(accountId);
    return {
      symbol,
      name: tickerNames[symbol] ?? symbol,
      value: shares * latest,
      shares,
      change: changes["1D"], // back-compat alias for the daily move
      changes,
      color: tickerColors[symbol],
      accountId,
      brokerage: account?.shortName ?? "—",
    };
  })
  .sort((a, b) => b.value - a.value);

// Concierge data preserved for potential future reuse. Per content_strategy.md,
// partner venues must never be named in public-facing content. Placeholders only.
export const conciergeCategories = [
  {
    id: "dining",
    name: "Dining",
    description: "Restaurant reservations",
    icon: "utensils",
  },
  {
    id: "events",
    name: "Events",
    description: "Event access and ticketing",
    icon: "ticket",
  },
  {
    id: "travel",
    name: "Travel",
    description: "Curated travel planning",
    icon: "plane",
  },
  {
    id: "support",
    name: "Support",
    description: "Personal assistance anytime",
    icon: "headphones",
  },
];

export const conciergeRequests = [
  {
    id: "r1",
    category: "Dining",
    title: "Dining reservation",
    date: "Feb 14, 7:30 PM",
    status: "confirmed",
    details: "Party of 4, confirmed",
  },
  {
    id: "r2",
    category: "Events",
    title: "Event tickets",
    date: "Feb 20, 8:00 PM",
    status: "in_progress",
    details: "Sourcing 4 tickets",
  },
  {
    id: "r3",
    category: "Travel",
    title: "Travel booking",
    date: "Mar 15-22",
    status: "submitted",
    details: "Suite reservation requested",
  },
];

// ─── Chart series ────────────────────────────────────────────────────────────
// Each timeframe is an array of `{ index, portfolio, credit, utilization, date }`.
//   - `portfolio`   = real holdings × close on that day
//   - `credit`      = LTV × portfolio (the dynamic credit limit)
//   - `utilization` = (CARD_BALANCE / credit) × 100, on the sample statement
//   - `date`        = ISO timestamp; OverlayGraph crosshair reads it directly
//
// 1D is special: CSV is daily resolution, so we synthesise minute-bars around
// the latest close per the user's "latest close ± noise" rule.

export interface ChartPoint {
  index: number;
  portfolio: number;
  credit: number;
  utilization: number;
  date: string;
}

function pointFor(index: number, portfolio: number, date: Date): ChartPoint {
  const credit = LTV * portfolio;
  return {
    index,
    portfolio,
    credit,
    utilization: (CARD_BALANCE / credit) * 100,
    date: date.toISOString(),
  };
}

function tradingSlice(tradingDays: number): ChartPoint[] {
  const slice: DailyValuePoint[] = dailySeries.slice(-tradingDays);
  return slice.map((p, i) => pointFor(i, p.value, p.date));
}

// 1D: 1440 minute-bars walking from prior close → latest close with mean-
// reverting noise. Last point is pinned to the actual latest CSV close so the
// hero number and the chart endpoint always agree.
function generate1D(points = 1440): ChartPoint[] {
  const swing = Math.abs(latestValue - priorValue);
  // Noise scale: larger of "10% of the day's swing" or "0.05% of value" — gives
  // visible jitter without overwhelming the actual day-over-day move.
  const volatility = Math.max(swing * 0.1, latestValue * 0.0005);

  const startTime = new Date(latestDate);
  startTime.setMinutes(startTime.getMinutes() - (points - 1));

  const data: ChartPoint[] = [];
  let value = priorValue;
  for (let i = 0; i < points; i++) {
    const progress = i / (points - 1);
    const target = priorValue + (latestValue - priorValue) * progress;
    const noise = (Math.random() - 0.5) * volatility;
    value += (target - value) * 0.1 + noise;

    const t = new Date(startTime);
    t.setMinutes(t.getMinutes() + i);
    data.push(pointFor(i, value, t));
  }

  data[data.length - 1] = pointFor(points - 1, latestValue, latestDate);
  return data;
}

export const chartData: Record<TimeFrame, ChartPoint[]> = {
  "1D": generate1D(),
  "1W": tradingSlice(TRADING_DAYS_FOR["1W"]),
  "1M": tradingSlice(TRADING_DAYS_FOR["1M"]),
  "3M": tradingSlice(TRADING_DAYS_FOR["3M"]),
  "1Y": tradingSlice(TRADING_DAYS_FOR["1Y"]),
  ALL: tradingSlice(TRADING_DAYS_FOR.ALL),
};
