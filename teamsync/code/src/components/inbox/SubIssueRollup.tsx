'use client';

/**
 * SubIssueRollup — sub-issue list + rollup display with override badge
 * (Phase 17 PC-03, Plan 17-05; CONTEXT Area #5 + D-PP-05).
 *
 * Reads the parent's `frontmatter.rollup` ('auto' | 'manual') and the parent's
 * pinned `frontmatter.estimated_time.manual`. Computes the live sum of children
 * via `sumChildren` (lib/inbox/rollup — pure range arithmetic).
 *
 *   - rollup='auto'   → show computed sum + <RollupBadge state="auto" />.
 *   - rollup='manual' → show the parent's pinned value + <RollupBadge
 *                       state="manual" staleWarning={computed ≠ pinned} ... />.
 *                       The stale warning (D-PP-05) lets the user reset to
 *                       auto-sum rather than silently recomputing.
 */

import RollupBadge from './RollupBadge';
import { sumChildren, type EstimateValue } from '@/lib/inbox/rollup';
import type { InboxIssue } from '@/hooks/useInboxIssues';

interface SubIssueRollupProps {
  parent_issue: InboxIssue;
  /**
   * The parent issue's sub-issues. Named `child_issues` (not `children`) so it
   * does NOT collide with React's reserved `children` prop — this is a domain
   * data array, never React node children (react/no-children-prop).
   */
  child_issues: InboxIssue[];
  onResetToAuto: () => void;
  onPinManual: (estimate: EstimateValue) => void;
}

/** Extract a child's manual estimate from its parsed frontmatter, if present. */
function childEstimate(issue: InboxIssue): EstimateValue | null {
  const fm = issue.frontmatter as
    | { estimated_time?: { manual?: EstimateValue } }
    | undefined;
  return fm?.estimated_time?.manual ?? null;
}

function formatEstimate(e: EstimateValue | null): string {
  if (!e) return '—';
  if ('value' in e) return `${e.value} ${e.unit}`;
  return `${e.low}–${e.high} ${e.unit}`;
}

function estimatesEqual(
  a: EstimateValue | null,
  b: EstimateValue | null,
): boolean {
  if (a === null || b === null) return a === b;
  if ('value' in a && 'value' in b) {
    return a.value === b.value && a.unit === b.unit;
  }
  if ('low' in a && 'low' in b) {
    return a.low === b.low && a.high === b.high && a.unit === b.unit;
  }
  return false;
}

export default function SubIssueRollup({
  parent_issue,
  child_issues,
  onResetToAuto,
  onPinManual,
}: SubIssueRollupProps) {
  const parentFm = parent_issue.frontmatter as
    | { rollup?: 'auto' | 'manual'; estimated_time?: { manual?: EstimateValue } }
    | undefined;
  const rollup: 'auto' | 'manual' = parentFm?.rollup ?? 'auto';
  const pinned = parentFm?.estimated_time?.manual ?? null;

  const childEstimates = child_issues
    .map(childEstimate)
    .filter((e): e is EstimateValue => e !== null);
  const computed = sumChildren(childEstimates);

  const displayValue = rollup === 'manual' ? pinned : computed;
  const stale = rollup === 'manual' && !estimatesEqual(pinned, computed);

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <span className="text-xs uppercase tracking-widest text-[#A39C8F]">
          Rollup
        </span>
        <span className="text-sm text-[#EFECE7]">
          {formatEstimate(displayValue)}
        </span>
        <RollupBadge
          state={rollup}
          staleWarning={stale}
          onResetToAuto={onResetToAuto}
        />
        {rollup === 'auto' && computed && (
          <button
            type="button"
            onClick={() => onPinManual(computed)}
            className="text-xs uppercase tracking-widest underline text-[#A39C8F]"
          >
            Pin
          </button>
        )}
      </div>

      <ul className="flex flex-col gap-1">
        {child_issues.map((c) => (
          <li
            key={c.issue_number}
            className="flex items-center justify-between text-sm text-[#A39C8F]"
          >
            <span className="truncate">
              #{c.issue_number} {c.title}
            </span>
            <span className="flex-shrink-0">
              {formatEstimate(childEstimate(c))}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
