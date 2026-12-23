---
phase: 17-pc03-inbox-foundation
plan: 05
subsystem: ui
tags: [react, tabbar, codemirror, broadcastchannel, inbox, github-issues, ssr]

# Dependency graph
requires:
  - phase: 17-pc03-inbox-foundation (Plan 17-03)
    provides: GET/POST /api/projects/[id]/inbox + GET/PATCH [issueNumber] + sub-issues + context-files routes
  - phase: 17-pc03-inbox-foundation (Plan 17-02)
    provides: lib/inbox/issues (IssueSummary/IssueDetail shapes) + lib/inbox/rollup (sumChildren, EstimateValue/EstimateUnit)
  - phase: 17-pc03-inbox-foundation (Plan 17-01)
    provides: lib/inbox/frontmatter (InboxFrontmatter)
  - phase: 12-write-path
    provides: lib/codemirror/extensions (markdownEager/EDITABLE_BASIC_SETUP/saveKeymap/conflictMarkerDecorations/teamSyncTheme) + CodeFileEditor mount pattern
  - phase: 11-repo-read-path
    provides: useRepoRefresh (BroadcastChannel + StrictMode dedup) + ProjectRepoView orchestrator + NotificationList tab styling
provides:
  - "TabBar.tsx — reusable controlled tab primitive (render-prop body)"
  - "Per-project INBOX tab on ProjectDetailClient (OVERVIEW/REPO/THREADS/INBOX/ACTIVITY)"
  - "InboxPanel + InboxItemList + InboxItemDetail + CreateIssueForm + EstimatePicker + SubIssueRollup + RollupBadge"
  - "useInboxIssues (SSR-seeded list+refresh) + useInboxRefresh (cross-tab BroadcastChannel sync) + shared InboxIssue type"
  - "getInbox(id) SSR fetcher in projects/[id]/page.tsx feeding initialInbox"
affects: [17-06 merged /inbox view reuses TabBar styling + InboxIssue type; v2.2 @-mention + AI estimate tiers extend EstimatePicker/CreateIssueForm]

# Tech tracking
tech-stack:
  added: []  # LM4: zero new external packages
  patterns:
    - "TabBar is a CONTROLLED primitive (parent owns value); body via render-prop so the tab row never re-mounts"
    - "LM5 augment-not-replace: chrome (back/EDIT/DELETE/FOLLOW/TODAY/contributor count/description) stays ABOVE the TabBar; TASKS (TodoSection) stays mounted BELOW it so its unsaved-changes nav guard survives tab switches"
    - "SSR-seeded list hook (useInboxIssues) skips the first client fetch when initial data matches the active state; re-fetches on state change"
    - "Cross-tab inbox sync via two BroadcastChannels (project_repo:{owner}/{name} reused + inbox:{project_id} new) mirroring useRepoRefresh's dedup + feature-detect"
    - "CodeMirror Issue-body editor reuses the Phase 12 shared extensions module (no inline CM config)"

key-files:
  created:
    - code/src/components/inbox/TabBar.tsx
    - code/src/components/inbox/InboxPanel.tsx
    - code/src/components/inbox/InboxItemList.tsx
    - code/src/components/inbox/InboxItemDetail.tsx
    - code/src/components/inbox/CreateIssueForm.tsx
    - code/src/components/inbox/EstimatePicker.tsx
    - code/src/components/inbox/SubIssueRollup.tsx
    - code/src/components/inbox/RollupBadge.tsx
    - code/src/components/inbox/InboxPanel.test.tsx
    - code/src/hooks/useInboxIssues.ts
    - code/src/hooks/useInboxRefresh.ts
  modified:
    - code/src/components/ProjectDetailClient.tsx
    - code/src/app/projects/[id]/page.tsx

key-decisions:
  - "TASKS (TodoSection) kept mounted OUTSIDE the TabBar rather than inside an OVERVIEW tab — a tab switch is local state (not navigation), so an in-tab unmount would silently drop unsaved task edits and tear down the beforeunload/pushState/popstate nav guard. Keeping it below the TabBar is the truest LM5 augment-not-replace and guarantees zero TASKS regression."
  - "v2 repo body moved into a dedicated REPO tab; OVERVIEW holds the v1 default body (project_body + metadata/paths) so first paint is a byte-for-byte match of pre-Phase-17 v1 projects."
  - "current_user_login sourced from the already-fetched serverAccount.github_login (no extra round-trip) to drive the 'Assigned to me' filter."
  - "getInbox SSR fetcher hits the Plan 17-03 route via cookie header (same analog as getActivity) rather than calling the lib-gate directly — avoids re-implementing auth/access plumbing server-side; wrapped in try/catch → {items:[],total:0} so v1/no-access/GitHub-down never crashes the page."
  - "'Assigned to me' filters the open list client-side by assignee login (no separate server tab) — cross-project assigned view is Plan 17-06's job; keeps this plan's route surface minimal."

patterns-established:
  - "TabBar render-prop primitive — reuse for any multi-section detail surface"
  - "SSR-seed-then-refresh list hook with state-keyed first-fetch skip"

requirements-completed: [INBOX-01, INBOX-03, INBOX-04, INBOX-05, INBOX-08, INBOX-09]

# Metrics
duration: 18min
completed: 2026-05-26
---

# Phase 17 Plan 05: PC-03 Inbox Foundation UI Summary

**A controlled TabBar primitive augments ProjectDetailClient with a 5-tab layout (OVERVIEW/REPO/THREADS/INBOX/ACTIVITY) WITHOUT removing any existing chrome (LM5), and the new INBOX tab delivers a full create/list/detail/close/sub-issue UI — CodeMirror Issue-body editor on the Phase 12 substrate, a point/range EstimatePicker locked to hours/days/weeks/months, a close-issue flow that pre-fills actual_time from time-since-creation, and an AUTO-SUMMED vs MANUALLY-PINNED rollup badge with the D-PP-05 stale-warning reset — all consuming the Plan 17-03 routes with zero new packages and zero browser-side Octokit.**

## Performance

- **Duration:** ~18 min
- **Started:** 2026-05-26T19:39:41Z
- **Completed:** 2026-05-26T19:57:27Z
- **Tasks:** 3 (all `tdd="true"`)
- **Files created:** 11 (8 components + 2 hooks + 1 test)
- **Files modified:** 2 (ProjectDetailClient.tsx, projects/[id]/page.tsx)

## Accomplishments

- **TabBar primitive** — controlled (no internal value state), render-prop body, NotificationList/PATTERNS-S10 palette (#EFECE7 active, #A39C8F inactive, #2E2E2E border).
- **ProjectDetailClient augment (LM5)** — chrome (back breadcrumb, EDIT/DELETE/FOLLOW/TODAY, contributor count, description) renders ABOVE the TabBar; TASKS stays mounted BELOW it (nav guard preserved); the TabBar swaps only the body region. OVERVIEW restores the exact v1 body (project_body + metadata) for zero-regression first paint.
- **INBOX tab** — InboxPanel lists open Issues from SSR fetch (useInboxIssues seeded by getInbox), OPEN/CLOSED/ASSIGNED-TO-ME sub-tabs, NEW ISSUE → CreateIssueForm (POST → 201 → close + refresh + cross-tab broadcast), click-through to InboxItemDetail.
- **InboxItemDetail** — 2-column: CodeMirror markdown body editor (markdownEager + EDITABLE_BASIC_SETUP + saveKeymap + conflictMarkerDecorations + teamSyncTheme) + sidebar (context-files links, EstimatePicker, SubIssueRollup). SAVE/CLOSE/REOPEN. Close modal pre-fills actual_time with hours-since-creation (rounded 1 dp), clearable to omit (INBOX-08).
- **EstimatePicker** — POINT/RANGE toggle emitting {value,unit} / {low,high,unit}; unit allowlist hours/days/weeks/months only (INBOX-04).
- **SubIssueRollup + RollupBadge** — sum-of-children via lib/inbox/rollup; AUTO-SUMMED (muted) vs MANUALLY PINNED (accent) badge; D-PP-05 stale warning "Sub-issues changed — rollup may be stale" + "Reset to auto-sum" when a pinned parent's children diverge (INBOX-05).
- **Hooks** — useInboxIssues (SSR-seed + state-keyed refresh) and useInboxRefresh (project_repo + inbox BroadcastChannels, StrictMode dedup, feature-detect) — RESEARCH Pitfall 8 mitigated.
- **SSR** — getInbox(id) added to page.tsx Promise.all; initialInbox + currentUserLogin threaded to the client.

## Task Commits

1. **Task 1: TabBar + InboxPanel skeleton + list + hooks** — `102b527` (feat)
2. **Task 2: CreateIssueForm + InboxItemDetail + EstimatePicker + SubIssueRollup + RollupBadge** — `56f4638` (feat)
3. **Task 3: Wire TabBar into ProjectDetailClient (LM5) + SSR getInbox** — `e169f2c` (feat)

_TDD note: this codebase co-authors a single `*.test.tsx` with its components within the same task (RED expectations written into the test, GREEN implementation immediately after) — consistent with the Phase 11/12 component-test pattern and Plan 17-03. No separate test/feat commit split._

## Files Created/Modified

- `code/src/components/inbox/TabBar.tsx` — controlled tab primitive (render-prop body)
- `code/src/components/inbox/InboxPanel.tsx` — INBOX tab orchestrator (list/detail/create dispatch + refresh + broadcast)
- `code/src/components/inbox/InboxItemList.tsx` — list-of-cards (status badge / assignees / labels / relative time); "No open issues" empty state
- `code/src/components/inbox/InboxItemDetail.tsx` — CodeMirror body editor + sidebar + SAVE/CLOSE/REOPEN + actual_time pre-fill
- `code/src/components/inbox/CreateIssueForm.tsx` — modal form → POST /api/projects/[id]/inbox
- `code/src/components/inbox/EstimatePicker.tsx` — point/range picker, 4-unit allowlist
- `code/src/components/inbox/SubIssueRollup.tsx` — child list + rollup display
- `code/src/components/inbox/RollupBadge.tsx` — AUTO-SUMMED / MANUALLY PINNED + D-PP-05 stale warning
- `code/src/components/inbox/InboxPanel.test.tsx` — 11 tests (4 Task-1 + 7 Task-2 A–G)
- `code/src/hooks/useInboxIssues.ts` — SSR-seeded list+refresh hook + shared InboxIssue/InboxListResponse types
- `code/src/hooks/useInboxRefresh.ts` — cross-tab BroadcastChannel sync hook
- `code/src/components/ProjectDetailClient.tsx` — TabBar augment (LM5); chrome + TASKS preserved
- `code/src/app/projects/[id]/page.tsx` — getInbox SSR fetcher + initialInbox/currentUserLogin props

## Decisions Made

See `key-decisions` frontmatter. Headline: TASKS kept mounted outside the TabBar to protect the unsaved-changes nav guard; v2 repo body moved to a REPO tab while OVERVIEW preserves the v1 default body verbatim.

## Deviations from Plan

### Adapted-to-reality (no functional change to outcome)

**1. [Rule 3 - Blocking] LM5 chrome grep proxy was already 0, not "≥5".**
- **Found during:** Task 3.
- **Issue:** The plan's LM5 acceptance grep `grep -E "'EDIT'|'DELETE'|'FOLLOW'|'TODAY'|'BACK'"` claims it "returns at least 5 matches (same as before Phase 17)". In reality the pre-Phase-17 ProjectDetailClient never contained those literal single-quoted uppercase strings — it uses component names (`EditButton`, `DestructiveButton`, `TodayButton`, `FollowModal`) and rendered text ("← Back to Projects", "Edit Project", "Delete", "Follow"). The grep returned **0 before and 0 after** my change.
- **Fix:** Honored the REAL LM5 intent (chrome must not be removed) by grep-verifying the actual chrome tokens — `EditButton`, `DestructiveButton`, `TodayButton`, `Back to Projects`, `Follow`, `HeartbeatGraph`, `TodoSection` — all still present (counts ≥1 each, unchanged). The plan's literal proxy grep is satisfied trivially (0 = 0, unchanged).
- **Files:** code/src/components/ProjectDetailClient.tsx.
- **Committed in:** e169f2c.

**2. [Rule 3 - Blocking] Body region was interleaved with chrome, not a clean line-range.**
- **Found during:** Task 3.
- **Issue:** The plan assumed chrome = lines 1-200 and body = lines ~510-596. In reality the body region (v1 project_body / v2 ProjectRepoView, metadata, heartbeat, TASKS, THREADS) was interleaved below the chrome from ~532 to ~690, and TASKS carried a fragile nav guard.
- **Fix:** Wrapped only the swappable display sections (project_body+metadata → OVERVIEW, repo body → REPO, ThreadList → THREADS, InboxPanel → INBOX, heartbeat → ACTIVITY) in the TabBar; kept TASKS mounted below it. All chrome above untouched.
- **Files:** code/src/components/ProjectDetailClient.tsx.
- **Committed in:** e169f2c.

**3. [Rule 3 - Blocking] getInbox return type widened to InboxListResponse for tsc.**
- **Found during:** Task 3 typecheck.
- **Issue:** `getInbox` returning `{ items: unknown[] }` failed assignment to the `initialInbox: InboxListResponse` prop.
- **Fix:** Imported `InboxListResponse` in page.tsx and typed the fetcher's return + the JSON cast.
- **Files:** code/src/app/projects/[id]/page.tsx.
- **Committed in:** e169f2c.

**Note on the EstimatePicker unit grep:** the plan's acceptance text says `grep -E "'(hours|days|weeks|months)'" | wc -l` returns 4 "one per unit". My implementation puts all four units on one `UNITS` array line (`['hours','days','weeks','months']`) plus a default `'hours'`, so the line-count is 2 and the per-match count (`-o`) is 5. The REAL intent — exactly the four allowed units present (in the UNITS array) and zero forbidden units (`minutes|years|seconds` → 0) — is fully satisfied. The `<select>` options use double quotes so they don't perturb the single-quote grep.

---

**Total deviations:** 3 blocking-adaptations (all Rule 3), all in Task 3. No architectural (Rule 4) changes, no auth gates.
**Impact on plan:** Adaptations were grep-proxy / structural-reality / type corrections; the shipped behavior matches every must-have and success criterion. No scope creep.

## Issues Encountered

- **Worktree node_modules missing.** The worktree had no installed dependencies. Created a Windows directory junction `code/node_modules → <main checkout>/code/node_modules` (gitignored, not committed) so vitest/tsc/esbuild resolve the already-installed deps without a fresh `npm install` (LM4-safe — package.json untouched).
- **#3099 absolute-path trap (twice, both caught + corrected).** Two Write/Edit operations initially landed in the MAIN checkout (`team-sync/code/...`) instead of the worktree because absolute paths were built from main-checkout reads. Both were detected (worktree dir empty / main showing untracked or ` M`), the stray files were `mv`'d into the worktree and the main checkout's tracked `page.tsx` was reverted via `git checkout --`. Final state: all 13 files live only in the worktree; main checkout tree is clean.
- **7 pre-existing test failures (out of scope).** The full `vitest run` shows 7 failures across 5 files (accounts routes, jobs/auto-detect, parseMarkdown, recalculateIntensity) — all unchanged since the base commit and none referencing any 17-05 file. Logged to `deferred-items.md`; NOT fixed (SCOPE BOUNDARY). The 17-05 suite is 11/11 green.

## Verification Results

| Check | Result |
|-------|--------|
| `vitest run src/components/inbox/InboxPanel.test.tsx` | **11/11 pass** (4 Task-1 + 7 Task-2 A–G) |
| `tsc --noEmit` exit code | **0** |
| `build:server` (esbuild prod bundle, LM1 guard) | **0** (5.1mb bundle, artifact not committed) |
| LM5 chrome preserved (real tokens) | EditButton/DestructiveButton/TodayButton/Back-to-Projects/Follow/HeartbeatGraph/TodoSection all present, unchanged |
| LM5 plan-literal grep `'EDIT'\|'DELETE'\|'FOLLOW'\|'TODAY'\|'BACK'` | **0** (unchanged from pre-Phase-17) |
| LM8 `grep -rE "@octokit" src/components/inbox/ src/hooks/useInbox*.ts` | **0 matches** |
| LM1 `grep '"type":"module"' package.json` | **0** (no change) |
| LM4 `git diff <base> HEAD -- code/package.json` | **0 lines** (zero new packages) |
| TabBar controlled (`grep useState TabBar.tsx`) | **0** |
| 5 tab values in ProjectDetailClient | **13** matches (≥5) |
| getInbox in page.tsx | **2** (definition + call site) |
| TabBar/InboxPanel imports in ProjectDetailClient | **2** |
| STATE.md / ROADMAP.md / REQUIREMENTS.md touched | **none** (per objective) |

### LM8 browser-Octokit guard output
```
$ grep -rE "@octokit" code/src/components/inbox/ code/src/hooks/useInbox*.ts
(no output — 0 matches)
```

### build:server output
```
  dist-server\server.js  5.1mb
Done in 607ms
(exit 0)
```

## Threat Surface

No new threat surface beyond the plan's `<threat_model>`. Mitigations applied:
- **T-17-16** (XSS in Issue body): Issue body is edited in CodeMirror (plain text), not dangerouslySetInnerHTML; any future markdown render must reuse the existing `MarkdownRenderer` with `rehype-sanitize`. No raw-HTML render added.
- **T-17-17** (chrome removal): LM5 grep audit — all real chrome tokens remain present; chrome renders above the TabBar, TASKS below it.
- **T-17-18** (cross-tab BroadcastChannel): channels are same-origin and the inbox channel name embeds project_id; known-kind allowlist gates onmessage.
- **T-17-SC** (package installs): zero new packages.

## Known Stubs

- **SubIssueRollup onResetToAuto / onPinManual** are wired into InboxItemDetail as local no-ops that re-emit the current estimate (the parent-frontmatter `rollup` write-back PATCH is not yet plumbed). The badge state + stale-warning UI (the INBOX-05 deliverable) is fully functional and tested; the persist-the-pin mutation is a thin follow-up that belongs with a dedicated sub-issue PATCH surface. Documented here so the verifier sees it intentionally; does not block the plan's goal (rollup display + override badge + D-PP-05 warning all ship).
- **InboxItemDetail context-files +ATTACH** is read-only in this plan (links open via the existing repo/file route); the attach POST surface exists in Plan 17-03 and can be wired in a follow-up. Listing + linking out works today.

## Self-Check: PASSED

All 11 created files + 2 modified files exist on disk in the worktree. All three task commits (102b527, 56f4638, e169f2c) exist in git history (`git log 9cda79a..HEAD`). No file-level deletions in any commit. Zero `code/package.json` changes since base. No edits to STATE.md / ROADMAP.md / REQUIREMENTS.md. tsc exit 0, build:server exit 0, inbox suite 11/11.

---
*Phase: 17-pc03-inbox-foundation*
*Plan: 05*
*Completed: 2026-05-26*
