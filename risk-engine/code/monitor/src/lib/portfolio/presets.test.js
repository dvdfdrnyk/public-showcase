// Regression tests for the Quick Load preview value (lib/portfolio/presets.js).
//
// The preview priced a sample portfolio at the preset's stored prices (a Beta 6
// snapshot), but loading it fetches every ticker and writes the live price over
// the stored one (fetchPositionData). On the card API's fixture feed "1. Tech
// Mega-Cap" previewed at $53,185.00 and loaded at $40,470.10. The preview now
// prices the preset with fetchLivePrices, the same fetch and rounding the load
// uses, so the two agree.
//
// No jsdom required: only the Zustand store and the ticker client are touched.
// The HTTP layer is mocked at ../api/client.js (same pattern as tickers.test.js).

import { describe, it, expect, vi, beforeEach } from 'vitest';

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

vi.mock('../api/client.js', () => ({
  apiGet: vi.fn(),
  apiPost: vi.fn(),
  apiPut: vi.fn(),
  apiDelete: vi.fn(),
  ApiError,
}));

import { apiGet } from '../api/client.js';
import { useStore } from '../../store/index.js';
import { fetchLivePrices, fetchPositionData, clearTickerCache } from '../api/tickers.js';
import { PORTFOLIO_LIBRARY, presetMetadata, loadPreset } from './presets.js';

// The fixture feed's latest closes (card-api standin-fixtures ANCHOR_PRICES).
const FIXTURE_CLOSE = { AAPL: 200, MSFT: 400, NVDA: 120, GOOGL: 150, META: 671.34 };

function mockFeed(failing = []) {
  apiGet.mockImplementation(async (url) => {
    const sym = decodeURIComponent(url.split('/tickers/')[1].split('?')[0]);
    if (failing.includes(sym)) {
      throw new ApiError('Invalid ticker or no data returned', { status: 422, code: 'INVALID_TICKER' });
    }
    return { drift: 0.1, vol: 0.25, lastClose: FIXTURE_CLOSE[sym], logReturns: [0.01, -0.01], timestamps: [1, 2] };
  });
}

// What the Quick Load card does on "Overwrite Portfolio": load, then fetch each row.
async function loadLikeQuickLoad(lib) {
  const result = loadPreset(lib, 'overwrite');
  const byId = new Map(useStore.getState().positions.map(p => [p._id, p.ticker]));
  for (const id of result.loadedIds) {
    try { await fetchPositionData(id, byId.get(id), '2y'); } catch (_) { /* row keeps its price */ }
  }
  return useStore.getState().positions.reduce((s, p) => s + p.entryPrice * p.shares, 0);
}

const techMegaCap = PORTFOLIO_LIBRARY.find(l => l.name === 'Tech Mega-Cap');

describe('Quick Load preview value — matches the portfolio that loads', () => {
  beforeEach(() => {
    apiGet.mockReset();
    clearTickerCache();
    useStore.setState((s) => {
      s.positions = [];
      s.sim.running = false;
      s.sim.paused = false;
    });
  });

  it('values Tech Mega-Cap at the live prices the load writes, not the stored ones', async () => {
    mockFeed();
    const preview = presetMetadata(techMegaCap, await fetchLivePrices(techMegaCap.p.map(p => p.ticker), '2y'));
    const loaded = await loadLikeQuickLoad(techMegaCap);

    expect(preview.totalValue).toBeCloseTo(40_470.10, 2); // was 53,185.00 (stored prices)
    expect(preview.totalValue).toBeCloseTo(loaded, 2);
  });

  it('keeps the stored price for a ticker whose fetch fails, as the load does', async () => {
    mockFeed(['NVDA']);
    const prices = await fetchLivePrices(techMegaCap.p.map(p => p.ticker), '2y');
    expect(prices.NVDA).toBeUndefined();

    const preview = presetMetadata(techMegaCap, prices);
    const loaded = await loadLikeQuickLoad(techMegaCap);

    // NVDA stays at its stored 875.00 × 20 on both sides.
    expect(preview.totalValue).toBeCloseTo(40_470.10 - 2_400 + 17_500, 2);
    expect(preview.totalValue).toBeCloseTo(loaded, 2);
  });

  it('reports no value while the prices are still loading', () => {
    const meta = presetMetadata(techMegaCap, null);
    expect(meta.totalValue).toBeNull();
    expect(meta.count).toBe(5);
    expect(meta.name).toBe('Tech Mega-Cap');
  });

  // Saved portfolios (GET /api/portfolios rows: { id, name, p }) take the same path.
  it('values a saved portfolio at the live prices the load writes', async () => {
    mockFeed();
    const saved = {
      id: 'saved-1',
      name: 'Saved with stale prices',
      p: [
        { ticker: 'AAPL', price: 172, shares: 50 },
        { ticker: 'msft', price: 417, shares: 30 }, // a lower-case ticker still prices
      ],
    };
    const preview = presetMetadata(saved, await fetchLivePrices(saved.p.map(p => p.ticker), '2y'));
    const loaded = await loadLikeQuickLoad(saved);

    expect(preview.totalValue).toBeCloseTo(200 * 50 + 400 * 30, 2);
    expect(preview.totalValue).toBeCloseTo(loaded, 2);
  });

  it('a saved row with no price and no live price adds nothing, as on the loaded table', async () => {
    // A row written to the saved-portfolio store without a price, for a ticker the feed
    // refuses. It loads with no price, so the setup tab's total leaves it out; the preview
    // read "Value: —" (NaN) instead.
    mockFeed(['BRK B']);
    const saved = {
      id: 'saved-2',
      name: 'Saved with an unpriced row',
      p: [
        { ticker: 'BRK B', shares: 10 },
        { ticker: 'MSFT', price: 300, shares: 20 },
      ],
    };
    const preview = presetMetadata(saved, await fetchLivePrices(saved.p.map(p => p.ticker), '2y'));
    const loaded = await loadLikeQuickLoad(saved);

    expect(preview.totalValue).toBeCloseTo(400 * 20, 2);
    expect(preview.totalValue).toBeCloseTo(loaded, 2);
  });
});
