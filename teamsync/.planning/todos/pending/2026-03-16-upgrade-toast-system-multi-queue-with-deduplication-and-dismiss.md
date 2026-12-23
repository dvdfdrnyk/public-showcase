---
created: 2026-03-16T10:38:51.948Z
title: Upgrade toast system: multi-queue with deduplication and dismiss
area: ui
files:
  - code/src/components/Toast.tsx
  - code/src/components/ProjectsPageClient.tsx
  - code/src/components/ProjectDetailClient.tsx
---

## Problem

The current toast system is a single-message component with no queue. Each consumer (ProjectsPageClient, ProjectDetailClient) manages its own `toast` state + `toastTimerRef` + `showToast` inline. This means only one toast can show at a time and there is no dismiss button.

The desired upgrade:
- Max 3 toasts visible simultaneously
- Each toast has an × dismiss button
- Duplicate messages (same text already in queue) collapse in place: increment a count badge (×2, ×3…) and reset that toast's timer rather than adding a new entry
- Overflow (4th unique toast while 3 are showing) goes into a pending queue — promoted to visible when any toast dismisses (via × or auto-timeout)
- The pending queue has no cap; messages accumulate until they get their turn

## Solution

1. **`Toast.tsx`** — rewrite as a list renderer (up to 3 items); each item shows count badge when >1, × dismiss button, entry/exit animation
2. **`useToast.ts`** — new hook: queue array of `{ id, message, count }`, timer Map keyed by id, add/dedupe/remove logic, 3-visible cap with pending overflow
3. **`ProjectsPageClient.tsx`** — swap inline toast state + showToast for `useToast()` hook
4. **`ProjectDetailClient.tsx`** — same swap

Timer cleanup on manual dismiss must clear the auto-dismiss timer from the Map to prevent ghost dismissals.
