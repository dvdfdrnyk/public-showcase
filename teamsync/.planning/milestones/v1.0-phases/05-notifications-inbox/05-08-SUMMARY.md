---
phase: 05-notifications-inbox
plan: "08"
subsystem: ui-interactions
tags: [mention-autocomplete, follow-system, reply-composer, project-card]
dependency_graph:
  requires: [05-06]
  provides: [mention-autocomplete, follow-modal, follow-unfollow-buttons]
  affects: [ReplyComposer, ProjectCard, ProjectDetailClient]
tech_stack:
  added: []
  patterns: [fetch-on-mount-cache, controlled-textarea-mention, optimistic-follow-state]
key_files:
  created:
    - code/src/components/FollowModal.tsx
  modified:
    - code/src/components/ReplyComposer.tsx
    - code/src/components/ProjectCard.tsx
    - code/src/components/ProjectDetailClient.tsx
decisions:
  - showToast accepts plain string (not {message,type} object) — matched existing useToast API
  - Pre-existing TS errors in gridfs/ThreadCard not introduced by this plan; left as-is per scope boundary
  - isFollowing prop added as optional to ProjectDetailClient for backward-compatible SSR passing
metrics:
  duration: 8min
  completed: "2026-03-17"
  tasks: 2
  files: 4
---

# Phase 5 Plan 08: @Mention Autocomplete and Follow System Summary

@mention autocomplete in ReplyComposer and follow/unfollow buttons with FollowModal on ProjectCard and ProjectDetailClient.

## Tasks Completed

| Task | Name | Commit | Files |
|------|------|--------|-------|
| 1 | Add @mention autocomplete to ReplyComposer | 77d2bda | ReplyComposer.tsx |
| 2 | Create FollowModal and add follow buttons | d9c2095 | FollowModal.tsx, ProjectCard.tsx, ProjectDetailClient.tsx |

## What Was Built

**Task 1 — @mention autocomplete (ReplyComposer.tsx):**
- Fetches `/api/accounts` once on mount, caches in component state
- Trigger regex `/@([a-zA-Z][^\s@]*)$/` — fires on `@` + at least one letter; `@` alone, `@space`, or `@digit` do NOT trigger
- Dropdown: charcoal surface, color chip (avatar circle) + name styled with user color + 25% opacity background
- Keyboard: ArrowDown/Up navigate, Tab selects if single match, Enter selects highlighted, Escape closes
- `selectMention` replaces `@token` with `@name ` (name + trailing space), restores cursor via `requestAnimationFrame`
- Composed with existing `makeMarkdownKeyHandler` — mention keys handled first, markdown shortcuts fall through

**Task 2 — FollowModal + follow buttons:**
- `FollowModal.tsx`: 7 per-event toggles (thread_reply, thread_mention, auto/manual thread_created, project_added/removed, digest); PATCH `/api/accounts/:id/notifications/preferences` with `followed_project` body on confirm
- `ProjectCard.tsx`: bookmark SVG button — filled ivory when following, outline stone when not; click follows (opens modal) or unfollows (PATCH with `unfollow_project`); `isFollowing` and `onFollowChange` props added
- `ProjectDetailClient.tsx`: Follow/Following button added to header action row; FollowModal wired up; `setIsFollowing` state updated on success/unfollow

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - API Mismatch] showToast signature is plain string, not {message, type} object**
- **Found during:** Task 2 implementation
- **Issue:** Plan spec used `showToast({ message: '...', type: 'success' })` but `useToast.ts` exports `showToast(message: string)`
- **Fix:** Used `showToast(message)` directly in all follow/unfollow calls
- **Files modified:** ProjectCard.tsx, ProjectDetailClient.tsx
- **Commit:** d9c2095

## Self-Check: PASSED

- FollowModal.tsx: FOUND
- ReplyComposer.tsx: FOUND
- Commit 77d2bda: FOUND
- Commit d9c2095: FOUND
