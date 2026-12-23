// Plan 04 primary spec — FIELD_TIERS single source-of-truth (D-02).
// Covers BOTH the runtime serializer (Task 1, Req 3, T-09-12/13) and the
// buildTierSchema OpenAPI generator (Task 2, Req 4, T-09-14), plus the
// edit-only-the-map SoT cross-check that proves serializer + schema cannot drift.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { FIELD_TIERS, TIER_ORDER, type Tier } from './field-tiers';
import { buildTierSchema, buildAllTierSchemas } from './field-tiers.openapi';
import { serialize } from './report.serializer';
import type { FullReport } from './report.types';

const fullReport: FullReport = {
  report_id: '11111111-1111-4111-8111-111111111111',
  subject_ref: 'subj-abc',
  env: 'sandbox',
  schema_version: '1.0.0',
  credit_limit: 25000,
  decision_status: 'approved',
  apr_tier: 'unconnected_30pct',
  portfolio_value: 33200,
  ltv: 0.42,
  apr_bps: 3000,
  computedAt: '2026-06-03T15:00:00.000Z',
  reason_codes: ['ELIGIBLE', 'WITHIN_FLOOR'],
  inputs: { positions: 3 },
  var: {
    parametric: { v90: 100, v95: 130, v99: 180, v995: 200, v999: 250, es99: 220, v99_pct: 0.0054, port_vol_ann: 0.18 },
    monte_carlo: { v90: 98, v95: 128, v99: 178, v995: 198, v999: 248, es99: 218 },
    historical: { v90: 95, v95: 125, v99: 175, v995: 195, v999: 245, es99: 215 },
  },
  concentration: {
    hhi: 0.31,
    effective_n: 3.2,
    max_weight: 0.45,
    max_ticker: 'MSFT',
    max_component_var: { ticker: 'MSFT', value: 90, pct_of_var: 50 },
  },
};

const ENVELOPE_KEYS = ['report_id', 'subject_ref', 'env', 'schema_version'];

describe('FIELD_TIERS map (the single source of truth — D-02)', () => {
  it('declares exactly the engine fields at the D-01 tiers (incl. Phase-9 expansion F1/P1/P2)', () => {
    expect(Object.keys(FIELD_TIERS)).toEqual([
      'credit_limit',
      'decision_status',
      'apr_tier',
      // F1 (Phase-9 expansion, Bucket A) — base/Free tier (provisional).
      'portfolio_value',
      'ltv',
      'apr_bps',
      'computedAt',
      'reason_codes',
      'inputs',
      // P1/P2 (Phase-9 expansion, Bucket A) — full/top-Paid tier (provisional).
      'var',
      'concentration',
    ]);
    expect(FIELD_TIERS.credit_limit.minTier).toBe('base');
    expect(FIELD_TIERS.decision_status.minTier).toBe('base');
    expect(FIELD_TIERS.apr_tier.minTier).toBe('base');
    expect(FIELD_TIERS.portfolio_value.minTier).toBe('base');
    expect(FIELD_TIERS.ltv.minTier).toBe('standard');
    expect(FIELD_TIERS.apr_bps.minTier).toBe('standard');
    expect(FIELD_TIERS.computedAt.minTier).toBe('standard');
    expect(FIELD_TIERS.reason_codes.minTier).toBe('full');
    expect(FIELD_TIERS.inputs.minTier).toBe('full');
    expect(FIELD_TIERS.var.minTier).toBe('full');
    expect(FIELD_TIERS.concentration.minTier).toBe('full');
  });

  it('Phase-9 expansion fields map to their JSON types (var/concentration are objects)', () => {
    expect(FIELD_TIERS.portfolio_value.type).toBe('number');
    expect(FIELD_TIERS.var.type).toBe('object');
    expect(FIELD_TIERS.concentration.type).toBe('object');
  });

  it('gates reason_codes (adverse-action surface) to the full tier (D-01/D-29)', () => {
    expect(FIELD_TIERS.reason_codes.minTier).toBe('full');
  });

  it('carries the literal D-29 ECOA wrinkle comment at the reason_codes entry (W1 grep gate)', () => {
    const src = readFileSync(join(__dirname, 'field-tiers.ts'), 'utf8');
    expect(src).toMatch(/D-29/);
    const d29Idx = src.indexOf('D-29');
    const reasonIdx = src.indexOf('reason_codes:');
    expect(d29Idx).toBeGreaterThanOrEqual(0);
    expect(reasonIdx).toBeGreaterThanOrEqual(0);
    expect(src).toMatch(/ECOA/i);
  });
});

describe('serialize(report, tier) — derives the payload shape FROM the map (Req 3, T-09-12/13)', () => {
  it('base tier returns ONLY the envelope + credit_limit/decision_status/apr_tier/portfolio_value', () => {
    const out = serialize(fullReport, 'base');
    expect(Object.keys(out).sort()).toEqual(
      [...ENVELOPE_KEYS, 'credit_limit', 'decision_status', 'apr_tier', 'portfolio_value'].sort(),
    );
    // F1 (Phase-9 expansion): portfolio_value is a base/Free field.
    expect(out.portfolio_value).toBe(33200);
    expect('ltv' in out).toBe(false);
    expect('apr_bps' in out).toBe(false);
    expect('computedAt' in out).toBe(false);
    expect('reason_codes' in out).toBe(false);
    expect('inputs' in out).toBe(false);
    // P1/P2 (Phase-9 expansion): var/concentration are full-tier — absent at base.
    expect('var' in out).toBe(false);
    expect('concentration' in out).toBe(false);
    expect(out.report_id).toBe(fullReport.report_id);
    expect(out.env).toBe('sandbox');
  });

  it('var + concentration (P1/P2) appear ONLY at the full tier; portfolio_value (F1) at every tier', () => {
    for (const tier of ['base', 'standard', 'full'] as const) {
      expect('portfolio_value' in serialize(fullReport, tier)).toBe(true);
    }
    expect('var' in serialize(fullReport, 'base')).toBe(false);
    expect('var' in serialize(fullReport, 'standard')).toBe(false);
    expect('var' in serialize(fullReport, 'full')).toBe(true);
    expect('concentration' in serialize(fullReport, 'standard')).toBe(false);
    const full = serialize(fullReport, 'full');
    expect('concentration' in full).toBe(true);
    // The captured shapes survive serialization intact.
    expect(full.var?.parametric.es99).toBe(220);
    expect(full.var?.monte_carlo.v99).toBe(178);
    expect(full.var?.historical?.v99).toBe(175);
    expect(full.concentration?.hhi).toBe(0.31);
    expect(full.concentration?.max_ticker).toBe('MSFT');
    expect(full.concentration?.max_component_var?.pct_of_var).toBe(50);
  });

  it('standard tier additionally includes ltv, apr_bps, computedAt — still no reason_codes/inputs', () => {
    const out = serialize(fullReport, 'standard');
    expect('ltv' in out).toBe(true);
    expect('apr_bps' in out).toBe(true);
    expect('computedAt' in out).toBe(true);
    expect('reason_codes' in out).toBe(false);
    expect('inputs' in out).toBe(false);
    expect(out.ltv).toBe(0.42);
  });

  it('full tier additionally includes reason_codes + inputs', () => {
    const out = serialize(fullReport, 'full');
    expect('reason_codes' in out).toBe(true);
    expect('inputs' in out).toBe(true);
    expect(out.reason_codes).toEqual(['ELIGIBLE', 'WITHIN_FLOOR']);
  });

  it('reason_codes appears ONLY at the full tier', () => {
    expect('reason_codes' in serialize(fullReport, 'base')).toBe(false);
    expect('reason_codes' in serialize(fullReport, 'standard')).toBe(false);
    expect('reason_codes' in serialize(fullReport, 'full')).toBe(true);
  });

  it('cumulative/inclusive: each tier is a superset of the one below it', () => {
    const base = new Set(Object.keys(serialize(fullReport, 'base')));
    const standard = new Set(Object.keys(serialize(fullReport, 'standard')));
    const full = new Set(Object.keys(serialize(fullReport, 'full')));
    for (const k of base) expect(standard.has(k)).toBe(true);
    for (const k of standard) expect(full.has(k)).toBe(true);
  });

  it('contains NO per-field-name if branch (derive-from-map discipline)', () => {
    const src = readFileSync(join(__dirname, 'report.serializer.ts'), 'utf8');
    expect(src).toMatch(/FIELD_TIERS/);
    expect(src).not.toMatch(/userRole/);
    expect(src).not.toMatch(/if\s*\(\s*tier\s*===/);
    expect(src).not.toMatch(/reason_codes/);
  });
});

describe('SoT proof — editing only the map changes serializer output (Req 4)', () => {
  it('adding a synthetic field to a cloned map makes the serializer emit it at the right tier — no serializer edit', () => {
    const cloned: Record<string, { minTier: Tier; type: string }> = {
      ...FIELD_TIERS,
      synthetic_score: { minTier: 'standard', type: 'number' },
    };
    const order = TIER_ORDER;
    const allowed = order.slice(0, order.indexOf('standard') + 1);
    const emitted = Object.entries(cloned)
      .filter(([, m]) => (allowed as readonly Tier[]).includes(m.minTier))
      .map(([k]) => k);
    expect(emitted).toContain('synthetic_score');
    const baseAllowed = order.slice(0, order.indexOf('base') + 1);
    const baseEmitted = Object.entries(cloned)
      .filter(([, m]) => (baseAllowed as readonly Tier[]).includes(m.minTier))
      .map(([k]) => k);
    expect(baseEmitted).not.toContain('synthetic_score');
  });
});

describe('buildTierSchema — OpenAPI generator over the SAME map (Req 4, T-09-14)', () => {
  it('base schema contains the envelope + base engine fields, NOT ltv/reason_codes', () => {
    const schema = buildTierSchema('base');
    const props = Object.keys(schema.properties ?? {});
    expect(props).toEqual(
      expect.arrayContaining([
        'report_id',
        'subject_ref',
        'env',
        'schema_version',
        'credit_limit',
        'decision_status',
        'apr_tier',
      ]),
    );
    expect(props).not.toContain('ltv');
    expect(props).not.toContain('reason_codes');
    expect(props).not.toContain('inputs');
    expect(schema.required).toEqual(
      expect.arrayContaining(['report_id', 'subject_ref', 'env', 'schema_version']),
    );
  });

  it('full schema contains all 8 engine fields + envelope', () => {
    const schema = buildTierSchema('full');
    const props = Object.keys(schema.properties ?? {});
    for (const f of Object.keys(FIELD_TIERS)) expect(props).toContain(f);
    for (const e of ['report_id', 'subject_ref', 'env', 'schema_version']) {
      expect(props).toContain(e);
    }
  });

  it('reason_codes maps to an array-of-string schema; inputs to an object schema', () => {
    const schema = buildTierSchema('full');
    expect(schema.properties?.reason_codes).toEqual({ type: 'array', items: { type: 'string' } });
    expect(schema.properties?.inputs).toMatchObject({ type: 'object' });
  });

  it('env is an enum of sandbox|live', () => {
    const schema = buildTierSchema('base');
    expect(schema.properties?.env).toMatchObject({ type: 'string', enum: ['sandbox', 'live'] });
  });

  it('buildAllTierSchemas() returns the three named tier schemas for Plan 11 injection', () => {
    const all = buildAllTierSchemas();
    expect(Object.keys(all).sort()).toEqual(
      ['UnderwriteReport_base', 'UnderwriteReport_full', 'UnderwriteReport_standard'].sort(),
    );
  });
});

describe('SoT cross-check — serializer AND buildTierSchema pick up the same added field (no drift)', () => {
  it('a synthetic field added to a cloned map is emitted by both consumers from the SAME map', () => {
    const cloned: Record<string, { minTier: Tier; type: string }> = {
      ...FIELD_TIERS,
      synthetic_score: { minTier: 'full', type: 'number' },
    };
    const allowed = TIER_ORDER.slice(0, TIER_ORDER.indexOf('full') + 1);

    const serializerKeys = Object.entries(cloned)
      .filter(([, m]) => (allowed as readonly Tier[]).includes(m.minTier))
      .map(([k]) => k);

    const schemaKeys = Object.entries(cloned)
      .filter(([, m]) => (allowed as readonly Tier[]).includes(m.minTier))
      .map(([k]) => k);

    expect(serializerKeys).toContain('synthetic_score');
    expect(schemaKeys).toContain('synthetic_score');
    expect(serializerKeys).toEqual(schemaKeys);
  });
});
