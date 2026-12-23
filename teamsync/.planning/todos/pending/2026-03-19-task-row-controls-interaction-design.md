---
created: 2026-03-19T00:00:00.000Z
title: Reconsider task row controls interaction design
area: ui
files:
  - code/src/components/TodoSection.tsx
---

## Problem

The current approach (Option A) uses fixed layout with claimed avatars always visible and all other controls (claim +, add step, delete) fading in on hover. This is functional but may not be the most polished solution long-term. Two other options were considered but deferred:

## Alternatives to evaluate

**Option B — Dim-to-reveal**
The entire right-side control group is always visible but heavily dimmed (`opacity-20`) at rest. On hover it fades up to full opacity. Claimed avatars could be slightly brighter at rest (`opacity-60`) so claimed status still reads clearly. Very low visual noise, zero movement, always spatially stable.

**Option C — Separate claimed indicator from action area**
A small colored dot (using the claimer's `tagColor`) sits permanently at the left edge of the row as a passive claimed indicator. The full action controls (avatars + buttons) live on the right and appear on hover via fade. Claimed state is communicated without interactive controls competing for space.

**Other directions worth exploring**
- A single `···` overflow button that expands into the full control set on click (more mobile-friendly)
- Inline chip/badge for claimed state rather than avatars, freeing up the action area for a cleaner hover target
- Context menu on right-click for less-used actions (delete, add step) to reduce visual weight entirely

## Notes

The core tension is between showing claimed state at a glance vs. keeping rows visually quiet. Any solution should ensure claimed avatars are never hidden — they are the primary signal that work is in progress.
