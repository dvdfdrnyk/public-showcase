---
phase: 02-projects-tags
plan: "03"
subsystem: api
tags: [next.js, mongoose, mongodb, vitest, mongodb-memory-server, rest-api, accounts]

# Dependency graph
requires:
  - phase: 02-projects-tags
    provides: Wave 0 stub test files for accounts routes
  - phase: 01-foundation
    provides: withAuth(), connectDB(), Account model

provides:
  - GET /api/accounts — returns all accounts excluding token field
  - PATCH /api/accounts/:id — update name, tag_color, avatar_url; returns 404 for unknown id
  - PUT /api/accounts/:id/today — replace working_on_today array; enforces self-only (403)

affects:
  - 02-04+ (frontend team page and project list today-toggle consume these endpoints)

# Tech tracking
tech-stack:
  added: []
  patterns:
    - returnDocument:'after' used instead of deprecated {new:true} in findByIdAndUpdate calls
    - Self-only enforcement via String(user._id) !== id comparison returning 403
    - $set for full working_on_today replacement (not $addToSet/$pull)
    - Token excluded via projection {token:0} in all Account queries

key-files:
  created:
    - code/src/app/api/accounts/route.ts
    - code/src/app/api/accounts/route.test.ts
    - code/src/app/api/accounts/[id]/route.ts
    - code/src/app/api/accounts/[id]/route.test.ts
    - code/src/app/api/accounts/[id]/today/route.ts
    - code/src/app/api/accounts/[id]/today/route.test.ts
  modified: []

key-decisions:
  - "PATCH updates name (not display_name) — Account model uses name field per TEAM-SYNC.md spec"
  - "returnDocument:'after' used instead of deprecated {new:true} consistent with Plan 02 pattern"
  - "Self-only enforcement: String(user._id) !== id returns 403 — no admin override needed for v1"

patterns-established:
  - "Account queries: always project {token:0} — token must never appear in API responses"
  - "Today update: always use $set for full replacement — the UI sends the complete desired array"

requirements-completed: [ACCT-01, ACCT-02, ACCT-03]

# Metrics
duration: 2min
completed: 2026-03-14
---

# Phase 2 Plan 03: Accounts REST API Summary

**3 Next.js route.ts files implementing GET all accounts, PATCH profile update, and PUT working_on_today, with 10 integration tests using MongoMemoryServer**

## Performance

- **Duration:** 2 min
- **Started:** 2026-03-14T20:46:33Z
- **Completed:** 2026-03-14T20:48:29Z
- **Tasks:** 2
- **Files modified:** 6 (6 created, 0 modified)

## Accomplishments

- Implemented GET /api/accounts returning all team member accounts with token field excluded
- Implemented PATCH /api/accounts/:id updating name, tag_color, avatar_url; returns 404 for unknown id
- Implemented PUT /api/accounts/:id/today replacing working_on_today array via $set; enforces self-only with 403
- Full TDD: 10 integration tests pass (RED confirmed for each, GREEN confirmed for each)
- Full test suite: 50 passing, 0 failures, TypeScript clean

## Task Commits

Each task was committed atomically:

1. **Task 1: Implement GET /api/accounts and PATCH /api/accounts/:id** - `00cc75f` (feat)
2. **Task 2: Implement PUT /api/accounts/:id/today** - `7c4f746` (feat)

_Note: TDD tasks — tests written first (RED confirmed), then implementation (GREEN)_

## Files Created/Modified

- `code/src/app/api/accounts/route.ts` — GET all accounts, token excluded via projection
- `code/src/app/api/accounts/route.test.ts` — 3 integration tests (list length, token absent, 401)
- `code/src/app/api/accounts/[id]/route.ts` — GET single account, PATCH profile fields
- `code/src/app/api/accounts/[id]/route.test.ts` — 4 integration tests (name, tag_color, avatar_url, 404)
- `code/src/app/api/accounts/[id]/today/route.ts` — PUT working_on_today, self-only enforced
- `code/src/app/api/accounts/[id]/today/route.test.ts` — 3 integration tests (set, clear, 403)

## Decisions Made

- Used `name` field (not `display_name`) for PATCH — the actual Account model uses `name` per the TEAM-SYNC.md spec; the plan's `<interfaces>` section referenced `display_name` which doesn't exist in the schema
- Used `returnDocument: 'after'` instead of deprecated `{ new: true }` — consistent with Plan 02 established pattern
- Self-only enforcement uses `String(user._id) !== id` comparison — the injected `user` from `withAuth` is a lean plain object so `_id` is an ObjectId that needs String() conversion

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Used actual model field name `name` instead of plan's `display_name`**
- **Found during:** Task 1 (schema inspection before writing tests)
- **Issue:** Plan's `<interfaces>` section referenced `display_name` but Account model (per TEAM-SYNC.md spec) uses `name` field — no `display_name` field exists
- **Fix:** Tests and route implementations use `name` throughout; PATCH accepts `name` not `display_name`
- **Files modified:** `code/src/app/api/accounts/route.test.ts`, `code/src/app/api/accounts/[id]/route.test.ts`, `code/src/app/api/accounts/[id]/route.ts`
- **Commit:** `00cc75f`

---

**Total deviations:** 1 auto-fixed (field name mismatch between plan interface spec and actual model)

## Issues Encountered

None beyond the auto-fixed deviation above.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- All 3 account route files implemented and tested — frontend /team page and today-toggle can consume these endpoints
- Full test suite: 50 passing, 0 failures
- TypeScript clean (tsc --noEmit passes)
- Plans 02-04 onwards (UI) can use GET /api/accounts and PUT /api/accounts/:id/today

## Self-Check: PASSED

All files confirmed on disk:
- `code/src/app/api/accounts/route.ts` — FOUND
- `code/src/app/api/accounts/[id]/route.ts` — FOUND
- `code/src/app/api/accounts/[id]/today/route.ts` — FOUND

Task commits confirmed: 00cc75f, 7c4f746

---
*Phase: 02-projects-tags*
*Completed: 2026-03-14*
