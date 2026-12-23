// Thin REST client for portfolio generation + reference data.
// Maps to backend `/api/portfolio/*` (singular) routes — the plural
// `/api/portfolios` client lives in `./portfolios.js` for saved-portfolio
// CRUD.
//
// Added 2026-05-18 as part of slice A.2.5 of the risk-engine-rewire plan.

import { apiGet, apiPost } from './client.js';

// ── REFERENCE DATA ───────────────────────────────────────────────────────

/** Fetch the full preset library. */
export function fetchLibrary() {
  return apiGet('/portfolio/library').then(r => r.library);
}

/** Fetch the sector → ticker pool used by the Generate modal. */
export function fetchSectors() {
  return apiGet('/portfolio/sectors').then(r => r.sectors);
}

/** Fetch the ticker → company name dictionary. */
export function fetchCompanyNames() {
  return apiGet('/portfolio/company-names').then(r => r.names);
}

/** Fetch the sector for a single ticker. */
export function fetchSectorForTicker(ticker) {
  return apiGet(`/portfolio/sector/${encodeURIComponent(ticker)}`).then(r => r.sector);
}

// ── GENERATION ───────────────────────────────────────────────────────────

/**
 * Backend-driven ticker generation. Mirrors the old synchronous
 * `generateTickers(T, filteredPool, existingTickerSet)` signature but
 * returns a Promise.
 *
 * @param {number} T
 * @param {Array<{sector:string, tickers:Array<{ticker:string}>}>} filteredPool
 * @param {Iterable<string>} existingTickerSet
 * @returns {Promise<{selected: Array<{ticker:string, sector:string}>, swapLog: Array<object>}>}
 */
export function generateTickers(T, filteredPool, existingTickerSet = new Set()) {
  const existingTickers = Array.from(existingTickerSet);
  return apiPost('/portfolio/generate-tickers', {
    T,
    filteredPool,
    existingTickers,
  });
}

/**
 * Backend-driven weighting. Mirrors `generateWeights(positions, GMV)` but
 * returns a Promise.
 *
 * Strips positions down to `{ fetchedPrice }` before sending — the
 * algorithm doesn't read any other field, and stripping keeps payload
 * size small + avoids accidentally shipping store-shaped objects.
 *
 * @param {Array<{fetchedPrice:number}>} positions
 * @param {number} GMV
 * @returns {Promise<{weights:number[], shares:number[], actualGMV:number}>}
 */
export function generateWeights(positions, GMV) {
  const minPositions = positions.map(p => ({ fetchedPrice: p.fetchedPrice }));
  return apiPost('/portfolio/generate-weights', {
    positions: minPositions,
    GMV,
  });
}
