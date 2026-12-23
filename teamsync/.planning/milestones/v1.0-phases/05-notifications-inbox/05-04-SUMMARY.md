---
phase: 05-notifications-inbox
plan: "04"
subsystem: api
tags: [notifications, mongodb, mongoose, nextjs, withAuth]

# Dependency graph
requires:
  - phase: 05-02
    provides: createNotification() lib function and notification guards
  - phase: 05-01
    provides: Account.followed_projects schema and unread_count field

provides:
  - project_added/project_removed notifications fired on PATCH /api/projects/:id active_workers change
  - auto-follow on project_added (adds followed_projects entry for newly added workers)
  - GET /api/accounts/:id/notifications — inbox feed with ?read=false and ?type= and ?tab=dismissed filters
  - GET /api/accounts/:id/notifications/count — fast unread count from denormalized account.unread_count

affects:
  - 05-05-inbox-ui
  - 06-cron-jobs

# Tech tracking
tech-stack:
  added: []
  patterns:
    - Pre-capture state before update for diff computation
    - Fire-and-forget notification logic in try/catch (non-fatal to primary operation)
    - projectId: null to bypass followed_projects guard on project_removed
    - Denormalized unread_count read (no countDocuments aggregation)

key-files:
  created:
    - code/src/app/api/accounts/[id]/notifications/route.ts
    - code/src/app/api/accounts/[id]/notifications/count/route.ts
  modified:
    - code/src/app/api/projects/[id]/route.ts

key-decisions:
  - "project_removed uses projectId: null to bypass followed_projects guard — removed users need notification regardless of follow state"
  - "Auto-follow on project_added uses $push after checking for existing entry via findOne (not $addToSet — followed_projects elements are objects)"
  - "Notification side-effects wrapped in try/catch so PATCH still returns 200 on notification failure"
  - "GET /count reads account.unread_count directly (no countDocuments) — fast denormalized path"

patterns-established:
  - "Pre-update state capture pattern: findById().lean() before findByIdAndUpdate to diff array fields"
  - "Notification fire-and-forget: entire notification block in try/catch, errors logged but not propagated"

requirements-completed:
  - NOTF-01
  - NOTF-02
  - NOTF-11

# Metrics
duration: 2min
completed: 2026-03-17
---

# Phase 05 Plan 04: Notification Triggers and Inbox API Summary

**project_added/project_removed notifications wired into PATCH /api/projects/:id with auto-follow, plus GET inbox and GET count routes backed by Notification model and denormalized unread_count**

## Performance

- **Duration:** 2 min
- **Started:** 2026-03-17T15:50:51Z
- **Completed:** 2026-03-17T15:52:57Z
- **Tasks:** 2
- **Files modified:** 3

## Accomplishments

- PATCH /api/projects/:id now diffs active_workers before/after to fire project_added and project_removed notifications
- project_added triggers auto-follow of the project for newly added workers (adds followed_projects entry with all notify_on defaults)
- GET /api/accounts/:id/notifications returns paginated inbox with dismissed:false default, ?tab=dismissed, ?read=false, and ?type= filters
- GET /api/accounts/:id/notifications/count reads denormalized account.unread_count — zero DB aggregation on every badge render

## Task Commits

1. **Task 1: Wire project_added/project_removed into PATCH /api/projects/:id with auto-follow** - `549b358` (feat)
2. **Task 2: Create GET /notifications and GET /count routes** - `8d8c787` (feat)

## Files Created/Modified

- `code/src/app/api/projects/[id]/route.ts` - Added prevWorkers capture, diff logic, auto-follow, createNotification calls inside try/catch
- `code/src/app/api/accounts/[id]/notifications/route.ts` - GET inbox endpoint with dismissed/read/type query filters
- `code/src/app/api/accounts/[id]/notifications/count/route.ts` - GET unread count from denormalized field

## Decisions Made

- `project_removed` passes `projectId: null` to `createNotification()` to bypass the followed_projects guard — a removed worker needs to receive the notification even though they may no longer follow the project after removal
- Auto-follow check uses `Account.findOne({ 'followed_projects.project_id': projectId })` before `$push` because `followed_projects` elements are objects (not ObjectIds), so `$addToSet` would not deduplicate correctly
- Notification side-effects wrapped in a top-level try/catch; PATCH still returns 200 even if notification delivery fails
- GET /count reads `account.unread_count` directly without a `countDocuments()` call — O(1) instead of O(n)

## Deviations from Plan

None — plan executed exactly as written.

## Issues Encountered

None.

## User Setup Required

None — no external service configuration required.

## Next Phase Readiness

- Notification trigger coverage complete for project membership events (NOTF-01, NOTF-02, NOTF-11)
- Inbox read API ready for Phase 5 Plan 05 (inbox UI)
- Count endpoint ready for NavBar badge integration
- Phase 6 CRON jobs can use `triggerAutoThreadCreatedNotifications()` (already in lib/notifications.ts from Plan 02)

## Self-Check: PASSED

- FOUND: code/src/app/api/projects/[id]/route.ts
- FOUND: code/src/app/api/accounts/[id]/notifications/route.ts
- FOUND: code/src/app/api/accounts/[id]/notifications/count/route.ts
- FOUND: .planning/phases/05-notifications-inbox/05-04-SUMMARY.md
- FOUND commit 549b358: feat(05-04) project_added/project_removed wired into PATCH
- FOUND commit 8d8c787: feat(05-04) GET notifications and count routes created

---
*Phase: 05-notifications-inbox*
*Completed: 2026-03-17*
