// Generate-Portfolio pure algorithms — ticker allocation + weighting.
//
// Ports 4. Code/risk-engine/backend/src/portfolio/generation.js (Beta-6 lines
// 4256 `_generateTickers` / 4329 `_generateWeights`, helpers 2674 `_shuffle` /
// 2681 `_randInt`). Lifted verbatim for 08-11 monitor parity (restores POST
// /api/portfolio/generate-tickers + /generate-weights that 08-05's sim-only
// port left behind).
//
// Only the pure algorithms are ported: the Generate Portfolio modal builds the
// `filteredPool` from its OWN frontend-static GENERATION_POOL and POSTs it, so
// the backend never needs the static sector/company-name data (the unconsumed
// reference GETs — /library, /sectors, /company-names, /sector — are
// intentionally NOT ported; nothing calls them).

// ── HELPERS (Beta-6 lines 2674 / 2681) ───────────────────────────────────

/** Fisher–Yates in place; also returns the array (matches Beta-6 semantics). */
export function shuffle<T>(arr: T[]): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function randInt(lo: number, hi: number): number {
  return lo + Math.floor(Math.random() * (hi - lo + 1));
}

// ── TICKER ALLOCATION (Beta-6 line 4256) ─────────────────────────────────

export interface SectorPool {
  sector: string;
  tickers: Array<{ ticker: string }>;
}

export interface GenerateTickersResult {
  selected: Array<{ ticker: string; sector: string }>;
  swapLog: Array<{ exhaustedSector: string; replacementSector: string; replacementTicker: string }>;
}

/**
 * Two-pass allocator: first picks 1..perSectorMax tickers per sector across a
 * shuffled order until target T is reached; then tops up any undershoot. If a
 * sector runs out of unused tickers, falls back to another sector and records
 * the substitution in `swapLog`. Pure — caller passes the filtered pool + the
 * set of existing tickers to skip.
 */
export function generateTickers(
  T: number,
  filteredPool: SectorPool[],
  existingTickerSet: Set<string> = new Set(),
): GenerateTickersResult {
  const perSectorMax = T <= 23 ? 2 : 5;
  const shuffledSectors = shuffle([...filteredPool]);
  const allocations = new Map<string, number>();
  let total = 0;

  // Pass 1: assign random 1..perSectorMax per sector
  for (const sec of shuffledSectors) {
    if (total >= T) break;
    const remaining = T - total;
    const maxAlloc = Math.min(perSectorMax, sec.tickers.length, remaining);
    if (maxAlloc < 1) continue;
    const count = randInt(1, maxAlloc);
    allocations.set(sec.sector, count);
    total += count;
  }

  // Pass 2: top-up if undershoot
  if (total < T) {
    for (const sec of shuffledSectors) {
      if (total >= T) break;
      const current = allocations.get(sec.sector) ?? 0;
      const canAdd = Math.min(perSectorMax, sec.tickers.length) - current;
      if (canAdd <= 0) continue;
      const add = Math.min(canAdd, T - total);
      allocations.set(sec.sector, current + add);
      total += add;
    }
  }

  const existing = new Set([...existingTickerSet].map((t) => t.toUpperCase()));
  const selected: Array<{ ticker: string; sector: string }> = [];
  const swapLog: GenerateTickersResult['swapLog'] = [];

  for (const [sector, count] of allocations) {
    const secObj = filteredPool.find((s) => s.sector === sector)!;
    const available = secObj.tickers.filter((t) => !existing.has(t.ticker.toUpperCase()));
    if (available.length >= count) {
      shuffle([...available])
        .slice(0, count)
        .forEach((t) => {
          selected.push({ ticker: t.ticker, sector });
          existing.add(t.ticker.toUpperCase());
        });
    } else {
      shuffle(available).forEach((t) => {
        selected.push({ ticker: t.ticker, sector });
        existing.add(t.ticker.toUpperCase());
      });
      const shortfall = count - available.length;
      const otherSectors = filteredPool.filter(
        (s) => s.sector !== sector && (allocations.get(s.sector) ?? 0) < perSectorMax,
      );
      for (let deficit = 0; deficit < shortfall; deficit++) {
        const replaceSec = shuffle(
          otherSectors.filter((s) => s.tickers.some((t) => !existing.has(t.ticker.toUpperCase()))),
        )[0];
        if (!replaceSec) break;
        const replTicker = shuffle(
          replaceSec.tickers.filter((t) => !existing.has(t.ticker.toUpperCase())),
        )[0];
        if (!replTicker) break;
        selected.push({ ticker: replTicker.ticker, sector: replaceSec.sector });
        existing.add(replTicker.ticker.toUpperCase());
        swapLog.push({
          exhaustedSector: sector,
          replacementSector: replaceSec.sector,
          replacementTicker: replTicker.ticker,
        });
      }
    }
  }
  return { selected, swapLog };
}

// ── WEIGHTING (Beta-6 line 4329) ─────────────────────────────────────────

const TIER_BOUNDS: Record<string, [number, number]> = {
  large: [0.1, 0.2],
  mid: [0.05, 0.1],
  small: [0.001, 0.05],
};
const TIER_KEYS = ['large', 'mid', 'small'] as const;

export interface GenerateWeightsResult {
  weights: number[];
  shares: number[];
  actualGMV: number;
}

/**
 * Assign a random tier per position, sample a weight within tier bounds,
 * normalise to sum 1 (capping any single weight at 20%), then derive shares
 * from weights × GMV / fetchedPrice. Caller must filter out failed-fetch
 * positions (every entry needs a positive numeric fetchedPrice).
 */
export function generateWeights(
  positions: Array<{ fetchedPrice: number }>,
  GMV: number,
): GenerateWeightsResult {
  const tiers = positions.map(() => TIER_KEYS[Math.floor(Math.random() * 3)]);
  let weights: number[];
  let iter = 0;
  do {
    const raw = tiers.map((t) => {
      const [lo, hi] = TIER_BOUNDS[t];
      return lo + Math.random() * (hi - lo);
    });
    const sum = raw.reduce((a, b) => a + b, 0);
    weights = raw.map((w) => w / sum);
    iter++;
  } while (weights.some((w) => w > 0.2) && iter < 200);
  if (weights.some((w) => w > 0.2)) {
    weights = weights.map((w) => Math.min(w, 0.2));
    const sum = weights.reduce((a, b) => a + b, 0);
    weights = weights.map((w) => w / sum);
  }
  const shares = positions.map((pos, i) => {
    const raw = (weights[i] * GMV) / pos.fetchedPrice;
    return Math.max(1, Math.round(raw));
  });
  const actualGMV = positions.reduce((s, pos, i) => s + shares[i] * pos.fetchedPrice, 0);
  const actualWeights = shares.map((sh, i) => (sh * positions[i].fetchedPrice) / actualGMV);
  return { weights: actualWeights, shares, actualGMV };
}
