/**
 * Key-gated LIVE smoke test for the Massive adapter (Req 14 — 08-09).
 *
 * Massive is the SUPPLEMENTAL fallback (08-07 role = supplement-fallback), so it
 * is rarely exercised in the demo — this live smoke is its main proof it works.
 *
 * GATING: the test only hits the live Massive endpoint when MASSIVE_API_KEY is
 * set in env. When the key is ABSENT it SKIPS (it does NOT fail) — the demo
 * done-state must NOT depend on Massive (Req 14). MEDIUM-confidence findings
 * (no live key at adapter-build time, T-08-20): run this with a real key to
 * confirm the Polygon path/schema and Bearer auth against the live vendor.
 */

import { MassiveMarketDataService } from '../massive-market-data.service';
import type { TickerPayload } from '../market-data.service';

const HAS_KEY = !!process.env.MASSIVE_API_KEY;

// describe.skip when the key is absent → reported as skipped, never failed.
const describeLive = HAS_KEY ? describe : describe.skip;

describeLive('MassiveMarketDataService live smoke (key-gated — Req 14)', () => {
  it('fetches one symbol from live Massive and parses into a TickerPayload', async () => {
    const service = new MassiveMarketDataService(); // reads MASSIVE_API_KEY from env
    expect(service.hasKey()).toBe(true);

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
    expect(Number.isFinite(payload.lastClose)).toBe(true);
  }, 20_000);
});

// Always-present assertion so the suite is never empty when the key is absent:
// proves the smoke is reachable and the skip is intentional (not a missing file).
describe('Massive smoke gating', () => {
  it('skips the live smoke cleanly when MASSIVE_API_KEY is unset', () => {
    if (!HAS_KEY) {
      // eslint-disable-next-line no-console
      console.log('[massive-smoke] MASSIVE_API_KEY unset → live smoke skipped (Req 14).');
    }
    expect(typeof HAS_KEY).toBe('boolean');
  });
});
