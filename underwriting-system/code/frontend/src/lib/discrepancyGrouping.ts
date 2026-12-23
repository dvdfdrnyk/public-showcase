// Group + rank discrepancies for the Review & send discrepancy review (option 1 + 3).
//
// The backend emits one discrepancy row per statement, so the same check (e.g. "EIN mismatch")
// repeats many times and the raw list runs to dozens of rows. Grouping by `check` collapses that
// per-statement repetition into one finding with a count, and ranking surfaces the risk-material
// findings first: severity primary (error -> warning -> info), open-count secondary (desc). Pure +
// deterministic (no React, no I/O) so it is unit-testable on its own.

import type { Discrepancy } from "@/seed/seedData";

export type Severity = "error" | "warning" | "info";

/** Sort weight: lower = more severe (sorts first). Unknown severity falls back to warning. */
export const SEVERITY_RANK: Record<Severity, number> = { error: 0, warning: 1, info: 2 };

function severityOf(d: Discrepancy): Severity {
  const s = (d.severity ?? "warning") as Severity;
  return s in SEVERITY_RANK ? s : "warning";
}

/**
 * The key a discrepancy groups on. `check` is the stable machine key (present in seed mode), but the
 * live API does not populate it, so fall back to the human-readable `detail` — which IS the finding
 * discriminator (the same finding repeats verbatim per statement). Either way, one finding = one key.
 */
function keyOf(d: Discrepancy): string {
  return d.check && d.check.trim() ? d.check : d.detail;
}

/** A set of discrepancies that share the same `check` (one finding, N occurrences). */
export interface DiscrepancyGroup {
  /** The key the group is keyed on: the `check` machine key when present, else the `detail` string. */
  check: string;
  kind: Discrepancy["kind"];
  /** Representative human-readable detail (identical across the group's items). */
  detail: string;
  /** Highest severity across the group's items (error > warning > info). */
  severity: Severity;
  /** All occurrences of this check, in input order. */
  items: Discrepancy[];
  /** How many occurrences are still open. */
  openCount: number;
}

/** The most severe severity present across a group's items. */
function groupSeverity(items: Discrepancy[]): Severity {
  let best: Severity = "info";
  for (const d of items) {
    if (SEVERITY_RANK[severityOf(d)] < SEVERITY_RANK[best]) best = severityOf(d);
  }
  return best;
}

/**
 * Group discrepancies by check, then rank most-severe-first (severity primary, open-count
 * secondary). Insertion order is preserved within a group and used to keep grouping stable across
 * re-renders. A group's `detail` is its first item's detail (identical within a check).
 */
export function groupDiscrepancies(discrepancies: Discrepancy[]): DiscrepancyGroup[] {
  const byKey = new Map<string, Discrepancy[]>();
  for (const d of discrepancies) {
    const k = keyOf(d);
    const arr = byKey.get(k);
    if (arr) arr.push(d);
    else byKey.set(k, [d]);
  }

  const groups: DiscrepancyGroup[] = [];
  for (const [check, items] of byKey) {
    groups.push({
      check,
      kind: items[0].kind,
      detail: items[0].detail,
      severity: groupSeverity(items),
      items,
      openCount: items.filter((d) => d.status === "open").length,
    });
  }

  groups.sort((a, b) => {
    const bySeverity = SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity];
    if (bySeverity !== 0) return bySeverity;
    return b.openCount - a.openCount;
  });
  return groups;
}

/** Open-discrepancy counts by severity, for the summary header (option 3). */
export function summarizeOpenBySeverity(
  discrepancies: Discrepancy[],
): Record<Severity, number> {
  const out: Record<Severity, number> = { error: 0, warning: 0, info: 0 };
  for (const d of discrepancies) {
    if (d.status === "open") out[severityOf(d)] += 1;
  }
  return out;
}
