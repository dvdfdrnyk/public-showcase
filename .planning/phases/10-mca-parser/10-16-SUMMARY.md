---
phase: 10-mca-parser
plan: 16
subsystem: testing
tags: [pytest, jest, e2e, acceptance-gate, stage-gates, selling-states, fixtures]

# Dependency graph
requires:
  - phase: 10-07
    provides: reconcile_month (recon failure with math)
  - phase: 10-09
    provides: fraud_signals (pdf_metadata_modified)
  - phase: 10-11
    provides: knockouts + dup-guard.service (disqualification + duplicate-guard lock)
  - phase: 10-13
    provides: review/package assembly + summary PDF
  - phase: 10-14
    provides: tracking.service compareOffers (multi-offer comparison, bestOfferCriterion)
provides:
  - Five automated selling-state assertions (worker + API), one per anchor state (req 15 automated half)
  - One end-to-end spine run intake -> parse -> reconcile -> scrub -> match -> package -> logged offer (req 16)
  - Six independent per-stage gates (parse, recon, scrub, match, package, track) each reporting pass standalone
  - A gate-independence test proving a broken stage fails ONLY its own gate
  - A @pytest.mark.integration real-parser variant carried to 10-19 (full opendataloader/Java stack)
affects: [10-19, phase-10-acceptance, demo-done-state]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "stage_gate: six callable standalone pass/fail gate functions, one per pipeline stage"
    - "selling_state: one assertion per engineered anchor-state fixture (worker + API split by ownership)"
    - "monkeypatched-parser e2e: spine runs without the heavy opendataloader/Java stack; real-stack variant marked @pytest.mark.integration for 10-19"

key-files:
  created:
    - "underwriting-system/code/backend/tests/test_selling_states.py"
    - "underwriting-system/code/api/test/selling-states.e2e-spec.ts"
    - "underwriting-system/code/backend/tests/test_e2e_spine.py"
    - "underwriting-system/code/backend/tests/gates/__init__.py"
    - "underwriting-system/code/backend/tests/gates/stage_gates.py"
    - "underwriting-system/code/backend/tests/test_stage_gates.py"
  modified: []

key-decisions:
  - "Manual selling-state sweep (Task 3) DEFERRED — NOT failed — to the batched global manual-verify sweep (founder choice 2026-06-12); plan complete on automated evidence"
  - "Real-parser full-stack variant carried as @pytest.mark.integration to run in the 10-19 worker image (keeps the acceptance spine fast + Java-stack-free)"

patterns-established:
  - "Pattern stage_gate: each pipeline stage owns an independent pass/fail gate; the gate-independence test asserts a broken stage fails in isolation (req 16 / T-10-67 mitigation)"
  - "Pattern selling_state: anchor-state acceptance split by ownership — worker-owned states (recon, fraud) in pytest; API-owned states (disqualification, dup-guard, multi-offer) in the e2e spec"

requirements-completed: ["Req 15", "Req 16"]

# Metrics
duration: ~deferred-to-orchestrator
completed: 2026-06-12
---

# Phase 10 Plan 16: SPEC Acceptance Gate Summary

**The Phase-10 acceptance gate: five automated selling-state assertions (worker + API), one e2e spine run intake->parse->reconcile->scrub->match->package->logged offer, and six independent per-stage gates — the auditable, synthetic-only "done" trail for req 15/16; the final visual selling-state sweep is deferred to the batched global manual-verify sweep.**

## Performance

- **Duration:** Tasks 1-2 executed prior in-session (commits `df9dd23`, `2d69515`); this doc captures the acceptance trail. Metrics owned by orchestrator.
- **Completed:** 2026-06-12
- **Tasks:** 2 of 3 complete (automated); Task 3 (manual sweep) DEFERRED — NOT failed
- **Files created:** 6

## Accomplishments

- **Five selling-state automated assertions (req 15 automated half):**
  - worker `test_selling_states.py` (2 passed): `test_recon_failure_with_math` — `reconcile_month` returns `passed=False`, delta **−1,250.00**, inputs visible; `test_fraud_flag` — `fraud_signals` emits `pdf_metadata_modified`.
  - api `selling-states.e2e-spec.ts` (3 passed): plain-English disqualification (exact knockout reason); duplicate-guard locked + unlock date; multi-offer comparison ≥2 side by side with amount/factor/term/cadence, `bestOfferId` = Basalt Cove (lowest factor rate), `bestOfferCriterion` = `lowest_factor_rate` (founder-confirmed v1, 2026-06-12).
- **End-to-end spine run (req 16):** `test_e2e_spine` drives the fixture merchant + 3 statements unaided from intake through to a logged offer; every derived number carries its explanation inputs. Worker stages run via the 10-05 monkeypatched parser (no opendataloader/Java in the fast spine); cross-language seam (worker writes -> API reads) exercised against the dedicated :5434 DB.
- **Six independent per-stage gates:** `stage_gates.py` defines `parse_gate`, `recon_gate`, `scrub_gate`, `match_gate`, `package_gate`, `track_gate` — each callable standalone, each reporting pass on the spine run's artifacts.
- **Gate independence proven:** `test_stage_gates.py` feeds a deliberately broken stage output and asserts ONLY that stage's gate fails (req 16 / T-10-67 tamper mitigation).
- **Acceptance trail is synthetic-only** (10-03 fixtures, no real PII — T-10-68) and **auditable** (the green automated suite + the tracked manual sweep — T-10-69).

## Task Commits

Each task was committed atomically (TDD):

1. **Task 1: Five selling-state automated assertions (worker + API)** — `df9dd23` (test)
2. **Task 2: E2E spine run + six independent per-stage gates** — `2d69515` (test)
3. **Task 3: Final manual selling-state sweep** — DEFERRED — NOT failed (no commit; tracked in `10-MANUAL-VERIFY-DEFERRED.md`)

**Plan metadata:** this SUMMARY + the deferred-sweep tracker entry (docs commit)

_Note: Tasks 1-2 are TDD test-authoring tasks; the assertions exercise behavior shipped in 10-07/10-09/10-11/10-13/10-14._

## Files Created/Modified

- `underwriting-system/code/backend/tests/test_selling_states.py` — worker-owned selling states (recon failure with math, fraud flag)
- `underwriting-system/code/api/test/selling-states.e2e-spec.ts` — API-owned selling states (disqualification, dup-guard, multi-offer)
- `underwriting-system/code/backend/tests/test_e2e_spine.py` — the full fixture flow + the six-gate assertions + the @pytest.mark.integration real-parser variant for 10-19
- `underwriting-system/code/backend/tests/gates/stage_gates.py` — the six independent per-stage pass/fail gate functions
- `underwriting-system/code/backend/tests/gates/__init__.py` — gates package
- `underwriting-system/code/backend/tests/test_stage_gates.py` — the gate-independence test (broken stage fails only its own gate)

## Decisions Made

- **Manual selling-state sweep DEFERRED — NOT failed.** Per founder directive (2026-06-12), Phase-10 blocking human-verify checkpoints batch into one global manual-verify sweep at end of buildout. Task 3 (the SPEC-mandated visual confirmation of the 5 selling states) is deferred there, tracked in `10-MANUAL-VERIFY-DEFERRED.md`. Consistent with 10-15's deferral this same session. The 5 states render on the SAME screens 10-15 built, so the two deferred sweeps combine into ONE visual pass.
- **Real-parser variant carried to 10-19.** The full-stack opendataloader/Java parser run is marked `@pytest.mark.integration` so the acceptance spine stays fast and Java-free; it runs in the 10-19 worker image.

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered

None. The full backend suite reports **102 passed**; the API e2e selling-state spec reports **3 passed**; zero cross-tenant row leak; root `pnpm-lock.yaml` blob `054afc8` unchanged (CLAUDE.md pnpm-only honored — no workspace-importer clobber).

## Manual Verification Deferred

Task 3 (`checkpoint:human-verify`, gate=blocking) — the final manual sweep confirming all five selling states render visually (req 15; 10-VALIDATION manual-only) — is **DEFERRED — NOT failed** to the batched Phase-10 global manual-verify sweep (founder choice 2026-06-12). Full checklist + automated evidence in [`10-MANUAL-VERIFY-DEFERRED.md`](./10-MANUAL-VERIFY-DEFERRED.md). The plan is **complete on automated evidence** (req 15/16 automated half fully green); only the human visual sign-off is deferred.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- The Phase-10 spine has an auditable, synthetic-only acceptance gate: 5 automated selling-state tests + the e2e spine + 6 independent per-stage gates, all green.
- 10-19 picks up the `@pytest.mark.integration` real-parser variant (full opendataloader/Java stack) in the worker image.
- Blocker to the demo done-state: the batched global manual-verify sweep must sign off the combined 10-15 pixel-fidelity + 10-16 selling-state visual pass before Phase 10 is fully closed.

## TDD Gate Compliance

Tasks 1-2 are TDD test-authoring tasks; the `test(...)` commits (`df9dd23`, `2d69515`) assert behavior shipped in earlier waves (10-07/10-09/10-11/10-13/10-14), so no separate `feat(...)` gate is expected within this plan — the implementation under test predates this acceptance gate by design (this plan IS the acceptance gate).

---
*Phase: 10-mca-parser*
*Completed: 2026-06-12*
