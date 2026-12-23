---
phase: 20-pc05-timeline-list-view
verified: 2026-05-26T21:05:00Z
status: human_needed
score: 7/7 must-haves verified (code-level); live-deploy behaviors deferred to human
overrides_applied: 0
human_verification:
  - test: "TIMELINE tab renders real Issues in chronological order on the live deploy"
    expected: "Rows grouped under date headers newest-first; within a bucket newest created_at first; set matches the repo's open Issues"
    why_human: "Requires a live v2 project with real GitHub Issues; SSR + client refresh render path cannot be exercised by unit tests"
  - test: "Status + assignee filter interaction in a real browser"
    expected: "Switching status re-fetches (closed/open/all); assignee select narrows visible rows without a full page reload"
    why_human: "Live fetch + DOM interaction; tests mock the hook and cannot confirm the round-trip against a real route"
  - test: "Scope-at-a-glance aggregate arithmetic against known real Issue estimates"
    expected: "Total normalizes to hours correctly (e.g. 4h + 1d = 12h, ~1.5d), unestimated footnote count matches estimate-less rows"
    why_human: "Arithmetic is unit-tested with synthetic data; correctness against real frontmatter-parsed estimates needs operator confirmation"
  - test: "C-32 range auto-fill + per-unit validation in a real create/detail picker, value persisted to Issue frontmatter"
    expected: "point 4h -> range 4h..5h; low=24h -> 23h..24h; typed 30h clamps to 24; saved estimate on github.com is within bounds"
    why_human: "End-to-end persistence to GitHub Issue body is beyond the component unit tests"
  - test: "Rollup badge in the timeline against a real parent/child sub-issue set"
    expected: "AUTO-SUMMED shows summed value; pinning shows MANUALLY PINNED; value matches sumChildren (low-sum + high-sum, hours-normalized)"
    why_human: "Requires real parent Issue with child sub-issues + a pin action; unit test only asserts badge state rendering"
  - test: "Row deep-link into the inbox detail surface"
    expected: "Clicking a timeline row switches to the INBOX tab and opens that Issue's InboxItemDetail (via InboxPanel.initialSelectedIssue)"
    why_human: "Cross-tab selection + detail mount is a live interaction; wiring is verified statically but the visual open is operator-observed"
  - test: "Non-v2 (no linked repo) project empty state"
    expected: "'Link a GitHub repo to enable Timeline' muted message renders; no crash; chrome + TASKS intact"
    why_human: "Requires a real v1 project; string + branch verified statically, render is operator-observed"
  - test: "LM5 chrome/tab non-regression on the live page"
    expected: "All 6 tabs in order (OVERVIEW, REPO, THREADS, INBOX, TIMELINE, ACTIVITY); chrome above + TASKS below never unmount on tab switches; ProjectTOC lists TIMELINE (desktop + mobile)"
    why_human: "Visual layout + mount-persistence across tab switches; static greps confirm presence but not runtime mount behavior"
---

# Phase 20: PC-05 Timeline List View — Auto-Verification Report

**Phase Goal:** Project-scoped timeline view rendering inbox items as a chronological list. Nested-dropdown estimate input UX. Subtask rollup rollup logic (auto-sum-with-override). View-toggle UI hooks pre-positioned for v2.2.X Gantt + calendar. Depends on Phase 17. Out of scope (v2.1.4): Gantt, calendar, AI auto-estimation, Time Saved metric.

**Verified:** 2026-05-26T21:05:00Z
**Status:** human_needed (all 7 requirements verified at the code level; live-deploy behaviors routed to human verification)
**Re-verification:** No — initial verification
**HEAD:** branch tip with Phase 20 commits ad24233 / 94e4e04 / f4a9829 (+ 20-01/20-02 ancestors) merged

> NOTE: This file is the AUTOMATED goal-backward verification. The operator UAT runbook lives separately at `20-VERIFICATION.md` (Plan 20-04 artifact) and is NOT overwritten by this report.

## Goal Achievement

### Observable Truths (TIMELINE-01 .. TIMELINE-07)

| # | Truth | Status | Evidence |
|---|-------|--------|----------|
| TIMELINE-01 | TIMELINE tab renders inbox items as a chronological list (newest-first, date-bucketed) | ✓ VERIFIED | `TimelineView.tsx` builds date buckets keyed on `created_at` (`dateKey`/`bucketLabel`), sorts keys DESC (`b.localeCompare(a)`), within-bucket `created_at` DESC. Mounted as 6th tab in `ProjectDetailClient.tsx:796` (`if (active === 'timeline')`). Test 1 passes. |
| TIMELINE-02 | Row shows title/status/assignees/labels/date + `estimated_time.manual` (`4h`/`4h..5h`) + scope aggregate | ✓ VERIFIED | Row renders status dot (`STATUS_COLORS`), title, `#number`, label chips, ≤3 assignee avatars, relative date, and `formatEstimate` (`4h` / `4h..5h` / `—`). Scope aggregate (`data-testid="timeline-scope"`) sums hours via `UNIT_TO_HOURS` + `{n} unestimated` footnote. Tests 2 & 3 pass. |
| TIMELINE-03 | Filter by status + assignee over the fetched set without full reload | ✓ VERIFIED | Status segmented control drives hook `state` (re-fetch); assignee `<select>` filters `visible` client-side via `useMemo` (no reload). Tests 4 & 5 pass. |
| TIMELINE-04 | View-toggle (`LIST` active; `GANTT`+`CALENDAR` disabled v2.2.2 placeholders) | ✓ VERIFIED | `ViewToggle.tsx`: LIST active+underline calls `onChange('list')`; `FUTURE_VIEWS=['GANTT','CALENDAR']` rendered `disabled title="Coming in v2.2.2"` with v2.2.2 badge. Value type `'list'` only. Extension-point comment present. |
| TIMELINE-05 | Shared EstimatePicker extended — auto-fill `high=low+1`, per-unit validation (h1-24/d1-31/w1-52/mo1-12), units h/d/w/mo only | ✓ VERIFIED | `EstimatePicker.tsx` EXTENDED IN PLACE (no fork): `UNIT_BOUNDS`, `clampToUnit`, `autoFillRange` (D-PP-20-04 `(max-1)..max` clamp). `<input min/max>` + commit-time clamp. 4 `<option>` units only, no minutes/years. Emit shapes `{value,unit}`/`{low,high,unit}` preserved. Tests A-F pass; InboxPanel.test.tsx still passes (backward-compat). |
| TIMELINE-06 | Parent rows show rolled-up estimate via existing `sumChildren` + AUTO-SUMMED/MANUALLY PINNED badge | ✓ VERIFIED | TimelineView imports `RollupBadge` from `@/components/inbox/RollupBadge` and renders `<RollupBadge state={item.rollup} />`. Badge strings `AUTO-SUMMED`/`MANUALLY PINNED` exist ONLY in `RollupBadge.tsx` (no re-impl). `SubIssueRollup.tsx` reuses `sumChildren`. Test 7 passes. |
| TIMELINE-07 | Reuses inbox route via `?include=frontmatter` (no parallel endpoint); non-v2 empty state; build gate green; no new packages | ✓ VERIFIED | Route `route.ts:66-87` branches to `listIssuesWithFrontmatter` on `include==='frontmatter'`, else unchanged `listIssues` (byte-identical default). No new route file. Non-v2 branch renders "Link a GitHub repo to enable Timeline". `tsc --noEmit`=0, `build:server`=0. `package.json` has zero `type` field (LM1) + unchanged since Phase 16 (LM4). |

**Score:** 7/7 requirements verified at the code level.

### Required Artifacts

| Artifact | Expected | Status | Details |
|----------|----------|--------|---------|
| `code/src/components/timeline/TimelineView.tsx` | Date-bucketed renderer + scope aggregate | ✓ VERIFIED | 325 lines, substantive, wired into ProjectDetailClient, reuses rollup + RollupBadge |
| `code/src/components/timeline/ViewToggle.tsx` | LIST/GANTT/CALENDAR segmented control | ✓ VERIFIED | LIST active, future views disabled, used by TimelineView |
| `code/src/hooks/useTimelineItems.ts` | List+enrich hook with SSR seed + refresh | ✓ VERIFIED | fetches `?include=frontmatter&per_page=100`, SSR-seed-skip-first-fetch, consumed by TimelineView |
| `code/src/lib/inbox/issues.ts` (`listIssuesWithFrontmatter`) | List + frontmatter enrichment in lib-gate | ✓ VERIFIED | Additive export; single-call primary + bounded per-item fallback; inside `withFreshToken` (LM8) |
| `code/src/app/api/projects/[id]/inbox/route.ts` | GET honoring `?include=frontmatter` | ✓ VERIFIED | Backward-compatible branch; POST untouched |
| `code/src/components/inbox/EstimatePicker.tsx` | C-32 extension (extend, not fork) | ✓ VERIFIED | Single picker, extended in place; 4-unit allowlist + emit shapes preserved |
| `code/src/components/ProjectDetailClient.tsx` | 6th TIMELINE tab + tocEntry + render + deep-link | ✓ VERIFIED | LM5 intact: 5 original tabs + 15 chrome-token occurrences present; insertion-only |
| `code/src/app/projects/[id]/page.tsx` | SSR seed threaded | ✓ VERIFIED | Reuses `initialInbox` as `initialTimeline` (no new getTimeline fetcher; client refresh hydrates estimates) |
| `.planning/.../20-VERIFICATION.md` | Operator UAT runbook (Plan 20-04) | ✓ VERIFIED | Exists; NOT overwritten by this report |

### Key Link Verification

| From | To | Via | Status |
|------|----|----|--------|
| route.ts | issues.ts | `include=frontmatter` → `listIssuesWithFrontmatter` | ✓ WIRED |
| issues.ts | frontmatter.ts | `parseFrontmatter` per item | ✓ WIRED |
| issues.ts | rollup.ts | `EstimateValue` type import | ✓ WIRED |
| useTimelineItems.ts | inbox route | `fetch(...?include=frontmatter...)` | ✓ WIRED |
| TimelineView.tsx | rollup.ts | `UNIT_TO_HOURS` for scope aggregate | ✓ WIRED |
| TimelineView.tsx | RollupBadge.tsx | reused badge import + render | ✓ WIRED |
| ProjectDetailClient.tsx | TimelineView.tsx | TIMELINE render branch mounts it | ✓ WIRED |
| ProjectDetailClient.tsx | InboxPanel.tsx | `handleTimelineSelect` → setActiveTab('inbox') + `initialSelectedIssue` | ✓ WIRED |
| InboxPanel.tsx | InboxItemDetail | optional `initialSelectedIssue` seeds `selectedIssueNumber` | ✓ WIRED |

### REUSE MANDATE (critical)

| Check | Result |
|-------|--------|
| Exactly one EstimatePicker (extended, not forked) | ✓ Only `inbox/EstimatePicker.tsx` exists |
| Exactly one rollup module | ✓ Only `lib/inbox/rollup.ts`; `sumChildren`/`UNIT_TO_HOURS` single-sourced |
| Exactly one RollupBadge | ✓ `AUTO-SUMMED`/`MANUALLY PINNED` strings live ONLY in `RollupBadge.tsx` |
| listIssues reused, not parallel endpoint | ✓ Same route, `?include=frontmatter` query-shape augmentation |
| All GitHub access in `withFreshToken` (LM8) | ✓ `listIssuesWithFrontmatter` wraps `makeGitHubClient` inside `withFreshToken`; zero `@octokit` in timeline components/hook |

**No duplicate estimate-picker or rollup logic was created. The timeline genuinely reuses Phase 17 primitives.**

### Behavioral Spot-Checks

| Behavior | Command | Result | Status |
|----------|---------|--------|--------|
| Typecheck | `npx tsc --noEmit` | exit 0 | ✓ PASS |
| Server build (LM1 esbuild) | `npm run build:server` | exit 0, 5.1mb bundle | ✓ PASS |
| Phase 20 + backward-compat tests | `vitest run` 4 suites | 36/36 passed | ✓ PASS |
| EstimatePicker C-32 cases | Tests A-F | 6/6 passed | ✓ PASS |
| TimelineView cases | Tests 1-8 | 8/8 passed | ✓ PASS |
| listIssuesWithFrontmatter cases | Tests 1-4 (single-call + fallback) | passed | ✓ PASS |
| InboxPanel backward-compat | InboxPanel.test.tsx | passed | ✓ PASS |

> Pre-existing full-suite failures (accounts ×2, auto-detect, parseMarkdown, recalculateIntensity) are NOT Phase 20 — confirmed out of scope per task context.

### Requirements Coverage

| Requirement | Source Plan | Status | Evidence |
|-------------|-------------|--------|----------|
| TIMELINE-01 | 20-02, 20-03 | ✓ SATISFIED | date-bucketed list + tab mount |
| TIMELINE-02 | 20-01, 20-02 | ✓ SATISFIED | row estimate + scope aggregate |
| TIMELINE-03 | 20-02 | ✓ SATISFIED | status + assignee filters |
| TIMELINE-04 | 20-02 | ✓ SATISFIED | ViewToggle disabled placeholders |
| TIMELINE-05 | 20-01, 20-03 | ✓ SATISFIED | EstimatePicker C-32 extension |
| TIMELINE-06 | 20-02 | ✓ SATISFIED | reused sumChildren + RollupBadge |
| TIMELINE-07 | 20-01, 20-03 | ✓ SATISFIED | `?include=frontmatter` reuse + non-v2 empty state + build gate |

All 7 IDs in PLAN frontmatter match `.planning/REQUIREMENTS.md` lines 159-165. No orphaned requirements.

### Anti-Patterns Found

| File | Pattern | Severity | Impact |
|------|---------|----------|--------|
| (none) | — | — | No debt markers (TBD/FIXME/XXX/HACK/PLACEHOLDER) in any Phase 20 source file. The "v2.2.2"/"Coming in v2.2.2" strings in ViewToggle are intentional disabled-placeholder labels (TIMELINE-04 design), not unfinished work. |

### Gaps Summary

No code-level gaps. All 7 TIMELINE requirements are implemented, substantive, wired, and exercised by passing tests. The build gate is green (tsc 0, build:server 0). Landmines hold: LM1 (no `type:module`), LM4 (no new packages), LM5 (chrome/tabs insertion-only), LM8 (server-side-only Octokit). The reuse mandate is satisfied — no forked picker or rollup.

Status is **human_needed** (not passed) solely because eight live-deploy/visual behaviors require operator confirmation on the deployed app (real Issue rendering, filter round-trips, aggregate arithmetic against real data, end-to-end estimate persistence, rollup against a real sub-issue set, row deep-link open, non-v2 empty state, and LM5 mount-persistence). These are inherently un-grep-able and are enumerated in the frontmatter `human_verification` block; they align with the operator runbook `20-VERIFICATION.md`.

---

_Verified: 2026-05-26T21:05:00Z_
_Verifier: Claude (gsd-verifier) — automated goal-backward pass_
