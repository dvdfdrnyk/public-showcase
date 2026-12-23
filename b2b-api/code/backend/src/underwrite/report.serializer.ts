// report.serializer.ts — derives the response shape FROM FIELD_TIERS (D-02).
//
// There is NO per-field-name `if` branch here. The function iterates the single
// FIELD_TIERS source-of-truth map and filters by the cumulative/inclusive tier
// order (D-01). Output minimization (OWASP API #3) is enforced server-side: a
// base-tier key gets only base fields; extended fields are ABSENT (not null).
// The tier is resolved from the caller's API key server-side, never from client
// input — this replaces the apps/api per-role if/else field strip.

import { FIELD_TIERS, TIER_ORDER, type Tier } from './field-tiers';
import type { FullReport, TieredReport } from './report.types';

/** Envelope fields are NEVER tier-gated (a planning decision, 09-CONTEXT.md). */
const ENVELOPE_FIELDS = ['report_id', 'subject_ref', 'env', 'schema_version'] as const;

/**
 * Project a FullReport down to the fields the given tier is entitled to.
 * Cumulative/inclusive: `allowed` is every tier up to and including `tier`.
 */
export function serialize(report: FullReport, tier: Tier): TieredReport {
  const allowed = TIER_ORDER.slice(0, TIER_ORDER.indexOf(tier) + 1);
  const bag = report as unknown as Record<string, unknown>;

  const envelope = Object.fromEntries(ENVELOPE_FIELDS.map((k) => [k, bag[k]]));

  const gated = Object.fromEntries(
    Object.entries(FIELD_TIERS)
      .filter(([, meta]) => (allowed as readonly Tier[]).includes(meta.minTier))
      .map(([key]) => [key, bag[key]]),
  );

  return { ...envelope, ...gated } as unknown as TieredReport;
}
