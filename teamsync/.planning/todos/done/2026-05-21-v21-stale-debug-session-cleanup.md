---
resolution_commit: a7ada5d
resolved_at: 2026-05-24
resolution_summary: |
  All 6 .planning/debug/*.md sessions archived to .planning/debug/resolved/.
  3 diagnosed sessions had fixes confirmed via git log and got resolved_in markers:
    - active-workers-not-appearing → 2103a4f (fix 02-08)
    - edit-modal-tag-immediate-write → 66e005c (feat 02-10)
    - tag-filter-or-and-logic → 49c10c9 + b2b4545 (feat 02-11)
  3 already-status:resolved sessions moved alongside for index hygiene.
created: 2026-05-21T00:00:00.000Z
updated: 2026-05-24
title: Clean up 3 stale debug session files (diagnosed; hypotheses confirmed; fixes likely shipped)
area: hygiene
priority: low
status: resolved — all debug sessions archived to .planning/debug/resolved/
target_milestone: v2.1
discrepancy_source: STATE.md Deferred Items + audit-open output during /gsd:complete-milestone v1.0
files:
  - .planning/debug/active-workers-not-appearing.md
  - .planning/debug/edit-modal-tag-immediate-write.md
  - .planning/debug/tag-filter-or-and-logic.md
---

## Problem

`audit-open` during v1.0 close surfaced 3 debug sessions marked `diagnosed` with hypotheses confirmed:

| Session | Hypothesis (confirmed) |
|---------|------------------------|
| active-workers-not-appearing | `active_workers` on Project documents is never updated when accounts toggle working_on_today |
| edit-modal-tag-immediate-write | `handleAddTag` in edit mode fires POST /api/projects/:id/tags on tag select/create |
| tag-filter-or-and-logic | filter uses `Array.some()` (OR logic); no tagMatchMode state exists |

Per STATE.md Deferred Items disposition: "Hypothesis confirmed; likely fix shipped — session file stale."

These match patterns in v1's Phase 2 + Phase 3 commit history (e.g., "active worker avatars fixed by reading account.working_on_today instead of project.active_workers", "Tag filtering now supports AND/OR toggle", "Cancelled modals no longer persist tag changes — tags only committed on save").

## Why deferred

Not blocking; not affecting production. Just file hygiene — the diagnosed-but-not-archived state was acknowledged at milestone close, not investigated further.

## v2.1 Solution

For each of the 3 sessions:
1. Open the `.planning/debug/{slug}.md` file
2. Cross-reference the hypothesis against the v1 commit log (git log --grep on relevant terms)
3. If a fix commit exists: move session to `.planning/debug/resolved/` (or similar archive dir per current GSD convention); add a `resolved_at` + `resolved_in` field pointing at the commit
4. If no fix found: convert into a real bug todo and re-triage for v2.1 fix
5. Commit: `chore: archive 3 resolved debug sessions from v1.0`

## Verification

`audit-open` re-run shows 0 open debug sessions (after archive).

## Scope

~30 min triage; per-session file moves. Suitable for the v2.1 verification wave.
