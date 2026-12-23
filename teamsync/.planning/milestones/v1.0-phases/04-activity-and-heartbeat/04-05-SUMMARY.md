---
phase: 04-activity-and-heartbeat
plan: "05"
subsystem: ui-components
tags: [svg, heatmap, sparkline, visualization, activity]
dependency_graph:
  requires: ["04-03", "04-04"]
  provides: ["HeartbeatGraph component", "Sparkline replacement"]
  affects: ["ProjectDetailClient (Plan 06)", "ProjectCard (Plan 06)"]
tech_stack:
  added: []
  patterns: ["SVG polyline line chart", "SVG rect heatmap", "inline style intensity colors", "useState hover state", "useEffect mobile detection"]
key_files:
  created:
    - code/src/components/HeartbeatGraph.tsx
  modified:
    - code/src/components/Sparkline.tsx
decisions:
  - "INTENSITY_COLORS const at module level in HeartbeatGraph — array indexed by intensity 0-4 with hardcoded hex values; inline style={{ fill }} on each rect"
  - "isMobile state initialized as false for SSR safety; useEffect sets true after mount if window.innerWidth < 640"
  - "Window toggle pills use sharp corners (no border-radius) matching all other buttons in the project"
  - "Sparkline ACTIVE_STROKE and DORMANT_STROKE as module-level consts — not Tailwind classes — Tailwind v4 purge-safe"
  - "Pre-existing test failures in projects/route.test.ts and projects/[id]/route.test.ts are out of scope — not caused by this plan"
metrics:
  duration: 2min
  completed_date: "2026-03-17"
  tasks_completed: 2
  files_created: 1
  files_modified: 1
---

# Phase 4 Plan 05: HeartbeatGraph and Sparkline Display Components Summary

**One-liner:** Pure SVG heatmap HeartbeatGraph (week-column rect grid, 5-level intensity scale, window toggle) and replacement Sparkline (polyline line chart replacing bar chart) — both using inline style hex colors, no dynamic Tailwind.

---

## Tasks Completed

| Task | Name | Commit | Files |
|------|------|--------|-------|
| 1 | Build HeartbeatGraph component | 756aaa5 | code/src/components/HeartbeatGraph.tsx (created) |
| 2 | Replace Sparkline with SVG polyline line chart | 03e719c | code/src/components/Sparkline.tsx (replaced) |

---

## What Was Built

### HeartbeatGraph (`code/src/components/HeartbeatGraph.tsx`)

A `'use client'` pure display component that renders a GitHub-style week-column SVG heatmap:

- **Props:** `activity: ActivityDay[]`, `projectState: ProjectState`, `lastActiveLabel?: string | null`, `activityScore7d?: number`, `initialWindow?: '7d' | '90d' | '1y'`
- **INTENSITY_COLORS** constant at module level: `['#1e1e2e', '#3730a3', '#4f46e5', '#6366f1', '#818cf8']` — used as `style={{ fill: INTENSITY_COLORS[intensity] }}` on every `<rect>`, never as Tailwind class strings
- **Window toggle:** `useState<'7d' | '90d' | '1y'>('7d')` — slices `activity.slice(-windowDays)` where windowDays is 7/91/365
- **Mobile override:** `useEffect` sets `isMobile` after mount, forces 30-day slice when `window.innerWidth < 640`
- **Week columns:** `buildWeekColumns()` chunks sliced array into groups of 7; SVG sized to columns × (12+4) gap
- **Day labels:** `['', 'M', '', 'W', '', 'F', '']` left column with `text-xs text-[#A39C8F]`
- **State messages:** "New" banner + "No activity recorded yet" for `projectState === 'new'`; "Last active X days ago" from `lastActiveLabel` prop for `projectState === 'dormant'`
- **Activity score hover:** `useState(false)` on grid wrapper div; shows `"Activity score: X.X (last 7d)"` panel on mouseenter

### Sparkline (`code/src/components/Sparkline.tsx`) — Full Replacement

Bar-chart implementation replaced with SVG polyline line chart:

- **Props:** `data: number[]` (backward-compatible), `empty?: boolean` (default false), `activityScore?: number`
- **Active state:** `<polyline>` with points computed from intensity array; `stroke={ACTIVE_STROKE}` (`#6366f1`), strokeWidth 1.5, round caps/joins
- **Dormant/empty state:** `<line>` horizontal at midpoint; `stroke={DORMANT_STROKE}` (`#3a3a3a`), strokeDasharray "4 3"
- **Score hover tooltip:** absolute positioned above sparkline, appears on mouseenter via useState
- **No dynamic Tailwind classes** for any colors — all stroke values use const hex variables

---

## Deviations from Plan

None — plan executed exactly as written. Pre-existing test failures in `projects/route.test.ts` and `projects/[id]/route.test.ts` (2 tests) were out of scope — present before this plan and not caused by any changes here.

---

## Verification

```
grep -r "INTENSITY_COLORS|ACTIVE_STROKE|DORMANT_STROKE" HeartbeatGraph.tsx Sparkline.tsx
→ Found declarations + usages in both files

grep -E "className.*fill-\[|className.*stroke-\[" HeartbeatGraph.tsx Sparkline.tsx
→ No output (zero dynamic color classes)

npx vitest run
→ 2 failed (pre-existing) | 91 passed | 19 todo — no regressions
```

## Self-Check: PASSED
