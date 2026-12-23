// Simulation lifecycle — initialisation, pause/resume, stop, full reset.
//
// 1:1 port of `4. Code/risk-engine/backend/src/sim/lifecycle.js` (Phase 8 engine
// lift). Itself a port of Beta-6 lines 5263-5395 (startSim/pauseSim/resumeSim/
// stopSim) + 5464-5618 (resetSim).
//
// All functions take a SessionStore handle + session id. State mutation lives
// inside `withSession(id, (draft, recordEvent) => ...)` producers; lifecycle
// frames are emitted via direct `store.emit(...)` AFTER the producer commits
// (bypasses ring buffer per Phase B Decision 4).
//
// Caller contract (Phase C.2b Q9): the caller pre-populates `positions` +
// `params` overrides on the session BEFORE invoking `startSim`. The control
// surface (plan 08-05) provides `POST /api/sim/session` (create + seed
// defaults) and `POST /api/sim/{id}/params` (positions + params overrides) as
// separate operations. THE ARRAY-SOURCE SEAM (Req 10): the caller-populated
// `positions` array is the sim source — synthetic/seeded by default, or a
// real-Plaid-derived positions array via `risk-input.adapter`.
//
// Data wiring (Phase C.2b Q10): `getLogReturns(ticker)` defaults to `() => null`
// when omitted — corrMatrix falls back to equicorrelation via `params.rho`.
//
// 2026-06-18 reconstruction: SimService.start now supplies a real `getLogReturns`
// backed by the apps/api market-data layer (per-ticker historical log returns at
// `params.histLookback`). It feeds TWO sites: (1) `buildCorrMatrix` → a REAL
// pairwise correlation matrix (was always equicorrelation); (2) per-position
// `csvReturns` repopulation below → histVaR keeps its real per-position scenario
// input even though the frontend no longer ships csvReturns in the /params body
// (the 256 KB-cap 413 unblock for 15+ position sims). Backtest mode passes no
// lookup, so caller-supplied csvReturns/csvTimestamps are preserved untouched.

import { activateSeed, deactivateSeed, normalizeSeed } from './seed';
import { checkBacktestData, buildBacktestDates, pregenBacktestDay } from './backtest';
import { ticksPerDay } from './engine';
import { buildInitialSim, buildInitialCache } from './state';
import { buildEmbeddedReturns } from '@23-street/risk-core/math/stats';
import { buildCorrMatrix } from '@23-street/risk-core/math/correlation';
import { normalizeReturns } from './normalize-returns';
import type { SessionStore } from '../sessionstore/contract';

export interface StartSimOpts {
  /** Raw seed input ('' or value). */
  seedInput?: string | number;
  /** Historical daily log-return lookup. Defaults to `() => null`. */
  getLogReturns?: (ticker: string) => number[] | null;
}

export type StartSimResult =
  | { ok: true; seed: number }
  | { ok: false; error: string; message: string };

/**
 * Start the simulation on a session whose `positions` + `params` have already
 * been populated by the caller (see control surface, plan 08-05).
 */
export function startSim(
  sessionStore: SessionStore,
  sessionId: string,
  { seedInput = '', getLogReturns }: StartSimOpts = {},
): StartSimResult {
  // Snapshot current positions + params (caller has populated them).
  const snap = sessionStore.getSession(sessionId);
  const positions: any[] = snap.positions ?? [];
  const params: any = snap.params ?? {};

  if (positions.length === 0) {
    return {
      ok: false,
      error: 'NO_POSITIONS',
      message: 'Add at least one position before running.',
    };
  }

  // Backtest data guard — Beta-6 line 5266.
  let btMaxDays = 0;
  let btDates: string[] = [];
  if (params.simMode === 'backtest') {
    const check = checkBacktestData(positions);
    if (!check.ok) {
      return { ok: false, error: 'INSUFFICIENT_BACKTEST_DATA', message: check.reason };
    }
    btMaxDays = check.maxDays;
    btDates = buildBacktestDates(positions, btMaxDays);
  }

  // Compute starting MV.
  let startEquityMV = 0;
  for (const p of positions) startEquityMV += p.entryPrice * p.shares;
  const startTotalMV = startEquityMV + (params.cash ?? 0);

  // Activate seeded PRNG before any randomness is consumed below.
  const seed = normalizeSeed(seedInput);
  activateSeed(seed);

  // Resolve each position's historical returns ONCE, then use the same series for
  // BOTH the correlation matrix and the csvReturns repopulation below (so a
  // position never uses one series for correlation and another for histVaR).
  // Precedence: a CALLER-SUPPLIED series (a custom CSV upload, which the frontend
  // still ships) wins over the by-ticker market-data lookup; ticker-fetched
  // positions ship nothing and are reconstructed from the lookup.
  const lookup = getLogReturns ?? ((): number[] | null => null);
  const resolvedReturns = positions.map(
    (p: any) => normalizeReturns(p.csvReturns) ?? lookup(p.ticker),
  );
  const corrMatrix = buildCorrMatrix(
    positions,
    (_ticker: string, i: number) => resolvedReturns[i],
    params.rho ?? 0.3,
  );

  // Embedded fat-tail returns sample (used by historical-sim VaR fallback).
  const embeddedReturns = buildEmbeddedReturns();

  // Pre-generate day 0 bridge tick returns for backtest.
  let btTickReturns: Float64Array | null = null;
  if (params.simMode === 'backtest') {
    btTickReturns = pregenBacktestDay(positions, 0, ticksPerDay(params.tickSize));
  }

  // Apply the full sim-start state in one transaction.
  sessionStore.withSession(sessionId, (draft) => {
    const { sim, params: p, cache } = draft;

    // Repopulate per-position historical returns from the resolved series so
    // histVaR (compute/var.ts) keeps its real per-position scenario input —
    // `csv[s % csv.length]` — even though the frontend no longer ships
    // ticker-fetched csvReturns in the /params request body. `resolvedReturns[i]`
    // is the custom CSV upload when present, else the by-ticker fetch; null
    // (backtest mode, or a failed fetch with no upload) leaves any existing
    // caller series in place.
    const dp = draft.positions as any[];
    for (let i = 0; i < dp.length; i++) {
      const r = resolvedReturns[i];
      if (r && r.length > 0) dp[i].csvReturns = r;
    }

    sim.running = true;
    sim.paused = false;
    sim.tick = 0;
    sim.day = 1;
    sim.week = 1;
    sim.dayInWeek = 1;
    sim.seed = seed;

    // Per-position arrays — initial values mirror entry prices.
    sim.prices = positions.map((pp: any) => pp.entryPrice);
    sim.openPrices = positions.map((pp: any) => pp.entryPrice);
    sim.allTimePrices = positions.map((pp: any) => pp.entryPrice);
    sim.dailyHigh = positions.map((pp: any) => pp.entryPrice);
    sim.dailyLow = positions.map((pp: any) => pp.entryPrice);
    sim.prevDayPrices = positions.map((pp: any) => pp.entryPrice);

    // MV bookkeeping
    sim.peakMV = startEquityMV;
    sim.openMV = startEquityMV;
    sim.dayOpenTotalMV = startTotalMV;
    sim.capitalChangedToday = 0;
    sim.initialCapital = startTotalMV;
    sim.dailyHighMV = startTotalMV;
    sim.dailyLowMV = startTotalMV;

    // OHLC
    sim.ohlcDays = { x: [], open: [], high: [], low: [], close: [] };
    sim.ohlcTicks = { x: [], open: [], high: [], low: [], close: [] };

    // Logs + alerts (cleared at sim start, not reset)
    sim.portLog = [];
    sim.alertFlags = {};
    sim.alertedToday = {};

    // Credit dashboard state (10.2 / 10.4)
    sim.smoothedCredit = null;
    sim.loanUtil = 0;
    sim.prevDayUtil = 0;
    sim.clAckSnapshot = null;
    sim.clDayOpenCredit = null;
    sim.clAckWarnedToday = false;
    sim.clDayWarnedToday = false;

    // Per-position rolling state (12d.4 / 12d.5)
    sim.dailyLogReturns = positions.map(() => []);
    sim.concTier = positions.map(() => null);
    sim.volTier = positions.map(() => null);

    // Benchmark — Beta-6 line 5862 initialised benchPrice inside initChart()
    // (a chart-side function). The refactor lifts it here so the engine's
    // per-tick step actually fires regardless of chart-component mount state.
    sim.benchPrice = startTotalMV;
    sim.benchPath = [];
    sim.benchDailyLogReturns = [];
    sim.benchPrevDayClose = null;

    // Daily streaming rows (12c)
    sim.dailyRows = [];

    // Backtest state
    sim.btDayIdx = 0;
    sim.btMaxDays = btMaxDays;
    sim.btTickReturns = btTickReturns;
    sim.btDates = btDates;

    // Caches
    cache.mv = startTotalMV;
    cache.equityMV = startEquityMV;
    cache.pVar99 = null;
    cache.pVar99pct = null;
    cache.pES99pct = null;
    cache.haircut10d = null;
    cache.embeddedReturns = embeddedReturns;

    // Correlation matrix on params (Beta-6 stores it there).
    p.corrMatrix = corrMatrix;
  });

  // Lifecycle frame — direct emit, bypasses ring buffer.
  sessionStore.emit(sessionId, 'lifecycle', { event: 'started', seed });

  return { ok: true, seed };
}

/** Pause — Beta-6 line 5376. */
export function pauseSim(sessionStore: SessionStore, sessionId: string): void {
  sessionStore.withSession(sessionId, (draft) => {
    draft.sim.running = false;
    draft.sim.paused = true;
  });
  sessionStore.emit(sessionId, 'lifecycle', { event: 'paused' });
}

/** Resume — Beta-6 line 5384. */
export function resumeSim(sessionStore: SessionStore, sessionId: string): void {
  sessionStore.withSession(sessionId, (draft) => {
    draft.sim.running = true;
    draft.sim.paused = false;
  });
  sessionStore.emit(sessionId, 'lifecycle', { event: 'resumed' });
}

/** Stop — Beta-6 line 5392. Used by backtest completion + crash trap + user halt. */
export function stopSim(sessionStore: SessionStore, sessionId: string): void {
  sessionStore.withSession(sessionId, (draft) => {
    draft.sim.running = false;
    draft.sim.paused = false;
  });
  sessionStore.emit(sessionId, 'lifecycle', { event: 'stopped' });
}

/**
 * Full reset — Beta-6 resetSim (line 5464).
 *
 * - Resets `sim.*` to a fresh shape (via `buildInitialSim()`).
 * - Zeroes capital tracking on `params` + restores UI param defaults.
 * - Resets `cache.*` to fresh shape, but preserves `cache.varHorizon`
 *   (Beta-6 line 5560 — user UI choice survives sim reset).
 * - Restores the unseeded PRNG (Math.random) via `deactivateSeed()`.
 *
 * Does NOT touch `positions` — that's owned by the user's setup, preserved
 * across resets so the same portfolio can be re-run from scratch.
 */
export function resetSim(sessionStore: SessionStore, sessionId: string): void {
  sessionStore.withSession(sessionId, (draft) => {
    // Preserve cache.varHorizon (Beta-6 line 5560).
    const preservedHorizon = draft.cache?.varHorizon ?? 1;

    // Sim slice → fresh.
    draft.sim = buildInitialSim();

    // Cache slice → fresh, then re-apply preserved fields.
    draft.cache = buildInitialCache();
    draft.cache.varHorizon = preservedHorizon;

    // Params: zero capital + cumulative counters; restore UI defaults
    // (Beta-6 lines 5519-5524). Other params (rho, ltv, speed, tickSize,
    // lambda, muJ, sigJ, histLookback, rfr, simMode) are PRESERVED.
    draft.params.cash = 0;
    draft.params.capitalAdded = 0;
    draft.params.capitalWithdrawn = 0;
    draft.params.realizedPnL = 0;

    draft.params.chartMode = 'line';
    draft.params.benchmarkOn = false;
    draft.params.benchMu = 0.08;
    draft.params.benchSigma = 0.16;
    draft.params.benchTicker = 'SPY';
    draft.params.corrMatrix = null;
  });

  // Restore Math.random as the active PRNG.
  deactivateSeed();

  // Lifecycle frame.
  sessionStore.emit(sessionId, 'lifecycle', { event: 'reset' });
}
