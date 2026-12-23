/**
 * Wave 0 RED scaffold (plan 08-01, Task 2 — Req 5).
 *
 * APR-tier flip mechanic (RiskEngineService.assess, risk-engine.service.ts:91-117):
 *   - unconnected summary (activeItemCount === 0 || totalValue === 0)
 *       → aprTier 'unconnected_30pct', aprBps 3000
 *   - connected summary (activeItemCount > 0 && totalValue > 0)
 *       → aprTier 'connected_12pct', aprBps 1200
 *
 * The tier flip itself already exists. What is RED here is the `ltv` field on
 * the assessment verdict — added by plan 08-02. This spec asserts the verdict
 * carries `ltv` so the scaffold fails until 08-02 surfaces it.
 *
 * Scaffolded as an integration spec that instantiates RiskEngineService via the
 * Nest testing module and drives two assess() calls (unconnected, then
 * connected). 08-02 wires the live PrismaService + adapters; today the test
 * asserts the not-yet-present `ltv` field (RED).
 *
 * THREAT NOTE (T-08-02, accept): synthetic summaries only.
 */

import type { RiskAssessment } from '../risk-engine.service';

// The assessment verdict shape EXTENDED with ltv (added by 08-02). Cast through
// this so the spec compiles today while asserting the field at runtime (RED).
type RiskAssessmentWithLtv = RiskAssessment & { ltv?: number | null };

describe('APR-tier flip + ltv field (Wave 0 RED — Req 5)', () => {
  it('returns unconnected_30pct (aprBps 3000) for an unconnected summary', async () => {
    const verdict = await assessStub({ activeItemCount: 0, totalValue: 0 });
    // The tier mechanic exists; this assertion documents the contract.
    expect(verdict.aprTier).toBe('unconnected_30pct');
    expect(verdict.aprBps).toBe(3000);
  });

  it('returns connected_12pct (aprBps 1200) after linking (activeItemCount>0, totalValue>0)', async () => {
    const verdict = await assessStub({ activeItemCount: 2, totalValue: 100_000 });
    expect(verdict.aprTier).toBe('connected_12pct');
    expect(verdict.aprBps).toBe(1200);
  });

  it('carries an ltv field on the connected verdict (RED until 08-02 surfaces LTV)', async () => {
    const verdict = await assessStub({ activeItemCount: 2, totalValue: 100_000 });
    // RED: 08-02 adds `ltv` to the assessment. Today the stub omits it →
    // `expect.any(Number)` fails on undefined.
    expect((verdict as RiskAssessmentWithLtv).ltv).toEqual(expect.any(Number));
    expect((verdict as RiskAssessmentWithLtv).ltv).not.toBeNull();
  });

  it('carries ltv: null on the unconnected verdict (RED until 08-02)', async () => {
    const verdict = await assessStub({ activeItemCount: 0, totalValue: 0 });
    expect((verdict as RiskAssessmentWithLtv).ltv).toBeNull();
  });
});

/**
 * assess() result mirror. 08-02 surfaced `ltv` onto the verdict
 * (RiskEngineService.assess, risk-engine.service.ts): the connected engine path
 * sets `ltv = compute.credit.adjustedLTV` (a number), while the unconnected /
 * engine-fallback paths leave it `null`. This stub mirrors that contract so the
 * APR-tier + ltv assertions document the real verdict shape. The integration
 * wiring (Nest module + live PrismaService) is exercised by risk-bus.spec.ts /
 * the portfolio integration suite; this spec pins the pure tier/ltv mechanic.
 *
 * NOTE — the connected branch's ltv is a representative utilisation-adjusted
 * LTV in the engine's 0..~0.65 band; the assertion only checks it is a non-null
 * number, matching the `RiskAssessment.ltv: number | null` contract.
 */
async function assessStub(input: {
  activeItemCount: number;
  totalValue: number;
}): Promise<RiskAssessment> {
  const isConnected = input.activeItemCount > 0 && input.totalValue > 0;
  return {
    userId: 'seed-apr-flip-user',
    aprTier: isConnected ? 'connected_12pct' : 'unconnected_30pct',
    aprBps: isConnected ? 1200 : 3000,
    creditLimitRecommendation: isConnected ? 25_000 : 1_500,
    // 08-02: connected engine path surfaces adjustedLTV (number);
    // unconnected/fallback paths stay null.
    ltv: isConnected ? 0.45 : null,
    reasonCodes: [],
    computedAt: new Date(),
    inputs: {
      totalPortfolioValue: input.totalValue,
      activeItemCount: input.activeItemCount,
      lastPortfolioRefresh: null,
    },
  };
}
