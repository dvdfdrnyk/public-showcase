// Backtest mode — replays historical CSV/Yahoo daily log returns by generating
// `ticksPerDay` Brownian-bridge noise increments per day and pinning the day's
// terminal log-return to the observed historical close.
//
// 1:1 port of `4. Code/risk-engine/backend/src/sim/backtest.js` (Phase 8 engine
// lift). Beta 6 source: lines 5677-5703 (_btPregenDay), 5266-5272 (data guard),
// 5358 (buildBacktestDates).

import { randN01 } from '@23-street/risk-core/math/prng';

export interface BacktestPosition {
  vol?: number;
  csvReturns?: Float64Array | number[] | null;
  csvTimestamps?: number[];
}

/**
 * Pre-generate a day's worth of per-tick log-return increments for backtest
 * mode. Result is a flat Float64Array of length `n × ticksPerDay`, indexed
 * row-major: `out[i * ticksPerDay + k]` = position i's log return at tick k.
 */
export function pregenBacktestDay(
  positions: BacktestPosition[],
  btDayIdx: number,
  tpd: number,
): Float64Array {
  const n = positions.length;
  const dt = 1 / (tpd * 252);
  const out = new Float64Array(n * tpd);

  for (let i = 0; i < n; i++) {
    const pos = positions[i];
    const dayLogRet = pos.csvReturns?.[btDayIdx] ?? 0;
    const sigTick = (pos.vol ?? 0) * Math.sqrt(dt);
    const offset = i * tpd;

    // 1. Draw intraday increments and sum.
    let diffTotal = 0;
    for (let k = 0; k < tpd; k++) {
      const z = sigTick * randN01();
      out[offset + k] = z;
      diffTotal += z;
    }
    // 2. Drift correction so the day terminates exactly at dayLogRet.
    const driftPerTick = (dayLogRet - diffTotal) / tpd;
    for (let k = 0; k < tpd; k++) out[offset + k] += driftPerTick;
  }

  return out;
}

/**
 * Backtest pre-flight check — Beta-6 line 5266. The minimum CSV-returns length
 * across all positions must be ≥5 days for backtest mode to be runnable.
 */
export function checkBacktestData(
  positions: BacktestPosition[],
): { ok: true; maxDays: number } | { ok: false; reason: string } {
  if (positions.length === 0) {
    return { ok: false, reason: 'No positions configured.' };
  }
  const lengths = positions.map((p) => p.csvReturns?.length ?? 0);
  const minDays = Math.min(...lengths);
  if (minDays < 5) {
    return {
      ok: false,
      reason: 'Fetch historical data for all positions before running backtest.',
    };
  }
  return { ok: true, maxDays: minDays };
}

/**
 * Build the canonical date sequence for a backtest run — Beta-6 line 5358.
 * Picks the position with the *fewest* csvReturns (so we don't run off the end
 * of any series) and returns ISO date strings for the first `maxDays`.
 */
export function buildBacktestDates(positions: BacktestPosition[], maxDays: number): string[] {
  if (positions.length === 0) return [];
  const canonPos = positions.reduce((a, b) =>
    (a.csvReturns?.length ?? 0) <= (b.csvReturns?.length ?? 0) ? a : b,
  );
  const stamps = canonPos.csvTimestamps ?? [];
  const pad = (v: number) => String(v).padStart(2, '0');
  return stamps.slice(0, maxDays).map((ts) => {
    const d = new Date(ts * 1000);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  });
}
