// Regression tests for fetchPositionData (lib/api/tickers.js).
//
// Anchor for the 2026-06-17 fix: "positions still do not load live prices".
// Beta 6 _applyFetchResult (line 3274) sets `livePos.entryPrice = r.lastClose`
// and _applyTickerFetch (line 3191) writes the live close into the price input
// on every successful ticker fetch. The port's fetchPositionData was applying
// drift / vol / csvReturns but DISCARDING r.lastClose, so positions never
// reflected the live market price (they kept their static preset price, or
// stayed empty for a manually-typed ticker). These specs assert the live close
// lands on the position's entryPrice — the missing field is what made
// seed-on-start (lifecycle.startSim seeds sim.prices from entryPrice) and the
// Historical Correlation Matrix (needs csvReturns) appear "not to work".
//
// No jsdom required — fetchPositionData only touches the Zustand store (same
// constraint pattern as tickRegistry.test.js header line 9). The HTTP layer is
// mocked at ./client.js so no network / Yahoo call happens.

import { describe, it, expect, vi, beforeEach } from 'vitest';

// `vi.hoisted` so the single ApiError class is shared between the mock factory
// (which tickers.js's `err instanceof ApiError` checks against) and the test
// body (which constructs the rejection). A class re-declared independently in
// both places would make `instanceof` false at the consumer, so userFacingError
// would skip the ERROR_COPY mapping. hoisted also sidesteps the vitest@2 hoist
// transform error ("Cannot access '__vi_import_0__' before initialization")
// that importing the class out of a vi.mock factory triggers.
const { ApiError } = vi.hoisted(() => {
  class ApiError extends Error {
    constructor(message, { status, code } = {}) {
      super(message);
      this.name = 'ApiError';
      this.status = status;
      this.code = code;
    }
  }
  return { ApiError };
});

vi.mock('./client.js', () => ({
  apiGet: vi.fn(),
  apiPost: vi.fn(),
  apiPut: vi.fn(),
  apiDelete: vi.fn(),
  ApiError,
}));

import { apiGet } from './client.js';
import { useStore } from '../../store/index.js';
import { fetchPositionData, clearTickerCache } from './tickers.js';

// A realistic backend /api/tickers/:symbol payload — drift/vol/lastClose +
// historical log returns + adjClose + timestamps (services/tickerCache.js shape).
function tickerPayload(overrides = {}) {
  return {
    drift:      0.167,
    vol:        0.278,
    lastClose:  295.95,
    logReturns: [0.01, -0.02, 0.015, 0.004, -0.011],
    adjClose:   [100, 101, 99, 100.5, 100.9, 95.95],
    timestamps: [1, 2, 3, 4, 5, 6],
    ...overrides,
  };
}

describe('fetchPositionData — live-price application', () => {
  beforeEach(() => {
    apiGet.mockReset();
    clearTickerCache();
    // Reset the store to a single clean position before each spec.
    useStore.setState((s) => { s.positions = []; });
  });

  it('writes the live close (lastClose) onto the position entryPrice', async () => {
    const id = useStore.getState().addPosition({ ticker: 'AAPL', entryPrice: 172.0, shares: 50 });
    apiGet.mockResolvedValueOnce(tickerPayload({ lastClose: 295.95 }));

    await fetchPositionData(id, 'AAPL', '2y');

    const pos = useStore.getState().positions.find((p) => p._id === id);
    // The static preset price (172.00) must be REPLACED by the live close.
    // This assertion fails before the fix (entryPrice stayed 172.0).
    expect(pos.entryPrice).toBe(295.95);
  });

  it('rounds the live close to 2 decimals (matches Beta 6 price-input display)', async () => {
    const id = useStore.getState().addPosition({ ticker: 'MSFT', entryPrice: null, shares: 30 });
    apiGet.mockResolvedValueOnce(tickerPayload({ lastClose: 417.12678 }));

    await fetchPositionData(id, 'MSFT', '2y');

    const pos = useStore.getState().positions.find((p) => p._id === id);
    expect(pos.entryPrice).toBe(417.13);
  });

  it('also applies drift / vol / paramLocked / csvReturns (downstream corr-matrix input)', async () => {
    const id = useStore.getState().addPosition({ ticker: 'NVDA', entryPrice: null, shares: 20 });
    apiGet.mockResolvedValueOnce(
      tickerPayload({ drift: 0.42, vol: 0.55, lastClose: 875.5, logReturns: [0.03, -0.04, 0.02] }),
    );

    await fetchPositionData(id, 'NVDA', '2y');

    const pos = useStore.getState().positions.find((p) => p._id === id);
    expect(pos.entryPrice).toBe(875.5);
    expect(pos.drift).toBe(0.42);
    expect(pos.vol).toBe(0.55);
    expect(pos.paramLocked).toBe(true);
    expect(pos.fetchError).toBeNull();
    // csvReturns feeds the Historical Correlation Matrix pairwise compute.
    expect(pos.csvReturns).toBeInstanceOf(Float64Array);
    expect(Array.from(pos.csvReturns)).toEqual([0.03, -0.04, 0.02]);
  });

  it('does NOT overwrite entryPrice when lastClose is missing/invalid', async () => {
    const id = useStore.getState().addPosition({ ticker: 'XYZ', entryPrice: 50.0, shares: 10 });
    // Defensive: a payload missing a usable lastClose must leave the price intact
    // rather than write NaN/0 (entryPrice = 0 would break MV / weight math).
    apiGet.mockResolvedValueOnce(tickerPayload({ lastClose: null }));

    await fetchPositionData(id, 'XYZ', '2y');

    const pos = useStore.getState().positions.find((p) => p._id === id);
    expect(pos.entryPrice).toBe(50.0);
  });

  it('leaves entryPrice untouched on a fetch error and surfaces fetchError', async () => {
    const id = useStore.getState().addPosition({ ticker: 'BADX', entryPrice: 12.34, shares: 5 });
    apiGet.mockRejectedValueOnce(new ApiError('Invalid ticker or no data returned', { status: 422, code: 'INVALID_TICKER' }));

    await expect(fetchPositionData(id, 'BADX', '2y')).rejects.toThrow();

    const pos = useStore.getState().positions.find((p) => p._id === id);
    expect(pos.entryPrice).toBe(12.34);
    // INVALID_TICKER maps to the user-facing "Enter a valid ticker" copy.
    expect(pos.fetchError).toBe('Enter a valid ticker');
    expect(pos.paramLocked).toBe(false);
  });

  it('ignores a stale response when the row ticker changed mid-flight (race guard)', async () => {
    const id = useStore.getState().addPosition({ ticker: 'AAPL', entryPrice: 172.0, shares: 50 });
    let resolveFetch;
    apiGet.mockReturnValueOnce(new Promise((res) => { resolveFetch = res; }));

    const p = fetchPositionData(id, 'AAPL', '2y');
    // User retypes the ticker before the AAPL response lands.
    useStore.getState().updatePosition(id, { ticker: 'TSLA' });
    resolveFetch(tickerPayload({ lastClose: 295.95 }));
    await p;

    const pos = useStore.getState().positions.find((p) => p._id === id);
    // Stale AAPL close must NOT clobber the now-TSLA row's price.
    expect(pos.entryPrice).toBe(172.0);
  });
});
