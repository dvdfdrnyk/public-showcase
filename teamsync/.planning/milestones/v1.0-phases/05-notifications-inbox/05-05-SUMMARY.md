---
phase: 05-notifications-inbox
plan: 05
subsystem: api
tags: [mongoose, mongodb, notifications, ttl-index, partial-index]

# Dependency graph
requires:
  - phase: 05-02
    provides: markAsRead and markAllAsRead lib functions in notifications.ts
  - phase: 05-01
    provides: Account model with notification_preferences and followed_projects schema
provides:
  - dismissed_at field and 24h partial TTL index on dismissed Notification documents
  - PATCH /api/notifications/:id/read — mark notification read, decrement unread_count
  - PATCH /api/notifications/:id/dismiss — soft-dismiss with dismissed_at timestamp
  - POST /api/accounts/:id/notifications/read-all — mark all unread as read, enforce ownership
  - PATCH /api/accounts/:id/notifications/preferences — partial dot-notation update for global and per-project toggles, unfollow with auto-dismiss
affects:
  - 05-06
  - 05-07
  - 06-cron-jobs

# Tech tracking
tech-stack:
  added: []
  patterns:
    - Partial TTL index (partialFilterExpression) for conditional document expiry
    - Dot-notation $set with arrayFilters for nested array subdocument updates
    - Ownership enforcement via user._id.toString() !== id param comparison

key-files:
  created:
    - code/src/app/api/notifications/[notificationId]/read/route.ts
    - code/src/app/api/notifications/[notificationId]/dismiss/route.ts
    - code/src/app/api/accounts/[id]/notifications/read-all/route.ts
    - code/src/app/api/accounts/[id]/notifications/preferences/route.ts
  modified:
    - code/src/models/Notification.ts

key-decisions:
  - "Partial TTL index uses partialFilterExpression: { dismissed: true, dismissed_at: { $exists: true } } with expireAfterSeconds: 86400 (24h) — dismissed documents auto-delete without affecting active notifications"
  - "preferences PATCH uses dot-notation $set so only provided keys change — no full document replacement"
  - "unfollow_project in preferences body triggers $pull on followed_projects + Notification.updateMany auto-dismiss on unread project notifications"

patterns-established:
  - "Dismiss is always soft (dismissed: true + dismissed_at: now) — never hard delete from API layer"
  - "Ownership check: user._id.toString() !== id → 403 Forbidden before any DB operation"

requirements-completed:
  - NOTF-03
  - NOTF-04
  - NOTF-05
  - NOTF-12
  - ACCT-04

# Metrics
duration: 3min
completed: 2026-03-17
---

# Phase 05 Plan 05: Notification Mutations Summary

**Soft-dismiss TTL index + 4 notification mutation routes (mark-read, dismiss, mark-all-read, preferences PATCH with unfollow auto-dismiss) completing the full notification CRUD surface**

## Performance

- **Duration:** 3 min
- **Started:** 2026-03-17T19:51:21Z
- **Completed:** 2026-03-17T19:53:44Z
- **Tasks:** 3
- **Files modified:** 5

## Accomplishments
- Added `dismissed_at` field and 24h partial TTL index to Notification model for dismissed-tab auto-cleanup
- Created PATCH read route wired to `markAsRead()` with 404 on ownership miss
- Created PATCH dismiss route setting `dismissed: true` + `dismissed_at: new Date()` with ownership enforcement
- Created POST read-all route wired to `markAllAsRead()` with ownership check
- Created PATCH preferences route with dot-notation partial $set, arrayFilters for per-project toggles, and `unfollow_project` auto-dismiss logic

## Task Commits

Each task was committed atomically:

1. **Task 1: Update Notification model — dismissed_at field and partial TTL index** - `763f72d` (feat)
2. **Task 2: Create PATCH read, PATCH dismiss, POST read-all routes** - `79052f4` (feat)
3. **Task 3: Create PATCH /api/accounts/:id/notifications/preferences route** - `2ac8874` (feat)

## Files Created/Modified
- `code/src/models/Notification.ts` - Added dismissed_at field to interface + schema, added partial TTL index (86400s) with partialFilterExpression
- `code/src/app/api/notifications/[notificationId]/read/route.ts` - PATCH route calling markAsRead(), 404 on miss
- `code/src/app/api/notifications/[notificationId]/dismiss/route.ts` - PATCH route setting dismissed:true + dismissed_at:now, ownership check
- `code/src/app/api/accounts/[id]/notifications/read-all/route.ts` - POST route calling markAllAsRead(), ownership enforced
- `code/src/app/api/accounts/[id]/notifications/preferences/route.ts` - PATCH route with dot-notation partial $set, arrayFilters, unfollow_project auto-dismiss

## Decisions Made
- Partial TTL index uses `partialFilterExpression: { dismissed: true, dismissed_at: { $exists: true } }` — dismissed documents auto-delete after 24h without affecting active notifications
- `preferences` PATCH uses dot-notation $set (not document replacement) so non-provided keys are unchanged
- `unfollow_project` triggers $pull on `followed_projects` + `Notification.updateMany` to auto-dismiss all unread project notifications in a single compound operation

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered
None. Pre-existing TypeScript errors in gridfs.ts, files/route.ts, and ThreadCard.tsx were out of scope and not touched.

## User Setup Required
None - no external service configuration required.

## Next Phase Readiness
- Full notification mutation API surface complete (read, dismiss, read-all, preferences, unfollow)
- Inbox UI (05-06) can now call all mutation routes
- CRON jobs (Phase 6) can call triggerAutoThreadCreatedNotifications which depends on createNotification from this phase's context

---
*Phase: 05-notifications-inbox*
*Completed: 2026-03-17*
