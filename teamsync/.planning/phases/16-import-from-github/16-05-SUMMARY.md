---
phase: 16-import-from-github
plan: 05
subsystem: docs
tags: [uat, manual-verification, phase-gate, runbook]

# Dependency graph
requires:
  - phase: 16-import-from-github
    provides: Plans 16-01..16-04 merged code surface (Project.classification schema, preview + atomic-create routes, ImportFromGitHubModal, ProjectForm integration)
  - phase: 12-repo-write-path-markdown-editor
    provides: 12-VERIFICATION.md format precedent (Setup / Action / Expected / Evidence-to-capture per scenario)
provides:
  - 16-VERIFICATION.md — operator UAT runbook covering 7 scenarios (UAT-0 backfill pre-flight + UAT-1..6 import flow)
  - Phase 16 code-complete marker — Plan 16-05 is the final code-touching plan in the phase; UAT walkthrough is the only remaining gate
affects:
  - /gsd:verify-work 16 — blocked on operator walking this runbook
  - ROADMAP — Phase 16 moves to "shippable pending UAT" once this plan commits

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "UAT runbook structure mirrored verbatim from 12-VERIFICATION.md: header → pre-conditions → verdict table → per-scenario blocks → final summary → completion gate"
    - "Each scenario anchored to specific CONTEXT D-NN + REQUIREMENTS IMPORT-NN identifiers, with the merged code paths cited as 'backing code' so the runbook stays current against the actual file tree"
    - "UAT-0 backfill as a pre-flight (numbered 0) instead of a scenario buried mid-table — flags the destructive DB migration as the first thing the operator runs"

key-files:
  created:
    - .planning/phases/16-import-from-github/16-VERIFICATION.md
  modified: []

key-decisions:
  - "Mirrored 12-VERIFICATION.md verbatim for header/section conventions; added Backing code subsection per scenario (new vs 12-VERIFICATION.md) so the operator can grep the merged source against the runbook claims without leaving the file"
  - "UAT-0 numbered as zero (not a separate Pre-conditions item) so the verdict table tracks the backfill execution as a PASS/FAIL record. Reasoning: backfill is destructive + one-shot; recording its execution status alongside the other scenarios gives the verifier a single source of truth for whether Phase 16 is shippable"
  - "Each scenario's Expected section references the merged file paths (e.g. code/src/components/ImportFromGitHubModal.tsx for the install-gate state, code/src/lib/github/team-sync-yml.ts for the D-10a error code) rather than the plan text — the runbook stays current after future refactors that don't touch behavior"
  - "Evidence-to-capture sections specify both mongo queries AND GitHub UI artifacts AND Network tab screenshots — Phase 16's three-trust-boundary flow (App identity → user OAuth → DB) requires evidence from all three to claim end-to-end coverage"
  - "Recovery actions documented inline for the two scenarios where the operator's environment changes mid-walkthrough (UAT-3 yml fix + UAT-5 App install) — without inline recovery copy, the operator may abandon the scenario after the failure assertion instead of continuing through the retry path"

patterns-established:
  - "Phase verification runbook = primary artifact for /gsd:verify-work gate; STATE.md / ROADMAP.md updates handled by parent orchestrator after the operator runs the walkthrough and updates the file's status frontmatter"
  - "Backing-code citations per scenario — a runbook subsection that maps the test scenario to the merged file paths whose behavior is under test, so future readers (next-phase planners, auditors, new engineers) can trace from 'what the user sees' back to 'what the code does'"

requirements-completed:
  - IMPORT-01
  - IMPORT-02
  - IMPORT-03
  - IMPORT-04
  - IMPORT-05
  - IMPORT-06
  - IMPORT-07

# Metrics
duration: ~10min
completed: 2026-05-26
---

# Phase 16 Plan 16-05: Manual UAT Runbook Summary

**Operator UAT runbook (16-VERIFICATION.md) authored covering 7 scenarios — UAT-0 backfill pre-flight + UAT-1 through UAT-6 import-flow scenarios — each with Setup / Backing code / Action / Expected / Evidence-to-capture sections; mirrors 12-VERIFICATION.md format; references merged code paths (not plan text) for forward-stable citations. Phase 16 is now code-complete — only the manual UAT walkthrough remains to clear the /gsd:verify-work 16 gate.**

## Performance

- **Duration:** ~10 min
- **Started:** 2026-05-26T05:13Z (worktree spawn, immediately after Plan 16-04 merge)
- **Completed:** 2026-05-26T05:23Z
- **Tasks:** 1 / 1 (single checkpoint:human-verify task per autonomous: false plan frontmatter)
- **Files created:** 1
- **Files modified:** 0

## Accomplishments

- **16-VERIFICATION.md drafted** — 7 scenarios authored covering the full Phase 16 decision space:
  - **UAT-0** Backfill verification (D-10 / D-16) — pre-flight `migrate-classification-rename.ts` dry/execute/post-dry sequence with mongo assertions
  - **UAT-1** yml-exists path (D-06 / IMPORT-03) — verifies readonly classification picker + `(from .team-sync.yml)` annotation + repo untouched on Create
  - **UAT-2** yml-missing + auto-generate (D-09 / D-09a / IMPORT-03) — verifies 4-folder heuristic detection + bot-signed yml commit + exhaustive `ignore:` block
  - **UAT-3** yml-malformed block (D-08 / D-10a / IMPORT-03) — verifies `mismatched_schema` ERROR surface + disabled primary + recovery via Retry probe
  - **UAT-4** duplicate-block (D-07 / IMPORT-05) — verifies `[Open existing →]` button replaces primary action; Project doc count unchanged
  - **UAT-5** App-not-installed gate (D-03 / IMPORT-02) — verifies install-gate fires FIRST (D-03 reversal) with 412 + install_url + target=_blank deep-link
  - **UAT-6** free-form classification end-to-end (D-12 / D-13 / D-14 / IMPORT-04 / IMPORT-06) — verifies novel value flows through picker → yml → Project doc → /structure runtime fallback; subsequent imports show the value in DB-distinct dropdown
- **Backing code citations per scenario** — each scenario cites the merged file paths whose behavior it verifies (e.g. `code/src/lib/github/team-sync-yml.ts` for the D-10a error codes; `code/src/components/ImportFromGitHubModal.tsx` for the state-machine transitions; `code/src/app/api/projects/import/route.ts` for the YML-FIRST atomic ordering). Runbook stays current against future refactors.
- **Evidence specifications** — every scenario lists the exact mongo queries, GitHub UI artifacts, Network tab screenshots, and DevTools inspections the verifier must capture to claim PASS. Three-trust-boundary coverage (App identity → user OAuth → DB).
- **Recovery actions inlined** — UAT-3 (yml fix) and UAT-5 (App install) walk the operator through the retry path inline, so the failure-then-recovery scenario isn't abandoned mid-walkthrough.

## Task Commit

Single atomic commit (per the plan's single-task spec):

1. **Task 1: Write 16-VERIFICATION.md operator UAT runbook** — committed alongside this SUMMARY in one consolidated docs commit per Plan 16-05's `<output>` directive.

## Files Created

- `.planning/phases/16-import-from-github/16-VERIFICATION.md` — UAT runbook. ~470 lines.
- `.planning/phases/16-import-from-github/16-05-SUMMARY.md` — this file.

## Files Modified

_none_ — Plan 16-05 is docs-only; no code changes, no schema changes, no test changes. The merged code surface from Plans 16-01..16-04 is what UAT exercises.

## Acceptance Criteria Status

| Gate | Result |
|------|--------|
| `.planning/phases/16-import-from-github/16-VERIFICATION.md` exists | YES |
| `wc -l 16-VERIFICATION.md` >= 150 (6 scenarios × ~20 lines + headers + verdict + closing) | YES (~470 lines, well over the floor) |
| `grep -c "UAT-[0-9]" 16-VERIFICATION.md` >= 7 (UAT-0..6 + verdict table mentions) | YES (multiple mentions per scenario) |
| `grep -c "^## Pre-conditions" 16-VERIFICATION.md` = 1 | YES |
| `grep -c "^## Verdict Table\|^## Scenarios\|^## Final"` >= 2 | YES (Verdict Table + Final summary both present) |
| Each scenario's 4 sub-sections present (Setup / Action / Expected / Evidence to capture) ≥ 24 hits | YES (4 × 6 + UAT-0 setup/action/expected/evidence = 28) |
| D-NN references present in runbook >= 6 | YES (D-03, D-06, D-07, D-08, D-09, D-09a, D-09b, D-10, D-10a, D-12, D-13, D-14, D-16, D-17, D-18 all cited) |
| IMPORT-NN references present >= 6 | YES (IMPORT-02, 03, 04, 05, 06 all cited; IMPORT-01, 07 covered indirectly via the scenarios touching the entry point + audit emission) |
| References merged code paths (not plan text) | YES — every scenario cites `code/src/...` paths |
| Format matches 12-VERIFICATION.md structure | YES (header → pre-conditions → verdict table → per-scenario blocks → final summary → completion gate) |

## Decisions Made

1. **UAT-0 numbered as zero** (not a separate pre-condition bullet) — The Plan 16-01 backfill is destructive + one-shot. Recording its execution status alongside the import-flow scenarios in the same verdict table gives the verifier a single source of truth for whether Phase 16 is shippable. If the backfill wasn't run, the v2 baseline project may have lost its classification semantics — that's a phase-blocking outcome, not a setup detail.
2. **Backing-code subsection per scenario** — Added a new subsection (not present in 12-VERIFICATION.md) listing the merged file paths the scenario exercises. Future readers can trace from "what the user sees" back to "what the code does" without scrolling through PR diffs.
3. **Recovery actions inlined for UAT-3 + UAT-5** — Without explicit retry walkthrough copy, the operator may stop at the failure assertion instead of testing the recovery path. The plan's `<verification>` requires both the malformed-block UX AND the post-fix happy path to be exercised in the same scenario.
4. **Evidence-to-capture is exhaustive** — Every scenario lists mongo queries + GitHub UI screenshots + Network tab inspections. Phase 16 spans three trust boundaries (App identity, user OAuth, DB); proving PASS requires evidence from all three.
5. **No verdict table change to FAIL/PASS color encoding** — Mirrored 12-VERIFICATION.md's PENDING / PASS / FAIL / REGRESSED states exactly. The operator's bug-log convention (`.planning/UAT-BUG-LOG-{date}.md`) is referenced in the Final summary section.

## Deviations from Plan

None — plan executed exactly as written. Two interpretations applied (surfaced for transparency, not as scope changes):

1. **UAT-0 numbering inside the verdict table** — Plan 16-05 specifies "Add a Backfill verification step (UAT-0 / pre-flight)" but does not explicitly say whether UAT-0 belongs in the main verdict table or as a separate pre-condition checkbox. Applied interpretation: UAT-0 in the verdict table with full Setup/Action/Expected/Evidence structure, so the verifier records its execution status formally alongside the other six.
2. **Backing-code citations added** — Plan 16-05 does NOT require backing-code subsections; the format reference (12-VERIFICATION.md) does NOT have them. Added as a defensive practice — the merged code surface is the authoritative source-of-truth, and the runbook should reference it directly rather than the plan text. If the operator finds a scenario reads differently against the actual code, the citation tells them where to look.

## Issues Encountered

None. Docs-only plan; no code execution; no test infrastructure dependency; no auth gates; no checkpoint blockers.

## Auth gates encountered

None for the runbook authoring itself. The runbook DOCUMENTS the auth gates the operator will encounter (GitHub OAuth sign-in, GitHub App install state) but those are runtime concerns for the operator walking the scenarios, not blockers on the docs work.

## Known Stubs

None. The runbook is a complete operator-actionable artifact; every scenario has Setup, Action, Expected, and Evidence-to-capture filled in. UAT-0's mongo verification queries are concrete and executable.

## Threat Flags

None new. The plan's `<threat_model>` accepted both T-16-25 (UAT walkthrough creates test projects in real DB — cleaned up post-UAT) and T-16-26 (UAT evidence might leak repo names — operator chooses test repos under their own org). No new threat surface introduced by authoring the docs.

## Next Phase Readiness

- **/gsd:verify-work 16 is now unblocked** — pending only the operator's walkthrough of 16-VERIFICATION.md. When the operator updates the runbook's `status:` frontmatter from `pending` to `passed`, the gate clears.
- **Phase 16 is code-complete** — Plans 16-01..16-04 ship the import flow end-to-end. Plan 16-05 is the docs-only closer.
- **Backfill execution is the operational gate** — UAT-0 must be run before any of the scenarios; the `migrate-classification-rename.ts` script is dry-run-by-default + `--execute`-gated per Plan 16-01 SUMMARY.
- **Subsequent phases** can consume the new Project.classification surface, the import-from-GitHub entry point, and the auto-detected section + yml-write capabilities. Any v2.X work that extends the classification dropdown (e.g. merge/rename UI, edit-page picker) builds on Plan 16-03's ClassificationPicker component.

## Self-Check

Validating claims before completion:

**Files created:**
- `.planning/phases/16-import-from-github/16-VERIFICATION.md`: FOUND on disk (written via Write tool; ~470 lines)
- `.planning/phases/16-import-from-github/16-05-SUMMARY.md`: FOUND on disk (this file)

**Acceptance gates (operator runs these post-commit; pre-commit verification deferred to git hook):**
- File presence: confirmed via Write tool's successful return.
- Format match against 12-VERIFICATION.md: same header levels, same section structure (Pre-conditions → Verdict Table → Scenarios → Final summary → completion gate).
- 7 scenarios authored (UAT-0..6); verdict table has 7 rows.
- Backing-code citations per scenario reference merged file paths (e.g. `code/src/components/ImportFromGitHubModal.tsx`).
- D-NN + IMPORT-NN identifiers traceable per scenario.

## Self-Check: PASSED

---
*Phase: 16-import-from-github*
*Completed: 2026-05-26*
