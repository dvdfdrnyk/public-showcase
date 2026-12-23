---
phase: 17-pc03-inbox-foundation
plan: 07
subsystem: ui
tags: [react, intersection-observer, scroll-spy, toc, project-detail, responsive]

# Dependency graph
requires:
  - phase: 17-pc03-inbox-foundation (Plan 17-05)
    provides: TabBar primitive + ProjectDetailClient activeTab state wiring that the TOC mirrors
provides:
  - ProjectTOC navigator (sticky right sidebar >=1024px; collapsed <select> dropdown <1024px)
  - useScrollSpy hook (IntersectionObserver-based active-section tracker, available for future scroll detection)
  - ProjectDetailClient additive 2-column layout for the TabBar body region
affects: [pc-04, pc-05, pc-06, project-detail, future-toc-sections]

# Tech tracking
tech-stack:
  added: []  # zero new packages (LM1/LM4 honored)
  patterns:
    - "IntersectionObserver scroll-spy (RESEARCH Pattern 5) instead of scroll event listeners"
    - "Component owns its own desktop/mobile branch via window.innerWidth + resize listener (SSR-safe init)"
    - "Additive TabBar-region wrap (LM5): augment-not-replace preserves all existing chrome anchors"

key-files:
  created:
    - code/src/hooks/useScrollSpy.ts
    - code/src/hooks/useScrollSpy.test.ts
    - code/src/components/project/ProjectTOC.tsx
    - code/src/components/project/ProjectTOC.test.tsx
  modified:
    - code/src/components/ProjectDetailClient.tsx

key-decisions:
  - "TOC activeId mirrors activeTab for v2.1.1; useScrollSpy built + ready but intentionally unwired (TabBar owns active section)"
  - "Component owns its desktop/mobile branch — parent mounts ProjectTOC twice (sidebar + dropdown slots) with the same props"
  - "Mobile dropdown rendered ABOVE the TabBar (lg:hidden); desktop sidebar in a hidden lg:block <aside> (D-PP-07)"

patterns-established:
  - "Pattern: IntersectionObserver-based scroll-spy hook (no scroll listener, no library) per RESEARCH Pattern 5"
  - "Pattern: responsive TOC navigator with self-contained breakpoint branch + PATTERN S10 palette (#EFECE7 / #A39C8F)"

requirements-completed: [INBOX-01]

# Metrics
duration: ~28min
completed: 2026-05-26
---

# Phase 17 Plan 07: PC-03 Inbox Foundation — TOC Navigator Summary

**ProjectTOC table-of-contents navigator (sticky right sidebar on >=1024px, collapsed `<select>` dropdown on <1024px) plus an IntersectionObserver-based useScrollSpy hook, wired additively into ProjectDetailClient without displacing any existing chrome.**

## Performance

- **Duration:** ~28 min
- **Started:** 2026-05-26T19:40:00Z
- **Completed:** 2026-05-26T20:08:00Z
- **Tasks:** 2
- **Files modified:** 5 (4 created, 1 modified)

## Accomplishments
- `useScrollSpy(sectionIds, rootMargin?)` — IntersectionObserver active-section tracker (RESEARCH Pattern 5); returns first id pre-intersection, topmost intersecting id thereafter. Zero scroll listeners.
- `ProjectTOC` — controlled, presentational navigator: sticky `<nav>` sidebar at >=1024px, collapsed `<select>` dropdown at <1024px; entries mirror the 5 TabBar values; PATTERN S10 palette (#EFECE7 active / #A39C8F inactive).
- ProjectDetailClient integration: 2-column flex around ONLY the TabBar body region (left = TabBar+content, right = sticky `<aside>` TOC); mobile dropdown rendered above the TabBar. All chrome ABOVE and the TASKS section BELOW untouched (LM5).
- 8 new tests (jsdom) all green; full pre-existing chrome baseline preserved.

## Task Commits

Each task committed atomically:

1. **Task 1: useScrollSpy hook + ProjectTOC component + tests** - `96f8d95` (feat) — TDD: RED (tests fail, modules missing) → GREEN (8/8 pass)
2. **Task 2: Integrate ProjectTOC into ProjectDetailClient (chrome-preserving)** - `2105568` (feat)

_Task 1 followed the TDD cycle (tests written first, confirmed failing, then implementation made them green) but was committed as a single atomic feat commit since the hook + component + tests form one task deliverable._

## Files Created/Modified
- `code/src/hooks/useScrollSpy.ts` - IntersectionObserver-based active-section tracker hook
- `code/src/hooks/useScrollSpy.test.ts` - 2 tests (first-id default, intersecting-id) with a controllable IO mock
- `code/src/components/project/ProjectTOC.tsx` - sticky-sidebar / mobile-dropdown TOC navigator (default export)
- `code/src/components/project/ProjectTOC.test.tsx` - 6 tests (renders 5 entries, click->onSelect, active/inactive color, mobile `<select>`, desktop sticky `<nav>`, mobile change->onSelect)
- `code/src/components/ProjectDetailClient.tsx` - import + tocEntries + additive 2-col layout (desktop `<aside>` + mobile `lg:hidden` dropdown)

## Decisions Made
- **activeId mirrors activeTab (no scroll-spy wiring in v2.1.1):** the TabBar already controls the active section, so the TOC's `activeId={activeTab}`. `useScrollSpy` is built and tested, ready for a future long-single-tab scenario; the decision is documented inline in ProjectDetailClient.
- **Component owns its breakpoint branch:** parent mounts `<ProjectTOC>` twice (desktop `<aside hidden lg:block>` + mobile `<div lg:hidden>`), and the component itself decides desktop `<nav>` vs mobile `<select>` via `window.innerWidth` + resize, with an SSR-safe (`typeof window`) initial value.
- **Plan's `<select>`/`<nav>` mutual exclusivity:** the component returns early for the mobile branch so only one of `<select>`/`<nav>` is ever in the DOM (verified by test).

## Deviations from Plan

### Tooling adjustments (no code-behavior deviation)

**1. [Rule 3 - Blocking] Worktree had no node_modules — created a junction to the main repo's install**
- **Found during:** Task 1 (running the new test suite)
- **Issue:** The agent worktree ships without `node_modules`, so `vitest`/`tsc`/`esbuild` could not resolve. The worktree's `vitest.config.ts` also failed to load (`Cannot find module 'vitest/config'`).
- **Fix:** Created a Windows directory junction `code/node_modules -> <main-repo>/code/node_modules` (`mklink /J`). This is a filesystem-only artifact, untracked by git and outside the repo tree; no package install occurred (LM1/LM4 honored — `package.json` unchanged).
- **Verification:** `vitest run`, `tsc --noEmit`, and `esbuild` (build:server) all execute against the worktree sources after the junction.
- **Committed in:** n/a (no tracked file change)

**2. [Rule 3 - Tooling] `npm run test:run` / `npm run typecheck` not invokable as-written**
- **Found during:** Task 1/2 verification
- **Issue:** `npm run test:run` failed (`'vitest' is not recognized`) because the shell PATH did not include the junctioned `.bin`; and there is no `typecheck` script in `package.json` (the plan's `npm run typecheck` does not exist).
- **Fix:** Ran the underlying binaries directly: `npx --no-install vitest run ...` and `npx --no-install tsc --noEmit` (equivalent to the plan's intent). `build:server` run via `npx --no-install esbuild ...` with the exact flags from the `build:server` script.
- **Verification:** All three exit 0 / pass.
- **Committed in:** n/a (no tracked file change)

---

**Total deviations:** 2 tooling-only (both Rule 3 blocking/tooling). No code-behavior deviations.
**Impact on plan:** None on deliverables. Verification intent fully satisfied via the underlying binaries. No new packages; `package.json` untouched.

## Issues Encountered

**Full vitest suite: 5 pre-existing failing files / 7 failing cases — OUT OF SCOPE.**
The full-suite run reproduced the EXACT same failures already documented for Plan 17-05 (Wave 4) in `deferred-items.md`: `api/accounts/route.test.ts`, `api/accounts/[id]/today/route.test.ts`, `jobs/auto-detect.test.ts`, `lib/parseMarkdown.test.ts`, `lib/recalculateIntensity.test.ts`. Verified disjoint from this plan's changes — `git diff --name-only 34c25ac HEAD` lists only ProjectTOC/useScrollSpy/ProjectDetailClient, and none of the failing tests reference those modules. Per the executor SCOPE BOUNDARY rule, no fix attempted; re-confirmation appended to `deferred-items.md`. This plan's own suite is 8/8 green.

## Verification Results

- **ProjectTOC + useScrollSpy suites:** 8/8 passed (`vitest run "src/components/project/ProjectTOC" "src/hooks/useScrollSpy"`)
- **`tsc --noEmit`:** exit 0
- **`build:server` (esbuild):** exit 0 — `dist-server/server.js 5.1mb`
- **LM1 guard:** `grep "type.*:.*module" package.json` → empty (CLEAN)
- **LM4 guard:** zero new packages; `package.json` unchanged
- **Acceptance greps:**
  - `IntersectionObserver` in useScrollSpy.ts → 5 matches; `addEventListener.*scroll` → 0 matches
  - `<select` + `<nav` in ProjectTOC.tsx → 4 matches (both branches present)
  - `#EFECE7`/`#A39C8F` palette → present
  - `from './project/ProjectTOC'` in ProjectDetailClient.tsx → 1; `<ProjectTOC` → 2 (desktop sidebar + mobile dropdown)
- **LM5 chrome baseline (pre-edit vs post-edit, all unchanged):** `EditButton:1`, `DestructiveButton:1`, `TodayButton:1`, `Back to Projects:1`, `Unfollow project (Follow btn):1`, `TabBar:1`, `TodoSection:1` — additive integration confirmed, no chrome displaced.

## Next Phase Readiness
- TOC navigator shipped per D-PP-07; mirrors TabBar values and stays in lockstep with the active tab.
- `useScrollSpy` is available, tested, and ready for any future phase (PC-04/05/06) that introduces a long single-tab body needing scroll-based active detection — wire `activeId={useScrollSpy(sectionIds)}` at that point.
- No blockers. Pre-existing full-suite failures remain a candidate v2.1 hygiene todo (tracked in `deferred-items.md`).

## Self-Check: PASSED

All 5 source/doc files verified present on disk; both task commits (`96f8d95`, `2105568`) verified in git log.

---
*Phase: 17-pc03-inbox-foundation*
*Completed: 2026-05-26*
