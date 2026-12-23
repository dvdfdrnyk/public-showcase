---
phase: 10-mca-parser
plan: 12
subsystem: api
tags: [nestjs, prisma, metering, vitest, jest, lint, design-system, tailwind]

# Dependency graph
requires:
  - phase: 10-mca-parser (10-05/10-06/10-07)
    provides: the parse_job DB queue + worker-written latency_ms/resource_proxy/completed_at/status + the 600s visibility-timeout reclaim (the 5-min terminal-state enforcement)
  - phase: 10-mca-parser (10-08)
    provides: the FE shell + the tokenized shadcn primitives + the src/index.css + tailwind.config.ts token block
provides:
  - Per-deal parse metering (latency + resource proxy, NO dollar model) recorded in parse metadata and queryable per deal (GET /deals/:id/metering)
  - The 5-minute responsiveness bound made queryable + surfaced (an in_progress job past its visibility window reads as a terminal timed_out indicator, never an indefinite spinner)
  - Two automated req-14 compliance lints (UI-copy voice + design-system tokens) wired into the FE package.json scripts and the vitest suite
affects: [10-13, 10-14, 10-15, dashboard, analytics, phase-11-hardening]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "In-memory per-deal accumulator + fire-and-forget optional Prisma persist (analog of b2b-api MeteringService, with the dollar/cost model removed for req 13c)"
    - "Read-side terminal-state surfacing: map a stuck in_progress job (visibility lease elapsed past the 5-min bound) to a derived timed_out status so the UI never spins forever"
    - "Standalone .mjs lints exposing a pure runCheck() so the SAME check runs both as a node CLI (pnpm lint:*) and inside the vitest suite; sibling .d.mts give tsc/vitest types while keeping the lints node-runnable"

key-files:
  created:
    - "underwriting-system/code/api/src/metering/metering.service.ts"
    - "underwriting-system/code/api/src/metering/metering.controller.ts"
    - "underwriting-system/code/api/src/metering/metering.module.ts"
    - "underwriting-system/code/api/test/metering.spec.ts"
    - "underwriting-system/code/frontend/scripts/check-ui-copy.mjs"
    - "underwriting-system/code/frontend/scripts/check-tokens.mjs"
    - "underwriting-system/code/frontend/scripts/check-ui-copy.d.mts"
    - "underwriting-system/code/frontend/scripts/check-tokens.d.mts"
    - "underwriting-system/code/frontend/src/copy/uiCopy.test.ts"
  modified:
    - "underwriting-system/code/api/src/app.module.ts"
    - "underwriting-system/code/frontend/package.json"

key-decisions:
  - "No dollar/cost model anywhere in metering (req 13c): parsing is local, so the meter records latency + a resource proxy only; the read surface is asserted to carry no cost/usd/dollar field"
  - "The 5-min bound is ENFORCED by the worker's visibility-timeout reclaim (10-05); this plan SURFACES it on the read side by mapping an overdue in_progress job to a terminal timed_out status (no schema change, no new enforcement path)"
  - "No Prisma/SQLAlchemy schema change: parse_job already carries latency_ms/resource_proxy/warnings/completed_at/visible_at/status (10-02), so the drift test is untouched and metering is a pure read/accumulate service"
  - "The exclamation-mark lint is scoped to JSX text nodes + known copy/label props, NEVER code operators (!==, !foo, non-null x!), so a code operator is never a false positive; em dash + emoji are scanned in JSX text + any string literal (they never belong in code)"
  - "The token lint excludes the token-DEFINING files (src/index.css + tailwind.config.ts) and scopes the font check to explicit font-family declarations (the bare word Inter collides with `interface`)"

patterns-established:
  - "Per-deal metering: recordParse (fold + fire-and-forget persist) / queryByDeal (org-scoped read + terminal surface) / aggregate (count + total latency, no money)"
  - "req-14 compliance as an enforceable gate: pure runCheck() lints runnable as a node CLI AND asserted in the test suite, with package.json lint:copy / lint:tokens / lint:ds / check scripts"

requirements-completed: ["Req 13", "Req 14"]

# Metrics
duration: 8min
completed: 2026-06-12
---

# Phase 10 Plan 12: Cross-cutting invariants (metering + 5-min bound + req-14 lints) Summary

**Per-deal parse metering (latency + resource proxy, no dollar model) with the 5-minute terminal-state surfaced on the read side, plus two automated req-14 compliance lints (UI-copy voice + design-system tokens) wired into the FE build and test.**

## Performance

- **Duration:** 8 min
- **Started:** 2026-06-12T21:21:47Z
- **Completed:** 2026-06-12T21:30:10Z
- **Tasks:** 2
- **Files modified:** 11 (9 created, 2 modified)

## Accomplishments

- `MeteringService` records per-deal parse latency + a resource proxy (the worker's figure: peak RSS / pages, NOT dollars) into parse metadata, fire-and-forget so a metering fault never blocks the parse/request hot path (T-10-53), and exposes `queryByDeal` (org-scoped) returning latency + resource + the deal's terminal status (req 13c).
- The 5-minute responsiveness bound (req 13b) is queryable + surfaced: a parse_job still `in_progress` whose visibility lease has elapsed past the 5-min bound reads as a terminal `timed_out` indicator, so the FE never shows an indefinite spinner. The worker's visibility-timeout reclaim (10-05) remains the enforcement; this read surfaces it.
- `GET /deals/:id/metering` (JWT-gated, org-scoped, one append-only `view` audit row), wired via a `@Global` `MeteringModule`.
- `check-ui-copy.mjs` fails on an exclamation mark (scoped to copy, never code operators), an em dash / en dash, or an emoji in UI copy; `check-tokens.mjs` fails on a raw hex color or a non-token font-family outside the token-defining files. Both pass on the current FE source and are wired into `package.json` (`lint:copy`, `lint:tokens`, `lint:ds`, `check`) and the vitest suite (`src/copy/uiCopy.test.ts`).

## Task Commits

1. **Task 1: Per-deal metering + 5-min bound query (TDD)** - `c84ba9f` (test, RED) → `2184c72` (feat, GREEN)
2. **Task 2: UI-copy + token compliance lints wired into the FE** - `521d44e` (feat)

**Plan metadata:** this SUMMARY (docs: complete plan)

_Note: Task 1 is TDD (RED test commit then GREEN implementation commit). No REFACTOR commit was needed (the GREEN code was clean)._

## Files Created/Modified

- `underwriting-system/code/api/src/metering/metering.service.ts` - per-deal latency + resource accumulator (no dollar model) + the org-scoped `queryByDeal` that surfaces the 5-min terminal state; fire-and-forget persist guard
- `underwriting-system/code/api/src/metering/metering.controller.ts` - `GET /deals/:id/metering` (JWT-gated, org-scoped, one `view` audit row)
- `underwriting-system/code/api/src/metering/metering.module.ts` - `@Global` module exporting `MeteringService`
- `underwriting-system/code/api/test/metering.spec.ts` - 7 unit specs (latency+resource recorded, no money field, 5-min timed_out surface, fresh in_progress stays in_progress, fire-and-forget persist guard, aggregate, not_found shape) — Prisma double, no live DB
- `underwriting-system/code/api/src/app.module.ts` - wired `MeteringModule` into the app graph
- `underwriting-system/code/frontend/scripts/check-ui-copy.mjs` - the no-exclamation/em-dash/emoji lint (req 14)
- `underwriting-system/code/frontend/scripts/check-tokens.mjs` - the no-color/font-outside-the-token-block lint (req 14)
- `underwriting-system/code/frontend/scripts/check-ui-copy.d.mts` / `check-tokens.d.mts` - sibling type declarations so tsc/vitest type the `.mjs` imports
- `underwriting-system/code/frontend/src/copy/uiCopy.test.ts` - vitest gate running both lints programmatically against the current `src/`
- `underwriting-system/code/frontend/package.json` - `lint:copy`, `lint:tokens`, `lint:ds`, `check` scripts

## Decisions Made

- **No dollar/cost model in metering (req 13c).** Parsing is local, so the meter records only parse latency + a resource proxy. The read surface and the aggregate are asserted to carry no `cost`/`usd`/`dollar` field.
- **The 5-min bound is enforced by the worker, surfaced by this read.** Rather than add a new enforcement path, the read maps an overdue `in_progress` job (visibility lease elapsed past the 5-min bound) to a derived `timed_out` terminal status. The exported `STILL_PROCESSING_BOUND_MS` is the single bound the service and spec share.
- **No schema change.** `parse_job` already carries `latency_ms`/`resource_proxy`/`warnings`/`completed_at`/`visible_at`/`status` (10-02), and the SQLAlchemy mirror already models them, so the D-08 drift test was untouched. Metering is a pure read/accumulate service.
- **The exclamation lint is copy-scoped, not a blanket `!` scan.** It checks JSX text nodes + known copy/label props only, so code operators (`!==`, `!foo`, the non-null `x!`) are never false positives. Em dash + emoji are scanned in JSX text + any string literal (they never belong in code), with comments stripped first so a dash in a code comment is not flagged.
- **The token lint excludes the token-DEFINING files** (`src/index.css` + `tailwind.config.ts`) and scopes the font check to explicit `font-family` declarations (the bare word `Inter` collides with `interface`).

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Test cast rejected by TS strict mode**
- **Found during:** Task 1 (GREEN run)
- **Issue:** `Object.keys(result as Record<string, unknown>)` failed `tsc` (TS2352) because `DealMeterResult` has no index signature.
- **Fix:** Cast through `unknown` first (`result as unknown as Record<string, unknown>`).
- **Files modified:** `underwriting-system/code/api/test/metering.spec.ts`
- **Verification:** `pnpm test -- metering` → 7/7 green.
- **Committed in:** `2184c72` (Task 1 GREEN commit)

**2. [Rule 3 - Blocking] FE build broke on the untyped `.mjs` lint imports**
- **Found during:** Task 2 (build verification)
- **Issue:** The build (`tsc && vite build`) type-checks `src/`, so `src/copy/uiCopy.test.ts` importing the plain `.mjs` lints raised TS7016 (no declaration) + TS7006 (implicit-any callback params). The build had been clean before, and the lints had to integrate without breaking it.
- **Fix:** Added sibling `.d.mts` declaration files (`check-ui-copy.d.mts`, `check-tokens.d.mts`) declaring `runCheck(): LintResult` so `tsc`/vitest type the imports while the lints stay plain node-runnable `.mjs`. (A wildcard `.d.ts` was tried first and rejected — `moduleResolution: bundler` resolves the real `.mjs` file, so the sibling declaration is the correct mechanism.)
- **Files modified:** `underwriting-system/code/frontend/scripts/check-ui-copy.d.mts`, `check-tokens.d.mts`
- **Verification:** `pnpm check` (lints + tsc + vite build) → exit 0; `pnpm exec vitest run` → 19/19 green.
- **Committed in:** `521d44e` (Task 2 commit)

---

**Total deviations:** 2 auto-fixed (1 bug, 1 blocking)
**Impact on plan:** Both auto-fixes were necessary for the gates to be green and the build to stay clean. No scope creep; no new dependencies; root and frontend pnpm-lock.yaml untouched.

## Issues Encountered

- None beyond the two auto-fixed deviations above. The req-14 lints found NO violations in the existing SUS FE copy or styles (the FE was already compliant — verified by injecting temporary offending input into a scratch file, confirming both lints failed, then reverting and confirming they pass).

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- `MeteringService` is `@Global`-exported, so the enqueue/terminal-write paths or a future analytics/dashboard plan can fold parse events into the per-deal accumulator and read `queryByDeal` without re-importing.
- The req-14 lints are enforceable going forward: `pnpm lint:ds` / `pnpm check` for CI, and the vitest gate fails `pnpm test` on any regression — so later FE plans (10-13/14/15) that wire real screens are guarded automatically.
- The 5-min terminal-state surface gives the FE a definite, non-spinning status to render for every deal.

## Self-Check: PASSED

All 9 created files verified present on disk; all 3 task commit hashes (`c84ba9f`, `2184c72`, `521d44e`) verified in the git log.

---
*Phase: 10-mca-parser*
*Completed: 2026-06-12*
