# Phase 17 — Deferred / Out-of-Scope Items

Discoveries logged during execution that are OUT OF SCOPE for the current plan
(per the executor SCOPE BOUNDARY rule: only auto-fix issues DIRECTLY caused by
the current task's changes).

## Pre-existing test failures (found during Plan 17-05 Task 3 full-suite run)

Discovered: 2026-05-26 during `vitest run` (full suite) for Plan 17-05.

7 tests fail across 5 files. All five files are **unchanged since the Wave 3
base commit `9cda79a`** (verified via `git diff --name-only 9cda79a -- <files>`
returning empty) and **none reference any Plan 17-05 file** (ProjectDetailClient,
inbox components, hooks, or projects/[id]/page.tsx). They are therefore
pre-existing failures unrelated to the inbox UI, NOT regressions:

| File | Failing case(s) |
|------|-----------------|
| `src/app/api/accounts/[id]/today/route.test.ts` | file-level failure |
| `src/app/api/accounts/route.test.ts` | file-level failure |
| `src/jobs/auto-detect.test.ts` | calls recalculateIntensity after activity log upsert; calls triggerAutoThreadCreatedNotifications after each thread creation |
| `src/lib/parseMarkdown.test.ts` | leaf `##` section produces a flat group with subtodos; mixed leaf and container groups in same document |
| `src/lib/recalculateIntensity.test.ts` | maps activityScore above p75 → intensity 4; bottom quartile → intensity 1; third quartile → intensity 3 |

**Action:** none taken (out of scope). Plan 17-05's own suite
(`src/components/inbox/InboxPanel.test.tsx`) is 11/11 green, tsc exits 0, and
`build:server` exits 0. These pre-existing failures should be triaged in a
follow-up (candidate v2.1 hygiene todo) — they look like fixture/seed-data or
percentile-threshold drift, not a code regression.

### Re-confirmed during Plan 17-07 (Wave 5) — 2026-05-26

The full-suite run for Plan 17-07 reproduced the EXACT same 5 failing files /
7 failing cases listed above. `git diff --name-only 34c25ac HEAD` for Plan 17-07
shows only ProjectTOC/useScrollSpy/ProjectDetailClient changed — disjoint from
all five failing files, and none of those tests reference the TOC modules.
Confirmed pre-existing, NOT a 17-07 regression. Plan 17-07's own suite
(`ProjectTOC.test.tsx` + `useScrollSpy.test.ts`) is 8/8 green; tsc exits 0;
`build:server` exits 0.

## DEF-17-A — `react/no-children-prop` on SubIssueRollup mount (found during 17-FOLLOWUP-persist)

Discovered: 2026-05-26 during the v2.1.x persist follow-up.

- **Where:** `code/src/components/inbox/InboxItemDetail.tsx` — the
  `<SubIssueRollup ... children={children} />` mount (line ~430), pre-existing
  since Plan 17-05 (verified present on `main` HEAD).
- **Lint rule:** `react/no-children-prop` — "Do not pass children as props."
- **Why deferred:** `SubIssueRollup`'s prop is deliberately named `children`
  (the sub-issue list), colliding with React's reserved `children` prop. This
  is an API-shape choice, not a bug, and renaming the prop is an architectural
  change to `SubIssueRollup`'s public interface (Rule 4) unrelated to the
  persist wiring. Pre-existing on `main` HEAD; no active pre-commit lint hook
  gates commits in this repo.
- **Suggested fix:** rename `SubIssueRollup`'s `children` prop to `sub_issues`
  (or pass the list as nested JSX children) in a dedicated cleanup.
