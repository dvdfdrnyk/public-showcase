import type { PerLenderCapacity, ScrubSnapshot } from '../matching/types';
import type { CheckResult } from './cross-reference.service';

/**
 * merchant-profile.assembly.ts — the PURE §11 MerchantProfile assembly (Plan 10.5-07, REQ-6,
 * D-13). This module holds the deterministic, Prisma-free assembly logic so it is unit-testable
 * without a DB; MerchantProfileService (the NestJS service) does the org-scoped Prisma reads and
 * delegates the math here.
 *
 * THE PROFILE is the single consolidated object that assembles the §1-§13 outputs and becomes the
 * SOLE input consumed by the matching engine, the summary PDF, and the FE. Every numeric field
 * carries a provenance tag + its explanation inputs:
 *
 *   - computed     : MetricRecord-derived from the canonical transactions (revenue, ADB,
 *                    negative days, NSF count, DSCR proxy, fixed obligations, supportable advance)
 *   - stated       : intake/unverified (FICO, time-in-business, requested advance)
 *   - unavailable  : not computable (holdback when card-settlement volume is not isolable, D-08)
 *
 * AGGREGATION (Pitfall 5): the profile is built per-account then aggregated per-merchant. The
 * per-account true_revenue is ALREADY transfer-net (the worker _TRANSFER_TOKENS exclusion in
 * scrub/metrics.py), so the aggregate revenue is the SUM of the per-account true_revenue figures.
 * The inter-account transfer is NEVER re-summed from raw credits.
 *
 * REGRESSION GUARD (Pitfall 3): profileToScrubSnapshot must yield BYTE-IDENTICAL values for the
 * five selling-state ScrubSnapshot fields the matcher reads, so the Phase 10 selling-state gates
 * stay green. The profile is a SUPERSET of the old buildScrubSnapshot output.
 */

/** The provenance taxonomy: how a profile field's value was established (RESEARCH Pattern 4). */
export type Provenance = 'computed' | 'stated' | 'unavailable';

/** One profile field: its value + how it was established + the inputs that produced it. */
export interface ProfileField<T> {
  value: T;
  provenance: Provenance;
  inputs: Record<string, unknown>;
}

/** A ScrubMetric-shaped row ({name, value:{value, basis}, inputs}) the worker persisted. */
export interface ScrubMetricRow {
  name: string;
  value: unknown;
  inputs?: unknown;
}

/** One account's persisted per-account scrub metrics. */
export interface PerAccountMetrics {
  account: string;
  metrics: ScrubMetricRow[];
}

/** The raw source the api assembles a profile from (the Prisma reads, gathered by the service). */
export interface MerchantProfileSource {
  dealId: string;
  /** The Deal.merchantInfo intake blob (FICO, requested advance, …) — STATED/unverified. */
  merchantInfo: unknown;
  /**
   * The Deal.recordDetails intake blob (the editable merchant record) — STATED. The requested
   * advance is entered here as a currency STRING at `business.requestedAmount`; the assembly
   * derives the numeric requestedAdvance the matcher scores from it (deals.service.ts). Optional
   * so legacy/synthetic sources that only carry merchantInfo keep assembling unchanged.
   */
  recordDetails?: unknown;
  /** Time in business in months (Deal intake) — STATED. */
  timeInBusinessMonths: number | null;
  /** Merchant NAICS (Deal intake). */
  naics: string | null;
  /** Merchant US state (Deal intake). */
  state: string | null;
  /** The persisted per-account scrub metrics (one entry per bank account). */
  perAccount: PerAccountMetrics[];
}

/** A per-lender capacity entry merged onto the profile (§12 per-lender, plan 06). */
export interface PerLenderCapacityEntry {
  lenderId: string;
  capacity: PerLenderCapacity;
}

/** The §9 cross-reference result merged onto the profile (plan 05). */
export interface CrossReferenceResult {
  checks: CheckResult[];
  raised: number;
}

/** Optional merged §9 + §12 results assembled alongside the per-account scrub. */
export interface MerchantProfileMergeInputs {
  crossReference?: CrossReferenceResult | null;
  perLenderCapacity?: PerLenderCapacityEntry[];
}

/**
 * The consolidated MerchantProfile DTO — the sole input for matching / the summary PDF / the FE.
 * Every numeric field is a ProfileField carrying its provenance + inputs.
 */
export interface MerchantProfile {
  dealId: string;
  // ── computed (MetricRecord-derived) ───────────────────────────────────────────────────────
  monthlyRevenue: ProfileField<number>;
  averageDailyBalance: ProfileField<number>;
  negativeDays: ProfileField<number>;
  nsfCount: ProfileField<number>;
  dscrProxy: ProfileField<number>;
  fixedObligationsTotal: ProfileField<number>;
  supportableAdvance: ProfileField<number>;
  // ── stated (intake/unverified) ──────────────────────────────────────────────────────────────
  fico: ProfileField<number>;
  timeInBusinessMonths: ProfileField<number>;
  requestedAdvance: ProfileField<number>;
  // ── unavailable when not computable (D-08) ────────────────────────────────────────────────
  holdbackCapacity: ProfileField<number>;
  // ── intake business attributes (non-numeric; carried for the matcher snapshot) ──────────────
  naics: string | null;
  state: string | null;
  // ── merged sections ─────────────────────────────────────────────────────────────────────────
  crossReference: CrossReferenceResult | null;
  perLenderCapacity: PerLenderCapacityEntry[];
}

/** Coerce a ScrubMetric row's headline value ({value:{value}} shape) to a finite number or NaN. */
function rowNumber(row: ScrubMetricRow | undefined): number {
  if (!row) return NaN;
  const raw = (row.value as { value?: unknown })?.value ?? row.value;
  const num = typeof raw === 'string' ? Number(raw) : typeof raw === 'number' ? raw : NaN;
  return Number.isFinite(num) ? num : NaN;
}

/** The inputs object carried on a metric row (or {} when absent). */
function rowInputs(row: ScrubMetricRow | undefined): Record<string, unknown> {
  const i = row?.inputs;
  return i && typeof i === 'object' ? (i as Record<string, unknown>) : {};
}

/**
 * Coerce a requested-advance value to a finite number, stripping currency formatting (a leading
 * `$`, thousands commas, and whitespace) from a string. Returns `undefined` for an absent, blank,
 * or unparseable value so the caller can tell "no requested advance stated" apart from a genuine 0.
 */
function parseCurrencyAmount(raw: unknown): number | undefined {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : undefined;
  if (typeof raw !== 'string') return undefined;
  const cleaned = raw.replace(/[$,\s]/g, '');
  if (cleaned === '') return undefined;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : undefined;
}

/**
 * Resolve the merchant's requested advance for the matcher. The intake persists it as a currency
 * STRING at `recordDetails.business.requestedAmount` (the editable record's source of truth), so
 * read + parse THAT first; a numeric `merchantInfo.requestedAdvance` is accepted as a fallback for
 * any path that wrote it directly. `stated` is the presence flag profileToScrubSnapshot reads to
 * emit `undefined` when nothing was provided — a legitimately-stated 0 stays 0 (Pitfall 3).
 */
function deriveRequestedAdvance(
  source: MerchantProfileSource,
  merchant: Record<string, unknown>,
): { value: number; stated: boolean; source: string } {
  const rd = (source.recordDetails ?? {}) as { business?: { requestedAmount?: unknown } };
  const fromRecord = parseCurrencyAmount(rd.business?.requestedAmount);
  if (fromRecord !== undefined) {
    return { value: fromRecord, stated: true, source: 'recordDetails.business.requestedAmount' };
  }
  const fromMerchant = parseCurrencyAmount(merchant.requestedAdvance);
  if (fromMerchant !== undefined) {
    return { value: fromMerchant, stated: true, source: 'merchantInfo.requestedAdvance' };
  }
  return { value: 0, stated: false, source: 'recordDetails.business.requestedAmount' };
}

/**
 * Assemble the consolidated MerchantProfile from the per-account scrub + the intake fields, then
 * merge the §9 cross-reference + the §12 per-lender capacity. Pure + deterministic.
 *
 * Aggregation rule (Pitfall 5): true_revenue is SUMMED across accounts (each is already
 * transfer-net); ADB / negative-days / NSF are summed across accounts (a multi-account merchant's
 * window-wide totals); the §8/§12 single-merchant figures (DSCR, fixed obligations, supportable
 * advance) read the merchant-level row where present. For the single-account fixtures this reduces
 * to the legacy single-account values, so the parity guard holds.
 */
export function assembleProfile(
  source: MerchantProfileSource,
  merge: MerchantProfileMergeInputs = {},
): MerchantProfile {
  // Sum the additive computed metrics across accounts (each per-account true_revenue is
  // transfer-net; the inter-account transfer is NEVER re-summed from raw credits).
  let revenueSum = 0;
  let adbSum = 0;
  let negDaysSum = 0;
  let nsfSum = 0;
  const revenueInputsByAccount: Record<string, unknown> = {};

  // Merchant-level §8/§12 rows (DSCR / fixed obligations / supportable advance / holdback) are
  // single-valued per merchant; take the first account that carries each.
  let dscrRow: ScrubMetricRow | undefined;
  let fixedObligationsRow: ScrubMetricRow | undefined;
  let supportableAdvanceRow: ScrubMetricRow | undefined;
  let holdbackRow: ScrubMetricRow | undefined;

  for (const acct of source.perAccount) {
    const byName = new Map<string, ScrubMetricRow>();
    for (const m of acct.metrics) byName.set(m.name, m);

    const rev = rowNumber(byName.get('true_revenue'));
    if (Number.isFinite(rev)) {
      revenueSum += rev;
      revenueInputsByAccount[acct.account] = rowInputs(byName.get('true_revenue'));
    }
    const adb = rowNumber(byName.get('average_daily_balance'));
    if (Number.isFinite(adb)) adbSum += adb;
    const neg = rowNumber(byName.get('negative_days'));
    if (Number.isFinite(neg)) negDaysSum += neg;
    const nsf = rowNumber(byName.get('nsf_count'));
    if (Number.isFinite(nsf)) nsfSum += nsf;

    if (!dscrRow && byName.has('dscr_proxy')) dscrRow = byName.get('dscr_proxy');
    if (!fixedObligationsRow && byName.has('fixed_obligations_total'))
      fixedObligationsRow = byName.get('fixed_obligations_total');
    if (!supportableAdvanceRow && byName.has('supportable_advance_high'))
      supportableAdvanceRow = byName.get('supportable_advance_high');
    if (!supportableAdvanceRow && byName.has('supportable_advance'))
      supportableAdvanceRow = byName.get('supportable_advance');
    if (!holdbackRow && byName.has('holdback_capacity'))
      holdbackRow = byName.get('holdback_capacity');
  }

  const merchant = (source.merchantInfo ?? {}) as Record<string, unknown>;
  // FICO reaches the profile from the intake blob. The demo + the create-deal DTO write the
  // self-reported score as `merchantInfo.ficoIfProvided` (create-deal.dto.ts), so read THAT first;
  // fall back to a legacy `merchantInfo.fico` for any older row that stored it under that key.
  // (Reading only `merchantInfo.fico` was the bug: nothing writes that key, so FICO was always 0.)
  const ficoRaw = merchant.ficoIfProvided ?? merchant.fico;
  const ficoNum = Number(ficoRaw);
  const ficoSource =
    merchant.ficoIfProvided != null ? 'merchantInfo.ficoIfProvided' : 'merchantInfo.fico';
  const requested = deriveRequestedAdvance(source, merchant);

  // Holdback provenance: 'unavailable' when the worker marked it so (card volume not isolable,
  // D-08) — the worker persists the headline as 0 with provenance carried in the row inputs.
  const holdbackInputs = rowInputs(holdbackRow);
  const holdbackUnavailable =
    holdbackInputs.provenance === 'unavailable' || holdbackRow === undefined;

  const computed = <T>(value: T, inputs: Record<string, unknown>): ProfileField<T> => ({
    value,
    provenance: 'computed',
    inputs,
  });
  const stated = <T>(value: T, inputs: Record<string, unknown>): ProfileField<T> => ({
    value,
    provenance: 'stated',
    inputs,
  });

  return {
    dealId: source.dealId,
    monthlyRevenue: computed(revenueSum, {
      accounts: source.perAccount.length,
      perAccountTrueRevenue: revenueInputsByAccount,
      aggregationRule: 'sum of per-account transfer-net true_revenue',
    }),
    averageDailyBalance: computed(adbSum, { accounts: source.perAccount.length }),
    negativeDays: computed(negDaysSum, { accounts: source.perAccount.length }),
    nsfCount: computed(nsfSum, { accounts: source.perAccount.length }),
    dscrProxy: computed(Number.isFinite(rowNumber(dscrRow)) ? rowNumber(dscrRow) : 0, rowInputs(dscrRow)),
    fixedObligationsTotal: computed(
      Number.isFinite(rowNumber(fixedObligationsRow)) ? rowNumber(fixedObligationsRow) : 0,
      rowInputs(fixedObligationsRow),
    ),
    supportableAdvance: computed(
      Number.isFinite(rowNumber(supportableAdvanceRow)) ? rowNumber(supportableAdvanceRow) : 0,
      rowInputs(supportableAdvanceRow),
    ),
    fico: stated(Number.isFinite(ficoNum) ? ficoNum : 0, { source: ficoSource, verified: false }),
    timeInBusinessMonths: stated(source.timeInBusinessMonths ?? 0, {
      source: 'deal.timeInBusinessMonths',
      verified: false,
    }),
    requestedAdvance: stated(requested.value, {
      source: requested.source,
      verified: false,
      // 'stated' provenance is the presence signal: a finite requested advance was provided.
      // profileToScrubSnapshot reads this to reproduce the old path's `undefined`-when-absent
      // exactly (so a legitimately-stated 0 is NOT collapsed to undefined). Pitfall 3.
      stated: requested.stated,
    }),
    holdbackCapacity: {
      value: Number.isFinite(rowNumber(holdbackRow)) ? rowNumber(holdbackRow) : 0,
      provenance: holdbackUnavailable ? 'unavailable' : 'computed',
      inputs: holdbackInputs,
    },
    naics: source.naics,
    state: source.state,
    crossReference: merge.crossReference ?? null,
    perLenderCapacity: merge.perLenderCapacity ?? [],
  };
}

/**
 * Derive the matcher's ScrubSnapshot from the assembled profile (Pitfall 3). This MUST be
 * byte-identical to the old buildScrubSnapshot output for the five selling-state fields: the
 * profile is a superset, this projects it back to the exact ScrubSnapshot shape the matching
 * engine scores. `requestedAdvance` is `undefined` when none was stated (mirroring the old path).
 */
export function profileToScrubSnapshot(profile: MerchantProfile): ScrubSnapshot {
  // The old path emitted the finite requested advance, else `undefined`. The presence flag on
  // the requestedAdvance field's inputs reproduces that exactly (a legitimately-stated 0 stays 0).
  const requestedStated = profile.requestedAdvance.inputs.stated === true;
  return {
    monthlyRevenue: profile.monthlyRevenue.value,
    timeInBusinessMonths: profile.timeInBusinessMonths.value,
    fico: profile.fico.value,
    naics: profile.naics,
    state: profile.state,
    averageDailyBalance: profile.averageDailyBalance.value,
    negativeDays: profile.negativeDays.value,
    nsfCount: profile.nsfCount.value,
    requestedAdvance: requestedStated ? profile.requestedAdvance.value : undefined,
  };
}
