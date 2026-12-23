/**
 * Wave 0 RED scaffold (plan 08-01, Task 2 — Req 14).
 *
 * Massive (new market-data vendor) adapter: a `MassiveMarketDataService` that,
 * given a mocked fetch returning Polygon-shape `{ results: [{ c, t }] }` bars,
 * produces the SAME `TickerPayload` contract the engine already consumes
 * (market-data.service.ts:20-27) — `drift`, `vol`, `lastClose`, `logReturns`
 * (+ adjClose, timestamps). This lets Massive plug in as a Yahoo supplement /
 * replacement behind the existing MarketDataService seam.
 *
 * The adapter does not exist yet (08-06 lands it), so the import below resolves
 * to undefined and the unit assertions fail (RED).
 *
 * THREAT NOTE: public market data only (Railway-safe); no PII.
 */

import type { TickerPayload } from '../market-data.service';

// Not-yet-existing Massive adapter (08-06). Import does NOT resolve today → RED.
let MassiveMarketDataService: (new (...args: unknown[]) => {
  getTicker(symbol: string, range?: string): Promise<TickerPayload>;
}) | undefined;
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  ({ MassiveMarketDataService } = require('../massive-market-data.service'));
} catch {
  MassiveMarketDataService = undefined;
}

// Polygon-shape aggregates the mocked fetch returns. `c` = close, `t` = epoch ms.
const POLYGON_SHAPE_RESPONSE = {
  results: Array.from({ length: 30 }, (_v, i) => ({
    c: 100 + Math.sin(i / 3) * 5,
    t: 1_700_000_000_000 + i * 86_400_000,
  })),
};

describe('MassiveMarketDataService.getTicker → TickerPayload (Wave 0 RED — Req 14)', () => {
  it('exposes a MassiveMarketDataService', () => {
    // RED: the adapter does not exist yet (08-06).
    expect(MassiveMarketDataService).toBeDefined();
  });

  it('produces a TickerPayload with drift, vol, lastClose, logReturns from Polygon-shape bars', async () => {
    // RED until 08-06 lands the adapter. Scaffolded with the mocked-fetch shape
    // so the downstream plan can wire the real fetch transform directly.
    expect(MassiveMarketDataService).toBeDefined();

    const fetchMock = jest
      .fn()
      .mockResolvedValue({ ok: true, json: async () => POLYGON_SHAPE_RESPONSE });

    const service = new MassiveMarketDataService!({ fetch: fetchMock });
    const payload: TickerPayload = await service.getTicker('AAPL', '2y');

    expect(payload).toEqual(
      expect.objectContaining({
        drift: expect.any(Number),
        vol: expect.any(Number),
        lastClose: expect.any(Number),
        logReturns: expect.any(Array),
      }),
    );
    expect(payload.logReturns.length).toBeGreaterThan(0);
  });
});
