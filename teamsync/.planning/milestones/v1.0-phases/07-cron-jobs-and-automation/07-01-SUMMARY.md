---
phase: 07-cron-jobs-and-automation
plan: 01
subsystem: testing
tags: [node-cron, anthropic, nodemailer, vitest, tdd, wave-0]

# Dependency graph
requires:
  - phase: 06-auth-overhaul
    provides: withAuth HOF and JWT session infrastructure used by future cron API routes
provides:
  - node-cron, @anthropic-ai/sdk, nodemailer installed in code/package.json
  - 7 Wave 0 test stub files covering all CRON requirements
  - regenerate-synopsis API route test stub with 30s rate limit behaviors
affects: [07-02, 07-03, 07-04, 07-05, 07-06, 07-07]

# Tech tracking
tech-stack:
  added: [node-cron@4.2.1, "@anthropic-ai/sdk@0.79.0", nodemailer@8.0.2, "@types/nodemailer", "@types/node-cron"]
  patterns: [Wave 0 TDD stub pattern — it.todo() stubs define all behaviors before any implementation]

key-files:
  created:
    - code/src/jobs/utils/git-detection.test.ts
    - code/src/jobs/utils/local-detection.test.ts
    - code/src/jobs/utils/synopsis.test.ts
    - code/src/jobs/auto-detect.test.ts
    - code/src/jobs/digest.test.ts
    - code/src/jobs/reset-today-status.test.ts
    - code/src/app/api/updates/[threadId]/regenerate-synopsis/route.test.ts
  modified:
    - code/package.json

key-decisions:
  - "Wave 0 stub files use it.todo() not empty it() — Vitest skips todos and reports them without vacuous pass"
  - "Extra it.todo() stubs added beyond minimum (e.g., digest has 6 not 4) to cover email-null and channels-missing edge cases"

patterns-established:
  - "Wave 0 pattern: all behavior descriptions from plan become it.todo() strings verbatim"
  - "Test files import only from vitest (describe/it) — no source imports in stubs to avoid missing-module errors"

requirements-completed: [CRON-01, CRON-02, CRON-03, CRON-04, CRON-05, CRON-06, NOTF-09]

# Metrics
duration: 2min
completed: 2026-03-18
---

# Phase 7 Plan 01: Cron Jobs Wave 0 — Dependencies and Test Stubs Summary

**node-cron, @anthropic-ai/sdk, nodemailer installed; 7 Wave 0 it.todo test stubs created covering all CRON and digest requirements**

## Performance

- **Duration:** 2 min
- **Started:** 2026-03-18T10:01:41Z
- **Completed:** 2026-03-18T10:03:41Z
- **Tasks:** 3
- **Files modified:** 9

## Accomplishments

- Installed 3 runtime packages (node-cron, @anthropic-ai/sdk, nodemailer) and 2 type packages in code/
- Created 3 utility test stubs (git-detection, local-detection, synopsis) covering 12 todo behaviors
- Created 4 job/route test stubs (auto-detect, digest, reset-today-status, regenerate-synopsis) covering 22 todo behaviors
- Full vitest suite exits 0 with 46 todos and 15 passing (pre-existing tests unaffected)

## Task Commits

Each task was committed atomically:

1. **Task 1: Install dependencies** - `3a4ca80` (chore)
2. **Task 2: Create Wave 0 test stubs — job utils** - `f195628` (test)
3. **Task 3: Create Wave 0 test stubs — job functions and API route** - `d357372` (test)

**Plan metadata:** (this commit — docs: complete plan)

## Files Created/Modified

- `code/package.json` - Added node-cron, @anthropic-ai/sdk, nodemailer to dependencies; @types/nodemailer, @types/node-cron to devDependencies
- `code/src/jobs/utils/git-detection.test.ts` - 5 it.todo stubs for detectGitChanges and parseGitLog
- `code/src/jobs/utils/local-detection.test.ts` - 4 it.todo stubs for detectLocalChanges
- `code/src/jobs/utils/synopsis.test.ts` - 3 it.todo stubs for generateSynopsis
- `code/src/jobs/auto-detect.test.ts` - 8 it.todo stubs for runAutoDetect
- `code/src/jobs/digest.test.ts` - 6 it.todo stubs for runMorningDigest
- `code/src/jobs/reset-today-status.test.ts` - 2 it.todo stubs for runResetToday
- `code/src/app/api/updates/[threadId]/regenerate-synopsis/route.test.ts` - 6 it.todo stubs for regenerate-synopsis POST endpoint

## Decisions Made

- Wave 0 stubs use `it.todo()` not empty `it()` — Vitest reports todos as skipped rather than vacuously passing, matching the decision recorded in STATE.md from prior phases
- Additional edge case stubs added to digest.test.ts (6 stubs vs the 4 minimum) to cover email-null and missing-channels branches documented in the behavior spec

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered

None.

## User Setup Required

None - no external service configuration required. API keys (Anthropic, SMTP) will be added in plan 07-06 when cron runner is wired up.

## Next Phase Readiness

- All Wave 0 test targets exist and are red (todo) — plans 07-02 through 07-05 can implement against these stubs
- regenerate-synopsis route directory created and ready for route.ts in 07-05
- src/jobs/utils/ directory scaffolded for Wave 1 utility implementations

---
*Phase: 07-cron-jobs-and-automation*
*Completed: 2026-03-18*

## Self-Check: PASSED

All 7 test stub files confirmed on disk. All 3 task commits (3a4ca80, f195628, d357372) confirmed in git log.
