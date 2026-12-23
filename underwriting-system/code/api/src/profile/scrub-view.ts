import { assembleProfile, type MerchantProfileSource } from './merchant-profile.assembly';

/**
 * scrub-view.ts — the PURE mapping from the persisted scrub data (ScrubMetric rows + the Deal
 * intake + DetectedPosition rows) to the FRONTEND MerchantProfile shape (frontend seedData.ts).
 *
 * This is a SEPARATE projection from the internal §11 MerchantProfile (merchant-profile.assembly):
 * the FE consumes a screen-5 view-model (ExplainedMetric<number> per headline metric, monthly
 * revenue bars, detected positions, obligations/capacity ProfileMetric lists, a risk note), NOT the
 * provenance-tagged matcher DTO. The screen-5 read MUST NOT mutate anything (no cross-reference
 * run), so this maps the rows directly + reuses assembleProfile (a pure function) for the §8/§12
 * obligation/capacity figures. Decimal strings are coerced to JS numbers.
 *
 * EMPTY-SAFE: a deal with no scrub metrics yields zeroed ExplainedMetrics (value 0, empty inputs),
 * empty bars, empty detectedPositions, and a generic risk note — never a throw.
 */

/** The provenance taxonomy carried on the FE consolidated-profile fields. */
export type FeProvenance = 'computed' | 'stated' | 'unavailable';

/** The FE ExplainedMetric<number> (seedData.ts). */
export interface FeExplainedMetric {
  value: number;
  howCalculated: { label: string; inputs: string[] };
  provenance?: FeProvenance;
}

/** The FE DetectedPosition (seedData.ts). */
export interface FeDetectedPosition {
  funderGuess: string;
  cadence: 'daily' | 'weekly';
  estimatedPayment: number;
}

/** The FE ProfileMetric for §8 obligations / §12 capacity (seedData.ts). */
export interface FeProfileMetric {
  label: string;
  display: string;
  provenance: FeProvenance;
  inputs: string[];
}

/** The FE MerchantProfile (seedData.ts) — the screen-5 view-model. */
export interface FeMerchantProfile {
  dealId: string;
  trueMonthlyRevenueAvg: FeExplainedMetric;
  averageDailyBalance: FeExplainedMetric;
  negativeDays: FeExplainedMetric;
  nsfCount: FeExplainedMetric;
  depositsPerMonth: FeExplainedMetric;
  monthlyRevenueBars: { month: string; revenue: number }[];
  detectedPositions: FeDetectedPosition[];
  riskNote: string;
  obligations?: FeProfileMetric[];
  capacity?: FeProfileMetric[];
}

/** A persisted ScrubMetric row ({name, value:{value, basis}, inputs}). */
export interface ScrubMetricRowInput {
  name: string;
  value: unknown;
  inputs: unknown;
}

/** A persisted DetectedPosition row (Decimal estimatedPayment coerced upstream or here). */
export interface DetectedPositionRowInput {
  funderGuess: string;
  cadence: string;
  estimatedPayment: unknown;
}

/** Coerce a Decimal-string / number / nested {value} to a finite number (0 on failure). */
function num(value: unknown): number {
  const raw = (value as { value?: unknown })?.value ?? value;
  const n = typeof raw === 'number' ? raw : Number(raw as never);
  return Number.isFinite(n) ? n : 0;
}

/** The "basis" string off a ScrubMetric value ({basis,value}); '' when absent. */
function basisOf(row: ScrubMetricRowInput | undefined): string {
  const b = (row?.value as { basis?: unknown })?.basis;
  return typeof b === 'string' ? b : '';
}

/** Format a number as USD currency for a ProfileMetric display ($20,000.00). */
function usd(n: number): string {
  return `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** USD without the leading $ (for short inputs e.g. "Payroll 8,200.00"). */
function money(n: number): string {
  return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** The 12 full month names indexed 0..11. */
const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

/**
 * Build a screen-5 ExplainedMetric from a ScrubMetric row: value coerced to a number, label = the
 * row's basis, inputs = the short input strings the row carries. Always 'computed' (these are the
 * worker MetricRecord-derived headline metrics).
 */
function explained(
  row: ScrubMetricRowInput | undefined,
  inputs: string[],
): FeExplainedMetric {
  return {
    value: row ? num((row.value as { value?: unknown }) ?? row.value) : 0,
    howCalculated: { label: basisOf(row), inputs },
    provenance: 'computed',
  };
}

/** Short input strings for true_revenue: per-qualifying-credit + the exclusion rule note. */
function revenueInputs(row: ScrubMetricRowInput | undefined): string[] {
  const i = (row?.inputs ?? {}) as Record<string, unknown>;
  const out: string[] = [];
  const qualifying = Array.isArray(i.qualifying) ? (i.qualifying as Record<string, unknown>[]) : [];
  for (const q of qualifying.slice(0, 6)) {
    const desc = typeof q.description === 'string' ? q.description : 'Qualifying credit';
    out.push(`${desc} ${money(num(q.amount))}`);
  }
  if (Array.isArray(i.excluded) && (i.excluded as unknown[]).length > 0) {
    out.push('Excludes transfers, MCA proceeds, and reversals');
  }
  return out;
}

/** Short input strings for average_daily_balance: the day count + the EOD-sum basis. */
function adbInputs(row: ScrubMetricRowInput | undefined): string[] {
  const i = (row?.inputs ?? {}) as Record<string, unknown>;
  const out: string[] = [];
  if (i.days !== undefined) out.push(`${num(i.days)} calendar days in period`);
  if (i.sum_eod !== undefined) out.push(`Sum of end-of-day balances ${money(num(i.sum_eod))}`);
  return out;
}

/** Short input strings for negative_days: each negative day (or a no-negatives note). */
function negativeDaysInputs(row: ScrubMetricRowInput | undefined): string[] {
  const i = (row?.inputs ?? {}) as Record<string, unknown>;
  const days = Array.isArray(i.days_negative) ? (i.days_negative as unknown[]) : [];
  if (days.length === 0) return ['No calendar day ended with a negative balance'];
  return days.slice(0, 6).map((d) => String(d));
}

/** Short input strings for nsf_count: each NSF event (or a no-events note). */
function nsfInputs(row: ScrubMetricRowInput | undefined): string[] {
  const i = (row?.inputs ?? {}) as Record<string, unknown>;
  const events = Array.isArray(i.events) ? (i.events as unknown[]) : [];
  if (events.length === 0) return ['No NSF, returned-item, or overdraft events detected'];
  return events.slice(0, 6).map((e) => {
    if (e && typeof e === 'object') {
      const ev = e as Record<string, unknown>;
      const desc = typeof ev.description === 'string' ? ev.description : 'NSF event';
      return ev.amount !== undefined ? `${desc} ${money(num(ev.amount))}` : desc;
    }
    return String(e);
  });
}

/** Short input strings for deposits-per-month: the qualifying-deposit count. */
function depositInputs(row: ScrubMetricRowInput | undefined): string[] {
  const i = (row?.inputs ?? {}) as Record<string, unknown>;
  const out: string[] = [];
  if (i.qualifying_deposit_count !== undefined) {
    out.push(`${num(i.qualifying_deposit_count)} qualifying credit transactions`);
  }
  return out;
}

/**
 * Map the persisted scrub data to the FE MerchantProfile view-model. Pure + empty-safe. The
 * obligations/capacity lists are emitted ONLY when the §8/§12 metrics are present (assembleProfile
 * carries provenance) — they are optional on the FE shape.
 */
export function scrubToFeProfile(args: {
  source: MerchantProfileSource;
  detectedPositions: DetectedPositionRowInput[];
}): FeMerchantProfile {
  const { source, detectedPositions } = args;

  // Index the per-deal scrub rows by name (single account per deal in this build).
  const byName = new Map<string, ScrubMetricRowInput>();
  for (const acct of source.perAccount) {
    for (const m of acct.metrics) {
      byName.set(m.name, { name: m.name, value: m.value, inputs: m.inputs });
    }
  }

  const trueRevenueRow = byName.get('true_revenue');
  const trendRow = byName.get('month_over_month_trend');

  // monthlyRevenueBars: the per-month revenue array (month_over_month_trend.inputs.monthly_revenue).
  const trendInputs = (trendRow?.inputs ?? {}) as Record<string, unknown>;
  const monthly = Array.isArray(trendInputs.monthly_revenue)
    ? (trendInputs.monthly_revenue as unknown[])
    : [];
  // Anchor the bars to the deal's statement period when known; else generic "Month N".
  const monthlyRevenueBars = monthly.map((m, idx) => ({
    month: MONTH_NAMES[idx % 12],
    revenue: num(m),
  }));

  // trueMonthlyRevenueAvg: the average of the per-month array; falls back to the period headline.
  const monthlyNums = monthly.map((m) => num(m)).filter((n) => Number.isFinite(n));
  const avgMonthly =
    monthlyNums.length > 0
      ? monthlyNums.reduce((a, b) => a + b, 0) / monthlyNums.length
      : num((trueRevenueRow?.value as { value?: unknown }) ?? trueRevenueRow?.value);

  const trueMonthlyRevenueAvg: FeExplainedMetric = {
    value: avgMonthly,
    howCalculated: { label: basisOf(trueRevenueRow), inputs: revenueInputs(trueRevenueRow) },
    provenance: 'computed',
  };

  // §8/§12 obligations + capacity from the PURE assembly (no side effects). Only surfaced when the
  // underlying metric rows exist — assembleProfile zeroes absent fields, so we gate on presence.
  const profile = assembleProfile(source);
  const obligations: FeProfileMetric[] = [];
  if (byName.has('fixed_obligations_total')) {
    obligations.push({
      label: 'Fixed obligations total',
      display: usd(profile.fixedObligationsTotal.value),
      provenance: 'computed',
      inputs: Object.entries(profile.fixedObligationsTotal.inputs).map(
        ([k, v]) => `${k} ${typeof v === 'number' ? money(v) : String(v)}`,
      ),
    });
  }
  if (byName.has('dscr_proxy')) {
    obligations.push({
      label: 'DSCR proxy',
      display: profile.dscrProxy.value.toFixed(4),
      provenance: 'computed',
      inputs: Object.entries(profile.dscrProxy.inputs).map(
        ([k, v]) => `${k} ${typeof v === 'number' ? money(v) : String(v)}`,
      ),
    });
  }

  const capacity: FeProfileMetric[] = [];
  if (byName.has('supportable_advance') || byName.has('supportable_advance_high')) {
    capacity.push({
      label: 'Supportable advance',
      display: usd(profile.supportableAdvance.value),
      provenance: 'computed',
      inputs: Object.entries(profile.supportableAdvance.inputs).map(
        ([k, v]) => `${k} ${typeof v === 'number' ? money(v) : String(v)}`,
      ),
    });
  }
  if (byName.has('holdback_capacity')) {
    capacity.push({
      label: 'Holdback capacity',
      display:
        profile.holdbackCapacity.provenance === 'unavailable'
          ? 'Unavailable'
          : usd(profile.holdbackCapacity.value),
      provenance: profile.holdbackCapacity.provenance,
      inputs:
        profile.holdbackCapacity.provenance === 'unavailable'
          ? ['Card-settlement volume not isolable from the deposit stream']
          : Object.entries(profile.holdbackCapacity.inputs).map(
              ([k, v]) => `${k} ${typeof v === 'number' ? money(v) : String(v)}`,
            ),
    });
  }

  // detectedPositions: from DetectedPosition rows (cadence normalized to daily|weekly).
  const positions: FeDetectedPosition[] = detectedPositions.map((p) => ({
    funderGuess: p.funderGuess,
    cadence: p.cadence === 'weekly' ? 'weekly' : 'daily',
    estimatedPayment: num(p.estimatedPayment),
  }));

  // riskNote: a short derived sentence keyed off the steadiness + negative/NSF signals.
  const riskNote = deriveRiskNote(byName, source);

  const result: FeMerchantProfile = {
    dealId: source.dealId,
    trueMonthlyRevenueAvg,
    averageDailyBalance: explained(byName.get('average_daily_balance'), adbInputs(byName.get('average_daily_balance'))),
    negativeDays: explained(byName.get('negative_days'), negativeDaysInputs(byName.get('negative_days'))),
    nsfCount: explained(byName.get('nsf_count'), nsfInputs(byName.get('nsf_count'))),
    depositsPerMonth: explained(byName.get('deposit_count'), depositInputs(byName.get('deposit_count'))),
    monthlyRevenueBars,
    detectedPositions: positions,
    riskNote,
  };
  if (obligations.length > 0) result.obligations = obligations;
  if (capacity.length > 0) result.capacity = capacity;
  return result;
}

/** A short, derived risk sentence (revenue steadiness + negative-days/NSF signal). */
function deriveRiskNote(
  byName: Map<string, ScrubMetricRowInput>,
  source: MerchantProfileSource,
): string {
  const negDays = byName.get('negative_days') ? num((byName.get('negative_days')!.value as { value?: unknown })) : 0;
  const nsf = byName.get('nsf_count') ? num((byName.get('nsf_count')!.value as { value?: unknown })) : 0;
  const trend = (byName.get('month_over_month_trend')?.value as { basis?: unknown })?.basis;

  if (!byName.has('true_revenue')) {
    return 'Scrub metrics are not yet available for this merchant.';
  }
  const parts: string[] = [];
  if (typeof trend === 'string' && trend) {
    // The basis already reads "Net change in revenue across the period. Direction X."
    parts.push(trend.replace(/\s+/g, ' ').trim());
  }
  if (negDays > 0) parts.push(`${negDays} negative-balance day${negDays === 1 ? '' : 's'} observed.`);
  if (nsf > 0) parts.push(`${nsf} NSF/return event${nsf === 1 ? '' : 's'} observed.`);
  if (parts.length === 0) {
    const industry =
      ((source.merchantInfo ?? {}) as Record<string, unknown>).industry ?? 'this industry';
    return `No elevated balance or NSF risk signals for ${String(industry)}.`;
  }
  return parts.join(' ');
}
