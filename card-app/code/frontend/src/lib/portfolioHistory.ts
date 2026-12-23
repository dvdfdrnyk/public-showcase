// 23 STREET — CSV-driven portfolio history.
//
// Source of truth for the demo's portfolio composition + price history.
// Two datasets are exposed:
//   • v1 (`portfolio-history.csv`) — long-running daily Yahoo data, drives
//     the existing demo. `holdings` is hand-tuned shares.
//   • v2 (`portfolio-history-v2.csv`) — output of the SBLOC sim engine.
//     Carries per-row sim values (collateral, credit, VaR) alongside the
//     price columns. `holdings_v2` mirrors the implied share counts so MV
//     reconstructs cleanly from price × shares.
// `useDataSource()` picks which one is active at render time.

import csvTextV1 from "./portfolio-history.csv?raw";
import csvTextV2 from "./portfolio-history-v2.csv?raw";

// Loan-to-value ratio against the pledged portfolio.
//
// **v1 single static constant (50%).** This is the lever that produces
// `creditLimit = LTV × portfolioValue` everywhere it appears (v1 fallback
// path). v2 ignores this and uses the sim-emitted Credit_Limit_Smoothed per
// row directly.
export const LTV = 0.5;

// v1 holdings — sized against 4/28/2026 closes to land at ≈ $128.4k.
export const holdings: Record<string, number> = {
  LLY: 20,
  PFE: 161,
  MO: 84,
  CCJ: 48,
  UUUU: 138,
  BA: 36,
  ITW: 36,
  PLTR: 51,
  GS: 15,
  MCD: 34,
  D: 112,
  DUK: 55,
  CVX: 45,
  META: 25,
  KMI: 133,
};

// v2 holdings — implied share counts from `*_MV / *_Price` in the sim CSV.
// These reconstruct Portfolio_MV exactly when multiplied through. Will be
// promoted into `holdings` once the full sim run is generated; for now this
// parallel export lets us validate the v2 parser end-to-end against a
// truncated 40-day sample.
export const holdings_v2: Record<string, number> = {
  LLY: 34,
  PFE: 502,
  MO: 529,
  CCJ: 176,
  UUUU: 898,
  BA: 227,
  ITW: 47,
  PLTR: 660,
  GS: 63,
  MCD: 56,
  D: 659,
  DUK: 214,
  CVX: 123,
  META: 59,
  KMI: 1124,
};

// Display names for each ticker — used in the Positions list.
export const tickerNames: Record<string, string> = {
  LLY: "Eli Lilly & Co.",
  PFE: "Pfizer Inc.",
  MO: "Altria Group",
  CCJ: "Cameco Corp.",
  UUUU: "Energy Fuels",
  BA: "The Boeing Co.",
  ITW: "Illinois Tool Works",
  PLTR: "Palantir Technologies",
  GS: "Goldman Sachs",
  MCD: "McDonald's Corp.",
  D: "Dominion Energy",
  DUK: "Duke Energy",
  CVX: "Chevron Corp.",
  META: "Meta Platforms",
  KMI: "Kinder Morgan",
};

export interface DailyRow {
  date: Date;
  prices: Record<string, number>;
  // v2 only — sim engine outputs per-row. Undefined on v1.
  portfolioMV?: number;
  collateralRaw?: number;
  collateralSmoothed?: number;
  creditLimitRaw?: number;
  creditLimitSmoothed?: number;
  var99?: number;
}

const SIM_COLUMNS = [
  "Portfolio_MV",
  "Effective_Collateral_Raw",
  "Effective_Collateral_Smoothed",
  "Credit_Limit_Raw",
  "Credit_Limit_Smoothed",
  "VaR_99pct_Parametric",
] as const;

function parseCsv(text: string): { tickers: string[]; rows: DailyRow[] } {
  const lines = text.trim().split(/\r?\n/);
  const headerCells = lines[0].split(",");
  // Tickers = every header cell ending in `_AdjClose`.
  const tickerCols: { idx: number; symbol: string }[] = [];
  headerCells.forEach((h, i) => {
    if (h.endsWith("_AdjClose")) {
      tickerCols.push({ idx: i, symbol: h.replace(/_AdjClose$/, "") });
    }
  });
  const tickers = tickerCols.map((t) => t.symbol);
  // Sim columns — index lookup for v2-extended files; absent on v1.
  const simIdx: Partial<Record<typeof SIM_COLUMNS[number], number>> = {};
  for (const col of SIM_COLUMNS) {
    const i = headerCells.indexOf(col);
    if (i >= 0) simIdx[col] = i;
  }
  const rows: DailyRow[] = lines.slice(1).map((line) => {
    const cells = line.split(",");
    const [m, d, y] = cells[0].split("/").map(Number);
    const prices: Record<string, number> = {};
    for (const t of tickerCols) prices[t.symbol] = parseFloat(cells[t.idx]);
    const row: DailyRow = { date: new Date(y, m - 1, d), prices };
    if (simIdx.Portfolio_MV !== undefined)
      row.portfolioMV = parseFloat(cells[simIdx.Portfolio_MV]);
    if (simIdx.Effective_Collateral_Raw !== undefined)
      row.collateralRaw = parseFloat(cells[simIdx.Effective_Collateral_Raw]);
    if (simIdx.Effective_Collateral_Smoothed !== undefined)
      row.collateralSmoothed = parseFloat(cells[simIdx.Effective_Collateral_Smoothed]);
    if (simIdx.Credit_Limit_Raw !== undefined)
      row.creditLimitRaw = parseFloat(cells[simIdx.Credit_Limit_Raw]);
    if (simIdx.Credit_Limit_Smoothed !== undefined)
      row.creditLimitSmoothed = parseFloat(cells[simIdx.Credit_Limit_Smoothed]);
    if (simIdx.VaR_99pct_Parametric !== undefined)
      row.var99 = parseFloat(cells[simIdx.VaR_99pct_Parametric]);
    return row;
  });
  return { tickers, rows };
}

export interface DailyValuePoint {
  date: Date;
  value: number;
}

export interface Dataset {
  version: "v1" | "v2";
  tickers: string[];
  holdings: Record<string, number>;
  priceHistory: DailyRow[];
  dailySeries: DailyValuePoint[];
  latestDate: Date;
  priorDate: Date;
  firstDate: Date;
  latestPrices: Record<string, number>;
  priorPrices: Record<string, number>;
  latestValue: number;
  priorValue: number;
  firstValue: number;
  hasSimColumns: boolean; // true if rows carry collateral/credit/VaR
}

function buildDataset(
  version: "v1" | "v2",
  csvText: string,
  holdingsMap: Record<string, number>,
): Dataset {
  const { tickers, rows } = parseCsv(csvText);

  // Validate: every held ticker must exist in the CSV. Fail loud at module
  // load rather than silently producing NaN portfolio values downstream.
  for (const ticker of Object.keys(holdingsMap)) {
    if (!tickers.includes(ticker)) {
      throw new Error(
        `portfolioHistory[${version}]: holding "${ticker}" missing from CSV`,
      );
    }
  }

  const valueOn = (prices: Record<string, number>): number => {
    let total = 0;
    for (const t of Object.keys(holdingsMap)) total += holdingsMap[t] * prices[t];
    return total;
  };

  const dailySeries: DailyValuePoint[] = rows.map((r) => ({
    date: r.date,
    value: valueOn(r.prices),
  }));

  const lastIdx = rows.length - 1;
  const priorIdx = lastIdx > 0 ? lastIdx - 1 : 0;

  return {
    version,
    tickers,
    holdings: holdingsMap,
    priceHistory: rows,
    dailySeries,
    latestDate: rows[lastIdx].date,
    priorDate: rows[priorIdx].date,
    firstDate: rows[0].date,
    latestPrices: rows[lastIdx].prices,
    priorPrices: rows[priorIdx].prices,
    latestValue: dailySeries[lastIdx].value,
    priorValue: dailySeries[priorIdx].value,
    firstValue: dailySeries[0].value,
    hasSimColumns: rows[0].creditLimitSmoothed !== undefined,
  };
}

export const datasetV1: Dataset = buildDataset("v1", csvTextV1, holdings);
export const datasetV2: Dataset = buildDataset("v2", csvTextV2, holdings_v2);

// Backwards-compat exports — point at v1 so existing module-level consumers
// (mockData, etc.) keep working unchanged. Reactive consumers should pull
// from `usePortfolioData` (which switches on the active source).
export const priceHistory: DailyRow[] = datasetV1.priceHistory;
export const TICKERS = datasetV1.tickers;
export const dailySeries: DailyValuePoint[] = datasetV1.dailySeries;
export const latestDate = datasetV1.latestDate;
export const priorDate = datasetV1.priorDate;
export const firstDate = datasetV1.firstDate;
export const latestPrices = datasetV1.latestPrices;
export const priorPrices = datasetV1.priorPrices;
export const latestValue = datasetV1.latestValue;
export const priorValue = datasetV1.priorValue;
export const firstValue = datasetV1.firstValue;
