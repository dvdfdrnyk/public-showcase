// statement-scrub-merge.ts — merge PER-STATEMENT ScrubMetric rows into ONE deal-level set
// (the file-removal feature, merge Approach A). The worker computes each statement's metrics; the
// api merges the deal's NON-EXCLUDED statements ON THE SPOT here, so removing a statement simply
// drops it from the aggregate (no recompute job).
//
// The cross-month semantics are NOT all naive addition:
//   - true monthly revenue : the per-statement true_revenue values become the monthly series; the
//                            headline is their AVERAGE (per-month revenue), not the sum.
//   - deposits per month    : AVERAGE of the per-statement counts.
//   - average daily balance : DAY-WEIGHTED — (sum of each statement's end-of-day-balance sum) /
//                            (total calendar days). Averaging two ADBs would be wrong.
//   - negative days / NSF   : SUMMED across the window (total events), with the evidence concatenated.
//
// A SINGLE statement (or pre-migration legacy rows that carry a null statementId) passes through
// unchanged — the merge only kicks in when more than one statement contributes.
//
// Output rows match the persisted ScrubMetric shape the rest of the pipeline consumes
// (merchant-profile.assembly + scrub-view): { name, value: { value, basis }, inputs }.

export interface RawScrubRow {
  name: string;
  value: unknown; // {value, basis}
  inputs: unknown; // metric-specific dict
  statementId: string | null;
}

export interface MergedScrubRow {
  name: string;
  value: { value: number; basis: string };
  inputs: Record<string, unknown>;
}

/** Coerce a ScrubMetric headline ({value:{value}} | string | number) to a finite number (0 else). */
function num(v: unknown): number {
  const raw = (v as { value?: unknown })?.value ?? v;
  const n = typeof raw === 'number' ? raw : Number(raw as never);
  return Number.isFinite(n) ? n : 0;
}
function obj(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
}
function arr(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}
function basisStr(v: unknown): string {
  const b = (v as { basis?: unknown })?.basis;
  return typeof b === 'string' ? b : '';
}

/**
 * Merge the given per-statement scrub rows into the deal-level metric set. `periodByStatement` maps
 * a statementId to a sortable period timestamp so the monthly series is ordered chronologically.
 * Caller passes ONLY the rows for the statements that should count (excluded statements filtered out).
 */
export function mergeStatementScrub(
  rows: RawScrubRow[],
  periodByStatement: Map<string, number>,
): MergedScrubRow[] {
  // Group by statementId; a null id (pre-migration legacy row) groups under ''.
  const groups = new Map<string, RawScrubRow[]>();
  for (const r of rows) {
    const key = r.statementId ?? '';
    const g = groups.get(key) ?? [];
    g.push(r);
    groups.set(key, g);
  }
  if (groups.size === 0) return [];

  // One group = a single statement, or a legacy deal-wide set → pass through unchanged.
  if (groups.size === 1) {
    const only = [...groups.values()][0];
    return only.map((r) => ({
      name: r.name,
      value: { value: num(r.value), basis: basisStr(r.value) },
      inputs: obj(r.inputs),
    }));
  }

  // Multiple statements → merge, statements in chronological (period) order.
  const stmtIds = [...groups.keys()].sort(
    (a, b) => (periodByStatement.get(a) ?? 0) - (periodByStatement.get(b) ?? 0),
  );
  const perStmt = stmtIds.map((id) => {
    const byName = new Map<string, RawScrubRow>();
    for (const r of groups.get(id) ?? []) byName.set(r.name, r);
    return byName;
  });
  const n = perStmt.length;

  const series = perStmt.map((m) => num(m.get('true_revenue')?.value));
  const avgRev = n > 0 ? series.reduce((a, b) => a + b, 0) / n : 0;

  let sumEod = 0;
  let days = 0;
  let negTotal = 0;
  let nsfTotal = 0;
  let depTotal = 0;
  const negList: unknown[] = [];
  const nsfEvents: unknown[] = [];
  const qualifying: unknown[] = [];
  const excluded: unknown[] = [];
  for (const m of perStmt) {
    const adbIn = obj(m.get('average_daily_balance')?.inputs);
    sumEod += num(adbIn.sum_eod);
    days += num(adbIn.days);
    negTotal += num(m.get('negative_days')?.value);
    negList.push(...arr(obj(m.get('negative_days')?.inputs).days_negative));
    nsfTotal += num(m.get('nsf_count')?.value);
    nsfEvents.push(...arr(obj(m.get('nsf_count')?.inputs).events));
    depTotal += num(m.get('deposit_count')?.value);
    qualifying.push(...arr(obj(m.get('true_revenue')?.inputs).qualifying));
    excluded.push(...arr(obj(m.get('true_revenue')?.inputs).excluded));
  }
  const adb = days > 0 ? sumEod / days : 0;
  const depositsPerMonth = n > 0 ? depTotal / n : 0;

  // deposit_consistency = coefficient of variation of the monthly series (lower is steadier);
  // month_over_month_trend = net change + direction. Both derive from the same series.
  const variance = n > 0 ? series.reduce((a, r) => a + (r - avgRev) ** 2, 0) / n : 0;
  const cv = avgRev !== 0 ? Math.sqrt(variance) / avgRev : 0;
  const net = series.length ? series[series.length - 1] - series[0] : 0;
  const direction = net > 0 ? 'up' : net < 0 ? 'down' : 'flat';
  const seriesStr = series.map((r) => String(r));

  return [
    {
      name: 'true_revenue',
      value: { value: avgRev, basis: `Average monthly true revenue across ${n} statements.` },
      inputs: { qualifying, excluded, monthly_revenue: seriesStr },
    },
    {
      name: 'average_daily_balance',
      value: {
        value: adb,
        basis: `Sum of end-of-day balances over ${days} calendar days, divided by days.`,
      },
      inputs: { days, sum_eod: sumEod },
    },
    {
      name: 'negative_days',
      value: {
        value: negTotal,
        basis: `${negList.length} calendar days ended with a negative balance.`,
      },
      inputs: { days_negative: negList },
    },
    {
      name: 'nsf_count',
      value: {
        value: nsfTotal,
        basis: `${nsfEvents.length} NSF or returned-item or overdraft events detected.`,
      },
      inputs: { events: nsfEvents },
    },
    {
      name: 'deposit_count',
      value: {
        value: depositsPerMonth,
        basis: `${depTotal} qualifying credit transactions across ${n} statements.`,
      },
      inputs: { qualifying_deposit_count: depTotal },
    },
    {
      name: 'deposit_consistency',
      value: { value: cv, basis: 'Coefficient of variation of monthly revenue. Lower is steadier.' },
      inputs: { monthly_revenue: seriesStr },
    },
    {
      name: 'month_over_month_trend',
      value: { value: net, basis: `Net change in revenue across the period. Direction ${direction}.` },
      inputs: { monthly_revenue: seriesStr, direction },
    },
  ];
}
