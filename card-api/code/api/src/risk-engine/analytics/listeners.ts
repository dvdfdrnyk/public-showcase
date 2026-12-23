// Analytics listener wiring — registers the per-tick concentration handler +
// the day_boundary perf-metrics handler on the session emitter.
//
// 1:1 port of `4. Code/risk-engine/backend/src/analytics/listeners.js` (Phase 8
// engine lift, Express slices C.5b + D.3a). The tick handler runs
// updateConcentration at the same varCadence as the risk listener; the
// day_boundary handler writes cache.perfMetrics from sim.dailyRows.
//
// ATTACH ORDER: analytics attaches LAST (risk → portfolio → analytics),
// transcribed from `routes/sim.js:220-222` (the D.3a reorder). The reorder is
// load-bearing: risk's tick handler runs before analytics reads cache.pVar99;
// portfolio's lockPortLogDay writes dailyRows before analytics' day_boundary
// handler reads them. The single attach site (sim/attach-listeners.ts) is the
// authority.

import { updateConcentration } from './concentration';
import { computePerfMetrics } from './perfMetrics';
import { varCadence } from '../sim/engine';
import { SessionNotFoundError, type SessionStore } from '../sessionstore/contract';

/**
 * Wire the analytics module's tick + day_boundary handlers to the named session
 * emitter. Returns a detach function.
 */
export function attachAnalyticsListeners(store: SessionStore, sessionId: string): () => void {
  const cleanups: Array<() => void> = [];

  cleanups.push(
    store.on(sessionId, 'tick', (entry: any) => {
      try {
        const { tick, mv, equityMV, params } = entry.data;
        // Same cadence gate as the risk listener.
        const cadence = varCadence(params.speed);
        if (equityMV > 0 && tick % cadence === 0) {
          updateConcentration(store, sessionId);

          // Accumulate the live running-max drawdown so the Analytics Drawdown
          // card's Max + Current Drawdown are MONOTONIC + LIVE and refresh per
          // cadence (~1Hz wall-clock) instead of only on day_boundary (Fix 4,
          // backport of e57adbb). CRITICAL: this samples the TOTAL portfolio MV
          // (`mv`, incl. cash) — the SAME series as `dailyRows[].portfolioMV`
          // (Beta-6 `closeMV`) and the Analytics underwater chart — and tracks a
          // DEDICATED live peak (`peakTotalMV`). Sampling the equity-MV series
          // (which feeds a DIFFERENT card, the Live Dashboard tile) was the
          // reported bug: the live currentDD and the day-close maxDD referenced
          // different series + peaks, so they disagreed and maxDD < currentDD
          // could occur. Both must ride one series.
          accumulateLiveDrawdown(store, sessionId, mv, tick, cadence);

          // Emit `conc_update` so the Concentration card refreshes per cadence.
          const snap = store.getSession(sessionId);
          store.emit(sessionId, 'conc_update', buildConcUpdatePayload(snap));
        }
      } catch (err) {
        if (err instanceof SessionNotFoundError) return;
        throw err;
      }
    }),
  );

  // D.3a — perfMetrics on day_boundary. Reads dailyRows written by portfolio's
  // lockPortLogDay (which runs earlier in the dispatch chain post-reorder).
  cleanups.push(
    store.on(sessionId, 'day_boundary', () => {
      try {
        const snap = store.getSession(sessionId);
        // Carry the session-accumulated live drawdown into the recompute so Max
        // + Current Drawdown stay MONOTONIC + LIVE across day boundaries (Fix 4,
        // backport of e57adbb):
        //   - priorMaxDD: never drops below the worst decline already observed
        //     this run (including intraday troughs the day-close series misses).
        //   - priorCurrentDD: the latest live current decline (measured over the
        //     same TOTAL-MV series as the day-close maxDD), so the recompute does
        //     NOT overwrite it with the day-close series currentDD — which
        //     references the day-close peak and can disagree with the live
        //     all-time-high. Preserves the maxDD >= currentDD invariant.
        const prior = snap.cache.perfMetrics;
        const priorMaxDD = prior?.maxDD ?? 0;
        const priorCurrentDD = prior?.currentDD ?? null;
        // Carry the live total-MV peak forward across the recompute so the next
        // live tick keeps measuring against the run's all-time-high.
        const priorPeakTotalMV = prior?.peakTotalMV ?? null;
        const metrics = computePerfMetrics(
          snap.sim.dailyRows,
          snap.params,
          snap.sim.benchDailyLogReturns,
          priorMaxDD,
          priorCurrentDD,
        );
        store.withSession(sessionId, (draft) => {
          if (metrics && priorPeakTotalMV != null) metrics.peakTotalMV = priorPeakTotalMV;
          // Day 1 closes with a single daily row, too few for the metric set
          // (null): keep the live accumulator so day 1's peak and trough carry
          // into Max Drawdown instead of being dropped.
          draft.cache.perfMetrics = metrics ?? prior;
        });

        // Emit `day_update` so per-day day-close state reaches the frontend
        // WITHOUT a full snapshot refetch. Background (2026-06-17 Fix 3, ported
        // from Express 236a8dc): the day_boundary frame the engine records
        // (sim/engine.ts runDayBoundary) is queued BEFORE the listener dispatch
        // chain runs, so it cannot carry the annual-performance paths — those
        // are pushed by portfolio's lockPortLogDay, which runs earlier in THIS
        // same dispatch (before analytics) but AFTER the engine already queued
        // the day_boundary frame. Result: sim.annualPortPath /
        // sim.annualCreditPath grew on the backend every simulated day but never
        // reached the store except on a lifecycle refetch, so the Live
        // Dashboard's Annual Performance + Credit Limit charts sat empty through
        // a live run. The cumulative `day` counter had the same problem
        // (AppHeader "Day N of 252" read a stale sim.day, which the day_boundary
        // frame also omits).
        //
        // This handler runs LAST in the day_boundary dispatch chain (attach
        // order risk → portfolio → analytics), so by now lockPortLogDay has
        // committed today's portLog row + annual points and we have just written
        // cache.perfMetrics. Re-read the snapshot and ship the day-close
        // sub-tree. Direct emit (bypasses the ring buffer, like conc_update /
        // var_update) — current state is recoverable from the next GET /:id
        // snapshot on reconnect, so it needn't be replayed.
        const after = store.getSession(sessionId);
        store.emit(sessionId, 'day_update', buildDayUpdatePayload(after));
      } catch (err) {
        if (err instanceof SessionNotFoundError) return;
        throw err;
      }
    }),
  );

  return () => {
    for (const fn of cleanups) fn();
  };
}

/**
 * Build the `day_update` SSE frame payload from a post-day-boundary session
 * snapshot. Carries the day-close sub-tree that lockPortLogDay (portfolio
 * listener, runs earlier in the same dispatch) + this analytics handler produce
 * but which the engine's day_boundary frame cannot include (it is queued before
 * the listener chain runs):
 *   - sim.annualPortPath / sim.annualCreditPath — the annual-performance series
 *     (Live Dashboard Annual Performance + Credit Limit charts).
 *   - sim.day / sim.week / sim.dayInWeek — cumulative + within-week counters
 *     (AppHeader "Day N of 252", MetricCards Sim-Day label).
 *   - sim.portLog — Historical Portfolio Log rows.
 *   - cache.perfMetrics — just-recomputed perf-metric set (Analytics tab).
 *
 * Additive / structure-locked, content-provisional; the frontend handler
 * Object.assigns the sim + cache sub-trees (matching var_update / conc_update).
 */
export function buildDayUpdatePayload(snap: any): any {
  const s = snap.sim;
  return {
    sim: {
      annualPortPath: s.annualPortPath,
      annualCreditPath: s.annualCreditPath,
      day: s.day,
      week: s.week,
      dayInWeek: s.dayInWeek,
      portLog: s.portLog,
    },
    cache: {
      perfMetrics: snap.cache.perfMetrics,
    },
  };
}

/**
 * Accumulate the live peak-to-trough drawdown into `cache.perfMetrics` on a
 * cadence tick (Fix 4, backport of e57adbb). Keeps Max + Current Drawdown
 * MONOTONIC + LIVE over a run and reflects intraday troughs the day-close
 * `dailyRows` series misses.
 *
 * Both metrics are measured over the TOTAL portfolio MV (`mv`, incl. cash) —
 * the SAME series as `dailyRows[].portfolioMV` (Beta-6 `closeMV`) and the
 * Analytics underwater chart. A dedicated live peak (`peakTotalMV`) is tracked
 * on `cache.perfMetrics` rather than reusing `sim.peakMV` (which is EQUITY-only
 * and drives the Live Dashboard tile, a different card). Sampling the wrong
 * series was the reported bug: the live `currentDD` (equity) and the day-close
 * `maxDD` (total) referenced different series + peaks, so they disagreed and
 * `maxDD < currentDD` occurred.
 *
 * `currentDD = (peakTotalMV - mv) / peakTotalMV`, a positive fraction; `maxDD =
 * max(priorMaxDD, currentDD)`, so `maxDD >= currentDD` holds at all times.
 *
 * Reset semantics: `resetSim` rebuilds cache fresh (perfMetrics = null), so the
 * accumulator is gone on reset. `startSim` does NOT null perfMetrics, so on the
 * FIRST cadence tick of a run (tick 0 of day 1) re-seed peakTotalMV from the
 * current `mv` and maxDD from the current (zero) drawdown rather than carrying
 * prior values — monotonic WITHIN a run, reset at each run start. `tick` is the
 * within-day tick (the engine resets `sim.tick` at every day boundary), so the
 * run start also needs `sim.day === 1`: gating on the tick alone re-seeded the
 * accumulator every simulated day, and Max Drawdown read 0.00% beside an
 * underwater chart several percent down. Pure over the deterministic engine
 * output (`mv`).
 */
function accumulateLiveDrawdown(
  store: SessionStore,
  sessionId: string,
  mv: number,
  tick: number,
  cadence: number,
): void {
  store.withSession(sessionId, (draft) => {
    if (!(mv > 0)) return;
    const isRunStart = draft.sim.day === 1 && tick < cadence;
    const prior = draft.cache.perfMetrics;

    // Live total-MV peak: re-seed at run start (or first sample), else carry the
    // run's all-time-high forward and raise it when `mv` makes a new high.
    const priorPeak = isRunStart || prior == null ? 0 : (prior.peakTotalMV ?? 0);
    const peakTotalMV = Math.max(priorPeak, mv);

    const currentDD = Math.max(0, (peakTotalMV - mv) / peakTotalMV);

    const priorMaxDD = isRunStart || prior == null ? 0 : (prior.maxDD ?? 0);
    const maxDD = Math.max(priorMaxDD, currentDD);

    if (prior == null) {
      // No day_boundary recompute yet — seed a minimal perfMetrics object
      // carrying just the drawdown fields. The first day_boundary recompute
      // overwrites it with the full metric set (folding maxDD + currentDD back
      // in, and preserving peakTotalMV).
      draft.cache.perfMetrics = { maxDD, currentDD, peakTotalMV, drawdownSeries: null };
    } else {
      prior.maxDD = maxDD;
      prior.currentDD = currentDD;
      prior.peakTotalMV = peakTotalMV;
    }
  });
}

/**
 * Build the `conc_update` SSE frame payload. Carries the concentration sub-tree
 * written by updateConcentration. Content-provisional; structure locked.
 */
function buildConcUpdatePayload(snap: any): any {
  const c = snap.cache;
  return {
    cache: {
      hhi: c.hhi,
      effectiveN: c.effectiveN,
      componentVaR: c.componentVaR,
      maxTicker: c.maxTicker,
      maxWeight: c.maxWeight,
      maxComponentVaR: c.maxComponentVaR,
    },
  };
}
