import { MeteringService } from './metering.service';
import { PRICING } from './pricing.config';

/**
 * Plan 07 Task 2 — shadow cost meter (Req 11 acceptance, D-14). Turns the Wave-0 RED stub
 * (metering.spec.ts) GREEN. Drives a KNOWN request sequence and asserts the counts + the
 * SIMULATED cost equal the deterministic sum of the PRICING constants. Also asserts no real
 * billing surface exists (T-09-29).
 */

const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

describe('MeteringService — shadow cost meter (D-14)', () => {
  let meter: MeteringService;

  beforeEach(() => {
    meter = new MeteringService();
  });

  it('increments per-key + per-tier counts and accrues simulated cost matching the known sequence', () => {
    // Known sequence: 3 base-tier underwrites (each 1 market-data call) + 2 standard underwrites
    // (each 2 market-data calls). All are full underwrites; none flagged overage.
    const baseEvent = {
      apiKeyId: 'key-base',
      accountId: 'acct-1',
      tier: 'base' as const,
      endpoint: 'POST /v1/underwrite',
      isUnderwrite: true,
      marketDataCalls: 1,
    };
    const stdEvent = {
      apiKeyId: 'key-std',
      accountId: 'acct-2',
      tier: 'standard' as const,
      endpoint: 'POST /v1/underwrite',
      isUnderwrite: true,
      marketDataCalls: 2,
    };

    for (let i = 0; i < 3; i++) meter.increment(baseEvent);
    for (let i = 0; i < 2; i++) meter.increment(stdEvent);

    // Per-request deterministic cost from PRICING:
    const baseCost = round6(
      PRICING.perRequestUsd +
        PRICING.perUnderwriteComputeUsd +
        PRICING.marketDataPerCallUsd * 1 +
        PRICING.outputTierPremiumUsd.base, // overage NOT applied
    );
    const stdCost = round6(
      PRICING.perRequestUsd +
        PRICING.perUnderwriteComputeUsd +
        PRICING.marketDataPerCallUsd * 2 +
        PRICING.outputTierPremiumUsd.standard,
    );

    // Per-key counts + cost.
    const byBaseKey = meter.query({ apiKeyId: 'key-base' });
    expect(byBaseKey.counts).toBe(3);
    expect(byBaseKey.simulatedCostUsd).toBe(round6(baseCost * 3));

    const byStdKey = meter.query({ apiKeyId: 'key-std' });
    expect(byStdKey.counts).toBe(2);
    expect(byStdKey.simulatedCostUsd).toBe(round6(stdCost * 2));

    // Per-tier counts + cost.
    expect(meter.query({ tier: 'base' }).counts).toBe(3);
    expect(meter.query({ tier: 'standard' }).counts).toBe(2);

    // Grand total.
    const total = meter.query();
    expect(total.counts).toBe(5);
    expect(total.simulatedCostUsd).toBe(round6(baseCost * 3 + stdCost * 2));
  });

  it('returns a per-dimension breakdown', () => {
    meter.increment({
      apiKeyId: 'k',
      accountId: 'a',
      tier: 'full',
      endpoint: 'POST /v1/underwrite',
      isUnderwrite: true,
      marketDataCalls: 3,
      isOverage: true,
    });
    const r = meter.query({ apiKeyId: 'k' });
    expect(r.breakdown).toEqual({
      perRequest: PRICING.perRequestUsd,
      perUnderwriteCompute: PRICING.perUnderwriteComputeUsd,
      marketData: round6(PRICING.marketDataPerCallUsd * 3),
      overage: PRICING.overagePerRequestUsd.full,
      outputTierPremium: PRICING.outputTierPremiumUsd.full,
    });
  });

  it('a non-underwrite request (e.g. report fetch) accrues only the per-request + output-premium dimensions', () => {
    meter.increment({
      apiKeyId: 'reader',
      accountId: 'a',
      tier: 'base',
      endpoint: 'GET /v1/reports/:id',
    });
    const r = meter.query({ apiKeyId: 'reader' });
    expect(r.breakdown.perUnderwriteCompute).toBe(0);
    expect(r.breakdown.marketData).toBe(0);
    expect(r.counts).toBe(1);
  });

  it('performs NO real billing — exposes increment/query only, no charge/invoice/payment method', () => {
    const names = Object.getOwnPropertyNames(
      Object.getPrototypeOf(meter),
    );
    expect(names).toEqual(
      expect.arrayContaining(['increment', 'query']),
    );
    // Defensive: no payment/charge surface on the service.
    for (const forbidden of ['charge', 'invoice', 'createPaymentIntent', 'pay', 'bill']) {
      expect((meter as unknown as Record<string, unknown>)[forbidden]).toBeUndefined();
    }
  });

  it('an empty query (no events) returns zeroed counts + cost', () => {
    const r = meter.query({ apiKeyId: 'never-seen' });
    expect(r.counts).toBe(0);
    expect(r.simulatedCostUsd).toBe(0);
  });

  it('persists each call with its cost breakdown, so the dashboard summary can sum the stored rows', () => {
    const record = jest.fn().mockResolvedValue(undefined);
    const persisted = new MeteringService({ record } as never);
    const { simulatedCostUsd, breakdown } = persisted.increment({
      apiKeyId: 'key-full',
      accountId: 'acct-1',
      tier: 'full',
      endpoint: 'POST /v1/underwrite',
      isUnderwrite: true,
    });

    expect(record).toHaveBeenCalledTimes(1);
    expect(record).toHaveBeenCalledWith({
      accountId: 'acct-1',
      apiKeyId: 'key-full',
      endpoint: 'POST /v1/underwrite',
      tier: 'full',
      simulatedCostUsd,
      breakdown,
    });
    // The stored dimensions add up to the stored total.
    const parts = Object.values(breakdown).reduce((s, v) => s + v, 0);
    expect(round6(parts)).toBe(simulatedCostUsd);
    expect(breakdown.perUnderwriteCompute).toBe(PRICING.perUnderwriteComputeUsd);
    expect(breakdown.outputTierPremium).toBe(PRICING.outputTierPremiumUsd.full);
  });
});
