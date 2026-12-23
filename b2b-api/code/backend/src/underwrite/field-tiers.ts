// field-tiers.ts — the SINGLE SOURCE OF TRUTH for output-field tier gating (D-02).
//
// This map is the sole authority for which output tier exposes which report field.
// BOTH consumers derive from it and cannot drift:
//   - report.serializer.ts  → the runtime response shape (cumulative/inclusive, D-01)
//   - field-tiers.openapi.ts → the generated OpenAPI SchemaObject per tier (D-25)
//
// Adding a report field = ONE edit here (a single new entry). No serializer or
// schema-generator change is needed — proven by the edit-only-the-map test
// (field-tiers.spec.ts). This is a hard architectural requirement, not a convention.
//
// Tiers are cumulative/inclusive (D-01): a `standard` tier returns everything `base`
// returns plus its own fields; `full` returns standard + base + its own. The serializer
// resolves the tier from the API key server-side (never from the client) — output
// minimization (OWASP API #3), replacing the apps/api per-role if/else field strip.

export type Tier = 'base' | 'standard' | 'full';

/** Cumulative/inclusive ordering (D-01). Index in this array = inclusion depth. */
export const TIER_ORDER = ['base', 'standard', 'full'] as const;

export const FIELD_TIERS = {
  credit_limit: { minTier: 'base', type: 'number' },
  decision_status: { minTier: 'base', type: 'string' },
  apr_tier: { minTier: 'base', type: 'string' },
  // F1 (Phase-9 report expansion, Bucket A): portfolio (submitted total) value
  // promoted to a first-class field. PROVISIONAL TIER: base/Free. The Free/Paid →
  // base/standard/full product mapping is NOT yet confirmed — re-tiering is a
  // one-line edit here (see 09-REPORT-EXPANSION-ANALYSIS.md §7 / open-decision).
  portfolio_value: { minTier: 'base', type: 'number' },
  ltv: { minTier: 'standard', type: 'number' },
  apr_bps: { minTier: 'standard', type: 'number' },
  computedAt: { minTier: 'standard', type: 'string' },
  // D-29: ECOA adverse-action reasons — reason_codes exposed at full tier only; base/standard tiers see a denial without reason detail (see 09-CONTEXT.md D-29)
  reason_codes: { minTier: 'full', type: 'string[]' },
  inputs: { minTier: 'full', type: 'object' },
  // P1/P2 (Phase-9 report expansion, Bucket A): VaR/CVaR (parametric / Monte-Carlo /
  // historical-sim + ES99) and concentration (HHI / Effective-N / max weight /
  // component VaR), already computed by runRiskCompute + previously discarded.
  // PROVISIONAL TIER: full/top-Paid (same caveat as portfolio_value above).
  var: { minTier: 'full', type: 'object' },
  concentration: { minTier: 'full', type: 'object' },
} as const satisfies Record<string, { minTier: Tier; type: string }>;

export type ReportField = keyof typeof FIELD_TIERS;
