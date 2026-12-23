---
phase: 05-notifications-inbox
plan: "03"
subsystem: notifications
tags: [notifications, replies, threads, mentions]
dependency_graph:
  requires: [05-02]
  provides: [notification-triggers-wired]
  affects: [replies-route, updates-route]
tech_stack:
  added: []
  patterns: [fire-and-forget-try-catch, self-notify-guard-delegated-to-lib]
key_files:
  modified:
    - code/src/app/api/updates/[threadId]/replies/route.ts
    - code/src/app/api/projects/[id]/updates/route.ts
decisions:
  - Removed author from replyRecipientSet before the loop to avoid unnecessary DB lookups (createNotification self-notify guard also catches it, but early removal is cheaper)
  - Project title looked up inside the try/catch block — failure to fetch project title degrades gracefully to 'Unknown project' for replies, or skips notification block for thread creation (project null-guard)
metrics:
  duration: 4min
  completed_date: "2026-03-17"
  tasks_completed: 2
  files_modified: 2
requirements_met: [NOTF-07, NOTF-08, NOTF-10]
---

# Phase 05 Plan 03: Notification Trigger Wiring Summary

**One-liner:** thread_reply, thread_mention, and manual_thread_created notifications wired into their respective POST routes with fire-and-forget try/catch blocks.

---

## Tasks Completed

| Task | Name | Commit | Files |
|------|------|--------|-------|
| 1 | Wire thread_reply and thread_mention notifications into reply POST route | da6d420 | code/src/app/api/updates/[threadId]/replies/route.ts |
| 2 | Wire manual_thread_created notifications into thread POST route | 043fbab | code/src/app/api/projects/[id]/updates/route.ts |

---

## What Was Built

### Task 1 — Reply POST notification triggers

Modified `code/src/app/api/updates/[threadId]/replies/route.ts`:

- Added imports: `createNotification` from `@/lib/notifications`, `parseMentions` from `@/lib/mentions`, `Project` from `@/models/Project`
- After `recordManualActivity()`, added a try/catch notification block:
  - Builds a `Set<string>` of unique recipient IDs: thread creator (if `source === 'manual'`), all `contributors[]`, all prior `replies[].author_id`
  - Removes the current reply author from the set before looping (avoids DB lookups for self-notifications)
  - Fetches project title via `Project.findById(thread.project_id).lean()`
  - Sends `thread_reply` notification to each recipient
  - Calls `parseMentions(newReply.body, user._id)` and sends `thread_mention` notification to each mentioned user
  - `catch` logs error as non-fatal — 201 response is unaffected

### Task 2 — Thread POST notification triggers

Modified `code/src/app/api/projects/[id]/updates/route.ts`:

- Added imports: `mongoose`, `createNotification` from `@/lib/notifications`, `Project` from `@/models/Project`, `Account` from `@/models/Account`
- After `recordManualActivity()`, added a try/catch notification block:
  - Fetches project via `Project.findById(projectId).lean()`
  - Queries `Account.find({ 'followed_projects.project_id': new mongoose.Types.ObjectId(projectId) }, { _id: 1 })` for all followers
  - Sends `manual_thread_created` notification to each follower
  - `createNotification()` self-notify guard handles creator exclusion (actorId === recipientId returns null)
  - `catch` logs error as non-fatal — 201 response is unaffected

---

## Verification Results

- TypeScript: no errors in either modified route (`npx tsc --noEmit` clean for those files; pre-existing errors in unrelated files unchanged)
- Tests: 93 passed, 0 failed (19 test files)
- Grep checks: `createNotification` appears at import + 2 call sites in replies/route.ts; `parseMentions` appears at import + 1 call site; `createNotification` + `followed_projects` both appear in updates/route.ts

---

## Deviations from Plan

None — plan executed exactly as written.

---

## Self-Check

**Files exist:**
- `code/src/app/api/updates/[threadId]/replies/route.ts` — FOUND
- `code/src/app/api/projects/[id]/updates/route.ts` — FOUND

**Commits exist:**
- da6d420 — feat(05-03): wire thread_reply and thread_mention notifications into reply POST route
- 043fbab — feat(05-03): wire manual_thread_created notifications into thread POST route

## Self-Check: PASSED
