---
phase: 07-cron-jobs-and-automation
plan: 05
subsystem: infra
tags: [node-cron, nodemailer, cron-jobs, notifications, digest, mongodb]

requires:
  - phase: 07-01
    provides: auto-detect job and node-cron setup patterns
  - phase: 05-notifications-inbox
    provides: createNotification() centralized function

provides:
  - runMorningDigest() in code/src/jobs/digest.ts — in-app + email digest notifications
  - runResetToday() in code/src/jobs/reset-today-status.ts — midnight working_on_today clear
  - startScheduler() in code/src/jobs/scheduler.ts — node-cron job registration for all three jobs
  - timeToCron() helper — validated HH:MM to 6-field cron expression conversion

affects:
  - app entrypoint (call startScheduler() on server start)
  - SMTP configuration (SMTP_HOST/PORT/USER/PASS/EMAIL_FROM env vars)

tech-stack:
  added: []
  patterns:
    - "Dynamic import for auto-detect in scheduler avoids hard dependency at module load time"
    - "vi.fn() inline in vi.mock() factory avoids hoisting-related ReferenceError in Vitest"
    - "SMTP_HOST guard: transporter only created when SMTP is configured — no error on missing SMTP"

key-files:
  created:
    - code/src/jobs/digest.ts
    - code/src/jobs/reset-today-status.ts
    - code/src/jobs/scheduler.ts
  modified:
    - code/src/jobs/digest.test.ts
    - code/src/jobs/reset-today-status.test.ts

key-decisions:
  - "Dynamic import for auto-detect in scheduler.ts — auto-detect.ts may not exist in all environments; dynamic import defers resolution to fire time"
  - "SMTP transporter guarded by SMTP_HOST presence — allows deployment without email config; in-app notifications always fire regardless"
  - "timeToCron accepts defaultTime param (not hardcoded in helper) — caller controls fallback per job type"

patterns-established:
  - "Job email errors: caught, console.error'd, loop continues — partial failure never halts batch job"
  - "Scheduler reads env vars at startScheduler() call time, not module load — env vars may be set after imports"

requirements-completed: [CRON-04, CRON-05, CRON-06]

duration: 5min
completed: 2026-03-18
---

# Phase 7 Plan 05: Digest Job, Reset Job, and Scheduler Summary

**Morning digest (in-app + optional Nodemailer email), midnight working_on_today reset, and node-cron scheduler wiring all three jobs with validated env-var time configuration**

## Performance

- **Duration:** 5 min
- **Started:** 2026-03-18T06:14:00Z
- **Completed:** 2026-03-18T06:19:00Z
- **Tasks:** 2
- **Files modified:** 5

## Accomplishments

- `runMorningDigest()` queries yesterday's threads per followed project, sends `digest_ready` in-app notifications, and optionally sends Nodemailer email when SMTP is configured and user has email channel enabled
- `runResetToday()` clears `working_on_today: []` on all accounts in a single `Account.updateMany` call
- `startScheduler()` validates `CRON_AUTO_DETECT_TIME` and `CRON_DIGEST_TIME` env vars via regex, falls back gracefully, and registers all three cron jobs using node-cron v4 6-field format
- 8 tests passing: 6 for digest (skip conditions, createNotification call, sendMail guards) + 2 for reset (updateMany call + no-throw)

## Task Commits

Each task was committed atomically:

1. **Task 1: Implement runMorningDigest() job** - `f11e477` (feat)
2. **Task 2: Implement runResetToday() and scheduler.ts** - `9f6bc32` (feat)

## Files Created/Modified

- `code/src/jobs/digest.ts` - Morning digest job with in-app notification and optional email delivery
- `code/src/jobs/digest.test.ts` - 6 tests covering skip conditions, notification call, and sendMail guards
- `code/src/jobs/reset-today-status.ts` - Midnight reset job clearing working_on_today via updateMany
- `code/src/jobs/reset-today-status.test.ts` - 2 tests verifying updateMany signature and no-throw
- `code/src/jobs/scheduler.ts` - node-cron job registration with timeToCron() and env var validation

## Decisions Made

- Used dynamic `import('./auto-detect')` in scheduler rather than static import — `auto-detect.ts` was not yet built when this plan ran (wave 2 parallel), so static import would fail at module load
- SMTP transporter only instantiated when `SMTP_HOST` env var is set — allows running without email config; digest still delivers in-app notifications
- `timeToCron()` exported as named export so it can be unit-tested independently if needed

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Fixed implicit-any TypeScript error in digest.ts**
- **Found during:** Task 2 (TypeScript verification after scheduler implementation)
- **Issue:** `account.followed_projects.map((fp) => fp.project_id)` — `fp` had implicit any type because Account.find().lean() returns plain objects
- **Fix:** Added explicit type annotation `(fp: { project_id: mongoose.Types.ObjectId })` and added `mongoose` import
- **Files modified:** code/src/jobs/digest.ts
- **Verification:** `npx tsc --noEmit` returns no errors for digest/scheduler/reset files
- **Committed in:** 9f6bc32 (Task 2 commit)

**2. [Rule 1 - Bug] Fixed Vitest mock hoisting ReferenceError in reset test**
- **Found during:** Task 2 (first test run of reset-today-status.test.ts)
- **Issue:** `const mockUpdateMany = vi.fn()` declared before `vi.mock()` factory — hoisting moves `vi.mock` above variable declarations causing "Cannot access before initialization"
- **Fix:** Used inline `vi.fn()` directly in the mock factory object; re-assigned in `beforeEach` after `vi.clearAllMocks()`
- **Files modified:** code/src/jobs/reset-today-status.test.ts
- **Verification:** Tests pass with 2/2 green
- **Committed in:** 9f6bc32 (Task 2 commit)

---

**Total deviations:** 2 auto-fixed (both Rule 1 bugs)
**Impact on plan:** Both fixes required for TypeScript correctness and test executability. No scope creep.

## Issues Encountered

- `auto-detect.ts` does not exist yet (parallel wave 2 plan); static import in scheduler.ts would cause module load failure. Resolved with dynamic import inside the cron callback, deferring resolution to fire time.
- Pre-existing `auto-detect.test.ts` has a `.lean()` mock chaining issue causing 1 test failure — this is out of scope (not caused by this plan's changes). Logged for deferred fix.

## Next Phase Readiness

- All three job functions are implemented and tested
- `startScheduler()` is ready to be called from the app server entrypoint
- SMTP env vars (SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, EMAIL_FROM) needed for email delivery
- `auto-detect.ts` must be created before scheduler can fire that job (07-04 plan handles this)

---
*Phase: 07-cron-jobs-and-automation*
*Completed: 2026-03-18*
