// field-tiers.openapi.ts — ONE pure transform over the SAME FIELD_TIERS map (D-02/D-25).
//
// buildTierSchema(tier) generates an OpenAPI SchemaObject per tier by iterating the
// identical FIELD_TIERS source-of-truth the runtime serializer iterates — so the
// documented shape and the served shape cannot drift (the no-drift SoT cross-check
// test proves this). Plan 11 injects buildAllTierSchemas() into the OpenAPI document
// via getSchemaPath/oneOf; the bootstrap injection itself is Plan 11's job.
//
// This Wave-2 plan does NOT depend on the Nest swagger package: it declares a local
// minimal SchemaObject type. The real swagger SchemaObject is structurally compatible,
// so Plan 11 can pass these straight into document.components.schemas.

import { FIELD_TIERS, TIER_ORDER, type Tier } from './field-tiers';

/**
 * Minimal structural OpenAPI SchemaObject — a subset of the Nest swagger
 * SchemaObject, sufficient for the tiered report schemas and structurally
 * compatible with it (Plan 11 swaps in the real type at injection time).
 */
export interface SchemaObject {
  type?: string;
  format?: string;
  enum?: string[];
  items?: SchemaObject;
  additionalProperties?: boolean | SchemaObject;
  properties?: Record<string, SchemaObject>;
  required?: string[];
  nullable?: boolean;
}

/** Map the FIELD_TIERS `type` token to an OpenAPI SchemaObject. */
const OPENAPI_TYPE: Record<string, SchemaObject> = {
  number: { type: 'number' },
  string: { type: 'string' },
  'string[]': { type: 'array', items: { type: 'string' } },
  object: { type: 'object', additionalProperties: true },
};

// A VaR/CVaR confidence band ($ 1-day losses across v90..v999 + ES99 at 99%).
const VAR_BAND: Record<string, SchemaObject> = {
  v90: { type: 'number' },
  v95: { type: 'number' },
  v99: { type: 'number' },
  v995: { type: 'number' },
  v999: { type: 'number' },
  es99: { type: 'number' },
};

// Phase-9 expansion (Bucket A): var/concentration are `object` in FIELD_TIERS (the
// gating SoT), but their nested shape can't be expressed in the {minTier,type} token.
// This override documents the REAL structure in the Swagger "Schema" tab so it matches
// report.analytics.ts + the example bodies. Gating still comes from FIELD_TIERS — this
// only enriches the `object` type detail (the no-drift SoT test asserts key presence).
const DETAILED_FIELD_SCHEMA: Record<string, SchemaObject> = {
  var: {
    type: 'object',
    nullable: true,
    properties: {
      parametric: {
        type: 'object',
        properties: { ...VAR_BAND, v99_pct: { type: 'number' }, port_vol_ann: { type: 'number' } },
      },
      monte_carlo: { type: 'object', properties: { ...VAR_BAND } },
      historical: { type: 'object', nullable: true, properties: { ...VAR_BAND } },
    },
  },
  concentration: {
    type: 'object',
    nullable: true,
    properties: {
      hhi: { type: 'number' },
      effective_n: { type: 'number' },
      max_weight: { type: 'number' },
      max_ticker: { type: 'string' },
      max_component_var: {
        type: 'object',
        nullable: true,
        properties: {
          ticker: { type: 'string' },
          value: { type: 'number' },
          pct_of_var: { type: 'number', nullable: true },
        },
      },
    },
  },
};

/** Build one response SchemaObject for a tier: cumulative/inclusive (D-01). */
export function buildTierSchema(tier: Tier): SchemaObject {
  const allowed = TIER_ORDER.slice(0, TIER_ORDER.indexOf(tier) + 1);

  const gated: Record<string, SchemaObject> = {};
  for (const [field, meta] of Object.entries(FIELD_TIERS)) {
    if ((allowed as readonly Tier[]).includes(meta.minTier)) {
      // Prefer a detailed nested schema (var/concentration) when one exists; else
      // fall back to the FIELD_TIERS type-token mapping.
      gated[field] = DETAILED_FIELD_SCHEMA[field] ?? OPENAPI_TYPE[meta.type] ?? { type: 'string' };
    }
  }

  // Report envelope (a planning decision, 09-CONTEXT.md) — never tier-gated.
  return {
    type: 'object',
    properties: {
      report_id: { type: 'string', format: 'uuid' },
      subject_ref: { type: 'string' },
      env: { type: 'string', enum: ['sandbox', 'live'] },
      schema_version: { type: 'string' },
      ...gated,
    },
    required: ['report_id', 'subject_ref', 'env', 'schema_version'],
  };
}

/**
 * The three named tier schemas Plan 11 injects into the OpenAPI document
 * (document.components.schemas[`UnderwriteReport_${tier}`]).
 */
export function buildAllTierSchemas(): Record<
  'UnderwriteReport_base' | 'UnderwriteReport_standard' | 'UnderwriteReport_full',
  SchemaObject
> {
  return {
    UnderwriteReport_base: buildTierSchema('base'),
    UnderwriteReport_standard: buildTierSchema('standard'),
    UnderwriteReport_full: buildTierSchema('full'),
  };
}
