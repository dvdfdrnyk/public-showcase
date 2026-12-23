---
phase: 20-pc05-timeline-list-view
plan: 03
subsystem: project-detail/timeline-tab-augment
tags: [timeline, tabbar-augment, ssr-seed, deep-link, project-detail, lm5, tdd]
dependency_graph:
  requires:
    - "Plan 20-02: TimelineView (default export, props { project_id, owner, name, initial, current_user_login, onSelectIssue }) + TimelineListResponse type from useTimelineItems"
    - "Phase 17 (Plan 17-05): ProjectDetailClient TabBar + INBOX branch + getInbox SSR seed; InboxPanel + InboxItemDetail detail surface"
    - "Phase 17 (Plan 17-07): ProjectTOC navigator + tocEntries lockstep"
  provides:
    - "ProjectDetailClient: 6th TIMELINE tab (OVERVIEW|REPO|THREADS|INBOX|TIMELINE|ACTIVITY) mounting TimelineView for v2 projects"
    - "D-PP-20-05 in-app row deep-link: TIMELINE row click switches to INBOX + opens InboxItemDetail via the new InboxPanel.initialSelectedIssue prop"
    - "page.tsx: initialTimeline SSR seed (reuses initialInbox — cheaper path)"
  affects:
    - "Phase 20 manual UAT (20-VERIFICATION.md) — the live TIMELINE tab is now reachable from the project detail page"
tech_stack:
  added: []   # LM4: zero new packages
  patterns:
    - "TIMELINE tab is a pure insertion after INBOX (LM5 augment-not-replace): activeTab union widened across all 4 enumerating casts, TabBar tabs + tocEntries gain one entry each, one new render branch; no existing tab/chrome/TASKS touched"
    - "Cross-tab deep-link via lifted selection state (timelineSelectedIssue) + an additive optional InboxPanel.initialSelectedIssue prop that seeds selectedIssueNumber — backward-compatible, no InboxPanel rearchitecture"
    - "SSR seed reuse: initialTimeline={initialInbox} (TimelineListResponse is structurally InboxListResponse + optional estimate fields); estimates hydrate client-side via useTimelineItems &include=frontmatter refresh on mount"
key_files:
  created:
    - code/src/components/ProjectDetailClient.timeline.test.tsx
  modified:
    - code/src/components/ProjectDetailClient.tsx
    - code/src/app/projects/[id]/page.tsx
    - code/src/components/inbox/InboxPanel.tsx
decisions:
  - "SSR-seed path: CHEAPER PATH taken (reuse initialInbox as initialTimeline; no new getTimeline fetcher). First-paint estimates not required — useTimelineItems refreshes with &include=frontmatter on mount (D-PP-20-03)."
  - "Deep-link path: PREFERRED in-app path taken (D-PP-20-05). Added optional InboxPanel.initialSelectedIssue prop (additive, backward-compatible) + lifted timelineSelectedIssue state in ProjectDetailClient. NO html_url fallback needed; NO v2.2.X todo filed."
  - "LM5: TIMELINE is insertion-only after INBOX. All 5 original tab values + 15 chrome-token occurrences preserved (grep-verified before+after)."
metrics:
  duration: ~10m
  completed: 2026-05-27
  tasks: 1
  files: 4
requirements: [TIMELINE-01, TIMELINE-05, TIMELINE-07]
---

# Phase 20 Plan 03: PC-05 Timeline — TIMELINE Tab Augment + SSR Seed + Row Deep-Link Summary

Wired the Plan 20-02 `TimelineView` into `ProjectDetailClient` as a 6th `TIMELINE` TabBar tab — the LM5 augment-not-replace step. The tab sits after INBOX (OVERVIEW | REPO | THREADS | INBOX | **TIMELINE** | ACTIVITY), mounts `TimelineView` for v2 (linked-repo) projects, shows a graceful "Link a GitHub repo to enable Timeline" empty state for v1, and keeps the `ProjectTOC` navigator in lockstep. Timeline rows deep-link in-app (D-PP-20-05): a row click switches to the INBOX tab and opens that issue's `InboxItemDetail` via a new additive `InboxPanel.initialSelectedIssue` prop. The SSR seed reuses `initialInbox` (cheaper path); estimates hydrate on the client refresh. All existing chrome, the 5 prior tabs, and the TASKS section are untouched. Zero new packages; tsc + build:server green.

## What Was Built

### Task 1 — TIMELINE tab + tocEntries + render branch + deep-link + SSR seed (TDD: RED `3f413c9` → GREEN `c7830d1`)

**`code/src/components/ProjectDetailClient.timeline.test.tsx`** (RED) — 3 focused cases (heavy children mocked, `next/navigation` mocked): (1) v2 project → TIMELINE tab renders `TimelineView`; (2) non-v2 project → TIMELINE tab shows the enable-Timeline empty state; (3) D-PP-20-05 deep-link → row click switches to INBOX and seeds `InboxPanel.initialSelectedIssue=123`. NOT a full-page snapshot — scoped to the new branch + deep-link only.

**`code/src/components/ProjectDetailClient.tsx`** (GREEN):
- Imported `TimelineView` + the `TimelineListResponse` type.
- Widened the `activeTab` state union to include `'timeline'` and updated **all 4** enumerating `as` casts (TabBar `onChange`, mobile ProjectTOC `onSelect`, desktop ProjectTOC `onSelect` — plus the union literal itself).
- Added `{ id: 'timeline', label: 'TIMELINE' }` to `tocEntries` after INBOX.
- Inserted `{ value: 'timeline', label: 'TIMELINE' }` into the TabBar `tabs` after INBOX.
- Added the `if (active === 'timeline')` render branch (modeled on INBOX): v1 → muted "Link a GitHub repo to enable Timeline"; v2 → `<TimelineView ... initial={initialTimeline ?? initialInbox ?? {items:[],total:0}} onSelectIssue={handleTimelineSelect} />`.
- Added lifted `timelineSelectedIssue` state + `handleTimelineSelect(issueNumber)` (sets the issue + switches `activeTab` to `'inbox'`), and threaded `initialSelectedIssue={timelineSelectedIssue ?? undefined}` into the INBOX `InboxPanel`.

**`code/src/components/inbox/InboxPanel.tsx`** (GREEN, deviation — see below): added the optional `initialSelectedIssue?: number` prop and seeded `selectedIssueNumber` from it (`initialSelectedIssue ?? null`). Additive + backward-compatible.

**`code/src/app/projects/[id]/page.tsx`** (GREEN): threaded `initialTimeline={initialInbox}` (cheaper-path SSR seed; no new fetcher) with an explaining comment.

## Decisions / Paths Taken (per <output> requirements)

- **SSR-seed path: CHEAPER PATH** — `initialTimeline={initialInbox}` reused for first paint; no `getTimeline` fetcher added. `useTimelineItems` refreshes with `&include=frontmatter&per_page=100` on mount, so per-row estimates + the scope aggregate hydrate after first paint (first-paint estimates were not required — D-PP-20-03).
- **Deep-link path: PREFERRED in-app path** (D-PP-20-05) — added the optional `InboxPanel.initialSelectedIssue` prop (additive) + lifted `timelineSelectedIssue` in ProjectDetailClient. Clicking a row switches to INBOX and the panel opens `InboxItemDetail` for that issue. The html_url fallback was NOT needed; no v2.2.X polish todo filed.

## LM5 Grep Outputs (before → after)

| Check | Before | After |
|-------|--------|-------|
| Original 5 tab values (`overview\|repo\|threads\|inbox\|activity`) present | 5 | **5** (unchanged) |
| Chrome tokens (`EditButton\|DestructiveButton\|TodayButton\|Back to Projects\|HeartbeatGraph\|TodoSection`) | 15 | **15** (unchanged) |
| `value: 'timeline'` (new) | 0 | **1** |
| `id: 'timeline'` (new) | 0 | **1** |
| `TimelineView` references (import + render) | 0 | **3** (≥2) |
| `enable Timeline` empty state | 0 | **1** |
| deep-link affordance (`handleTimelineSelect\|onSelectIssue\|initialSelectedIssue\|window.open`) | 0 | **5** (≥1) |
| `"type"` in package.json (LM1) | 0 | **0** |

TIMELINE is a pure insertion; no existing tab/render branch removed or reordered; chrome ABOVE + TASKS (TodoSection) BELOW untouched.

## Verification Results
- **TDD:** RED (`3f413c9`) confirmed all 3 cases fail (no TIMELINE tab) before impl; GREEN (`c7830d1`) all 3 pass.
- **`ProjectDetailClient.timeline.test.tsx` + `InboxPanel.test.tsx`** → **14 passed / 0 failed** (3 new + 11 InboxPanel backward-compat — the optional prop did not regress any existing case).
- **`npx tsc --noEmit`** (via `node node_modules/typescript/bin/tsc`) → **exit 0**.
- **`npm run build:server`** (esbuild CJS bundle, LM1 gate) → **exit 0** (`dist-server/server.js` 5.1mb; artifact gitignored, not committed).
- **LM1** — no `"type"` field in package.json (`grep -c '"type"'` → 0). **LM4** — no `code/package.json` change (`git diff package.json` empty). **LM8** — ProjectDetailClient/TimelineView only `fetch` the inbox route; no browser-side Octokit.

## Deviations from Plan

### Auto-applied (anticipated by the plan)

**1. [Plan-sanctioned] Modified `code/src/components/inbox/InboxPanel.tsx` (NOT in frontmatter `files_modified`)**
- **Found during:** Task 1, implementing the D-PP-20-05 in-app deep-link.
- **Why:** The preferred deep-link requires seeding InboxPanel's internal `selectedIssueNumber` so the detail surface opens for the deep-linked issue. The plan explicitly sanctions this (`<action>` step 5 + NOTE: "add an OPTIONAL `initialSelectedIssue?: number` prop ... add `code/src/components/inbox/InboxPanel.tsx` to this plan's files_modified in the SUMMARY's deviations").
- **Change:** Added optional `initialSelectedIssue?: number` prop; `selectedIssueNumber` now seeds from `initialSelectedIssue ?? null`. Additive + backward-compatible — `InboxPanel.test.tsx` (11 cases) still passes with the prop absent.
- **Commit:** `c7830d1`

No Rule 1–4 deviations triggered. The TimelineView from 20-02 consumed exactly as specified (props matched; `onSelectIssue` wired to `handleTimelineSelect`).

## Known Stubs
None. The deep-link is fully wired (preferred path), the empty state renders, and the SSR seed paints. The `owner`/`name` props passed to TimelineView are part of the 20-02 mount contract (TimelineView uses `project_id` for data; `owner`/`name`/`current_user_login` are reserved for future filters per 20-02-SUMMARY).

## Self-Check: PASSED
- All 5 files present on disk (verified): `ProjectDetailClient.timeline.test.tsx`, `ProjectDetailClient.tsx`, `page.tsx`, `InboxPanel.tsx`, `20-03-SUMMARY.md` (in the worktree `.planning/`).
- Task commits present in git log: `3f413c9` (test/RED), `c7830d1` (feat/GREEN).
- TDD gate sequence satisfied: `test(20-03)` RED commit precedes the `feat(20-03)` GREEN commit.
- LM5 verified additive-only (5 original tabs + 15 chrome tokens unchanged before→after).
