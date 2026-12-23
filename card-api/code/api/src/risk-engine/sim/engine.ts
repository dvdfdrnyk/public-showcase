// Simulation engine — tick orchestrator + day boundary.
//
// 1:1 port of `4. Code/risk-engine/backend/src/sim/engine.js` (Phase 8 engine
// lift). Itself a port of Beta-6 lines 5909-6079 (tick), 6082-6197 (advanceDay),
// 6021 (cadence map).
//
// Architecture note: the producer body mutates the SessionStore session state
// inside `withSession(id, (draft, recordEvent) => {...})`. Listener consumers
// (risk / analytics / portfolio) receive payloads already detached from the
// draft proxy graph, so the "Cannot perform 'get' on a proxy that has been
// revoked" bug class is structurally avoided (design rule: don't capture
// immer draft references for use after setState).
//
// Crash policy (Phase C.2a Q7): on exception, emit an `error` frame via the
// SessionStore emitter then rethrow so the driver loop can stop the sim. The
// engine reports; the driver decides.
//
// Known limitation: the PRNG holds module-level state, so concurrent runTick
// calls across sessions in the same process break per-session seeded
// determinism. Phase B Decision 3 accepted single-process / single-active-
// session scope.

import { current } from 'immer';

import { stepPrices } from './prices';
import { pregenBacktestDay } from './backtest';
import { randN01, rng } from '@23-street/risk-core/math/prng';
import { blendedVol } from '@23-street/risk-core/math/volatility';
import type { SessionStore } from '../sessionstore/contract';

// ── TIMING CONSTANTS ─────────────────────────────────────────────────────
const TICKS_PER_DAY_1MIN = 390; // 9:30 → 16:00 in 1-minute ticks
const TICKS_PER_DAY_5SEC = 4680; // 9:30 → 16:00 in 5-second ticks
const TRADING_DAYS_PER_YEAR = 252;
const DAYS_PER_WEEK = 5;

// Cadence map — Beta-6 line 6021. Inverse of speed multiplier (ms per tick).
const SPEED_MS: Record<number, number> = {
  1: 1000,
  2: 500,
  5: 200,
  10: 100,
  20: 50,
  50: 20,
  100: 10,
};

/** Ticks per day for a given tick-size setting (1-min or 5-sec). */
export const ticksPerDay = (tickSize: number): number =>
  tickSize === 5 ? TICKS_PER_DAY_5SEC : TICKS_PER_DAY_1MIN;

/**
 * Wall-clock millis between ticks at a given speed multiplier. The speed comes
 * from a request body (`params.speed`), so only the table's own entries count:
 * a plain index would hand back inherited members for keys such as
 * "constructor", and a non-number delay makes setInterval fire every 1 ms.
 */
export const speedToMs = (speed: number): number =>
  Object.prototype.hasOwnProperty.call(SPEED_MS, speed) ? SPEED_MS[speed] : 1000;

/**
 * Speed-adaptive cadence for VaR + credit recomputation. Targets ~1 update
 * per wall-clock second regardless of the simulation speed multiplier.
 * Beta-6 line 6021.
 */
export const varCadence = (speed: number): number =>
  Math.max(1, Math.round(1000 / speedToMs(speed)));

// ── TICK ───────────────────────────────────────────────────────────────────

/**
 * Run one simulation tick against a session. Bumps `sim.tick`, steps prices,
 * updates MV/peak/daily-hi-lo, records OHLC/benchmark points, and queues a
 * `tick` frame. If the tick crosses the day boundary, also calls runDayBoundary.
 */
export function runTick(sessionStore: SessionStore, sessionId: string): void {
  let postTick: { didFire: boolean; tick?: number; tpd?: number; week?: number; dayInWeek?: number } | null =
    null; // captured from inside the producer; primitives only

  try {
    sessionStore.withSession(sessionId, (draft, recordEvent) => {
      const { sim, params, positions, cache } = draft;
      if (!sim.running || positions.length === 0) {
        postTick = { didFire: false };
        return;
      }

      const n = positions.length;
      const tpd = ticksPerDay(params.tickSize);
      const dt = 1 / (tpd * TRADING_DAYS_PER_YEAR);

      // 1. Step prices ----------------------------------------------------
      if (params.simMode === 'backtest' && sim.btTickReturns) {
        for (let i = 0; i < n; i++) {
          const r = sim.btTickReturns[i * tpd + sim.tick] ?? 0;
          sim.prices[i] = sim.prices[i] * Math.exp(r);
        }
      } else {
        sim.prices = stepPrices(sim.prices, n, dt, params, positions);
      }

      // 2. Step benchmark (always advances if a price exists) -------------
      if (sim.benchPrice != null) {
        const r =
          (params.benchMu - 0.5 * params.benchSigma * params.benchSigma) * dt +
          params.benchSigma * Math.sqrt(dt) * randN01();
        sim.benchPrice *= Math.exp(r);
      }

      // 3. Per-position daily hi/lo --------------------------------------
      for (let i = 0; i < n; i++) {
        if (sim.prices[i] > sim.dailyHigh[i]) sim.dailyHigh[i] = sim.prices[i];
        if (sim.prices[i] < sim.dailyLow[i]) sim.dailyLow[i] = sim.prices[i];
      }

      // 4. Portfolio MV --------------------------------------------------
      let equityMV = 0;
      for (let i = 0; i < n; i++) equityMV += sim.prices[i] * positions[i].shares;
      const mv = equityMV + params.cash;
      cache.mv = mv;
      cache.equityMV = equityMV;

      // 5. Peak + total MV hi/lo (for OHLC) ------------------------------
      if (equityMV > sim.peakMV) sim.peakMV = equityMV;
      if (mv > sim.dailyHighMV) sim.dailyHighMV = mv;
      if (mv < sim.dailyLowMV) sim.dailyLowMV = mv;

      // 6. Chart x-coordinate within the 5-day fixed window --------------
      const xIdx = (sim.dayInWeek - 1) * tpd + sim.tick;

      // Benchmark path always accumulates — visibility is a chart concern.
      if (sim.benchPrice != null) {
        sim.benchPath.push({ x: xIdx, y: sim.benchPrice });
      }

      // OHLC tick buffer (only when chart is in OHLC mode).
      if (params.chartMode === 'ohlc') {
        sim.ohlcTicks.x.push(xIdx);
        sim.ohlcTicks.open.push(sim.openMV + params.cash);
        sim.ohlcTicks.high.push(sim.dailyHighMV);
        sim.ohlcTicks.low.push(sim.dailyLowMV);
        sim.ohlcTicks.close.push(mv);
      }

      // 7. Advance tick counter (day-boundary check happens after withSession)
      sim.tick++;
      const completedTick = sim.tick; // 1-based within day; same semantics as frontend

      // 7b. tickLog accumulator (Beta-6 line 6003). Append-only with a rolling
      //     10 000-tick cap. Carry-forward fields (_lastEffCollRaw etc.) are
      //     written by the credit listener at its own cadence — intermediate
      //     ticks copy the last value. `varUpdated` flips true on the most
      //     recent row at day-close (see log.lockPortLogDay).
      sim.tickLog.push({
        week: sim.week,
        day: sim.dayInWeek,
        tick: completedTick,
        prices: Object.fromEntries(positions.map((p: any, i: number) => [p._id, sim.prices[i]])),
        shares: Object.fromEntries(positions.map((p: any) => [p._id, p.shares])),
        portfolioMV: mv,
        effCollRaw: sim._lastEffCollRaw ?? null,
        effCollSmoothed: sim._lastEffCollSm ?? null,
        creditRaw: sim._lastCreditRaw ?? null,
        creditSmoothed: sim.smoothedCredit ?? null,
        varP99: cache.pVar99pct ?? null,
        varUpdated: false,
      });
      if (sim.tickLog.length > 10500) sim.tickLog.splice(0, 500);

      // Capture post-tick primitives for the after-commit day-boundary check.
      postTick = {
        didFire: true,
        tick: completedTick,
        tpd,
        week: sim.week,
        dayInWeek: sim.dayInWeek,
      };

      // Tick frame — Q5 mixed: engine-produced primitives + params snapshot
      // (params is non-primitive; use immer current() so the listener sees a
      // plain-JS object detached from the soon-to-be-revoked draft proxy).
      const tickFrame = {
        mv,
        equityMV,
        xIdx,
        tick: completedTick - 1, // listener-facing: tick that JUST processed (Beta-6 semantics)
        tpd,
        params: current(params),
        prices: sim.prices.slice(),
      };
      recordEvent('tick', tickFrame, `${sim.week}-${sim.dayInWeek}-${completedTick}`);
    });
  } catch (err: any) {
    // Q7: emit `error` frame, then rethrow so the driver loop can stop the sim.
    try {
      sessionStore.emit(sessionId, 'error', {
        code: err.code || 'TICK_CRASH',
        message: err.message,
        snapshot: null,
      });
    } catch {
      // Session may already be evicted (unlikely but defensive).
    }
    throw err;
  }

  // Day boundary check happens AFTER the withSession commit so its own producer
  // operates on freshly-committed state (matches the frontend pattern).
  const pt = postTick as { didFire: boolean; tick?: number; tpd?: number } | null;
  if (pt?.didFire && pt.tick! >= pt.tpd!) {
    runDayBoundary(sessionStore, sessionId);
  }
}

// ── DAY BOUNDARY ───────────────────────────────────────────────────────────

/**
 * Run the day-end transition. Beta-6 advanceDay (line 6082).
 *
 * Pure state transitions only. Day-boundary listeners (port log, perf metrics,
 * etc.) receive the full `closing` snapshot in the frame payload so they can
 * compute against pre-mutation values without re-fetching.
 */
export function runDayBoundary(sessionStore: SessionStore, sessionId: string): void {
  try {
    sessionStore.withSession(sessionId, (draft, recordEvent) => {
      const { sim, params, positions } = draft;

      // 1. Compute close-of-day MV ----------------------------------------
      let closeEquityMV = 0;
      for (let i = 0; i < positions.length; i++) {
        closeEquityMV += sim.prices[i] * positions[i].shares;
      }
      const closeMV = closeEquityMV + params.cash;
      const closingDayLbl = `Wk${sim.week}·D${sim.dayInWeek}`; // Beta-6 line 6088

      // Snapshot every closing-day value that day-boundary listeners (port log,
      // perf metrics, etc.) will need, BEFORE the mutations below overwrite
      // them. Beta-6 calls lockPortLogDay before resetting these arrays — we
      // instead pass the snapshot through the day_boundary frame.
      const closing = {
        prices: sim.prices.slice(),
        prevDayPrices: sim.prevDayPrices.slice(),
        dailyHigh: sim.dailyHigh.slice(),
        dailyLow: sim.dailyLow.slice(),
        openMV: sim.openMV,
        dayOpenTotalMV: sim.dayOpenTotalMV,
        dailyHighMV: sim.dailyHighMV,
        dailyLowMV: sim.dailyLowMV,
        week: sim.week,
        dayInWeek: sim.dayInWeek,
      };

      // 2. Benchmark daily log return ------------------------------------
      if (sim.benchPrice != null && sim.benchPrevDayClose != null) {
        sim.benchDailyLogReturns.push(Math.log(sim.benchPrice / sim.benchPrevDayClose));
      }
      sim.benchPrevDayClose = sim.benchPrice;

      // 3. Backtest day advance + exhaustion check (Beta-6 line 6097) -----
      let backtestComplete = false;
      if (params.simMode === 'backtest') {
        sim.btDayIdx++;
        if (sim.btDayIdx >= sim.btMaxDays) {
          backtestComplete = true;
          sim.running = false;
          sim.paused = false;
          const completionFrame = {
            closingDayLbl,
            closeMV,
            closeEquityMV,
            closing,
            backtestComplete: true,
            weekReset: false,
            week: sim.week,
            dayInWeek: sim.dayInWeek,
            params: current(params),
          };
          recordEvent('day_boundary', completionFrame, `${sim.week}-${sim.dayInWeek}-boundary`);
          return; // skip remainder — sim cleanly stopped
        }
        // Pre-generate next day's bridge tick returns.
        sim.btTickReturns = pregenBacktestDay(positions, sim.btDayIdx, ticksPerDay(params.tickSize));
      }

      // 4. Reset tick counter, advance day fields -------------------------
      sim.tick = 0;
      sim.day++;
      sim.dayInWeek++;

      // 5. Per-position rolling daily log returns + blended vol -----------
      //    Beta-6 line 6109: must run BEFORE prevDayPrices is overwritten.
      if (sim.dailyLogReturns) {
        for (let i = 0; i < positions.length; i++) {
          const prevPx = sim.prevDayPrices[i] || positions[i].entryPrice;
          if (prevPx > 0 && sim.prices[i] > 0) {
            sim.dailyLogReturns[i].push(Math.log(sim.prices[i] / prevPx));
          }
          // Cache blended vol on the position for downstream consumers.
          positions[i].blendedVol = blendedVol(positions[i].vol, sim.dailyLogReturns[i]);
        }
      }

      // 6. Loan utilisation random walk (Beta-6 12d.3, line 6121) ---------
      //    σ_day ~ U(1.5%, 2.5%); step ~ N(0, σ_day²); bounded [0, 1].
      //    NB: uses module-level rng() — single-session determinism only.
      {
        const sigma = 0.015 + rng() * 0.01;
        const step = sigma * randN01();
        sim.loanUtil = Math.max(0, Math.min(1, (sim.loanUtil || 0) + step));
        sim.prevDayUtil = sim.loanUtil;
      }

      // 7. Carry today's prices forward -----------------------------------
      sim.prevDayPrices = sim.prices.slice();

      // 8. OHLC: commit completed day as a single candle ------------------
      const tpd = ticksPerDay(params.tickSize);
      if (params.chartMode === 'ohlc') {
        const dayMidX = (sim.dayInWeek - 2) * tpd + Math.floor(tpd / 2);
        sim.ohlcDays.x.push(dayMidX);
        sim.ohlcDays.open.push(sim.openMV + params.cash);
        sim.ohlcDays.high.push(sim.dailyHighMV);
        sim.ohlcDays.low.push(sim.dailyLowMV);
        sim.ohlcDays.close.push(closeMV);
        sim.ohlcTicks = { x: [], open: [], high: [], low: [], close: [] };
      }

      // 9. New-day initialisation -----------------------------------------
      sim.openPrices = sim.prices.slice();
      sim.dailyHigh = sim.prices.slice();
      sim.dailyLow = sim.prices.slice();
      let openEquityMV = 0;
      for (let i = 0; i < positions.length; i++) {
        openEquityMV += sim.prices[i] * positions[i].shares;
      }
      sim.openMV = openEquityMV;
      const dayOpenTotalMV = openEquityMV + params.cash;
      sim.dailyHighMV = dayOpenTotalMV;
      sim.dailyLowMV = dayOpenTotalMV;
      sim.dayOpenTotalMV = dayOpenTotalMV;
      sim.capitalChangedToday = 0;

      // 10. Reset daily alert cooldowns + credit-limit warning flags -----
      sim.alertedToday = {};
      sim.clDayOpenCredit = sim.smoothedCredit;
      sim.clAckWarnedToday = false;
      sim.clDayWarnedToday = false;

      // 11. Week reset (Beta-6 line 6156) --------------------------------
      let weekReset = false;
      if (sim.dayInWeek > DAYS_PER_WEEK) {
        sim.week++;
        sim.dayInWeek = 1;
        sim.ohlcDays = { x: [], open: [], high: [], low: [], close: [] };
        sim.ohlcTicks = { x: [], open: [], high: [], low: [], close: [] };
        sim.benchPath = [];
        sim.mvPath = [];
        sim.creditPath = [];
        weekReset = true;
      }

      const dayFrame = {
        closingDayLbl,
        closeMV,
        closeEquityMV,
        closing,
        backtestComplete,
        weekReset,
        week: sim.week,
        dayInWeek: sim.dayInWeek,
        params: current(params),
      };
      recordEvent('day_boundary', dayFrame, `${closing.week}-${closing.dayInWeek}-boundary`);
    });
  } catch (err: any) {
    try {
      sessionStore.emit(sessionId, 'error', {
        code: err.code || 'DAY_BOUNDARY_CRASH',
        message: err.message,
        snapshot: null,
      });
    } catch {
      /* session evicted */
    }
    throw err;
  }
}
