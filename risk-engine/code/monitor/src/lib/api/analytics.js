// Thin REST client for analytics endpoints.
//
// Added 2026-05-18 as part of slice A.4a of the risk-engine-rewire plan.
// Extended 2026-05-22 in slice D.3a — adds correlation-heatmap + sens-table
// helpers for the on-demand cards that don't have natural per-tick or
// day_boundary triggers. perfMetrics + concentration + varTermScaling are
// covered by backend listener writes to cache.* and don't need POST helpers
// here; SBLOC util stays as-is from A.4a.

import { apiPost } from './client.js';
import { stripTickerReturns } from '../portfolio/returnsTransport.js';

/**
 * Backend-driven SBLOC utilization compute. Mirrors the frontend
 * `computeSBLOCUtil({...})` signature but returns a Promise.
 *
 * @param {object} input
 * @param {number} input.outstanding
 * @param {number} input.ratePct
 * @param {number|null} input.portfolioMV
 * @param {number|null} input.haircut10d
 * @param {number} input.cash
 * @param {number|null} input.smoothedCredit
 * @returns {Promise<object>} the computeSBLOCUtil result shape
 */
export function computeSBLOCUtilRemote({ outstanding, ratePct, portfolioMV, haircut10d, cash, smoothedCredit }) {
  return apiPost('/analytics/sbloc-util', {
    outstanding,
    ratePct,
    portfolioMV: portfolioMV ?? null,
    haircut10d:  haircut10d  ?? null,
    cash,
    smoothedCredit: smoothedCredit ?? null,
  });
}

/**
 * Backend-driven correlation-heatmap compute. Card calls this on positions /
 * corrMatrix / rho change. Resolves to the heatmap-data shape used by the
 * CorrHeatmapCard's render path.
 *
 * @param {object} input
 * @param {Array<{ticker?:string}>} input.positions
 * @param {{corrMatrix:(number[][]|null), rho:number, histLookback?:string}} input.params
 * @returns {Promise<object>} computeCorrHeatmapData result
 */
export function computeCorrHeatmapDataRemote({ positions, params }) {
  return apiPost('/analytics/correlation', {
    // The backend rebuilds the correlation matrix server-side when no explicit
    // corrMatrix is supplied: ticker-fetched returns are reconstructed by ticker
    // (so they're stripped here), while CUSTOM CSV-uploaded returns are preserved
    // and shipped (stripTickerReturns) so the heatmap honors them.
    positions: stripTickerReturns(positions),
    params: {
      corrMatrix: params?.corrMatrix ?? null,
      rho: params?.rho ?? 0,
      // Forwarded so the server-side rebuild fetches at the user's lookback (Fix #6);
      // omitted → backend defaults to 2y.
      ...(params?.histLookback ? { histLookback: params.histLookback } : {}),
    },
  });
}

/**
 * Backend-driven sensitivity-table compute. Card calls this on equity-MV /
 * cash / haircut / blendedLTV / prevDayUtil change to refresh the +/- band
 * around current state.
 *
 * @param {object} input
 * @param {number} input.equityMV
 * @param {number} input.cash
 * @param {number|null} input.haircut10d
 * @param {number|null} input.blendedLTV
 * @param {number|null} [input.prevDayUtil]
 * @returns {Promise<{rows:object[]}>} computeSensTableRows result
 */
export function computeSensTableRowsRemote({ equityMV, cash, haircut10d, blendedLTV, prevDayUtil }) {
  return apiPost('/analytics/sens-table', {
    equityMV,
    cash,
    haircut10d: haircut10d ?? null,
    blendedLTV: blendedLTV ?? null,
    prevDayUtil: prevDayUtil ?? null,
  });
}
