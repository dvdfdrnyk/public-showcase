// CSV exports.
// Beta 6 source: lines 2725-2769 (ticker + all-tickers CSV) +
// 5430 (_downloadDailyCSV).
//
// Three exports:
//   exportTickerCsv(ticker)         — single ticker historical adjClose
//   exportAllTickersCsv()           — all tickers in one date-aligned CSV
//   exportDailySimCsv()             — sim run from sim.dailyRows

import { useStore } from '../../store/index.js';
import { getCachedTickerData } from '../api/tickers.js';
import { todayDateStr } from '../time/calendar.js';

// ── Helpers ──────────────────────────────────────────────────────────────

/** Beta 6 line 2725 _downloadCSV. */
export function downloadCsv(filename, content) {
  const blob = new Blob([content], { type: 'text/csv' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href     = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/** Beta 6 line 9297 _csvQuote. */
export function csvQuote(v) {
  if (v == null) return '';
  const s = String(v).replace(/·/g, '-');
  return (s.includes(',') || s.includes('"') || s.includes('\n'))
    ? `"${s.replace(/"/g, '""')}"`
    : s;
}

/** Beta 6 line 9287 _sanitiseFilename. */
export function sanitiseFilename(name) {
  return (name || 'portfolio').replace(/[^a-zA-Z0-9_\-]/g, '_').replace(/_+/g, '_');
}

const PAD2 = (n) => String(n).padStart(2, '0');
function tsToDateStr(ts) {
  const d = new Date(ts * 1000);
  return `${d.getFullYear()}-${PAD2(d.getMonth() + 1)}-${PAD2(d.getDate())}`;
}

// ── Per-ticker historical CSV ────────────────────────────────────────────

/**
 * Beta 6 line 2733 _exportTickerCSV. Reads cached adjClose + timestamps
 * for the position's ticker at the active lookback.
 *
 * @returns {{ ok:true } | { ok:false, error:string }}
 */
export function exportTickerCsv(ticker) {
  const t = (ticker || '').trim().toUpperCase();
  if (!t) return { ok: false, error: 'EMPTY_TICKER' };
  const lookback = useStore.getState().params.histLookback;
  const cached = getCachedTickerData(t, lookback);
  if (!cached || !cached.adjClose || !cached.timestamps) {
    return { ok: false, error: 'NO_CACHED_DATA' };
  }
  const rows = ['Date,Adj Close'];
  cached.timestamps.forEach((ts, i) => {
    const px = cached.adjClose[i];
    if (px == null) return;
    rows.push(`${tsToDateStr(ts)},${px.toFixed(4)}`);
  });
  downloadCsv(`${t}_historical.csv`, rows.join('\n'));
  return { ok: true };
}

// ── All-tickers CSV ──────────────────────────────────────────────────────

/**
 * Beta 6 line 2743 _exportAllCSV. Joins by date; only emits rows where
 * every ticker has a price (Beta 6 same behaviour, line 2765).
 */
export function exportAllTickersCsv() {
  const state = useStore.getState();
  const lookback = state.params.histLookback;

  const positionsWithData = state.positions.filter(p => {
    const c = getCachedTickerData(p.ticker, lookback);
    return c?.timestamps != null && c?.adjClose != null;
  });
  if (positionsWithData.length === 0) {
    return { ok: false, error: 'NO_CACHED_DATA' };
  }

  const tickers = positionsWithData.map(p => p.ticker);
  const dateMap = new Map();      // date -> { ticker: price }
  for (const pos of positionsWithData) {
    const c = getCachedTickerData(pos.ticker, lookback);
    c.timestamps.forEach((ts, i) => {
      const px = c.adjClose[i];
      if (px == null) return;
      const ds = tsToDateStr(ts);
      if (!dateMap.has(ds)) dateMap.set(ds, {});
      dateMap.get(ds)[pos.ticker] = px;
    });
  }

  const header = `Date,${tickers.map(t => `${t}_AdjClose`).join(',')}`;
  const rows = [header];
  [...dateMap.keys()].sort().forEach(ds => {
    const row = dateMap.get(ds);
    if (tickers.every(t => row[t] != null)) {
      rows.push(`${ds},${tickers.map(t => row[t].toFixed(4)).join(',')}`);
    }
  });

  const portName = sanitiseFilename(state.params.portfolioName);
  downloadCsv(`${portName}_historical.csv`, rows.join('\n'));
  return { ok: true };
}

// ── Daily sim run CSV ────────────────────────────────────────────────────

/**
 * Beta 6 line 5430 _downloadDailyCSV — one row per simulated day-close,
 * pulled from sim.dailyRows (populated by lockPortLogDay).
 */
export function exportDailySimCsv() {
  const state = useStore.getState();
  const rows  = state.sim.dailyRows;
  if (!rows || rows.length === 0) {
    return { ok: false, error: 'NO_DAILY_ROWS' };
  }

  const hdr = [
    'Seed', 'Week', 'Day', 'Day_Number', 'Calendar_Date', 'Portfolio_MV',
    'Daily_PnL_USD', 'Daily_PnL_Pct', 'Cum_PnL_USD', 'Drawdown_Pct',
    'Credit_Limit', 'Smoothed_Credit',
    'VaR_99_Param', 'ES_99_Param', 'VaR_99_MC', 'VaR_99_Hist',
  ].join(',');
  const f2 = (x) => x != null && Number.isFinite(x) ? x.toFixed(2) : '';
  const f6 = (x) => x != null && Number.isFinite(x) ? x.toFixed(6) : '';

  const lines = [hdr];
  for (const r of rows) {
    lines.push([
      r.seed ?? '',
      r.week, r.day, r.dayNum,
      r.calDate ?? '',
      f2(r.portfolioMV),
      f2(r.pnlDayUSD),  f6(r.pnlDayPct),
      f2(r.pnlCumUSD),  f6(r.drawdownPct),
      f2(r.creditLim),  f2(r.smoothCredit),
      f6(r.varP99), f6(r.es99), f6(r.mcVar99), f6(r.histVar99),
    ].map(csvQuote).join(','));
  }

  const portName = sanitiseFilename(state.params.portfolioName);
  const seed     = state.sim.seed ?? 'noseed';
  downloadCsv(`${portName}_daily_seed${seed}_${todayDateStr()}.csv`, lines.join('\n'));
  return { ok: true };
}
