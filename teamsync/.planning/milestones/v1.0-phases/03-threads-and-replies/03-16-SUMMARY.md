---
phase: 03-threads-and-replies
plan: 16
subsystem: threads-ui
tags: [animation, ux, collapse, thread-card, thread-list]
dependency_graph:
  requires: ["03-15"]
  provides: ["thread-expand-animation", "collapse-all-button"]
  affects: ["code/src/components/ThreadCard.tsx", "code/src/components/ThreadList.tsx"]
tech_stack:
  added: []
  patterns: ["grid-template-rows-animation", "collapseAllToken-counter-pattern"]
key_files:
  created: []
  modified:
    - code/src/components/ThreadCard.tsx
    - code/src/components/ThreadList.tsx
decisions:
  - "collapseAllToken counter (not expanded-state tracking) avoids ThreadList needing to know which cards are open"
  - "grid-template-rows 0fr/1fr animation always renders DOM content — avoids remounting ReplyComposer on each expand"
  - "Collapse All button visible whenever threads.length > 0 (clicking when nothing expanded is a harmless no-op)"
  - "Both Tailwind transition-[grid-template-rows] class and inline style transition used for v4 compatibility fallback"
metrics:
  duration: "2min"
  completed_date: "2026-03-16"
  tasks_completed: 2
  files_modified: 2
requirements:
  - THRD-01
---

# Phase 03 Plan 16: Collapse All Button and Expand/Collapse Animation Summary

Thread UX polish: 250ms grid-template-rows expand/collapse animation on ThreadCard plus a "Collapse All" button in ThreadList header using a collapseAllToken counter prop.

## Tasks Completed

| Task | Name | Commit | Files |
| ---- | ---- | ------ | ----- |
| 1 | Add expand/collapse animation to ThreadCard | 4d628d9 | code/src/components/ThreadCard.tsx |
| 2 | Add collapseAllToken prop to ThreadCard and Collapse All button to ThreadList | fd565ac | code/src/components/ThreadCard.tsx, code/src/components/ThreadList.tsx |

## What Was Built

**Task 1 — Animation:** Replaced the conditional `{isExpanded && (...)}` pattern with an always-rendered grid wrapper. The outer div uses `grid-template-rows: 0fr` (collapsed) or `grid-template-rows: 1fr` (expanded) with a 250ms ease-in-out transition. The inner div has `overflow-hidden` to clip content at 0fr. Content (replies, ReplyComposer, pagination) is always in the DOM — only visually hidden when collapsed. ConfirmDialog portaled modals remain outside the grid wrapper.

**Task 2 — Collapse All:** ThreadList maintains a `collapseAllToken` counter starting at 0. Clicking "Collapse All" increments it via `setCollapseAllToken((n) => n + 1)`. ThreadCard receives `collapseAllToken: number` as a prop and has a `useEffect` that calls `setIsExpanded(false)` whenever the token changes and is `> 0` (the `> 0` guard prevents collapsing on initial mount). The button appears in the section header between the "Threads" label and the "New Thread" button whenever `threads.length > 0`.

## Verification Results

- `grep "grid-rows-[1fr]" ThreadCard.tsx` — 1 match
- `grep "grid-rows-[0fr]" ThreadCard.tsx` — 1 match
- `grep "overflow-hidden" ThreadCard.tsx` — present in animation wrapper inner div
- `grep "isExpanded && (" ThreadCard.tsx` — 0 matches (old pattern removed)
- `grep "collapseAllToken" ThreadList.tsx` — 4 matches (declaration, setter, comment, prop)
- `grep "Collapse All" ThreadList.tsx` — 2 matches (comment + button text)
- `grep "collapseAllToken" ThreadCard.tsx` — matches in interface, destructuring, useEffect dependency
- TypeScript build: same pre-existing errors only (gridfs.ts contentType, ThreadCard/ThreadList type cast issues) — no new errors introduced

## Decisions Made

- **collapseAllToken counter pattern:** ThreadList does not track which individual cards are expanded. Instead it increments a counter that ThreadCards observe via useEffect. Avoids complex lifted state.
- **Always-rendered DOM:** The grid-template-rows approach always keeps expanded content in the DOM. This prevents ReplyComposer from unmounting/remounting (losing draft state) on each expand/close.
- **Dual transition declaration:** Both `transition-[grid-template-rows]` Tailwind class and `style={{ transition: 'grid-template-rows 250ms ease-in-out' }}` inline style applied for compatibility across Tailwind v4 arbitrary value handling.

## Deviations from Plan

None — plan executed exactly as written.

## Self-Check: PASSED

- code/src/components/ThreadCard.tsx — FOUND
- code/src/components/ThreadList.tsx — FOUND
- Commit 4d628d9 — FOUND (animation task)
- Commit fd565ac — FOUND (collapse all task)
