// Generate Portfolio support: company-name dictionary, sector pool derived
// from PORTFOLIO_LIBRARY, and the pure ticker/weight algorithms.
//
// Beta 6 source:
//   COMPANY_NAMES        — line 2608
//   GENERATION_POOL      — line 2655
//   _getSectorForTicker  — line 2665
//   _shuffle / _randInt  — lines 2674 / 2681
//   _nextPortfolioName   — line 2684
//   _generateTickers     — line 4256       (moved to backend in slice A.2.5;
//                                            this module's `generateTickers`
//                                            is now an async REST wrapper)
//   _generateWeights     — line 4329       (moved to backend in slice A.2.5;
//                                            async REST wrapper here)
//   _computeGeneratedVolRange — line 4370  (still client-side — depends on a
//                                            getLogReturns callback that
//                                            can't cross the network; future
//                                            slice may move once signature
//                                            is reshaped)
//
// Slice A.2.5 (2026-05-18) — moved the two algorithms (generateTickers +
// generateWeights) to backend/src/portfolio/generation.js + new endpoints
// POST /api/portfolio/generate-tickers and POST /api/portfolio/generate-
// weights. The COMPANY_NAMES + GENERATION_POOL + getSectorForTicker +
// shuffle + randInt + nextPortfolioName + peekNextPortfolioName +
// computeGeneratedVolRange surface stays here for now — data dictionaries
// and helpers used directly by UI rendering, plus the localStorage-bound
// portfolio-name counter and the callback-bound vol-range helper. A later
// slice can rewire COMPANY_NAMES + GENERATION_POOL to load from backend
// at app boot if we want a single source of truth.

import { PORTFOLIO_LIBRARY } from './presets.js';
import { portVol, portVolSubperiod } from '../utils/portVol.js';
import * as portfolioApi from '../api/portfolio.js';

// ── COMPANY NAMES (Beta 6 line 2608) ─────────────────────────────────────

export const COMPANY_NAMES = {
  PLTR:'Palantir Technologies', NET:'Cloudflare', SNOW:'Snowflake',
  DDOG:'Datadog', CRWD:'CrowdStrike',
  AAPL:'Apple Inc.', MSFT:'Microsoft Corp.', NVDA:'NVIDIA Corp.',
  GOOGL:'Alphabet Inc.', META:'Meta Platforms',
  JPM:'JPMorgan Chase', GS:'Goldman Sachs', BAC:'Bank of America',
  WFC:'Wells Fargo', MS:'Morgan Stanley',
  LLY:'Eli Lilly', PFE:'Pfizer', MRK:'Merck', ABBV:'AbbVie', BMY:'Bristol-Myers Squibb',
  AMGN:'Amgen', GILD:'Gilead Sciences', REGN:'Regeneron',
  VRTX:'Vertex Pharmaceuticals', BIIB:'Biogen',
  MDT:'Medtronic', ABT:'Abbott Laboratories', BSX:'Boston Scientific',
  SYK:'Stryker', EW:'Edwards Lifesciences',
  XOM:'ExxonMobil', CVX:'Chevron', COP:'ConocoPhillips',
  EOG:'EOG Resources', PXD:'Pioneer Natural Resources',
  ET:'Energy Transfer', EPD:'Enterprise Products Partners',
  KMI:'Kinder Morgan', WMB:'Williams Companies', MPLX:'MPLX LP',
  PSX:'Phillips 66', VLO:'Valero Energy', MPC:'Marathon Petroleum',
  HES:'Hess Corp.', DK:'Delek Group',
  VST:'Vistra Corp.', NRG:'NRG Energy', AES:'AES Corporation',
  CEG:'Constellation Energy', GEV:'GE Vernova',
  NEM:'Newmont Corp.', GOLD:'Barrick Gold', AEM:'Agnico Eagle Mines',
  WPM:'Wheaton Precious Metals', FNV:'Franco-Nevada',
  CCJ:'Cameco Corp.', UEC:'Uranium Energy Corp.', DNN:'Denison Mines',
  UUUU:'Energy Fuels', NXE:'NexGen Energy',
  NEE:'NextEra Energy', DUK:'Duke Energy', SO:'Southern Company',
  AEP:'American Electric Power', D:'Dominion Energy',
  PG:'Procter & Gamble', KO:'Coca-Cola', PEP:'PepsiCo', WMT:'Walmart', COST:'Costco',
  AMZN:'Amazon', HD:'Home Depot', NKE:'Nike', MCD:"McDonald's", SBUX:'Starbucks',
  LMT:'Lockheed Martin', RTX:'RTX Corporation', NOC:'Northrop Grumman',
  GD:'General Dynamics', BA:'Boeing',
  CAT:'Caterpillar', DE:'Deere & Company', EMR:'Emerson Electric',
  HON:'Honeywell', ITW:'Illinois Tool Works',
  SPY:'SPDR S&P 500 ETF', QQQ:'Invesco QQQ ETF', IWM:'iShares Russell 2000 ETF',
  GLD:'SPDR Gold Trust', TLT:'iShares 20+ Year Treasury Bond ETF',
  JNJ:'Johnson & Johnson', VZ:'Verizon', T:'AT&T', O:'Realty Income', MO:'Altria Group',
  IONQ:'IonQ', LUNR:'Intuitive Machines', RKLB:'Rocket Lab USA',
  ACHR:'Archer Aviation', JOBY:'Joby Aviation',
  AMT:'American Tower', PLD:'Prologis', EQIX:'Equinix',
  SPG:'Simon Property Group', PSA:'Public Storage',
  MSTR:'MicroStrategy', COIN:'Coinbase Global', RIOT:'Riot Platforms',
  MARA:'Marathon Digital', CLSK:'CleanSpark',
  AGG:'iShares Core US Aggregate Bond ETF', BND:'Vanguard Total Bond Market ETF',
  SLV:'iShares Silver Trust', FCX:'Freeport-McMoRan', NUE:'Nucor Corp.',
};

// ── SECTOR POOL (Beta 6 line 2655) ───────────────────────────────────────
// Beta 6 used PORTFOLIO_LIBRARY[1..23] (1-indexed with a leading null).
// The refactor's PORTFOLIO_LIBRARY drops the leading null, so the
// equivalent slice is indexes 0..22 — the 23 single-sector presets that
// precede Ultra-Diversified, Concentrated, Balanced 60-40, and
// Commodities-linked (which are deliberately excluded).

export const GENERATION_POOL = PORTFOLIO_LIBRARY.slice(0, 23).map(lib => ({
  sector:  lib.name,
  tickers: lib.p.map(p => ({ ticker: p.ticker })),
}));

export function getSectorForTicker(ticker) {
  const t = (ticker || '').toUpperCase();
  for (const sec of GENERATION_POOL) {
    if (sec.tickers.some(x => x.ticker === t)) return sec.sector;
  }
  return 'Unknown';
}

// ── HELPERS (Beta 6 lines 2674 / 2681) ───────────────────────────────────

// Mutates `arr`; also returns it. Match Beta 6 semantics.
export function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function randInt(lo, hi) {
  return lo + Math.floor(Math.random() * (hi - lo + 1));
}

// Beta 6 _nextPortfolioName (line 2684) — bumps a localStorage counter on
// each call so generated portfolios get a unique sequential suffix.
export function nextPortfolioName() {
  const counter = (parseInt(localStorage.getItem('genPortCounter') ?? '0', 10)) + 1;
  localStorage.setItem('genPortCounter', String(counter));
  const d   = new Date();
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()} ${pad(d.getMonth()+1)} ${pad(d.getDate())} - Generated Portfolio ${counter}`;
}

// Same value without bumping — used to pre-fill the preview's name input.
export function peekNextPortfolioName() {
  const counter = (parseInt(localStorage.getItem('genPortCounter') ?? '0', 10)) + 1;
  const d   = new Date();
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()} ${pad(d.getMonth()+1)} ${pad(d.getDate())} - Generated Portfolio ${counter}`;
}

// ── TICKER ALLOCATION + WEIGHTING — REST CLIENTS ─────────────────────────
//
// Pure algorithms moved to backend in slice A.2.5. These wrappers preserve
// the original call signatures (so the modal call sites change only by
// adding `await`) while delegating to `POST /api/portfolio/generate-tickers`
// and `POST /api/portfolio/generate-weights`.

/**
 * Backend-driven ticker generation. Identical signature to the pre-A.2.5
 * synchronous version — only the return type changes from result to
 * Promise<result>. Callers must `await`.
 *
 * Beta 6 source: line 4256 (ported to backend/src/portfolio/generation.js).
 *
 * @param {number} T                                target ticker count
 * @param {Array<{sector:string, tickers:Array<{ticker:string}>}>} filteredPool
 * @param {Set<string>} existingTickerSet           uppercase tickers to skip
 * @returns {Promise<{
 *   selected: Array<{ticker:string, sector:string}>,
 *   swapLog:  Array<{exhaustedSector:string, replacementSector:string, replacementTicker:string}>
 * }>}
 */
export function generateTickers(T, filteredPool, existingTickerSet = new Set()) {
  return portfolioApi.generateTickers(T, filteredPool, existingTickerSet);
}

/**
 * Backend-driven weighting. Same signature as pre-A.2.5; returns a Promise.
 *
 * Beta 6 source: line 4329 (ported to backend/src/portfolio/generation.js).
 *
 * @param {Array<{fetchedPrice:number}>} positions
 * @param {number} GMV
 * @returns {Promise<{ weights:number[], shares:number[], actualGMV:number }>}
 */
export function generateWeights(positions, GMV) {
  return portfolioApi.generateWeights(positions, GMV);
}

// ── VOL RANGE (Beta 6 line 4370) ─────────────────────────────────────────

/**
 * Returns a label like "12%" or "12–18%" formed from full-period vs.
 * 1-year subperiod portfolio vol. Used by the JSON exporter so generated
 * portfolios carry a vol-range hint when re-imported.
 *
 * Pure modulo the `getLogReturns` callback the caller passes in.
 *
 * @param {Array<{ticker:string, vol?:number}>} positions
 * @param {number[]} weights
 * @param {number[][] | null} corrMat
 * @param {number} fallbackRho
 * @param {(ticker:string) => number[]|null} getLogReturns
 * @returns {string}
 */
export function computeGeneratedVolRange(positions, weights, corrMat, fallbackRho, getLogReturns) {
  const sigmas  = positions.map(p => p.vol ?? 0.25);
  const fullVol = portVol(weights, sigmas, corrMat, fallbackRho);
  const vol1yr  = portVolSubperiod(positions, weights, 252, getLogReturns, corrMat, fallbackRho);
  const lo = Math.floor(Math.min(fullVol, vol1yr) * 100);
  const hi = Math.ceil(Math.max(fullVol, vol1yr)  * 100);
  return lo === hi ? `${lo}%` : `${lo}–${hi}%`;
}
