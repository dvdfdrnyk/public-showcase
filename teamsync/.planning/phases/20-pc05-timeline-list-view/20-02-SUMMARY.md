---
phase: 20-pc05-timeline-list-view
plan: 02
subsystem: timeline/list-view-ui
tags: [timeline, list-view, view-toggle, scope-aggregate, rollup-reuse, react-hook, ssr-seed, tdd]
dependency_graph:
  requires:
    - "Plan 20-01: GET /api/projects/[id]/inbox?include=frontmatter branch + IssueSummaryWithEstimate (estimated_time + rollup)"
    - "Phase 17: useInboxIssues (InboxIssue/InboxListResponse + SSR-seed hook shape), lib/inbox/rollup (UNIT_TO_HOURS/sumChildren/EstimateValue), RollupBadge, InboxItemList row vocabulary, TabBar segmented palette"
  provides:
    - "useTimelineItems hook — frontmatter-enriched list (include=frontmatter) with SSR seed + refresh; exports TimelineItem + TimelineListResponse types"
    - "ViewToggle component — LIST active + GANTT/CALENDAR disabled v2.2.2 placeholders (default export)"
    - "TimelineView component — chronological date-bucketed list + per-row estimate + scope aggregate + status/assignee filters + parent rollup badge (default export)"
  affects:
    - "Plan 20-03 — mounts TimelineView as the TIMELINE tab in ProjectDetailClient (LM5 augment); wires onSelectIssue cross-tab deep-link (D-PP-20-05)"
tech_stack:
  added: []   # LM4: zero new packages
  patterns:
    - "useTimelineItems clones useInboxIssues SSR-seed-then-refresh shape, swapping the fetch URL to the ?include=frontmatter branch and the item type to TimelineItem"
    - "Scope aggregate reuses UNIT_TO_HOURS for hours normalization (no new estimate math); sums lows + highs separately so any range present yields low..high, else a single total"
    - "Date bucketing groups by local calendar-date of created_at; buckets sorted DESC, rows within a bucket created_at DESC (InteractionsTimeline grouping analog)"
    - "ViewToggle FUTURE_VIEWS table renders disabled placeholders; value/onChange union intentionally 'list'-only until the v2.2.2 extension widens it"
key_files:
  created:
    - code/src/hooks/useTimelineItems.ts
    - code/src/components/timeline/ViewToggle.tsx
    - code/src/components/timeline/TimelineView.tsx
    - code/src/components/timeline/TimelineView.test.tsx
  modified: []
decisions:
  - "D-PP-20-01 taken: chronological axis = created_at, newest-first, date-bucketed"
  - "D-PP-20-02 taken: scope aggregate normalizes via UNIT_TO_HOURS; ranges contribute low..high (single total when no range); unestimated items counted and surfaced as an '{n} unestimated' footnote; human rollup shows ~Nd at 8h/day"
  - "TimelineItem defined in useTimelineItems.ts (Task 1) as InboxIssue & { estimated_time?: EstimateValue; rollup?: 'auto'|'manual' }; TimelineListResponse mirrors InboxListResponse — both exported for 20-03 to seed initial"
  - "onSelectIssue left as a prop callback (deep-link target wired in 20-03, D-PP-20-05); RollupBadge wrapped in a stopPropagation div so badge interaction does not trigger the row's onSelectIssue"
metrics:
  duration: ~20m
  completed: 2026-05-26
  tasks: 2
  files: 4
requirements: [TIMELINE-01, TIMELINE-02, TIMELINE-03, TIMELINE-04, TIMELINE-06]
---

# Phase 20 Plan 02: PC-05 Timeline — TimelineView + ViewToggle + useTimelineItems Summary

Built the Phase 20 NEW UI timeline subsystem under `code/src/components/timeline/` + `code/src/hooks/`: a `useTimelineItems` hook (consumes Plan 20-01's `?include=frontmatter` inbox branch), a `ViewToggle` segmented control (LIST active; GANTT/CALENDAR disabled v2.2.2 placeholders), and a `TimelineView` chronological date-bucketed list with per-row estimates, a scope-at-a-glance aggregate, status + assignee filters, and reused parent-rollup badge/math. Tested in isolation (8 cases, mocked hook), zero new packages, no browser-side Octokit, no `"type":"module"`. Does NOT touch ProjectDetailClient — Plan 20-03 mounts it.

## What Was Built

### Task 1 — useTimelineItems hook + ViewToggle control (commit `059c5e3`)
- **`code/src/hooks/useTimelineItems.ts`** — `'use client'`; thin variant of `useInboxIssues`. Imports `InboxIssue` from `@/hooks/useInboxIssues` and `EstimateValue` from `@/lib/inbox/rollup`; defines + exports `TimelineItem = InboxIssue & { estimated_time?: EstimateValue; rollup?: 'auto'|'manual' }` and `TimelineListResponse`. Same SSR-seed-then-refresh shape (seeds from `initial`, skips first fetch when seeded via a `seededState` ref); `refresh()` fetches `/api/projects/${project_id}/inbox?state=${state}&include=frontmatter&per_page=100`. Returns `{ items, total, isLoading, error, refresh }`.
- **`code/src/components/timeline/ViewToggle.tsx`** — `'use client'`; props `{ value: 'list'; onChange: (v: 'list') => void }` (the union intentionally only permits `'list'` in v2.1.4). Renders LIST (active #EFECE7 + underline → `onChange('list')`) + GANTT/CALENDAR as `<button disabled title="Coming in v2.2.2">` with muted styling and a `v2.2.2` sublabel chip. A code comment marks the v2.2.2 extension point (remove disabled + widen union + add a render branch).

### Task 2 — TimelineView + tests (RED `b181d07` → GREEN `e568be7`)
- **`code/src/components/timeline/TimelineView.test.tsx`** (RED) — 8 cases, `@/hooks/useTimelineItems` mocked: date buckets newest-first, per-row estimate (point/range/dash), scope aggregate sums to hours + unestimated footnote, status filter triggers hook state change to `closed`, assignee filter narrows rows, row click emits `onSelectIssue`, parent rollup badge (auto + manual), empty state.
- **`code/src/components/timeline/TimelineView.tsx`** (GREEN) — `'use client'`; props `{ project_id, owner, name, initial, current_user_login, onSelectIssue }`. Internal `status` ('open'|'closed'|'all', default open), `assigneeFilter`, `view` ('list'). Data via `useTimelineItems`. Render order: header (ViewToggle left + scope aggregate right), filter row (status segmented + assignee select built from the union of item assignees), date-bucketed list. `formatEstimate` (h/d/w/mo abbreviations; point `4h`, range `4h..5h`, undefined `—`). Scope aggregate normalizes each visible item via `UNIT_TO_HOURS`, sums lows + highs (range → `low..high`, else single total), counts unestimated, shows a `~Nd` human rollup at 8h/day. Date bucketing by local calendar-date of `created_at`, buckets DESC, rows DESC. Row reuses InboxItemList's status dot / assignee avatars / label chips + an estimate cell; parent rows render `<RollupBadge state={rollup} />` (wrapped in a stopPropagation div). Status filter changes hook state (re-fetch); assignee filter narrows client-side. Empty state "No timeline items". No `dangerouslySetInnerHTML` (T-20-04).

## Scope-Aggregate Treatment Implemented (D-PP-20-02)
Each visible item's estimate is normalized to hours via `UNIT_TO_HOURS` (point = `value*mult` → `[h,h]`; range = `[low*mult, high*mult]`). Lows and highs are summed separately; if any range is present the aggregate displays `lowH..highH`, otherwise a single `Nh` total. A `~Nd` human rollup (8h/day) is shown alongside. Items with no `estimated_time` are counted and surfaced as a `{n} unestimated` footnote. No new estimate math — `sumChildren` semantics replicated via the shared `UNIT_TO_HOURS` table.

## Verification Results
- **Tests:** `src/components/timeline/` → **8 passed / 0 failed** (TDD: RED confirmed module-not-found before impl, GREEN all 8 pass).
- **`npx tsc --noEmit`** (via `node node_modules/typescript/bin/tsc`) → **exit 0**.
- **`npm run build:server`** (esbuild CJS bundle, LM1 gate) → **exit 0** (`dist-server/server.js` 5.1mb; artifact gitignored, not committed).
- **LM8** — `grep -rE "@octokit" code/src/components/timeline/ code/src/hooks/useTimeline*.ts` → **0**.
- **LM4** — no `code/package.json` change (verified clean in `git status`). **LM1** — no `"type"` field in package.json (`grep -c '"type"' package.json` → 0).

## Reuse-Grep Outputs (acceptance evidence)
- `grep -c "include=frontmatter" code/src/hooks/useTimelineItems.ts` → **3** (≥1 required).
- `grep -E "LIST|GANTT|CALENDAR" code/src/components/timeline/ViewToggle.tsx | wc -l` → **4** (≥3); `grep -c "disabled" ViewToggle.tsx` → **5** (≥1); `grep -c "v2.2.2"` → **6** (≥1).
- `grep -c "from '@/lib/inbox/rollup'" code/src/components/timeline/TimelineView.tsx` → **1**; `grep -c "UNIT_TO_HOURS"` → **3** (≥1).
- `grep -c "from '@/components/inbox/RollupBadge'" TimelineView.tsx` → **1**.
- `grep -E "AUTO-SUMMED|MANUALLY PINNED" TimelineView.tsx | wc -l` → **0** (those strings live only in the reused RollupBadge; the doc comment was reworded to lowercase to keep this literal grep at 0).
- `grep -ciE "unestimated|scope" TimelineView.tsx` → **14** (≥1).

## Deviations from Plan
None — plan executed as written. No Rule 1-4 deviations triggered. One cosmetic adjustment: the TimelineView header doc-comment originally contained the literal phrase "AUTO-SUMMED / MANUALLY PINNED" (describing the reused badge); it was reworded to lowercase so the acceptance grep that asserts those exact strings live ONLY in RollupBadge stays at 0. Substantively unchanged — the badge is still imported and reused, never re-implemented.

## Known Stubs
None functionally blocking. `onSelectIssue` is intentionally a prop callback whose concrete deep-link target (switch to INBOX tab + open InboxItemDetail, D-PP-20-05) is wired by Plan 20-03 when TimelineView is mounted into ProjectDetailClient — this is the planned plan-boundary handoff, not a stub. The `owner`/`name`/`current_user_login` props are accepted for the 20-03 mount contract; current_user_login is reserved for an "assigned to me" quick-filter shortcut (the assignee `<select>` already covers all logins).

## Self-Check
- All 4 files present on disk (verified).
- Task commits present: `059c5e3` (Task 1), `b181d07` (RED), `e568be7` (GREEN).
- TDD gate sequence satisfied: `test(20-02)` RED commit precedes the `feat(20-02)` GREEN commit.
