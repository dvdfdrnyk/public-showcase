// Reactive portfolio data — recomputes totals, card limits, positions, and
// chart series from the set of currently-linked brokerage IDs *and* the
// active data source (v1 / v2). Pages call `usePortfolioData(linkedIds)`
// instead of importing the static exports from `mockData`, so credit,
// available-to-spend, charts, and the Positions list all react to both the
// linked-accounts state and the data-source toggle.
import { useMemo } from "react";
import { datasetV1, datasetV2, tickerNames, type Dataset, type DailyRow } from "@/lib/portfolioHistory";
import {
  ACCOUNT_HOLDINGS,
  ACCOUNT_META,
  TRADING_DAYS_FOR,
  cardProfile,
  type ChartPoint,
  type TimeFrame,
} from "@/lib/mockData";
import {
  BALANCE_INCLUDES_PENDING,
  buildCardScenario,
  buildLimitHistory,
  emptyCardScenario,
} from "@/lib/cardScenario";
import { useCardScenario } from "@/lib/CardScenarioContext";
import { useDataSource } from "@/lib/DataSourceContext";
import { useVerdict } from "@/lib/useVerdict";
import { useLinkedAccounts } from "@/lib/LinkedAccountsContext";
import { useSimStream } from "@/lib/SimStreamContext";

// Per-account view derived from the active dataset. Mirrors the static
// `accounts` shape that v1 callers (PlaidModal, Invest) used to import.
export interface AccountView {
  id: string;
  type: string;
  name: string;
  shortName: string;
  institution: string;
  ownership: string;
  accountMask: string;
  holdings: string[];
  balance: number;
  ltv: number; // 0-1
  changes: Record<TimeFrame, number>;
  status: "active";
}

export interface PositionView {
  symbol: string;
  name: string;
  value: number;
  shares: number;
  change: number;
  changes: Record<TimeFrame, number>;
  color: string;
  accountId: string;
  brokerage: string;
}

// Allocation viz colors — even-spaced HSL hues with a session-stable rotation.
const PLACEHOLDER_SATURATION = 30;
const PLACEHOLDER_LIGHTNESS = 50;
function tickerColorMap(tickers: string[]): Record<string, string> {
  const hueOffset = Math.random() * 360;
  const out: Record<string, string> = {};
  tickers.forEach((t, i) => {
    const hue = (hueOffset + (i * 360) / tickers.length) % 360;
    out[t] = `hsl(${hue.toFixed(1)} ${PLACEHOLDER_SATURATION}% ${PLACEHOLDER_LIGHTNESS}%)`;
  });
  return out;
}

// Module-level color caches keyed by version so the same hues persist across
// re-renders within a session (re-randomising on every render would flicker).
const TICKER_COLORS: Record<"v1" | "v2", Record<string, string>> = {
  v1: tickerColorMap(Object.keys(datasetV1.holdings)),
  v2: tickerColorMap(Object.keys(datasetV2.holdings)),
};

function subsetValueAt(
  dataset: Dataset,
  symbols: string[],
  dayIdx: number,
): number {
  let total = 0;
  const row = dataset.priceHistory[dayIdx];
  if (!row) return 0;
  for (const symbol of symbols) {
    total += dataset.holdings[symbol] * row.prices[symbol];
  }
  return total;
}

function changesForSubset(
  dataset: Dataset,
  symbols: string[],
): Record<TimeFrame, number> {
  const out = {} as Record<TimeFrame, number>;
  const lastIdx = dataset.priceHistory.length - 1;
  const tfMap: Record<TimeFrame, number> = {
    ...TRADING_DAYS_FOR,
    ALL: dataset.priceHistory.length,
  };
  for (const tf of Object.keys(tfMap) as TimeFrame[]) {
    const tradingDays = tfMap[tf];
    const startIdx = Math.max(0, dataset.priceHistory.length - tradingDays);
    const start = subsetValueAt(dataset, symbols, startIdx);
    const end = subsetValueAt(dataset, symbols, lastIdx);
    out[tf] = start === 0 ? 0 : ((end - start) / start) * 100;
  }
  return out;
}

function windowChange(
  dataset: Dataset,
  symbol: string,
  tf: TimeFrame,
): number {
  const lastIdx = dataset.priceHistory.length - 1;
  const tradingDays =
    tf === "ALL" ? dataset.priceHistory.length : TRADING_DAYS_FOR[tf];
  const startIdx = Math.max(0, dataset.priceHistory.length - tradingDays);
  const start = dataset.priceHistory[startIdx].prices[symbol];
  const end = dataset.priceHistory[lastIdx].prices[symbol];
  return start === 0 ? 0 : ((end - start) / start) * 100;
}

// Reverse map ticker → owning brokerage.
const SYMBOL_TO_ACCOUNT_ID: Record<string, string> = {};
for (const [accountId, symbols] of Object.entries(ACCOUNT_HOLDINGS)) {
  for (const symbol of symbols) SYMBOL_TO_ACCOUNT_ID[symbol] = accountId;
}

// Build the AccountView list for the active dataset. Per-account LTV is
// the brokerage-specific `baseLTV` from ACCOUNT_META — same value across
// v1 and v2, so the displayed "Your Average LTV" is always dynamic when
// accounts are linked/unlinked. (Previously v2 routed every account
// through `creditLimitSmoothed / portfolioMV` from the sim CSV, which
// was constant per dataset and pinned the average regardless of subset.)
function buildAllAccounts(dataset: Dataset): AccountView[] {
  const lastIdx = dataset.priceHistory.length - 1;
  return Object.keys(ACCOUNT_HOLDINGS).map((id) => {
    const symbols = ACCOUNT_HOLDINGS[id];
    const balance = subsetValueAt(dataset, symbols, lastIdx);
    const meta = ACCOUNT_META[id];
    return {
      id,
      type: "Taxable",
      name: meta.name,
      shortName: meta.name,
      institution: meta.institution,
      ownership: meta.ownership,
      accountMask: meta.accountMask,
      holdings: symbols,
      balance,
      ltv: meta.baseLTV,
      changes: changesForSubset(dataset, symbols),
      status: "active" as const,
    };
  });
}

// Build positions for the active dataset.
function buildAllPositions(dataset: Dataset): PositionView[] {
  const lastIdx = dataset.priceHistory.length - 1;
  const colors = TICKER_COLORS[dataset.version];
  return Object.entries(dataset.holdings)
    .map(([symbol, shares]) => {
      const latest = dataset.priceHistory[lastIdx].prices[symbol];
      const changes: Record<TimeFrame, number> = {
        "1D": windowChange(dataset, symbol, "1D"),
        "1W": windowChange(dataset, symbol, "1W"),
        "1M": windowChange(dataset, symbol, "1M"),
        "3M": windowChange(dataset, symbol, "3M"),
        "1Y": windowChange(dataset, symbol, "1Y"),
        ALL: windowChange(dataset, symbol, "ALL"),
      };
      const accountId = SYMBOL_TO_ACCOUNT_ID[symbol];
      const meta = accountId ? ACCOUNT_META[accountId] : undefined;
      return {
        symbol,
        name: tickerNames[symbol] ?? symbol,
        value: shares * latest,
        shares,
        change: changes["1D"],
        changes,
        color: colors[symbol] ?? "hsl(0 0% 50%)",
        accountId,
        brokerage: meta?.name ?? "—",
      };
    })
    .sort((a, b) => b.value - a.value);
}

export function usePortfolioData(linkedIds: string[]) {
  const { version } = useDataSource();
  const dataset = version === "v2" ? datasetV2 : datasetV1;

  // ── Unconnected clean-slate gate (central) ──────────────────────────────
  // `isConnected` is the REAL Plaid connection state (LinkedAccountsContext).
  // When the cardholder has no live Plaid item we suppress ALL mock financials:
  // the mock brokerage plumbing (`linkedIds`) is forced empty so the portfolio,
  // positions, and chart series go to zero — and balance/cashback/spend figures
  // below are zeroed too. Gating here (not per-page) means every consumer of
  // this hook — Dashboard, Card, Invest, AND the shared OverlayGraph (which
  // reads `linkedIds` straight from context) — clean-slates in one place.
  // The live unsecured-default verdict ($1,500 credit line / ~30% APR) is NOT
  // mock — it flows from `useVerdict` below and is preserved when unconnected.
  const { isConnected } = useLinkedAccounts();
  const effectiveLinkedIds = isConnected ? linkedIds : [];
  const linkedKey = effectiveLinkedIds.join(",");

  // ── Live verdict (D-04/D-07/D-09 supersession) ──────────────────────────
  // The engine API is the source of truth for credit limit / LTV / APR tier.
  // When a live verdict is present we OVERRIDE the (legacy) mock-derived
  // creditLimit/averageLTV/utilization below with the engine values; the mock
  // derivation only survives as the no-API / unconnected fallback so the
  // pure-mock demo session still renders. The chart series + positions remain
  // visualisation-only (D-07 identity), unchanged.
  const verdict = useVerdict();
  // Chart Stage 2 (S2-5): while the account is in simulated-time, the live sim's
  // latest per-day verdict supersedes the static verdict for credit limit + LTV
  // (both drift as the simulated portfolio moves). The APR tier is connection-
  // based and does NOT change during a sim, so it stays from the static verdict.
  const sim = useSimStream();
  const simVerdict = sim.active ? sim.latestVerdict : null;
  const liveCreditLimit = simVerdict?.creditLimit ?? verdict.creditLimit;
  const liveLtv = simVerdict?.ltv ?? verdict.ltv;
  const liveAprDisplay = verdict.aprDisplay;
  const isDenied = verdict.isDenied;
  // The utilization preset from Settings → Developer. The card scenario is
  // rebuilt below whenever it or the credit line changes.
  const { presetId } = useCardScenario();

  return useMemo(() => {
    const lastIdx = dataset.priceHistory.length - 1;

    // Flat ticker list across every linked brokerage (empty when unconnected).
    const linkedSymbols: string[] = [];
    for (const id of effectiveLinkedIds) {
      const syms = ACCOUNT_HOLDINGS[id] ?? [];
      linkedSymbols.push(...syms);
    }
    const symbolSet = new Set(linkedSymbols);

    // ─── Portfolio totals ─────────────────────────────────────────────────
    const totalValue = subsetValueAt(dataset, linkedSymbols, lastIdx);
    const priorValueLinked =
      lastIdx >= 1
        ? subsetValueAt(dataset, linkedSymbols, lastIdx - 1)
        : totalValue;
    const firstValueLinked = subsetValueAt(dataset, linkedSymbols, 0);
    const dayChange = totalValue - priorValueLinked;
    const dayChangePercent =
      priorValueLinked === 0 ? 0 : (dayChange / priorValueLinked) * 100;
    const totalChange = totalValue - firstValueLinked;
    const totalChangePercent =
      firstValueLinked === 0 ? 0 : (totalChange / firstValueLinked) * 100;
    const changes = changesForSubset(dataset, linkedSymbols);

    // ─── Linked accounts + positions ──────────────────────────────────────
    const allAccounts = buildAllAccounts(dataset);
    const allPositions = buildAllPositions(dataset);
    const linkedAccounts = allAccounts.filter((a) => effectiveLinkedIds.includes(a.id));
    const linkedPositions = allPositions.filter((p) => symbolSet.has(p.symbol));

    // ─── Credit + card data (LIVE verdict, D-04/D-09) ──────────────────────
    // The engine verdict is authoritative for creditLimit / LTV / APR tier when
    // present (live API session). The former mock derivation (balance-weighted
    // per-brokerage baseLTV) is RETAINED ONLY as the no-API / unconnected
    // fallback so the pure-mock demo still renders — it is no longer the source
    // of truth on a live session.
    const mockCreditLimit = linkedAccounts.reduce(
      (sum, a) => sum + a.balance * a.ltv,
      0,
    );
    const mockAverageLTV = totalValue === 0 ? 0 : mockCreditLimit / totalValue;

    // Prefer the live engine verdict; fall back to the mock derivation only when
    // there is no live value (verdict null / pre-API / unconnected demo session).
    // Rounded to the cent, the way it is shown, so available credit and the
    // card scenario's utilization work from the same figure.
    const creditLimit = Math.round((liveCreditLimit ?? mockCreditLimit) * 100) / 100;
    const averageLTV = liveLtv ?? mockAverageLTV; // engine ltv is a 0..~0.65 ratio

    // ─── Card figures (the card scenario) ─────────────────────────────────
    // Balance, statements, activity, minimum due and cashback all come from
    // one pure generator run against the current credit line, in both sample
    // and live mode (the card API supplies the line, never the spending). A
    // utilization preset therefore holds as the line moves.
    // Clean slate when unconnected: no fabricated balance, statement, activity
    // or cashback. The credit line itself stays live ($1,500 unsecured
    // default): with a zero balance, available-to-spend equals the full line
    // and utilization is 0%.
    const scenario = isConnected
      ? buildCardScenario(presetId, creditLimit)
      : emptyCardScenario(creditLimit);
    const limitHistory = isConnected ? buildLimitHistory(creditLimit, averageLTV) : [];
    const balance = scenario.balance;
    const availableCredit = creditLimit - balance;
    const utilization = creditLimit === 0 ? 0 : (balance / creditLimit) * 100;

    const dynamicCardData = {
      ...cardProfile,
      balance,
      // What "Current Balance" shows (see BALANCE_INCLUDES_PENDING).
      currentBalance: BALANCE_INCLUDES_PENDING ? balance : scenario.postedBalance,
      postedBalance: scenario.postedBalance,
      pendingTotal: scenario.pendingTotal,
      statementBalance: scenario.statementBalance,
      statementDate: scenario.statementDate,
      remainingStatementBalance: scenario.remainingStatementBalance,
      paymentDue: scenario.paymentDue,
      paymentDueDate: scenario.paymentDueDate,
      minDue: scenario.minDue,
      nextClosingDate: scenario.nextClosingDate,
      rewardsValue: scenario.rewardsValue,
      availableCredit,
      creditLimit,
      utilization,
      ltv: averageLTV * 100,
      // Live APR tier display (Req 5 flip ~30%→~12%) — falls back to the static
      // mock APR strings when no live verdict is present.
      purchaseAPR: liveAprDisplay ?? cardProfile.purchaseAPR,
      // Generic denial flag (Req 12) — UI renders ONE generic message, never
      // any reason detail (reasonCodes are stripped in useVerdict).
      isDenied,
      // Unconnected → no rewards points or autopay either, so the Card's
      // Balance section reads as a true clean slate. Credit line + APR (above)
      // stay live.
      ...(isConnected
        ? {}
        : {
            rewardsPoints: 0,
            autopayEnabled: false,
          }),
    };

    // ─── Portfolio data shape (matches the legacy `portfolioData` export) ──
    const portfolioData = {
      totalValue,
      dayChange,
      dayChangePercent,
      totalChange,
      totalChangePercent,
      changes,
      linkedAccounts: linkedAccounts.length,
      borrowingPower: creditLimit,
      collateralCoverage: totalValue === 0 ? 0 : totalValue / creditLimit,
    };

    // ─── Chart data ───────────────────────────────────────────────────────
    // Per-row credit overlay = `effectiveLTV × portfolio` at each historical
    // point. Single rate derived from `creditLimit / totalValue` so the
    // chart endpoint always matches the headline credit at t=now. Same
    // formula across v1 and v2 — the dataset toggle changes which prices
    // drive the portfolio line, not the credit-line math.
    const subsetDailySeries: { date: Date; value: number; row: DailyRow }[] =
      dataset.priceHistory.map((row) => ({
        date: row.date,
        value: linkedSymbols.reduce(
          (sum, sym) => sum + dataset.holdings[sym] * row.prices[sym],
          0,
        ),
        row,
      }));
    const latestSubset = subsetDailySeries[lastIdx]?.value ?? 0;
    const priorSubset =
      subsetDailySeries[lastIdx - 1]?.value ?? latestSubset;
    const effectiveLTV =
      totalValue === 0 ? 0 : creditLimit / totalValue;

    function pointFor(
      idx: number,
      portfolio: number,
      date: Date,
      _row?: DailyRow,
    ): ChartPoint {
      // Credit overlay derives from the same balance-weighted baseLTV
      // that drives the headline credit, so the chart endpoint always
      // matches the headline credit at the latest tick. Sim's per-row
      // Credit_Limit_Smoothed remains accessible via simLatest for any
      // future visualization that wants to surface it separately.
      const credit = effectiveLTV * portfolio;
      return {
        index: idx,
        portfolio,
        credit,
        utilization: credit === 0 ? 0 : (balance / credit) * 100,
        date: date.toISOString(),
      };
    }

    function tradingSlice(tradingDays: number): ChartPoint[] {
      const slice = subsetDailySeries.slice(-tradingDays);
      return slice.map((p, i) => pointFor(i, p.value, p.date, p.row));
    }

    function generate1D(points = 1440): ChartPoint[] {
      // Daily CSVs don't carry minute granularity — synth ±noise around the
      // prior→latest move so the 1D pill animates plausibly. The endpoint
      // is pinned to the actual latest close.
      const swing = Math.abs(latestSubset - priorSubset);
      const volatility = Math.max(swing * 0.1, latestSubset * 0.0005);
      const startTime = new Date(dataset.latestDate);
      startTime.setMinutes(startTime.getMinutes() - (points - 1));
      const data: ChartPoint[] = [];
      let value = priorSubset;
      const latestRow = dataset.priceHistory[lastIdx];
      for (let i = 0; i < points; i++) {
        const progress = i / (points - 1);
        const target = priorSubset + (latestSubset - priorSubset) * progress;
        const noise = (Math.random() - 0.5) * volatility;
        value += (target - value) * 0.1 + noise;
        const t = new Date(startTime);
        t.setMinutes(t.getMinutes() + i);
        data.push(pointFor(i, value, t, latestRow));
      }
      data[data.length - 1] = pointFor(
        points - 1,
        latestSubset,
        dataset.latestDate,
        latestRow,
      );
      return data;
    }

    const chartData: Record<TimeFrame, ChartPoint[]> = {
      "1D": generate1D(),
      "1W": tradingSlice(TRADING_DAYS_FOR["1W"]),
      "1M": tradingSlice(TRADING_DAYS_FOR["1M"]),
      "3M": tradingSlice(TRADING_DAYS_FOR["3M"]),
      "1Y": tradingSlice(TRADING_DAYS_FOR["1Y"]),
      ALL: tradingSlice(dataset.priceHistory.length),
    };

    return {
      portfolioData,
      cardData: dynamicCardData,
      // Card and invest activity (pending first, then newest first) and the
      // credit limit history, both empty when unconnected.
      activity: scenario.activity,
      limitHistory,
      accounts: linkedAccounts,
      positions: linkedPositions,
      chartData,
      allAccounts,
      // Sim-only — undefined on v1. Lets future UI surface VaR / collateral
      // without re-reading the dataset.
      simLatest: dataset.hasSimColumns
        ? {
            portfolioMV: dataset.priceHistory[lastIdx].portfolioMV,
            collateralRaw: dataset.priceHistory[lastIdx].collateralRaw,
            collateralSmoothed: dataset.priceHistory[lastIdx].collateralSmoothed,
            creditLimitRaw: dataset.priceHistory[lastIdx].creditLimitRaw,
            creditLimitSmoothed: dataset.priceHistory[lastIdx].creditLimitSmoothed,
            var99: dataset.priceHistory[lastIdx].var99,
          }
        : undefined,
      version: dataset.version,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linkedKey, dataset, isConnected, liveCreditLimit, liveLtv, liveAprDisplay, isDenied, presetId]);
}
