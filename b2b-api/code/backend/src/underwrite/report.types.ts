// report.types.ts — the report envelope + the full engine-output shape.
//
// FullReport = the report envelope (a planning decision, 09-CONTEXT.md) wrapping
// every engine field declared in FIELD_TIERS. The serializer takes a FullReport and
// projects it down to the tier the caller's key allows. The envelope fields
// (report_id, subject_ref, env, schema_version) are NEVER tier-gated.

import type { ReportVar, ReportConcentration } from './report.analytics';

export type ReportEnv = 'sandbox' | 'live';

/** The non-tier-gated report envelope (a planning decision, 09-CONTEXT.md). */
export interface ReportEnvelope {
  report_id: string;
  subject_ref: string;
  env: ReportEnv;
  schema_version: string;
}

/**
 * The full underwriting report: the envelope + ALL tier-gated engine fields
 * (the 8 fields declared in FIELD_TIERS). The serializer minimizes this down
 * to the caller's tier.
 */
export interface FullReport extends ReportEnvelope {
  credit_limit: number;
  decision_status: string;
  apr_tier: string;
  /** F1 (Phase-9 expansion) — first-class portfolio (submitted total) value. */
  portfolio_value: number;
  ltv: number;
  apr_bps: number;
  computedAt: string;
  reason_codes: string[];
  inputs: Record<string, unknown>;
  /** P1 (Phase-9 expansion) — VaR/CVaR; null on the denial/ineligible path. */
  var: ReportVar | null;
  /** P2 (Phase-9 expansion) — concentration risk; null when no equity universe. */
  concentration: ReportConcentration | null;
}

/**
 * The tier-projected output. The envelope is always present; the engine fields
 * are present-or-absent depending on the tier (absent, not null). Typed as a
 * partial over the engine fields because the concrete key set is resolved at
 * runtime from FIELD_TIERS.
 */
export type TieredReport = ReportEnvelope & Partial<Omit<FullReport, keyof ReportEnvelope>>;
