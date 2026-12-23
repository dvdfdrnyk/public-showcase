'use client';

/**
 * TimelineView — chronological, date-bucketed list of a project's inbox items
 * (Phase 20 PC-05, Plan 20-02; TIMELINE-01/02/03/04/06).
 *
 * Reuses every Phase 17 primitive:
 *   - data via useTimelineItems (the ?include=frontmatter inbox branch),
 *   - rollup math (UNIT_TO_HOURS) from lib/inbox/rollup for the scope aggregate,
 *   - RollupBadge for the parent auto-summed / manually-pinned chip,
 *   - InboxItemList's row vocabulary (status dot, assignee avatars, label chips),
 *   - InteractionsTimeline's date-DESC grouping.
 *
 * Adds only the genuinely-new logic: date bucketing, per-row estimate cell,
 * the scope-at-a-glance aggregate (D-PP-20-02), and the status/assignee filters
 * (TIMELINE-03). Does NOT touch ProjectDetailClient — Plan 20-03 mounts this.
 *
 * D-PP-20-01: chronological axis is `created_at`, newest-first.
 * Conventions: PATTERNS S10 dark palette + uppercase tracking-widest + inline
 * style hybrid. No dangerouslySetInnerHTML (T-20-04).
 */

import { useCallback, useMemo, useState } from 'react';
import {
  useTimelineItems,
  type TimelineItem,
  type TimelineListResponse,
} from '@/hooks/useTimelineItems';
import { UNIT_TO_HOURS, sumChildren, type EstimateValue } from '@/lib/inbox/rollup';
import { type HasDueDate } from '@/lib/inbox/due-date';
import RollupBadge from '@/components/inbox/RollupBadge';
import InlineDueDateEdit from '@/components/inbox/InlineDueDateEdit';
import ViewToggle from './ViewToggle';

interface TimelineViewProps {
  project_id: string;
  owner: string;
  name: string;
  /**
   * SSR seed for first paint. Optional (P1b): when the page no longer pre-fetches
   * the timeline, this is undefined and `useTimelineItems` fetches (with
   * &include=frontmatter) on mount. A truthy empty seed would make the hook skip
   * that first fetch — callers with no real data must pass undefined, not `{}`.
   */
  initial?: TimelineListResponse;
  current_user_login: string;
  onSelectIssue: (issue_number: number) => void;
}

const STATUS_COLORS: Record<TimelineItem['state'], string> = {
  open: '#70AD47',
  closed: '#A39C8F',
};

const UNIT_ABBREV: Record<EstimateValue['unit'], string> = {
  hours: 'h',
  days: 'd',
  weeks: 'w',
  months: 'mo',
};

/** Render an estimate as `4h`, `4h..5h`, or `—` when absent. */
function formatEstimate(e?: EstimateValue): string {
  if (!e) return '—';
  const u = UNIT_ABBREV[e.unit];
  if ('value' in e) return `${e.value}${u}`;
  return `${e.low}${u}..${e.high}${u}`;
}

/** Normalize an estimate to an [lowHours, highHours] pair. */
function toHourBounds(e: EstimateValue): [number, number] {
  const mult = UNIT_TO_HOURS[e.unit];
  if ('value' in e) {
    const h = e.value * mult;
    return [h, h];
  }
  return [e.low * mult, e.high * mult];
}

/** Calendar-date key (YYYY-MM-DD, local) for bucketing. */
function dateKey(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'unknown';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate(),
  ).padStart(2, '0')}`;
}

/** Human bucket label, e.g. "May 26". */
function bucketLabel(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Unknown date';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function relativeTime(iso: string): string {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return '';
  const diffMs = Date.now() - then;
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return 'just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffH = Math.floor(diffMin / 60);
  if (diffH < 24) return `${diffH}h ago`;
  const diffD = Math.floor(diffH / 24);
  if (diffD < 30) return `${diffD}d ago`;
  const diffMo = Math.floor(diffD / 30);
  return `${diffMo}mo ago`;
}

export default function TimelineView({
  project_id,
  initial,
  onSelectIssue,
}: TimelineViewProps) {
  const [status, setStatus] = useState<'open' | 'closed' | 'all'>('open');
  const [assigneeFilter, setAssigneeFilter] = useState<string | null>(null);
  // v2.1.4 only has the LIST view; the toggle pre-positions GANTT/CALENDAR.
  const [view, setView] = useState<'list'>('list');

  const { items } = useTimelineItems({ project_id, state: status, initial });

  // E-13: optimistic due-date overrides, keyed by issue number. The timeline's
  // data hook is read-only (no in-place update path), so an inline edit is held
  // locally and shadows the hook value on the row. A present key wins (value =
  // `YYYY-MM-DD`, or `null` when cleared); an absent key falls through to the
  // fetched item. The timeline axis is `created_at`, so a due-date edit never
  // re-buckets — only the row's badge updates.
  const [dueOverrides, setDueOverrides] = useState<Record<number, string | null>>(
    {},
  );

  const effectiveDue = useCallback(
    (item: TimelineItem): string | undefined =>
      item.issue_number in dueOverrides
        ? (dueOverrides[item.issue_number] ?? undefined)
        : (item as TimelineItem & HasDueDate).due_date,
    [dueOverrides],
  );

  // Persist an inline due-date edit via the existing Phase-17 write path
  // (`due_date` merges into the body frontmatter; `null` clears it). The row is
  // updated optimistically; a failed write drops the override so it reverts.
  const handleDueDateChange = useCallback(
    async (issueNumber: number, next: string | null) => {
      setDueOverrides((o) => ({ ...o, [issueNumber]: next }));
      const revert = () =>
        setDueOverrides((o) => {
          const copy = { ...o };
          delete copy[issueNumber];
          return copy;
        });
      try {
        const res = await fetch(
          `/api/projects/${project_id}/inbox/${issueNumber}`,
          {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ due_date: next }),
          },
        );
        if (!res.ok) revert();
      } catch {
        revert();
      }
    },
    [project_id],
  );

  // Assignee options: union of all logins across the fetched set.
  const assigneeOptions = useMemo(() => {
    const set = new Set<string>();
    for (const it of items) for (const a of it.assignees) set.add(a.login);
    return Array.from(set).sort();
  }, [items]);

  // Client-side assignee narrowing (no re-fetch; mirrors InboxPanel).
  const visible = useMemo(
    () =>
      assigneeFilter
        ? items.filter((it) => it.assignees.some((a) => a.login === assigneeFilter))
        : items,
    [items, assigneeFilter],
  );

  // A parent task shows the sum of its children (rollup 'auto', the default),
  // unless it was pinned to its own estimate (rollup 'manual'). Children that
  // aren't loaded (another state filter) don't count.
  const estimateOf = useMemo(() => {
    const byNumber = new Map(items.map((it) => [it.issue_number, it] as [number, TimelineItem]));
    const memo = new Map<number, EstimateValue | undefined>();
    const resolve = (it: TimelineItem, depth = 0): EstimateValue | undefined => {
      if (memo.has(it.issue_number)) return memo.get(it.issue_number);
      let value = it.estimated_time;
      const childNumbers = it.sub_issue_numbers ?? [];
      if (childNumbers.length > 0 && it.rollup !== 'manual' && depth < 3) {
        const childEstimates = childNumbers
          .map((n) => byNumber.get(n))
          .filter((c): c is TimelineItem => Boolean(c))
          .map((c) => resolve(c, depth + 1))
          .filter((e): e is EstimateValue => Boolean(e));
        value = sumChildren(childEstimates) ?? value;
      }
      memo.set(it.issue_number, value);
      return value;
    };
    return resolve;
  }, [items]);

  // Scope-at-a-glance aggregate (D-PP-20-02): sum lows + highs in hours; show a
  // single total when no range present, else `low..high`. Count unestimated.
  // Each estimate counts once: a child shown under a visible parent is in the
  // parent's sum, not added again.
  const scope = useMemo(() => {
    let low = 0;
    let high = 0;
    let hasRange = false;
    let unestimated = 0;
    const visibleNumbers = new Set(visible.map((it) => it.issue_number));
    // A parent's estimate (its children's sum, or its pinned own) stands for them.
    const childOfVisible = new Set(
      visible.flatMap((it) => (it.sub_issue_numbers ?? []).filter((n) => visibleNumbers.has(n))),
    );
    for (const it of visible) {
      if (childOfVisible.has(it.issue_number)) continue;
      const estimate = estimateOf(it);
      if (!estimate) {
        unestimated += 1;
        continue;
      }
      const [l, h] = toHourBounds(estimate);
      low += l;
      high += h;
      if (l !== h) hasRange = true;
    }
    const totalLabel = hasRange ? `${low}h..${high}h` : `${high}h`;
    const days = (high / 8).toFixed(1);
    return { totalLabel, days, unestimated, hasEstimate: visible.length - childOfVisible.size - unestimated };
  }, [visible, estimateOf]);

  // Date buckets, newest-first (D-PP-20-01). Within a bucket keep created_at DESC.
  const buckets = useMemo(() => {
    const byKey = new Map<string, TimelineItem[]>();
    for (const it of visible) {
      const k = dateKey(it.created_at);
      const arr = byKey.get(k);
      if (arr) arr.push(it);
      else byKey.set(k, [it]);
    }
    const keys = Array.from(byKey.keys()).sort((a, b) => b.localeCompare(a));
    return keys.map((k) => {
      const rows = byKey.get(k)!.slice().sort((a, b) => b.created_at.localeCompare(a.created_at));
      return { key: k, label: bucketLabel(rows[0].created_at), rows };
    });
  }, [visible]);

  // "Today" computed once per render for the per-row overdue comparison (E-08).
  const now = new Date();

  return (
    <div className="flex flex-col gap-4">
      {/* Header: view toggle (left) + scope aggregate (right). */}
      <div className="flex items-end justify-between gap-4 border-b border-[#2E2E2E] pb-2 max-md:flex-wrap max-md:gap-y-2">
        <ViewToggle value={view} onChange={setView} />
        <div
          data-testid="timeline-scope"
          className="text-xs text-[#A39C8F] uppercase tracking-widest text-right"
        >
          <span style={{ color: '#EFECE7' }}>
            Scope ≈ {scope.totalLabel}
          </span>{' '}
          (~{scope.days}d)
          {scope.unestimated > 0 && (
            <span className="block text-[10px]/[14px] tracking-normal normal-case text-[#5A5A5A]">
              {scope.unestimated} unestimated
            </span>
          )}
        </div>
      </div>

      {/* Filter row: status segmented + assignee select. */}
      <div className="flex items-center gap-4 max-md:flex-wrap max-md:gap-y-2">
        <div className="flex gap-3" role="group" aria-label="Status filter">
          {(['open', 'closed', 'all'] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setStatus(s)}
              className="text-xs uppercase tracking-widest pb-0.5"
              style={{
                color: status === s ? '#EFECE7' : '#A39C8F',
                borderBottom:
                  status === s ? '2px solid #EFECE7' : '2px solid transparent',
              }}
            >
              {s}
            </button>
          ))}
        </div>
        <select
          aria-label="Assignee filter"
          className="bg-[#121212] border border-[#2E2E2E] text-[#EFECE7] text-xs px-2 py-1"
          value={assigneeFilter ?? ''}
          onChange={(e) => setAssigneeFilter(e.target.value || null)}
        >
          <option value="">All assignees</option>
          {assigneeOptions.map((login) => (
            <option key={login} value={login}>
              {login}
            </option>
          ))}
        </select>
      </div>

      {/* Date-bucketed list. */}
      {visible.length === 0 ? (
        <p
          style={{ color: '#A39C8F' }}
          className="text-xs uppercase tracking-widest py-8"
        >
          No timeline items
        </p>
      ) : (
        <div className="flex flex-col gap-5">
          {buckets.map((bucket) => (
            <div key={bucket.key} className="flex flex-col gap-2">
              <h3
                data-testid="timeline-bucket-header"
                className="text-[10px]/[14px] uppercase tracking-widest text-[#A39C8F]"
              >
                {bucket.label}
              </h3>
              <div className="flex flex-col divide-y divide-[#2E2E2E] border border-[#2E2E2E]">
                {bucket.rows.map((item) => (
                  <button
                    key={item.issue_number}
                    type="button"
                    onClick={() => onSelectIssue(item.issue_number)}
                    className="flex items-start justify-between gap-3 px-4 py-3 text-left hover:bg-[#232323] transition-colors"
                  >
                    <div className="min-w-0 flex flex-col gap-1.5">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="inline-block w-2 h-2 rounded-full flex-shrink-0"
                          style={{ backgroundColor: STATUS_COLORS[item.state] }}
                          aria-label={item.state}
                        />
                        <span className="text-sm text-[#EFECE7] truncate">
                          {item.title}
                        </span>
                        <span className="text-xs text-[#5A5A5A] flex-shrink-0">
                          #{item.issue_number}
                        </span>
                      </div>
                      {item.labels.length > 0 && (
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {item.labels.map((l) => (
                            <span
                              key={l.name}
                              className="text-[10px]/[14px] uppercase tracking-widest btn-trim btn-pad-0.5 border"
                              style={{
                                color: '#A39C8F',
                                borderColor: l.color ? `#${l.color}` : '#2E2E2E',
                              }}
                            >
                              {l.name}
                            </span>
                          ))}
                        </div>
                      )}
                      {item.rollup && (
                        <div onClick={(e) => e.stopPropagation()}>
                          <RollupBadge state={item.rollup} />
                        </div>
                      )}
                      {/* E-13: inline due-date edit (native picker), wrapped to
                          keep its clicks off the row's select handler. */}
                      <div onClick={(e) => e.stopPropagation()}>
                        <InlineDueDateEdit
                          dueDate={effectiveDue(item)}
                          state={item.state}
                          now={now}
                          onSave={(next) =>
                            void handleDueDateChange(item.issue_number, next)
                          }
                        />
                      </div>
                    </div>
                    <div className="flex items-center gap-3 flex-shrink-0">
                      <span
                        className="text-xs text-[#EFECE7] tabular-nums whitespace-nowrap"
                        title="Estimate"
                      >
                        {formatEstimate(estimateOf(item))}
                      </span>
                      <div className="flex items-center -space-x-1">
                        {item.assignees.slice(0, 3).map((a) => (
                          <span
                            key={a.login}
                            title={a.login}
                            className="inline-block w-5 h-5 rounded-full border border-[#121212] bg-[#2E2E2E] overflow-hidden"
                          >
                            {a.avatar_url ? (
                              // eslint-disable-next-line @next/next/no-img-element -- avatar thumbnail
                              <img
                                src={a.avatar_url}
                                alt={a.login}
                                width={20}
                                height={20}
                              />
                            ) : null}
                          </span>
                        ))}
                      </div>
                      <span className="text-xs text-[#A39C8F] whitespace-nowrap">
                        {relativeTime(item.created_at)}
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
