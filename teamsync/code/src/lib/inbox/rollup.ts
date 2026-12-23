/**
 * Phase 17 (PC-03) sub-issue rollup arithmetic.
 *
 * Implements the contract from 17-CONTEXT.md Area #5 — parent estimate is
 * the sum of children's estimates, with point estimates treated as zero-width
 * ranges (`{ low: v, high: v }`) and ranges summing as `low_sum + high_sum`.
 * Result collapses to point form when `low_sum === high_sum`.
 *
 * Unit normalization: every input is converted to hours via `UNIT_TO_HOURS`.
 * The output is always in `unit: 'hours'`. Mixed-unit inputs are supported
 * (e.g., `1 days + 4 hours = 12 hours`). The OQ-11 / C-37 unit constraint is
 * enforced at the type level — only `hours | days | weeks | months` allowed.
 *
 * Pure function — no I/O, no Octokit, no Mongo. Caller (Plan 17-05 sub-issue
 * rollup) decides whether to display the result in source units or hours.
 *
 * Why this lives in its own module rather than inside the Issues lib: the
 * sum operation is reused across UI display (live preview in the inbox
 * sub-issue tree) and route-layer (writing parent's `estimated_time.manual`
 * back to GitHub). Pure module keeps the dependency graph clean.
 */

/** OQ-11 / C-37 — units allowed in Phase 17 estimates. */
export type EstimateUnit = 'hours' | 'days' | 'weeks' | 'months';

/**
 * Either a point estimate or a range estimate. Same shape contract as
 * `InboxFrontmatter.estimated_time.manual` in `lib/inbox/frontmatter.ts`.
 */
export type EstimateValue =
  | { value: number; unit: EstimateUnit }
  | { low: number; high: number; unit: EstimateUnit };

/**
 * Canonical hours-per-unit conversion table. 8 hours/day, 5 days/week, 4
 * weeks/month — standard tactical-planning conventions per CONTEXT Area #4
 * (no minutes, no years; hours is the canonical unit).
 *
 * Pinned by `rollup.test.ts` so accidental adjustments fail the suite.
 */
export const UNIT_TO_HOURS: Record<EstimateUnit, number> = {
  hours: 1,
  days: 8,
  weeks: 40,
  months: 160,
};

/**
 * Sum a list of child estimates into a single parent estimate.
 *
 * Contract:
 *   - Empty list → `null` (no children to sum; caller decides whether to
 *     leave parent's estimate untouched or surface as "no estimate").
 *   - Single point input → point form in hours.
 *   - All-point inputs of identical unit → point form in hours.
 *   - Any range input → range form `{ low, high, unit: 'hours' }`.
 *   - Range that collapses to `low === high` → point form (no spurious
 *     range when summation is degenerate).
 *
 * All output is in `unit: 'hours'` regardless of input units.
 */
export function sumChildren(children: EstimateValue[]): EstimateValue | null {
  if (children.length === 0) return null;

  let totalLow = 0;
  let totalHigh = 0;

  for (const child of children) {
    const multiplier = UNIT_TO_HOURS[child.unit];
    if ('value' in child) {
      const v = child.value * multiplier;
      totalLow += v;
      totalHigh += v;
    } else {
      totalLow += child.low * multiplier;
      totalHigh += child.high * multiplier;
    }
  }

  if (totalLow === totalHigh) {
    return { value: totalLow, unit: 'hours' };
  }
  return { low: totalLow, high: totalHigh, unit: 'hours' };
}
