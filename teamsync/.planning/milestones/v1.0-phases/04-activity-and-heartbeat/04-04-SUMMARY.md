---
phase: 04-activity-and-heartbeat
plan: "04"
subsystem: activity-aggregation
tags: [mongodb-aggregation, sort-tier, sparkline, projects-api]
dependency_graph:
  requires:
    - 04-02  # ActivityLog model and intensity field
    - 04-03  # recordManualActivity and recalculateIntensity
  provides:
    - getActivitySortedProjects with sort_tier and sparkline_data
    - ProjectListItem extended type
  affects:
    - code/src/lib/projects.ts
    - code/src/types/project.ts
    - code/src/app/api/projects/route.ts
tech_stack:
  added: []
  patterns:
    - MongoDB $lookup pipeline with $count for all-time classification
    - Four-tier sort (new/active/dormant) via nested $cond in $addFields
    - Intensity array mapped from activity_logs via $map + $ifNull
key_files:
  created: []
  modified:
    - code/src/lib/projects.ts
    - code/src/types/project.ts
    - code/src/app/api/projects/route.ts
    - code/src/lib/projects.test.ts
decisions:
  - Four-tier sort uses sort_tier 0/1/2 (not 1/2/3) for natural numeric ordering
  - sevenDaysAgoDate passed as JS Date object into aggregation for $gte comparison against created_at
  - all_time_count dropped from $project output — only used for sort_tier classification
  - sparkline_data maps intensity field with $ifNull fallback to 0 (handles logs without intensity)
metrics:
  duration: 3min
  completed_date: "2026-03-17"
  tasks_completed: 2
  files_modified: 4
---

# Phase 04 Plan 04: Activity Sort Tier and Sparkline Data Summary

**One-liner:** MongoDB aggregation augmented with four-tier sort (new/active/dormant) and sparkline intensity array, eliminating N+1 activity fetches from the projects list.

---

## Tasks Completed

| Task | Name | Commit | Files |
|------|------|--------|-------|
| 1 | Augment getActivitySortedProjects with sort_tier and sparkline_data | b72dc06 | code/src/lib/projects.ts, code/src/types/project.ts, code/src/lib/projects.test.ts |
| 2 | Verify projects API route passes through new fields | dbecfcd | code/src/app/api/projects/route.ts |

---

## What Was Built

### Task 1: Aggregation augmentation

`getActivitySortedProjects()` in `code/src/lib/projects.ts` now runs two `$lookup` stages:

1. **Lookup 1 (last 7 days):** Fetches recent activity_logs sorted by date asc, projects intensity + weighted scores for `activity_score` and `sparkline_data`.
2. **Lookup 2 (all-time count):** Counts all activity_log documents for the project via `$count`. Used only for sort_tier classification; dropped from output.

The `$addFields` stage computes:
- `activity_score`: weighted sum (total_changes x1, manual_updates_count x3, reply_count x1.5)
- `sparkline_data`: `$map` over recent_activity extracting `intensity` with `$ifNull` fallback to 0
- `sort_tier`: nested `$cond` — tier 0 (new: created_at >= 7 days ago AND zero all-time logs), tier 1 (active: activity_score > 0), tier 2 (dormant: everything else)

Sort order: `sort_tier: 1, activity_score: -1, title: 1`

`ProjectListItem` in `code/src/types/project.ts` extended with:
- `sparkline_data?: number[]` — intensity values 0-4, last 7 days, oldest first
- `sort_tier?: number` — 0=new, 1=active, 2=dormant

### Task 2: API route pass-through confirmation

`code/src/app/api/projects/route.ts` passes aggregation output directly to `NextResponse.json({ projects })` with no field mapping or projection. `sparkline_data` and `sort_tier` flow to the client without any route-layer changes. Added JSDoc comment documenting the full response shape.

---

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Updated projects.test.ts sort test for new tier logic**
- **Found during:** Task 1 verification
- **Issue:** Test "sorts project with activity_log entries above project with none" created two freshly-created projects. With new sort_tier logic, the project with zero logs gets tier=0 (new) and sorts ABOVE the active project (tier=1), breaking the old test assertion.
- **Fix:** Added `created_at: thirtyDaysAgo` to the inactive project so it becomes tier=2 (dormant). This preserves test intent (active > dormant) while respecting the correct new sort-tier behavior.
- **Files modified:** code/src/lib/projects.test.ts
- **Commit:** b72dc06

### Pre-existing Failures (Out of Scope)

Two test failures pre-existed before this plan and are unrelated to the aggregation changes:
- `src/app/api/projects/route.test.ts` — "returns only active projects by default": test expects default status filter, but route has no default; pre-existing gap.
- `src/app/api/projects/[id]/route.test.ts` — "sets status to archived (soft delete)": pre-existing failure.

Both verified via `git stash` round-trip. Not fixed per scope boundary rules.

---

## Verification Results

- `grep "sparkline_data|sort_tier|all_time_activity" projects.ts | wc -l` → 10 lines (>= 6 required)
- All 3 projects unit tests pass (`src/lib/projects.test.ts`)
- Full suite: 91 passed, 2 pre-existing failures (unrelated), 19 todo

---

## Self-Check: PASSED

Files verified:
- FOUND: code/src/lib/projects.ts
- FOUND: code/src/types/project.ts
- FOUND: code/src/app/api/projects/route.ts
- FOUND: code/src/lib/projects.test.ts

Commits verified: b72dc06 and dbecfcd exist in git log.
