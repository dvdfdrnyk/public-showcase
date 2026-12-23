/** Shared view types for the dashboard ↔ /subscriber/* contract (Plan 13). */

export type Tier = 'base' | 'standard' | 'full';
export type KeyEnv = 'sandbox' | 'live';
export type KeyStatus = 'active' | 'disabled' | 'revoked';

/** A key as the dashboard sees it — NEVER the full secret (only the prefix). */
export interface ApiKeyView {
  apiKeyId: string;
  displayPrefix: string;
  env: KeyEnv;
  outputTier: Tier;
  rateTier: Tier;
  status: KeyStatus;
  createdAt: string;
  /** Rotation grace deadline (ISO) — when this rotated-out key stops resolving (F-14). */
  graceUntil?: string | null;
  /** displayPrefix of the replacement key this one was rotated to, if any (F-14). */
  rotatingToPrefix?: string | null;
  /** When this key's lineage was last rotated (ISO); null/absent → "Never" (F-18). */
  lastRotatedAt?: string | null;
}

/** The mint result — the full secret is present ONCE here, shown then discarded. */
export interface MintedKey {
  apiKeyId: string;
  full: string;
  displayPrefix: string;
  env: KeyEnv;
  outputTier: Tier;
  rateTier: Tier;
}

export interface TierInfo {
  tier: Tier;
  cap: number;
}

export interface CostBreakdownView {
  simulated: true;
  note: string;
  counts: number;
  simulatedCostUsd: number;
  breakdown: {
    perRequest: number;
    perUnderwriteCompute: number;
    marketData: number;
    overage: number;
    outputTierPremium: number;
  };
}

export interface ReportView {
  id: string;
  env: KeyEnv;
  subjectRef: string;
  decisionStatus: string;
  aprTier: string;
  creditLimit: number;
  computedAt: string;
}

/** One metered call in the SIMULATED usage history (F-8). */
export interface UsageCallView {
  /** ISO timestamp the call was metered. */
  at: string;
  endpoint: string;
  tier: Tier;
  simulatedCostUsd: number;
  /** Masked prefix of the key that made the call; null if that key was deleted (F-11). */
  keyPrefix: string | null;
}

/** Full report body for the click-to-view JSON (F-9); subject_ref is masked server-side. */
/**
 * The report detail, trimmed server-side to the account's subscription tier: the
 * optional fields are present only at the tier that first sees them.
 */
export interface ReportDetail {
  report_id: string;
  subject_ref: string;
  env: KeyEnv;
  schema_version: string;
  credit_limit: number;
  decision_status: string;
  apr_tier: string;
  portfolio_value?: number;
  ltv?: number | null;
  apr_bps?: number | null;
  computedAt?: string;
  reason_codes?: string[];
  inputs?: Record<string, unknown> | null;
  var?: unknown;
  concentration?: unknown;
}

export interface RosterRow {
  accountId: string;
  subscriptionTier: Tier;
  keyCount: number;
  envs: KeyEnv[];
  /**
   * The signed subscriber session token (CR-04) — the value carried in the
   * X-Subscriber-Session header to sign in. NOT the bare accountId.
   */
  sessionToken: string;
}

export interface AccessGroupView {
  id: string;
  name: string;
  keyIds: string[];
  createdAt: string;
}
