// Reusable store selectors. Pass them to `useStore(selector)` from React, or
// `useStore.getState()` and call them as plain functions from outside React.
//
// Inline selectors (`useStore(s => s.params.cash)`) are still preferred for
// one-offs — only promote a selector here when it is non-trivial or used in
// multiple components.

// Beta 6 isSimActive() — used in many gating checks (e.g., line 3203).
export const isSimActive = (s) => s.sim.running || s.sim.paused;

// Beta 6 line 3477: positions still active in the simulation (i.e. not closed mid-sim).
export const selectActivePositions = (s) =>
  s.positions.filter(p => !s.sim.closedIds.includes(p._id));

// Find one position by id.
export const selectPositionById = (id) => (s) =>
  s.positions.find(p => p._id === id) ?? null;

// Sum of (entryPrice * shares) — the value displayed under "Total Portfolio Value"
// on the Setup tab, BEFORE simulation has started. Once running, the engine
// publishes `cache.mv` instead.
export const selectEntryPortfolioValue = (s) =>
  s.positions.reduce((sum, p) => {
    const px  = Number(p.entryPrice);
    const sh  = Number(p.shares);
    return sum + (Number.isFinite(px) && Number.isFinite(sh) ? px * sh : 0);
  }, 0);

// True when at least one position has all required fields filled.
// Beta 6 refreshRunButton (line 5092) gates the Run button on this.
export const selectHasRunnablePortfolio = (s) =>
  s.positions.some(p =>
    (p.ticker || '').trim() !== '' &&
    Number.isFinite(Number(p.entryPrice)) && Number(p.entryPrice) > 0 &&
    Number.isFinite(Number(p.shares))     && Number(p.shares)     > 0,
  );

// Beta 6 line 5095: net loan = capitalWithdrawn - capitalAdded - realizedPnL,
// floored at 0. The exact formula lives in the credit module; this selector
// just wraps the params view for callers that don't need credit logic.
export const selectCapitalNet = (s) =>
  s.params.capitalAdded - s.params.capitalWithdrawn + s.params.realizedPnL;

// Backtest progress as 0..1, or null if not in backtest mode.
export const selectBacktestProgress = (s) => {
  if (s.params.simMode !== 'backtest' || s.sim.btMaxDays <= 0) return null;
  return Math.min(1, s.sim.btDayIdx / s.sim.btMaxDays);
};

// Beta 6 lines 8652-8821 — exportPDF read ~25 displayed values out of the
// live DOM via getElementById. The refactor cannot do that (Setup tab being
// active means the Dashboard cards aren't mounted), so the same numbers are
// re-derived here from the store using the same fmt$ / fmtPct helpers the
// live cards use. This is the single source of truth for everything the PDF
// renders — if a card's formatting changes, this selector updates and the
// PDF stays in sync. Static text (section headings, brand block, disclaimer)
// lives in lib/export/pdfReport.js's HTML template, not here.
//
// Imports are inlined to avoid a circular dependency: selectors.js is loaded
// by the store. format.js has no store deps.
import { fmt$, fmtPct, fmtPct2 } from '../lib/utils/format.js';

export const selectPdfReportData = (s) => {
  const { positions, params, sim, cache } = s;
  const cash = params.cash || 0;

  // Total MV — prefer the live cache value; fall back to a from-scratch
  // computation when sim hasn't been started yet (Beta 6 line 8662).
  let mv = cache.mv;
  if (mv == null) {
    mv = positions.reduce((acc, p, i) => {
      const px = sim.prices?.[i] ?? p.entryPrice ?? 0;
      return acc + px * (p.shares || 0);
    }, 0) + cash;
  }
  const equityMV = cache.equityMV ?? (mv != null ? mv - cash : null);

  // Snapshot rows — one per position (Beta 6 line 8687) plus optional CASH.
  const snapshot = positions.map((p, i) => {
    const cur    = sim.prices?.[i] ?? p.entryPrice ?? 0;
    const mkVal  = cur * (p.shares || 0);
    const wt     = mv > 0 ? mkVal / mv : null;
    const pnl    = (cur - (p.entryPrice || 0)) * (p.shares || 0);
    const pnlPct = (p.entryPrice || 0) > 0 ? (cur - p.entryPrice) / p.entryPrice : null;
    return {
      ticker: p.ticker || '—',
      entry:  fmt$(p.entryPrice),
      current: fmt$(cur),
      shares: (p.shares || 0).toLocaleString(),
      mktValue: fmt$(mkVal),
      weight:  wt == null ? '—' : fmtPct(wt, 1),
      pnlUsd:  fmt$(pnl, { sign: true }),
      pnlPct:  pnlPct == null ? '—' : fmtPct(pnlPct, 2),
      pnlPositive: pnl >= 0,
    };
  });
  const cashRow = cash > 0 ? {
    ticker: 'CASH',
    entry:  '—',
    current: '—',
    shares: '—',
    mktValue: fmt$(cash),
    weight:  mv > 0 ? fmtPct(cash / mv, 1) : '—',
    pnlUsd:  '—',
    pnlPct:  '—',
    pnlPositive: true,
  } : null;
  const totalRow = {
    mktValue: fmt$(mv),
    weight:   '100.0%',
  };

  // VaR cards — pull formatted values for each method/level (Beta 6 line 8751+).
  const fmtVar = (val, isPct = false) =>
    val == null ? '—' : (isPct ? fmtPct2(val) : fmt$(val));
  const varCard = (key) => {
    const v = cache.varValues?.[key] || {};
    return {
      v95:  fmtVar(v.v95),
      v99:  fmtVar(v.v99),
      v995: fmtVar(v.v995),
      es99: fmtVar(v.es99),
      v99p: fmtVar(v.v99p, true),
    };
  };

  // Credit dashboard (Beta 6 line 8775+). Mirrors CreditDashboard.jsx's math.
  const haircut    = cache.haircut10d ?? cache.pES99pct ?? cache.pVar99pct;
  const haircutUSD = (equityMV != null && haircut != null) ? equityMV * haircut : null;
  const effColl    = (equityMV != null && haircut != null)
    ? equityMV * (1 - haircut) + cash
    : null;
  const credit = {
    grossMV:   fmt$(mv),
    cvarPct:   haircut    != null ? fmtPct2(haircut)        : '—',
    haircutUsd: haircutUSD != null ? '−' + fmt$(haircutUSD)  : '—',
    effColl:   effColl    != null ? fmt$(effColl)           : '—',
    adjLtv:    cache.adjustedLTV != null ? fmtPct2(cache.adjustedLTV) : '—',
    creditLimit: sim.smoothedCredit != null ? fmt$(sim.smoothedCredit) : '—',
  };

  // Key Metrics (Beta 6 line 8786+). Mirrors MetricCards.jsx.
  const entryMV = positions.reduce((acc, p) => {
    const px = Number(p.entryPrice);
    const sh = Number(p.shares);
    return acc + (Number.isFinite(px) && Number.isFinite(sh) ? px * sh : 0);
  }, 0);
  const pnlUsd = (equityMV != null && entryMV > 0) ? equityMV - entryMV : null;

  // D.3a — backend's computeVaR writes cache.portVol per varCadence tick
  // (C.5a). PDF export reads it directly; pre-sim shows "—" downstream.
  const portfolioVol = cache.portVol;
  const ddPct = (equityMV != null && sim.peakMV > 0)
    ? Math.min(0, (equityMV - sim.peakMV) / sim.peakMV)
    : null;

  const simDayLbl = (!sim.running && !sim.paused)
    ? 'Idle'
    : params.simMode === 'backtest'
      ? `BT Day ${sim.btDayIdx + 1} of ${sim.btMaxDays}`
      : `Wk ${sim.week} · Day ${sim.dayInWeek}`;

  const keyMetrics = {
    portfolioValue: fmt$(mv),
    pnlUsd:   pnlUsd       != null ? fmt$(pnlUsd, { sign: true }) : '—',
    portfolioVol: portfolioVol != null ? fmtPct2(portfolioVol)       : '—',
    maxDrawdown: ddPct      != null ? fmtPct(ddPct, 2)              : '—',
    simDay:   simDayLbl,
  };

  return {
    portfolioName: params.portfolioName || 'My Portfolio',
    snapshot,
    cashRow,
    totalRow,
    varCards: {
      parametric:  varCard('p'),
      monteCarlo:  varCard('mc'),
      historical:  varCard('hs'),
    },
    credit,
    keyMetrics,
    positions: positions.map(p => ({ id: p._id, ticker: p.ticker || '—' })),
  };
};
