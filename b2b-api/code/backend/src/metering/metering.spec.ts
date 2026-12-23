// Wave-0 stub turned GREEN by Plan 07 (cost shadow meter, D-14).
// See 09-VALIDATION.md test map (Req 11, T-09-29). Exhaustive sequence/breakdown assertions live
// in metering.service.spec.ts; this file pins the two Wave-0 acceptance anchors:
//   1. increment() records all dimensions; simulated cost matches a known sequence.
//   2. no real billing (no stripe/charge/invoice); the COSTS.md file:line index exists.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MeteringService } from './metering.service';
import { PRICING } from './pricing.config';

const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

describe('cost shadow meter [Plan 07]', () => {
  it('increment() records all dimensions; simulated cost matches the sequence', () => {
    const meter = new MeteringService();
    // 2 full-tier underwrites, each with 2 market-data calls, flagged overage — exercises every
    // per-request dimension at once.
    for (let i = 0; i < 2; i++) {
      meter.increment({
        apiKeyId: 'k',
        accountId: 'a',
        tier: 'full',
        endpoint: 'POST /v1/underwrite',
        isUnderwrite: true,
        marketDataCalls: 2,
        isOverage: true,
      });
    }
    const perReq = round6(
      PRICING.perRequestUsd +
        PRICING.perUnderwriteComputeUsd +
        PRICING.marketDataPerCallUsd * 2 +
        PRICING.overagePerRequestUsd.full +
        PRICING.outputTierPremiumUsd.full,
    );
    const r = meter.query({ apiKeyId: 'k' });
    expect(r.counts).toBe(2);
    expect(r.simulatedCostUsd).toBe(round6(perReq * 2));
    // All five dimensions are non-zero in this sequence.
    expect(r.breakdown.perRequest).toBeGreaterThan(0);
    expect(r.breakdown.perUnderwriteCompute).toBeGreaterThan(0);
    expect(r.breakdown.marketData).toBeGreaterThan(0);
    expect(r.breakdown.overage).toBeGreaterThan(0);
    expect(r.breakdown.outputTierPremium).toBeGreaterThan(0);
  });

  it('no real billing (no stripe/charge/invoice); COSTS.md file:line index exists', () => {
    const serviceSrc = readFileSync(
      join(__dirname, 'metering.service.ts'),
      'utf8',
    );
    // Strip comments so the prose ("no charge/invoice...") isn't mistaken for a real call.
    const code = serviceSrc
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '');
    // Forbidden: a payment-SDK import or an actual charge/invoice/payment-intent call.
    expect(
      /from\s+['"]stripe['"]|require\(['"]stripe['"]\)|\.charge\s*\(|createPaymentIntent\s*\(|\.invoice\s*\(/i.test(
        code,
      ),
    ).toBe(false);
    const costsPath = join(__dirname, '..', '..', 'COSTS.md');
    expect(existsSync(costsPath)).toBe(true);
    const costs = readFileSync(costsPath, 'utf8');
    expect(costs).toContain('pricing.config.ts');
  });
});
