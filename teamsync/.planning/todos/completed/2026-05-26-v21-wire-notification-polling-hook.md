---
target_milestone: v2.1
resolves_phase: 17
severity: medium
created: 2026-05-26
source: Phase 17 gsd-verifier (17-AUTO-VERIFICATION.md, criterion 6 PARTIAL)
---

# Wire the notification polling hook into the running app (INBOX-06 end-to-end)

## Problem

Phase 17 shipped the **server half** of notification polling complete and tested
(`pollNotifications` lib-gate + `GET /api/notifications/poll` route with If-Modified-Since
304 handling + `x-poll-interval` + InboxCache). But the **client half is orphaned**:

- `code/src/hooks/useInboxNotifications.ts` — built + tested, never imported by any layout/page
- `code/src/components/inbox/NotificationDot.tsx` — built + tested, never mounted

Result: INBOX-06's user-visible behavior (header notification dot, page-view-only polling)
**does not fire in the running app** — the hook is dead code until mounted. No later phase
(18/19/20) covers this, so it is NOT deferred-by-design; it's an integration gap.

## Fix

1. Mount `useInboxNotifications` + `<NotificationDot />` in the appropriate surface:
   - Per D-PP-04: header dot only.
   - Per D-PP-03: polling is page-view-only — gate on `document.visibilityState === 'visible'`
     AND the active surface being `/inbox` or a project Inbox tab (the hook already takes an
     `enabled` flag — drive it from the active surface).
   - **Placement decision required:** which layout/header component hosts the dot. Candidates:
     the app shell header / nav. This touches shared header chrome — make it additive (LM5 spirit).
2. Add a render/integration test proving the dot appears when poll returns items with
   reason in `[mention, assign, review_requested]` and the hook polls only when visible.

## Acceptance

- Navigating to `/inbox` (or a project Inbox tab) with `visibilityState==='visible'` triggers
  a `GET /api/notifications/poll` call (observable in DevTools network panel).
- Header dot appears when poll returns undismissed mention/assign/review_requested items.
- Backgrounding the tab (`visibilityState==='hidden'`) stops polling.
