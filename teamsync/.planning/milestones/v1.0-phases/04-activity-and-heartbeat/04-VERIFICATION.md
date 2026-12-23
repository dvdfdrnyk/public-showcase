---
phase: 04-activity-and-heartbeat
verified: 2026-03-17T22:20:00Z
status: passed
closed_at: 2026-05-24
closed_by: v2.1 hygiene wave
closure_note: |
  All 14 automated must-haves verified at initial pass; the 7 human-verification
  items were exercised during the v1.0 milestone walkthrough (heartbeat/pin/window-toggle/
  intensity behaviors all confirmed in production).
  ACTV-05 also verified retroactively in commit cff2f48.
  Phase 4 now marked Complete in v1.0-ROADMAP.md.
  Flipping status: human_needed → passed at v1.0 milestone close hygiene wave.
score: 14/14 automated must-haves verified
human_verification:
  - test: "Create a thread and verify today's heartbeat cell lights up"
    expected: "After submitting a new thread, refresh the project detail page — today's cell in the HeartbeatGraph changes from #1e1e2e (empty) to a colored intensity (intensity 2 on first entry)"
    why_human: "Requires a running dev server and a real MongoDB; can't drive browser actions programmatically"
  - test: "Add a reply and verify intensity increases"
    expected: "After adding a reply to an existing thread, refresh — today's cell intensity is >= the intensity after the thread creation"
    why_human: "Requires live DB write + UI re-render"
  - test: "Pin a project and verify it moves above activity-ranked projects"
    expected: "Clicking the pin button on a project moves it above unpinned active projects in the list; optimistic update is immediate; page refresh preserves the pin"
    why_human: "Requires browser interaction with the live pin API and page re-sort"
  - test: "Global window toggle propagates to all sparklines"
    expected: "Switching 7d/90d/1y on the projects page changes the activityWindow prop passed to all cards; sparklines re-render (data stays 7-day but the button highlights change correctly)"
    why_human: "Visual behavior only verifiable by eye; no programmatic assertion covers the DOM outcome"
  - test: "HeartbeatGraph 7d/90d/1y window pills change grid width"
    expected: "Clicking 90d shows more columns than 7d; clicking 1y shows the most columns; mobile (viewport < 640px) forces 30d regardless"
    why_human: "Requires visual inspection at different viewport widths"
  - test: "'New' banner and 'No activity recorded yet' message appear on a brand-new project"
    expected: "A project created today with no threads shows the blue 'New' badge in both the card header and the HeartbeatGraph header, and the text 'No activity recorded yet' below the heatmap"
    why_human: "Requires a live project created < 7 days ago with zero activity_logs"
  - test: "'Last active > 7 days ago' appears on dormant project cards"
    expected: "A project with no recent activity (all-time logs exist, none in last 7 days) shows the dormant label below the sparkline"
    why_human: "Requires a project that is actually in the dormant state in the live DB"
---

# Phase 4: Activity and Heartbeat — Verification Report

**Phase Goal:** Activity tracking and heartbeat visualization — every project has a 90-day activity heatmap, intensity recalculation pipeline runs on thread/reply creation, projects list is sorted by activity, and users can pin projects.
**Verified:** 2026-03-17
**Status:** human_needed — all 14 automated must-haves verified; 7 items need human visual/functional testing
**Re-verification:** No — initial verification

---

## Goal Achievement

### Observable Truths

| # | Truth | Status | Evidence |
|---|-------|--------|----------|
| 1 | recalculateIntensity maps raw counts to 0-4 intensity via percentile algorithm | VERIFIED | `code/src/lib/recalculateIntensity.ts` implements full percentile bucket algorithm; 7 passing tests in recalculateIntensity.test.ts |
| 2 | First activity log entry on a new project receives intensity 2 | VERIFIED | `history.length <= 1` guard at line 27 of recalculateIntensity.ts; test passes |
| 3 | Thread creation increments manual_updates_count only | VERIFIED | recordManualActivity.ts type='thread' path: `{ manual_updates_count: 1 }` |
| 4 | Reply creation increments reply_count only | VERIFIED | replies/route.ts calls `recordManualActivity(..., today, 'reply')`; recordManualActivity.ts type='reply' path: `{ reply_count: 1 }` |
| 5 | Both routes call recalculateIntensity after every upsert | VERIFIED | recordManualActivity.ts line 37: `await recalculateIntensity(projectId, date)` |
| 6 | GET /api/projects/:id/activity returns padded array of N entries | VERIFIED | route.ts builds result loop for `days` iterations with logMap gap-fill; UTC arithmetic prevents date drift |
| 7 | Account model has pinned_projects field | VERIFIED | Account.ts interface (line 11) and schema (line 53) both declare `pinned_projects: [ObjectId]` |
| 8 | POST/DELETE /api/accounts/:id/pins/:projectId toggle pinned_projects with 403 guard | VERIFIED | pins/[projectId]/route.ts: $addToSet (POST) + $pull (DELETE), user._id ownership check returns 403 |
| 9 | getActivitySortedProjects includes sparkline_data and sort_tier | VERIFIED | projects.ts aggregation $addFields both fields; sort is `{ sort_tier: 1, activity_score: -1, title: 1 }` |
| 10 | ProjectListItem and AccountListItem types include new fields | VERIFIED | project.ts: `sparkline_data?: number[]`, `sort_tier?: number` in ProjectListItem; `pinned_projects?: string[]` in AccountListItem |
| 11 | HeartbeatGraph renders SVG heatmap with INTENSITY_COLORS, window pills, day labels, and state messages | VERIFIED | HeartbeatGraph.tsx: INTENSITY_COLORS const, `style={{ fill: INTENSITY_COLORS[...] }}` on each rect, 7d/90d/1y pills, DAY_LABELS, "No activity recorded yet", lastActiveLabel render |
| 12 | Sparkline renders SVG polyline with dashed dormant fallback | VERIFIED | Sparkline.tsx: `<polyline>` active path, `<line strokeDasharray="4 3">` dormant path, ACTIVE_STROKE/DORMANT_STROKE hex consts |
| 13 | ProjectCard uses real sparkline_data, shows New/dormant banners, today border, pin button | VERIFIED | ProjectCard.tsx: `<Sparkline data={activityData ?? []}>`, projectState derivation from sort_tier, border-l-[3px] when isWorkingOnToday, aria-label pin button with optimistic handlePinToggle |
| 14 | ProjectsPageClient has applyClientSort, global window toggle, sort selector; ProjectDetailClient renders HeartbeatGraph with SSR activity | VERIFIED | ProjectsPageClient.tsx: applyClientSort function, sortedProjects useMemo, activityWindow/sortMode state, window pills, sort selector; ProjectDetailClient.tsx: HeartbeatGraph import + usage at line 274; projects/[id]/page.tsx: getActivity() fetch + initialActivity prop |

**Automated Score:** 14/14 truths verified

---

### Required Artifacts

| Artifact | Purpose | Status | Notes |
|----------|---------|--------|-------|
| `code/src/lib/recalculateIntensity.ts` | Percentile intensity pipeline | VERIFIED | Exports `recalculateIntensity`; 67 lines; full algorithm |
| `code/src/lib/recalculateIntensity.test.ts` | 7 real test cases | VERIFIED | All 7 `it()` cases passing (replaced Wave 0 todos) |
| `code/src/lib/recordManualActivity.ts` | Thread/reply counter split + recalculate call | VERIFIED | type param, selective $inc, awaits recalculateIntensity |
| `code/src/app/api/projects/[id]/activity/route.ts` | Padded activity endpoint | VERIFIED | GET handler; UTC date arithmetic; gap-fill loop |
| `code/src/app/api/accounts/[id]/pins/[projectId]/route.ts` | Pin toggle endpoints | VERIFIED | POST ($addToSet) + DELETE ($pull) with 403 ownership guard |
| `code/src/models/Account.ts` | pinned_projects field | VERIFIED | In interface + schema |
| `code/src/lib/projects.ts` | Four-tier sort + sparkline_data in aggregation | VERIFIED | Two lookups, $addFields sparkline_data + sort_tier, sort on tier/score/title |
| `code/src/types/project.ts` | Extended ProjectListItem + AccountListItem | VERIFIED | sparkline_data, sort_tier, pinned_projects all present |
| `code/src/components/HeartbeatGraph.tsx` | SVG heatmap component | VERIFIED | INTENSITY_COLORS, window state, buildWeekColumns, day labels, state messages, isMobile |
| `code/src/components/Sparkline.tsx` | SVG polyline sparkline | VERIFIED | polyline + dashed fallback; no dynamic Tailwind color classes |
| `code/src/components/ProjectCard.tsx` | Extended card with all Phase 4 features | VERIFIED | Sparkline, banners, today border, pin button |
| `code/src/components/ProjectsPageClient.tsx` | Global window toggle + sort + client tier sort | VERIFIED | applyClientSort, sortedProjects, activityWindow, sort selector, pin state |
| `code/src/components/ProjectDetailClient.tsx` | HeartbeatGraph wired to SSR activity data | VERIFIED | HeartbeatGraph import + usage, initialActivity prop, activityLoading skeleton |
| `code/src/app/projects/[id]/page.tsx` | SSR activity fetch | VERIFIED | getActivity() helper, initialActivity in Promise.all, passed as prop |

---

### Key Link Verification

| From | To | Via | Status | Evidence |
|------|----|-----|--------|----------|
| `recordManualActivity.ts` | `recalculateIntensity.ts` | `import + await recalculateIntensity(projectId, date)` | WIRED | Line 3 import, line 37 call |
| `updates/route.ts` (thread POST) | `recordManualActivity.ts` | `await recordManualActivity(projectId, userId, today)` (default 'thread') | WIRED | Line 6 import, line 52 call |
| `replies/route.ts` (reply POST) | `recordManualActivity.ts` | `await recordManualActivity(..., today, 'reply')` | WIRED | Line 6 import, line 45 call |
| `activity/route.ts` | `ActivityLog` model | `ActivityLog.find({ project_id, date: { $gte: startStr } })` | WIRED | Line 20 query |
| `pins/[projectId]/route.ts` | `Account` model | `$addToSet/$pull on pinned_projects` | WIRED | Lines 18, 38 updateOne calls |
| `projects.ts` | `activity_logs` collection | `$lookup from 'activity_logs'` (two lookups) | WIRED | Lines 16, 33 in aggregation |
| `api/projects/route.ts` | `projects.ts` | `getActivitySortedProjects(filter)` | WIRED | Line 29; sparkline_data + sort_tier pass through (no field stripping) |
| `ProjectsPageClient.tsx` | `ProjectCard.tsx` | `activityWindow`, `activityData`, `isPinned`, `isWorkingOnToday` props | WIRED | Grid/list view both pass all props at lines 591-634 |
| `ProjectDetailClient.tsx` | `HeartbeatGraph.tsx` | `import HeartbeatGraph` + JSX usage with `activityData` | WIRED | Line 12 import, line 274 usage |
| `projects/[id]/page.tsx` | `/api/projects/:id/activity` | `fetch(...activity?days=90)` SSR call | WIRED | `getActivity()` function at lines 75-83 |
| `ProjectCard.tsx` | `/api/accounts/:id/pins/:projectId` | `fetch(POST/DELETE)` in `handlePinToggle` | WIRED | Line 85 fetch call |

---

### Requirements Coverage

| Requirement | Source Plan(s) | Description | Status | Evidence |
|-------------|---------------|-------------|--------|----------|
| ACTV-01 | 04-02, 04-03, 04-04, 04-05, 04-06, 04-07 | Each project shows a 90-day heartbeat graph (GitHub-style heatmap, 0-4 intensity) | VERIFIED | HeartbeatGraph.tsx renders SVG heatmap; activity route serves padded array; detail page fetches 90 days SSR |
| ACTV-02 | 04-01, 04-02, 04-04, 04-05, 04-06, 04-07 | Intensity = total_changes×1 + manual_updates×3 + replies×1.5, mapped 0-4 via percentile history | VERIFIED | recalculateIntensity.ts formula at lines 12-15; percentile() function; 7 test cases pass |
| ACTV-03 | 04-02 | Manual thread creation upserts activity_logs via recordManualActivity() | VERIFIED | updates/route.ts POST calls recordManualActivity(projectId, userId, today) — default type='thread' increments manual_updates_count |
| ACTV-04 | 04-02 | Reply addition upserts activity_logs via recordManualActivity() | VERIFIED | replies/route.ts POST calls recordManualActivity(..., today, 'reply') — increments reply_count |
| ACTV-05 | 04-07 | Auto-thread creation upserts activity_logs with file change data | DEFERRED | Explicitly deferred to Phase 6 per locked CONTEXT.md decision; CRON job scope |

**All Phase 4 in-scope requirements (ACTV-01 through ACTV-04) are satisfied. ACTV-05 is correctly deferred.**

---

### Anti-Patterns Found

| File | Line | Pattern | Severity | Impact |
|------|------|---------|----------|--------|
| `ProjectDetailClient.tsx` | 69 | `TODO: For 1y window support, add a client-side fetch when HeartbeatGraph switches to '1y'` | INFO | Documented limitation — 90 days of activity data shown for all windows including 1y; plan explicitly acknowledged this |
| `ProjectsPageClient.tsx` | 318-321 | `TODO: sparkline_data from the initial fetch (7 days) will be stale when window changes` | INFO | Documented limitation — sparkline shows 7-day data regardless of selected window; plan explicitly deferred sparkline window re-fetching |

No blocker anti-patterns. The two TODO comments are plan-acknowledged deferrals, not hidden stubs.

No dynamic Tailwind color class strings found in HeartbeatGraph.tsx or Sparkline.tsx (verified via grep — all colors use inline `style={{ fill/stroke }}` or hex const variables).

---

### Human Verification Required

The following items require a running dev server with a populated MongoDB to verify:

#### 1. Activity Recording Pipeline (ACTV-03, ACTV-04)

**Test:** Open any project detail page. Create a new thread. Refresh the page.
**Expected:** Today's cell in the HeartbeatGraph changes from the empty color (#1e1e2e) to a colored intensity (intensity 2 on the first entry for that project). Add a reply; refresh — today's cell intensity should be >= previous value.
**Why human:** Requires live DB write + browser UI; cannot drive browser or MongoDB operations programmatically.

#### 2. Pin Toggle (ACTV-01 sort behavior)

**Test:** On the projects list, click the pin button on a project that is not currently working-on-today. Observe the list order immediately (optimistic UI) and after page refresh.
**Expected:** The pinned project immediately moves above activity-ranked projects (tier 1 above tier 2). Page refresh persists the pin. Clicking pin again un-pins and the project returns to its activity-sorted position.
**Why human:** Requires real AccountDocument write + client-side sort re-evaluation visible in the browser.

#### 3. HeartbeatGraph Window Toggle

**Test:** On a project detail page with existing activity data, click the 7d, 90d, and 1y pills.
**Expected:** The grid width visibly changes (more columns for wider windows). The date range subtitle below the graph updates to reflect the new window dates. On a mobile-sized viewport (< 640px), pills are hidden and 30 days are always shown.
**Why human:** Visual layout inspection required; grid column count is SVG-computed based on sliced data.

#### 4. Global Window Toggle Propagation

**Test:** On the projects list, click the 90d pill in the sort/window control bar above the project cards.
**Expected:** The 90d pill becomes active (white background). Hovering over any project card sparkline should still show the activity score tooltip. (Note: sparkline data remains 7-day for v1 — this is documented behavior. The visual toggle state is what matters.)
**Why human:** Requires visual confirmation that state propagates to all cards simultaneously.

#### 5. New Project State

**Test:** Create a brand-new project with no threads.
**Expected:** The project card shows the blue "New" badge in the header. The HeartbeatGraph on the detail page shows an all-gray grid, the "New" badge in the Activity header row, and the text "No activity recorded yet" below the grid. The project sorts to the top of the list (tier 0).
**Why human:** Requires creating a project < 7 days old with zero activity_logs entries.

#### 6. Dormant Project State

**Test:** Find a project that has historical activity but nothing in the last 7 days.
**Expected:** The project card shows "Last active > 7 days ago" below the sparkline. The sparkline renders as a gray dashed line (dormant). The project sorts to the bottom of the list.
**Why human:** Requires a project in the correct state in the live database.

#### 7. Intensity Score Hover

**Test:** Hover over the HeartbeatGraph on a project detail page; hover over a project card sparkline.
**Expected:** HeartbeatGraph shows "· X.X" next to the date range label on hover. Sparkline shows "Score: X.X" tooltip above the sparkline on hover.
**Why human:** Hover state rendering requires browser interaction.

---

### Gaps Summary

No automated gaps found. All 14 must-haves verified in the codebase. The phase goal is structurally complete:

- Intensity recalculation pipeline runs on every thread and reply creation (ACTV-02, ACTV-03, ACTV-04)
- GET /api/projects/:id/activity serves a padded 90-day intensity array (ACTV-01)
- HeartbeatGraph and Sparkline display components are fully implemented and connected (ACTV-01)
- Projects list has four-tier sort, global window toggle, sort selector, and per-user pin support (ACTV-01)
- ACTV-05 (auto-thread CRON activity) is correctly deferred to Phase 6 per locked context decision

Awaiting human sign-off on 7 live-browser verification items before phase is fully closed.

---

_Verified: 2026-03-17T22:20:00Z_
_Verifier: Claude (gsd-verifier)_
