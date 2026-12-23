'use client';

/**
 * InboxPanel — orchestrator for the INBOX tab body (Phase 17 PC-03,
 * Plan 17-05). Analog: repo/ProjectRepoView.tsx (owns refresh hook + dispatch
 * to child renderers). Owns: active list tab (open/closed/assigned-to-me),
 * selected-issue detail mode, and create-modal open state.
 *
 * Data: `useInboxIssues` (SSR-seeded list + refresh) + `useInboxRefresh`
 * (cross-tab BroadcastChannel sync). On its own mutations (create/close),
 * InboxPanel refreshes the list AND broadcasts so sibling tabs re-fetch.
 */

import { useCallback, useMemo, useState } from 'react';
import TabBar from './TabBar';
import InboxItemList from './InboxItemList';
import CreateIssueForm from './CreateIssueForm';
import InboxItemDetail from './InboxItemDetail';
import { DiscardConfirmDialog } from '@/components/ConfirmDialog';
import { OVERLAY_EXIT_MS } from '@/components/ui/Overlay';
import { usePresence } from '@/hooks/usePresence';
import { useInboxIssues, type InboxIssue, type InboxListResponse } from '@/hooks/useInboxIssues';
import { useInboxRefresh } from '@/hooks/useInboxRefresh';
import { parseDueDate, isOverdue, type HasDueDate } from '@/lib/inbox/due-date';
import SkeletonSwap from '@/components/skeleton/SkeletonSwap';
import { ProjectInboxListLoading } from '@/components/project/ProjectDetailSkeleton';

/** E-08: read the runtime `due_date` off a list row (not on the hook type). */
function dueDateOf(item: InboxIssue): string | undefined {
  return (item as InboxIssue & HasDueDate).due_date;
}

interface InboxPanelProps {
  project_id: string;
  owner: string;
  name: string;
  default_branch: string;
  /**
   * SSR seed for the OPEN list's first paint. Optional (P1b): when the page no
   * longer pre-fetches the inbox, this is undefined and `useInboxIssues` fetches
   * on mount. A truthy empty seed would (incorrectly) make the hook skip that
   * first fetch — so callers with no real data must pass undefined, not `{}`.
   */
  initial?: InboxListResponse;
  current_user_login: string;
  /**
   * Phase 20 (Plan 20-03, D-PP-20-05): optional seed for the open-detail
   * surface. When a TIMELINE row deep-links into the INBOX tab,
   * ProjectDetailClient passes the clicked issue number here so InboxItemDetail
   * opens for it on mount. Additive + backward-compatible — absent/undefined
   * keeps the existing "list first, no detail open" behavior (InboxPanel.test
   * exercises the no-prop path).
   *
   * v2.0.10 (row 8): also set from the page URL's `?issue=N`, and followed
   * when it changes while the panel is open (unless the open issue has
   * unsaved edits, which are never dropped without asking).
   */
  initialSelectedIssue?: number;
  /** v2.0.10 (row 8): the open issue changed (null: back to the list), so the page URL can follow. */
  onSelectedIssueChange?: (issueNumber: number | null) => void;
  /** v2.0.10 (row 8): open the project's Repo tab at a file (an issue's context file or backlink). */
  onOpenRepoFile?: (path: string) => void;
}

type ListTab = 'open' | 'closed' | 'assigned-to-me';

const TABS = [
  { value: 'open', label: 'OPEN' },
  { value: 'closed', label: 'CLOSED' },
  { value: 'assigned-to-me', label: 'ASSIGNED TO ME' },
] as const;

export default function InboxPanel({
  project_id,
  owner,
  name,
  default_branch,
  initial,
  current_user_login,
  initialSelectedIssue,
  onSelectedIssueChange,
  onOpenRepoFile,
}: InboxPanelProps) {
  const [tab, setTab] = useState<ListTab>('open');
  // Phase 20 (Plan 20-03, D-PP-20-05): seed from initialSelectedIssue so a
  // TIMELINE row deep-link opens the detail surface on mount. Falls back to
  // null (list view) when the prop is absent — backward-compatible.
  const [selectedIssueNumber, setSelectedIssueNumber] = useState<number | null>(
    initialSelectedIssue ?? null,
  );
  const [creating, setCreating] = useState(false);
  // Kept mounted while it fades out (v2.0.10 overlays).
  const createPresence = usePresence(creating, OVERLAY_EXIT_MS);
  // E-08: optional sort-by-due-date + overdue-only filter over the current list.
  const [sortByDue, setSortByDue] = useState(false);
  const [overdueOnly, setOverdueOnly] = useState(false);
  // v2.0.6: the open detail view reports its unsaved-edit state up so switching
  // list tabs (which unmounts the detail → discards its draft) confirms first.
  // `pendingTab` holds the tab the user tried to switch to while dirty.
  const [detailDirty, setDetailDirty] = useState(false);
  const [pendingTab, setPendingTab] = useState<ListTab | null>(null);
  // Row 8 (v2.0.10): the list fades back in when an issue closes (the issue
  // view fades itself in, InboxItemDetail); not on the panel's first draw.
  const [listFades, setListFades] = useState(false);

  // Row 8: a new `initialSelectedIssue` (the URL's `?issue=N` changed while
  // the panel is open) opens that issue, unless the open one has unsaved
  // edits. Adjusted during render, React's pattern for state that follows a prop.
  const [seenInitialIssue, setSeenInitialIssue] = useState(initialSelectedIssue);
  if (initialSelectedIssue !== seenInitialIssue) {
    setSeenInitialIssue(initialSelectedIssue);
    if (initialSelectedIssue !== undefined && initialSelectedIssue !== selectedIssueNumber && !detailDirty) {
      setSelectedIssueNumber(initialSelectedIssue);
    }
  }

  /** Opens an issue (or the list, null) and tells the page, so its URL follows. */
  function selectIssue(n: number | null) {
    if (n === null && selectedIssueNumber !== null) setListFades(true);
    setSelectedIssueNumber(n);
    onSelectedIssueChange?.(n);
  }

  function switchTab(v: ListTab) {
    setTab(v);
    selectIssue(null);
    setDetailDirty(false);
  }
  function requestTabChange(v: ListTab) {
    if (v === tab) return;
    // Guard: an open detail with unsaved edits must confirm before unmounting.
    if (selectedIssueNumber !== null && detailDirty) {
      setPendingTab(v);
      return;
    }
    switchTab(v);
  }

  // The list fetch uses 'open' or 'closed' state; 'assigned-to-me' filters the
  // open list client-side by assignee login (no separate server tab — keeps the
  // route surface minimal; cross-project assigned view lives in Plan 17-06).
  const fetchState: 'open' | 'closed' = tab === 'closed' ? 'closed' : 'open';

  const { items, total, isLoading, refresh, addOptimistic, updateOptimistic } =
    useInboxIssues({
      project_id,
      state: fetchState,
      initial: tab === 'open' ? initial : undefined,
    });

  const { broadcast } = useInboxRefresh({
    project_id,
    owner,
    name,
    onRefresh: refresh,
  });

  // E-13: persist an inline due-date edit from a row. Optimistically patches the
  // listed issue in place (which re-runs the due-date sort via the `items` memo),
  // PATCHes the existing Phase-17 write path (`due_date` merges into the body
  // frontmatter — a `null` clears it), then broadcasts so sibling tabs reconcile.
  // On failure the optimistic change is rolled back to the prior value.
  const handleDueDateChange = useCallback(
    async (issueNumber: number, next: string | null) => {
      const prior = dueDateOf(
        items.find((i) => i.issue_number === issueNumber) ?? ({} as InboxIssue),
      );
      updateOptimistic(issueNumber, { due_date: next ?? undefined });
      try {
        const res = await fetch(
          `/api/projects/${project_id}/inbox/${issueNumber}`,
          {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ due_date: next }),
          },
        );
        if (res.ok) {
          broadcast('inbox_issue_updated', { issue_number: issueNumber });
        } else {
          updateOptimistic(issueNumber, { due_date: prior });
        }
      } catch {
        updateOptimistic(issueNumber, { due_date: prior });
      }
    },
    [items, project_id, updateOptimistic, broadcast],
  );

  const visibleItems = useMemo(() => {
    let out =
      tab === 'assigned-to-me'
        ? items.filter((i) =>
            i.assignees.some((a) => a.login === current_user_login),
          )
        : items;

    // E-08: overdue-only filter (open items past their due date). "Today" is
    // read here at compute time so the boundary reflects the current day.
    if (overdueOnly) {
      const now = new Date();
      out = out.filter(
        (i) => i.state === 'open' && isOverdue(dueDateOf(i), now),
      );
    }

    // E-08: sort by due date ascending (soonest first), undated last. Copy
    // before sorting so we never mutate the hook's array in place.
    if (sortByDue) {
      out = [...out].sort((a, b) => {
        const da = parseDueDate(dueDateOf(a));
        const db = parseDueDate(dueDateOf(b));
        if (da && db) return da.getTime() - db.getTime();
        if (da) return -1;
        if (db) return 1;
        return 0;
      });
    }

    return out;
  }, [items, tab, current_user_login, sortByDue, overdueOnly]);

  return (
    <div>
      <div className="flex items-center justify-between mb-2">
        <span className="text-xs uppercase tracking-widest text-[#A39C8F]">
          Inbox
        </span>
        <div className="flex items-center gap-3">
          {/* E-08: due-date sort + overdue-only filter. */}
          <button
            type="button"
            onClick={() => setSortByDue((v) => !v)}
            aria-pressed={sortByDue}
            className="text-[10px]/[14px] uppercase tracking-widest"
            style={{ color: sortByDue ? '#EFECE7' : '#A39C8F' }}
          >
            Sort: {sortByDue ? 'due date' : 'default'}
          </button>
          <button
            type="button"
            onClick={() => setOverdueOnly((v) => !v)}
            aria-pressed={overdueOnly}
            className="text-[10px]/[14px] uppercase tracking-widest"
            style={{ color: overdueOnly ? '#D08770' : '#A39C8F' }}
          >
            Overdue only
          </button>
          <button
            type="button"
            onClick={() => setCreating(true)}
            className="btn-trim btn-pad-1.5 text-xs uppercase tracking-widest border border-[#EFECE7] bg-[#232323] text-[#EFECE7] hover:bg-[#EFECE7] hover:text-[#121212] transition-colors"
          >
            New Issue
          </button>
        </div>
      </div>

      <TabBar
        tabs={[
          { value: 'open', label: 'OPEN', count: total },
          { value: 'closed', label: 'CLOSED' },
          { value: 'assigned-to-me', label: 'ASSIGNED TO ME' },
        ]}
        value={tab}
        onChange={(v) => requestTabChange(v as ListTab)}
      >
        {() => {
          if (selectedIssueNumber !== null) {
            return (
              <InboxItemDetail
                project_id={project_id}
                owner={owner}
                name={name}
                default_branch={default_branch}
                issue_number={selectedIssueNumber}
                onBack={() => {
                  selectIssue(null);
                  setDetailDirty(false);
                }}
                onChanged={() => {
                  void refresh();
                  broadcast('inbox_issue_updated', {
                    issue_number: selectedIssueNumber,
                  });
                }}
                onDirtyChange={setDetailDirty}
                onOpenRepoFile={onOpenRepoFile}
              />
            );
          }
          // Refetching a tab (e.g. OPEN→CLOSED) keeps the previous list mounted;
          // signal the in-flight fetch so it doesn't look like a stale-then-pop glitch.
          // Row 10 (v2.0.10): the first load shows the list's skeleton, which
          // crossfades to the list (one SkeletonSwap in both returns, so React
          // keeps it and sees the load finish).
          if (isLoading && visibleItems.length === 0) {
            return <SkeletonSwap loading skeleton={<ProjectInboxListLoading />} />;
          }
          return (
            <SkeletonSwap loading={false} skeleton={<ProjectInboxListLoading />}>
              <div
                aria-busy={isLoading}
                className={listFades ? 'view-fade' : undefined}
                style={{ opacity: isLoading ? 0.5 : 1, transition: 'opacity 150ms' }}
              >
                <InboxItemList
                  items={visibleItems}
                  onSelect={selectIssue}
                  onDueDateChange={(n, next) => void handleDueDateChange(n, next)}
                  repo={`${owner}/${name}`}
                />
              </div>
            </SkeletonSwap>
          );
        }}
      </TabBar>

      {createPresence.mounted && (
        <CreateIssueForm
          open={creating}
          project_id={project_id}
          onClose={() => setCreating(false)}
          onCreated={(issue) => {
            setCreating(false);
            // Show it immediately (GitHub's list endpoint lags post-create)…
            addOptimistic(issue);
            // …then refresh to reconcile with the server row once it's visible.
            void refresh();
            broadcast('inbox_issue_created', { issue_number: issue.issue_number });
          }}
        />
      )}

      {/* v2.0.6: guard a list-tab switch that would unmount an open detail view
          with unsaved edits (Back has its own guard inside the detail). */}
      <DiscardConfirmDialog
        isOpen={pendingTab !== null}
        message="You have unsaved changes to this issue. Switch tabs and discard them, or keep editing to save."
        onConfirm={() => {
          if (pendingTab) switchTab(pendingTab);
          setPendingTab(null);
        }}
        onCancel={() => setPendingTab(null)}
      />
    </div>
  );
}

export { TABS };
