---
phase: 08-mobile-app-live-integration
plan: 12
subsystem: testing
tags: [parity, risk-engine, jest, seed-portfolios, gate]

# Dependency graph
requires:
  - phase: 08-04 / 08-05
    provides: the Express→NestJS engine lift (sim core + listeners + control surface) the parity gate certifies
  - phase: 08-06
    provides: DB-as-bus risk-bus + scoped /risk/stream + GET /risk/:userId (risk-bus.spec GREEN)
  - phase: 08-08
    provides: transactional Plaid exchange + the rewritten plaid-cancel.spec GREEN (cleared a RED scaffold the gate needed)
  - phase: 08-09
    provides: Massive supplement-fallback adapter (massive-adapter.spec GREEN; massive-smoke key-gated skip)
  - phase: 08-10
    provides: 4-state demo seed roster + GET /dev/roster
  - phase: 08-11
    provides: the dev/ops monitor repointed at NestJS (the dev-frontend walkthrough surface for the deferred sign-off)
provides:
  - "SPEC Req 1 parity gate AUTOMATED half certified: full apps/api suite green + seed-portfolio parity within 1e-6"
  - "apps/api/tools/parity-report.json — recorded seed-output diff vs Express baseline (passed:true, diffs empty)"
  - "Cross-platform GATE-PASS evidence (node JSON assertion, no POSIX test -f/grep)"
affects: [relocation-todo-2026-05-28, phase-8-global-manual-verify-sweep]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Parity gate as a committed evidence artifact (parity-report.json) generated from the harness's own runParity() — not a hand-asserted boolean"
    - "Cross-platform gate assertion via node -e JSON check (runs under Windows/PowerShell AND bash); no POSIX-only test -f/grep"

key-files:
  created:
    - apps/api/tools/parity-report.json
  modified:
    - .planning/phases/08-mobile-app-live-integration/08-MANUAL-VERIFY-DEFERRED.md

key-decisions:
  - "Tolerance held at 1e-6 (NOT loosened); diffs came back EMPTY (exact match), so the tolerance was never exercised as a fudge factor — T-08-34 satisfied"
  - "Generated parity-report.json from the harness runParity() rather than hand-writing the boolean, so the recorded evidence is the real gate output"
  - "Human sign-off (Task 2 checkpoint:human-verify) DEFERRED — not failed — to the Phase-8 global manual-verify sweep per user directive 2026-05-29"

patterns-established:
  - "Verification-only gate plans record a structured evidence artifact + a cross-platform assertion, then defer the human eyeball to the global sweep"

requirements-completed: [SPEC-Req1]

# Metrics
duration: ~2min
completed: 2026-05-29
---

# Phase 8 Plan 12: SPEC Req 1 Parity Gate Summary

**Express↔NestJS engine parity certified — full apps/api suite green (20 pass, 1 key-gated skip, 147 tests) + 4 fixed seed-portfolio presets match the committed Express baseline exactly within 1e-6, recorded in `parity-report.json` and asserted by a cross-platform GATE-PASS node check; the human sign-off is deferred to the Phase-8 global sweep.**

## Performance

- **Duration:** ~2 min
- **Started:** 2026-05-29T08:00:59Z
- **Completed:** 2026-05-29T08:02:24Z
- **Tasks:** 1 auto executed + 1 checkpoint deferred
- **Files modified:** 2 (1 created, 1 modified)

## Accomplishments
- Ran the ENTIRE apps/api jest suite GREEN: **20 suites pass, 1 skipped, 147 tests pass + 2 skipped**. The single skipped suite is the key-gated `massive-smoke.spec.ts` (`describe.skip` without `MASSIVE_API_KEY` — a skip by design per Req 14, NOT a failure). Both RED scaffolds the gate needed (`risk-bus`, `plaid-cancel`) are GREEN; `listener-order.spec` GREEN.
- Ran `node apps/api/tools/parity-harness.mjs` → `passed: true` across 4 fixed Beta-6 seed presets (idx 1/25/24/26); **diffs array EMPTY** — every numeric field matches `parity-baseline.json` within 1e-6 (exact match, tolerance not loosened — T-08-34).
- Recorded `apps/api/tools/parity-report.json` = `{ passed: true, tolerance: 1e-6, presets: 4, baselinePresent: true, diffs: [], ranAt }`, generated from the harness's own `runParity()`.
- Cross-platform GATE-PASS node check passes (`passed === true` AND `tolerance <= 1e-6`).
- Deferred the SPEC Req 1 manual sign-off (Task 2 checkpoint) to the Phase-8 global manual-verify sweep; appended a detailed 08-12 item to `08-MANUAL-VERIFY-DEFERRED.md`. The relocation todo itself was NOT touched.

## Task Commits

1. **Task 1: Run the full suite + parity harness, record the report** - `1640cd8` (feat)

**Plan metadata:** (final docs commit — SUMMARY + STATE + ROADMAP + deferred-verify)

## Files Created/Modified
- `apps/api/tools/parity-report.json` - Recorded seed-output diff vs the Express baseline; the SPEC Req 1 parity evidence artifact (`passed:true`, `tolerance:1e-6`, empty diffs).
- `.planning/phases/08-mobile-app-live-integration/08-MANUAL-VERIFY-DEFERRED.md` - Appended the 08-12 Task 2 item (automated evidence + the manual sweep action that, on approval, also unblocks the relocation todo).

## Decisions Made
- **Tolerance held at 1e-6, never loosened.** The harness reported empty diffs (exact byte-for-byte match on the price-deterministic engine summary), so the tolerance was not exercised as a fudge factor — the strongest form of T-08-34 mitigation.
- **Generated the report from `runParity()`** rather than hand-writing a boolean, so the recorded evidence IS the real gate output (passed/diffs/presets/baselinePresent carried straight from the harness, plus tolerance + ISO `ranAt`).
- **Human sign-off DEFERRED, not failed.** Per the user directive (2026-05-29), every Phase-8 human-verify checkpoint batches into one global sweep at end of buildout. Task 2's manual review + dev-frontend walkthrough are tracked in `08-MANUAL-VERIFY-DEFERRED.md`; the plan completes on its automated evidence.

## Deviations from Plan

### Tooling adjustment (not a code deviation)
- The plan's verify-string uses `pnpm --filter @23-street/api test`, but the package name is actually `api` (the `@23-street/api` name errors). Ran `pnpm --filter api test` instead, as the project constraints and prior plans' STATE notes specify. No behavior change — same suite.
- The parity harness CLI (`--json`) prints the result but does not itself write `parity-report.json` in the required `{passed, tolerance, diffs, ranAt}` shape, so the report was written via a small node one-liner that imports the harness and calls `runParity()`. Evidence is the harness's own output; nothing hand-asserted.

**Total deviations:** 0 code deviations. 2 tooling adjustments (correct pnpm filter name; report-writing wrapper). No scope creep — this remains a verification-only gate plan.

## Issues Encountered
- None. Suite was green on first run (matching the known-good state: 20 pass / 1 skip / 147 tests), parity passed with empty diffs on first run. No concentration/credit-localized diff (would have signalled a listener-attach-order bug per 08-RESEARCH Pitfall 2) — attach order risk → portfolio → analytics holds.

## User Setup Required
None - no external service configuration required. (The deferred human sign-off requires running the API + the 08-11 monitor for the dev-frontend walkthrough; see `08-MANUAL-VERIFY-DEFERRED.md` 08-12 item.)

## Next Phase Readiness
- **SPEC Req 1 automated parity bar is CERTIFIED.** On the deferred human sign-off (global sweep), the `2026-05-28-relocate-nestjs-monorepo-to-4-code.md` relocation todo's trigger condition is met — the relocation becomes an unblocked, separate, out-of-phase task. This plan did NOT perform the relocation.
- With 08-12 done, every Phase-8 plan is complete on automated evidence; only the batched global manual-verify sweep (08-08 / 08-10 / 08-11 / 08-12 items) remains before the demo done-state.

## Self-Check: PASSED

- FOUND: `apps/api/tools/parity-report.json`
- FOUND: `.planning/phases/08-mobile-app-live-integration/08-12-SUMMARY.md`
- FOUND: `.planning/phases/08-mobile-app-live-integration/08-MANUAL-VERIFY-DEFERRED.md`
- FOUND commit: `1640cd8` (Task 1)

---
*Phase: 08-mobile-app-live-integration*
*Completed: 2026-05-29*
