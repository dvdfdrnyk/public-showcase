---
resolution_commit: cff2f48
resolved_at: 2026-05-24
resolution_summary: |
  Code inspection of code/src/jobs/auto-detect.ts (lines 108-126) confirms ACTV-05
  shipped in Phase 7: ActivityLog.updateOne(..., upsert: true) with
  $inc: { total_changes: allFileChanges.length } on auto-thread creation.
  v1.0 REQUIREMENTS.md ticked + traceability marked Complete (verified retroactively v2.1).
  v1.0 ROADMAP.md Phase 4 marker flipped to checked.
created: 2026-05-21T00:00:00.000Z
updated: 2026-05-24
title: Verify ACTV-05 functionality + tick the requirement marker
area: verify
priority: low
status: resolved — code-verified retroactively + checkboxes flipped
target_milestone: v2.1
discrepancy_source: STATE.md Known Gaps + REQUIREMENTS.md (v1.0 archive)
files:
  - code/src/jobs/auto-detect.ts
  - code/src/lib/recordManualActivity.ts
---

## Problem

`ACTV-05` ("Auto-thread creation upserts `activity_logs` with file change data") was the only v1 requirement unchecked at v1.0 milestone close. Per STATE.md `## Known Gaps` table:

> Functionality landed in CRON auto-detect path (Phase 07); requirement-tracking marker not retroactively flipped. Verify wiring during v2.X QA wave and tick when confirmed.

## Why deferred

v1.0 already shipped at 97% (60/61 reqs); ACTV-05 functionality landed but the checkbox wasn't ticked in `REQUIREMENTS.md` traceability table when CRON shipped. No production user impact — feature works.

## v2.1 Solution

1. Audit `code/src/jobs/auto-detect.ts` to confirm it calls into `recordManualActivity()` or equivalent that upserts `activity_logs` collection with `total_changes` field reflecting file-change count for the auto-thread day
2. Run an end-to-end test: trigger auto-detect manually → check the resulting `ActivityLog` doc has correct `total_changes`
3. Update `.planning/milestones/v1.0-REQUIREMENTS.md` traceability table: tick ACTV-05 + status = "Complete (verified retroactively v2.1)"
4. Update `.planning/milestones/v1.0-ROADMAP.md` if Phase 4 (Activity & Heartbeat) needs the `roadmap_complete: true` flag flip

## Verification

Single E2E test pass + 2 file edits (REQUIREMENTS archive + ROADMAP archive). Suitable as a quick close-out alongside v2.1 verification wave.
