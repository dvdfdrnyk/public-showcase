// VALIDATION-map anchor (Req 3, T-09-12/13) — turned GREEN by Plan 04.
// The exhaustive serializer assertions live in field-tiers.spec.ts; this file
// holds the named anchors the 09-VALIDATION.md test map references, delegating
// to the implemented modules so the Wave-0 RED stub is now GREEN.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { FIELD_TIERS } from './field-tiers';
import { serialize } from './report.serializer';
import type { FullReport } from './report.types';

const report: FullReport = {
  report_id: '22222222-2222-4222-8222-222222222222',
  subject_ref: 'subj-xyz',
  env: 'sandbox',
  schema_version: '1.0.0',
  credit_limit: 10000,
  decision_status: 'approved',
  apr_tier: 'unconnected_30pct',
  portfolio_value: 10000,
  ltv: 0.3,
  apr_bps: 3000,
  computedAt: '2026-06-03T15:00:00.000Z',
  reason_codes: ['ELIGIBLE'],
  inputs: { positions: 1 },
  var: null,
  concentration: null,
};

describe('FIELD_TIERS response serializer [Plan 04]', () => {
  it('base tier omits ltv + reason_codes', () => {
    const out = serialize(report, 'base');
    expect('ltv' in out).toBe(false);
    expect('reason_codes' in out).toBe(false);
  });

  it('serializer reads the single FIELD_TIERS source-of-truth map', () => {
    const src = readFileSync(join(__dirname, 'report.serializer.ts'), 'utf8');
    expect(src).toMatch(/FIELD_TIERS/);
  });

  it('D-29 ECOA comment present on the reason_codes gating', () => {
    const src = readFileSync(join(__dirname, 'field-tiers.ts'), 'utf8');
    expect(src).toMatch(/D-29/);
    expect(src).toMatch(/ECOA/i);
    expect(FIELD_TIERS.reason_codes.minTier).toBe('full');
  });
});
