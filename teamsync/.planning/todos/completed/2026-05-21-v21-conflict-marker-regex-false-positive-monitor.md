---
created: 2026-05-21T00:00:00.000Z
updated: 2026-05-24
title: Monitor for conflict-marker regex false-positives + tighten mitigation if observed
area: monitoring
priority: low
status: waiting-on-trigger — Phase 12 not yet shipped + no false-positive incident reported
target_milestone: v2.1
discrepancy_source: Phase 12 CONTEXT.md D-09 + plan-phase researcher forward-flag
triage_log:
  - date: 2026-05-24
    by: v2.1 hygiene wave
    finding: |
      Phase 12 (repo-write-path-markdown-editor) has not executed yet — files
      code/src/app/api/projects/[id]/repo/file/write/route.ts and code/src/lib/github/write.ts
      do not exist in code. Also touches Phase-12-scope files per concurrent agent lane
      restrictions. Correctly remains in pending; nothing to do until both (a) Phase 12 ships
      AND (b) a real false-positive is reported in production.
files:
  - code/src/app/api/projects/[id]/repo/file/write/route.ts
  - code/src/lib/github/write.ts
---

## Problem

Phase 12 D-09 rejects saves containing unresolved git conflict markers via server-side regex:

> If user saves WITHOUT resolving (markers still present): server detects markers via regex → returns 422 with message "Conflict markers detected in saved content. Please resolve all conflicts first."

The regex (researcher to propose exact form, likely something like `/^<{7} |^={7}$|^>{7} /m`) has a **known false-positive risk**: legitimate file content might contain `<<<<<<<`, `=======`, or `>>>>>>>` strings — for example, a markdown doc titled `docs/git-conflict-howto.md` that EXPLAINS how to read git conflict markers.

Phase 12 plan-phase researcher proposes one or more of these mitigations:
- Only check first 1KB of file (most genuine conflict markers appear near the top)
- Allowlisted paths (`docs/git-conflict-howto.md`, `**/*.example.md`, etc.)
- Strict-only match: require ALL THREE marker types present (`<<<<`, `=======`, `>>>>`) — single-string mentions don't trigger
- User-bypass flag: query param `?force=true` on the save endpoint that skips the check (for power users who know what they're doing)

Whichever mitigation the plan-phase researcher selects MAY still false-positive for an edge case we haven't anticipated.

## Trigger

A single observed false-positive incident:
- User reports a legitimate save was rejected with "Conflict markers detected" + the file content has no actual conflict
- Operator inspects via AuditLog (action `text_conflict_unresolved`) + the user-reported file content

## Why deferred

v2.0 ships with the chosen mitigation. False-positives are HOPEFULLY rare; the cost of fixing is low (regex tweak + deploy) once a real incident validates the failure mode.

## v2.1 Solution (when triggered)

1. Inspect the false-positive case: what's the offending file content + chosen mitigation in place
2. Refine the regex / mitigation:
   - Add the offending file/path pattern to allowlist, OR
   - Tighten the regex (e.g., require marker followed by branch name), OR
   - Add per-user-per-session bypass flag (more friction than current model — last resort)
3. Update Phase 12 CONTEXT.md D-09 with the refined approach (capture rationale for the future)
4. Ship the fix as a v2.1 patch

## Verification

After fix: re-test the original false-positive case → save succeeds. Add a regression test in `code/src/app/api/projects/[id]/repo/file/write/route.test.ts`.

## Scope

~30 min response time once incident reported. v2.1 patch-level release.
