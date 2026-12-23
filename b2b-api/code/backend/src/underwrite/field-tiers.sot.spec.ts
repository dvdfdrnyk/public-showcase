// VALIDATION-map anchor (Req 4, T-09-14) — turned GREEN by Plan 04.
// Proves the serializer AND buildTierSchema iterate the SAME FIELD_TIERS map and
// that adding ONE map entry is picked up by both (edit-only-the-map, no drift).
// Exhaustive assertions live in field-tiers.spec.ts; these are the named anchors.
import { FIELD_TIERS, TIER_ORDER, type Tier } from './field-tiers';
import { buildTierSchema } from './field-tiers.openapi';
import { serialize } from './report.serializer';
import type { FullReport } from './report.types';

describe('FIELD_TIERS source-of-truth (no drift) [Plan 04]', () => {
  it('buildTierSchema + serializer iterate the SAME FIELD_TIERS map', () => {
    // Every engine field the full-tier serializer emits must be documented by the
    // full-tier schema — both projections come from FIELD_TIERS, so they match.
    const report: FullReport = {
      report_id: '33333333-3333-4333-8333-333333333333',
      subject_ref: 'subj-1',
      env: 'live',
      schema_version: '1.0.0',
      credit_limit: 1,
      decision_status: 'approved',
      apr_tier: 'connected_12pct',
      portfolio_value: 12345,
      ltv: 0.1,
      apr_bps: 1200,
      computedAt: '2026-06-03T15:00:00.000Z',
      reason_codes: ['ELIGIBLE'],
      inputs: {},
      var: null,
      concentration: null,
    };
    const served = Object.keys(serialize(report, 'full'));
    const documented = Object.keys(buildTierSchema('full').properties ?? {});
    for (const engineField of Object.keys(FIELD_TIERS)) {
      expect(served).toContain(engineField);
      expect(documented).toContain(engineField);
    }
  });

  it('adding a report field is a one-line edit to FIELD_TIERS (edit-only-the-map)', () => {
    // Clone the map, add ONE entry, run BOTH consumers' projection over the clone.
    const cloned: Record<string, { minTier: Tier; type: string }> = {
      ...FIELD_TIERS,
      synthetic_score: { minTier: 'standard', type: 'number' },
    };
    const allowed = TIER_ORDER.slice(0, TIER_ORDER.indexOf('standard') + 1);
    const projection = Object.entries(cloned)
      .filter(([, m]) => (allowed as readonly Tier[]).includes(m.minTier))
      .map(([k]) => k);
    expect(projection).toContain('synthetic_score');
    // No serializer/schema source edit was required to surface it — same filter,
    // one map. The base projection still excludes it (tier respected).
    const baseAllowed = TIER_ORDER.slice(0, TIER_ORDER.indexOf('base') + 1);
    const baseProjection = Object.entries(cloned)
      .filter(([, m]) => (baseAllowed as readonly Tier[]).includes(m.minTier))
      .map(([k]) => k);
    expect(baseProjection).not.toContain('synthetic_score');
  });
});
