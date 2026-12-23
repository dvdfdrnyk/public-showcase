---
phase: 10-mca-parser
plan: 07
subsystem: parsing
tags: [reconciliation, decimal, ofx, retry-ladder, needs-attention, sqlalchemy, postgres, tdd]

# Dependency graph
requires:
  - phase: 10-05
    provides: worker runner.process_job, claim.py SKIP-LOCKED + visibility timeout, CanonicalStatement/Transaction schema, parse/normalize structured errors
  - phase: 10-03
    provides: synthetic canonical fixtures (clean PASS, injected-discrepancy FAIL -1250.00, unparseable_marker)
  - phase: 10-02
    provides: Prisma ReconResult + ParseJob models (status column)
provides:
  - Per-month reconciliation gate at $0.01 (opening + credits - debits vs stated closing), Decimal end-to-end, with explanation-layer inputs
  - Daily running-balance recompute + first-divergent-day localization (mid-month break)
  - ReconResult persistence wired into the worker runner (org-scoped, idempotent)
  - Graceful parse-failure retry ladder -> recoverable Needs-Attention / manual-entry terminal state
  - run_job orchestrator with a terminal-state invariant (never silent, never lingering in_progress)
  - mark_needs_attention terminal writer (recoverable, ownership-guarded, records metering on the failure path)
affects: [10-08, 10-09, 10-15, 10-16, scrub, fraud-signals, frontend-deal-detail]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Reconciliation as the sole correctness gate (D-09 — no per-element confidence; the numbers adding up is the only trust signal)"
    - "Explanation-layer invariant: every derived number returns its {opening, credits, debits} inputs (req 13)"
    - "Graceful failure ladder: every parse attempt resolves to a TERMINAL, visible, recoverable state (complete | needs_attention | failed)"
    - "Pluggable template tier: Tier-1 is a documented passthrough to the Tier-2 generic path (D-11), structured so a future template stage slots in without reworking the ladder"
    - "Terminal-state invariant in run_job: any exception (incl. unexpected) is caught and routed to a recoverable terminal state — never an escaping crash or an infinite spinner"

key-files:
  created:
    - "underwriting-system/code/backend/app/reconciliation/reconcile.py"
    - "underwriting-system/code/backend/app/reconciliation/running_balance.py"
    - "underwriting-system/code/backend/app/jobs/failure_ladder.py"
    - "underwriting-system/code/backend/tests/test_reconciliation.py"
    - "underwriting-system/code/backend/tests/test_retry_ladder.py"
  modified:
    - "underwriting-system/code/backend/app/jobs/runner.py"
    - "underwriting-system/code/backend/app/jobs/claim.py"
    - "underwriting-system/code/backend/app/reconciliation/__init__.py"
    - "underwriting-system/code/api/prisma/schema.prisma"

key-decisions:
  - "needs_attention is a NEW terminal parse_job state, distinct from the unrecoverable failed — parse_job.status stays a free String in Prisma so no DDL migration is needed"
  - "Recon inputs persisted as stringified Decimals in the JSON column to preserve exactness (no float coercion through JSON)"
  - "run_job is the new orchestration entry point; process_job keeps its raise-on-structured-failure contract and now returns a JobResult (recon verdict + metering) so the ladder needs no re-query"

patterns-established:
  - "Pattern: reconcile_month returns a verdict dict with an inputs explanation block; the runner persists it as a ReconResult and the ladder routes on passed"
  - "Pattern: DB-touching tests insert + drive their OWN rows by id under a unique org and never depend on global claim() ordering (robust against shared-DB pollution)"

requirements-completed: ["Req 6", "Req 7"]

# Metrics
duration: 9min
completed: 2026-06-12
---

# Phase 10 Plan 07: Reconciliation Gate + Graceful Failure Ladder Summary

**Per-month reconciliation at $0.01 (Decimal, explanation-layer inputs) as the SPEC correctness backstop, plus a graceful parse-failure ladder that routes every failure to a recoverable Needs-Attention / manual-entry terminal state — never silent, never an infinite spinner.**

## Performance

- **Duration:** 9 min
- **Started:** 2026-06-12T16:15:44Z
- **Completed:** 2026-06-12T16:25:01Z
- **Tasks:** 2 (both TDD)
- **Files modified:** 9 (5 created, 4 modified)

## Accomplishments

- **Reconciliation gate (req 6):** `reconcile_month(opening, stated_closing, txns)` computes `opening + credits − debits` vs the stated closing at an inclusive `$0.01` tolerance, Decimal end-to-end. The clean fixture (March/April) reconciles **PASS**; the injected-discrepancy fixture (May) reconciles **FAIL with delta exactly −1250.00** (computed 39,868.07 vs stated 41,118.07). Returns an `inputs` block `{opening, credits, debits}` for the explanation layer (req 13).
- **Running-balance recompute (req 6):** `recompute_running` carries the balance forward day-by-day and localizes the FIRST day a printed running balance diverges (a mid-month extraction break), or reports `first_break=None` when clean.
- **Runner wiring:** `reconcile_and_store` persists a per-statement `ReconResult` row (org-scoped, idempotent), called from `process_job` right after the statement is persisted. A FAIL is the signal that routes the deal toward Needs Attention.
- **Graceful failure ladder (req 7):** `route_outcome` maps a structured `ParseAttempt` to a TERMINAL `Outcome` — template-miss is a passthrough to the generic path (D-11); generic-path failure → `needs_attention` + `manual_entry_available`; parsed-but-recon-failed → `needs_attention` (delta surfaced). No synthetic confidence score is ever fabricated (D-09).
- **Terminal-state invariant:** `run_job` wraps the whole parse→normalize→reconcile sequence; any failure (including an unexpected exception) is caught and routed to a recoverable terminal state via the new `mark_needs_attention` writer, which records `latency_ms`/`resource_proxy`/a structured `warnings` reason even on the failure path (req 13). The job is never left `in_progress`; the 10-05 visibility-timeout backstop holds the 5-minute bound.

## Task Commits

Each task was committed atomically (TDD: test → feat):

1. **Task 1: Per-month reconciliation + running-balance** — `9bd2bcd` (test, RED) → `fb440bd` (feat, GREEN)
2. **Task 2: Graceful parse-failure retry ladder** — `ee76064` (test, RED) → `db9905b` (feat, GREEN)

**Plan metadata:** (this commit) — docs: complete 10-07 plan

_No REFACTOR commits were needed — both GREEN implementations were clean._

## Files Created/Modified

- `app/reconciliation/reconcile.py` (created) — `reconcile_month` $0.01 gate + `inputs` explanation block; `TOLERANCE = Decimal("0.01")`.
- `app/reconciliation/running_balance.py` (created) — `recompute_running` carry-forward + first-divergent-day localization.
- `app/jobs/failure_ladder.py` (created) — `route_outcome` ladder, `ParseAttempt`/`Outcome` dataclasses, terminal-state constants; no `confidence` field (D-09).
- `tests/test_reconciliation.py` (created) — 9 tests: PASS/FAIL fixtures, −1250.00 delta, inputs, Decimal-only, $0.01 boundary, running-balance localization, DB persistence of ReconResult.
- `tests/test_retry_ladder.py` (created) — 8 tests: each ladder rung, always-terminal, no-confidence, unparseable fixture, run_job terminal-state invariant.
- `app/jobs/runner.py` (modified) — added `reconcile_and_store`, `JobResult`, `run_job`, `_write_terminal`; `process_job` now returns `JobResult`.
- `app/jobs/claim.py` (modified) — added `mark_needs_attention` (recoverable terminal writer, ownership-guarded, records metering); clarified `mark_failed` as the unrecoverable path.
- `app/reconciliation/__init__.py` (modified) — module docstring + public re-exports (was a stub).
- `api/prisma/schema.prisma` (modified) — documented the `needs_attention` status value (comment-only; `status` is a free String, no migration).

## Decisions Made

- **`needs_attention` is a new terminal state, distinct from `failed`.** `failed` is reserved for an unrecoverable internal/infra fault; a parse/normalize/recon failure the broker CAN recover from (re-upload or manual entry) goes to `needs_attention`. Since `parse_job.status` is a free `String` in Prisma (not an enum), adding the value needs no DDL migration — the schema comment was updated to document it.
- **Recon `inputs` persisted as stringified Decimals** in the JSON column so the explanation values survive JSON round-trips without float coercion.
- **`run_job` is the orchestration entry point**; `process_job` keeps its documented raise-on-structured-failure contract and now returns a `JobResult` (recon verdict + metering) so `run_job` drives the ladder without a re-query.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Added `mark_needs_attention` terminal writer to claim.py**
- **Found during:** Task 2 (retry ladder)
- **Issue:** The plan requires routing to a `needs_attention` parse_job state, but `claim.py` only had `mark_complete`/`mark_failed` (the latter writes `failed`). There was no terminal writer for the recoverable state the ladder produces.
- **Fix:** Added `mark_needs_attention` (ownership-guarded, records `latency_ms`/`resource_proxy`/`warnings` even on the failure path, req 13 metering) and an accompanying `_MARK_NEEDS_ATTENTION_SQL`. Clarified `mark_failed`'s docstring as the unrecoverable path.
- **Files modified:** `app/jobs/claim.py`
- **Verification:** `test_run_job_leaves_no_in_progress_on_parse_failure` asserts the job lands in a terminal recoverable state with metering recorded.
- **Committed in:** `db9905b` (Task 2 commit)

**2. [Rule 3 - Blocking] Documented `needs_attention` in the Prisma schema (DDL source of truth)**
- **Found during:** Task 2 (retry ladder)
- **Issue:** The Prisma `parse_job.status` comment listed only `queued | in_progress | complete | failed` — stale once `needs_attention` became a valid terminal value. Prisma is the single DDL source of truth (D-08), so its docs must stay accurate.
- **Fix:** Updated the inline status comment to include `needs_attention` and note that `status` is a free String (no migration required). Comment-only — no schema-structure change; the schema-drift test still passes.
- **Files modified:** `api/prisma/schema.prisma`
- **Verification:** `tests/test_schema_drift.py` passes (4/4).
- **Committed in:** `db9905b` (Task 2 commit)

**3. [Rule 1 - Bug] Fixed a test that read a staged ReconResult before flushing**
- **Found during:** Task 1 (reconciliation DB test)
- **Issue:** `reconcile_and_store` correctly STAGES the write for the caller to commit (matching `persist_statement`'s contract), but the test's raw `text()` SELECT did not trigger ORM autoflush for the staged row, so the SELECT saw `None`.
- **Fix:** Added `session.flush()` before the SELECT in the test (the implementation contract is correct and was left unchanged).
- **Files modified:** `tests/test_reconciliation.py`
- **Verification:** `test_runner_persists_recon_result_for_a_statement` passes.
- **Committed in:** `fb440bd` (Task 1 commit)

---

**Total deviations:** 3 auto-fixed (2 blocking, 1 bug). All necessary to satisfy req 7's terminal-state routing and to keep the DDL docs accurate. No scope creep.

## Intentional Design Notes (NOT stubs)

- **Tier-1 template tier is a documented passthrough.** Per D-11 the spine has ONLY the Tier-2 generic path (per-bank templates are a later wave). `ParseAttempt.template_failed` is recorded but does not decide the outcome; control falls straight through to the generic path. The ladder is structured as a pluggable stage so a future template tier slots in without rework. This is the plan's explicit instruction, not an unfinished stub.

## Issues Encountered

- **Pre-existing `test_claim.py` failures (out of scope — logged, not fixed).** The dedicated SUS Postgres on :5434 carries ~28 leftover `parse_job` rows from a prior session's run (all `org_aaaa1111`, created during the 10-05 era). Because `claim()` orders by `created_at` globally (correct production behavior), it leases one of those stale rows instead of a test's freshly-inserted row, so 2–6 of the `test_claim.py` tests fail flakily depending on leftover-row state. This is **pre-existing pollution in a shared live DB, not caused by 10-07** — verified that 10-07's own tests leak ZERO rows. Logged to `.planning/phases/10-mca-parser/deferred-items.md` for a 10-05 follow-up or test-hygiene pass. All 10-07 tests (9 recon + 8 ladder) and the schema-drift test (4) pass green.

## Test Results

`uv run pytest tests/test_reconciliation.py tests/test_retry_ladder.py tests/test_schema_drift.py` → **21 passed** (9 recon + 8 ladder + 4 schema-drift), run with `SUS_DATABASE_URL=postgresql://sus:sus@localhost:5434/sus`.

Full-suite note: the only failures in `uv run pytest` are the pre-existing `test_claim.py` shared-DB-pollution failures described above (2–6, flaky on leftover state) — no new failures introduced. No Java was needed (recon/ladder tests operate on canonical fixtures + structured attempts, not the real opendataloader parse).

## User Setup Required

None — no external service configuration required.

## Next Phase Readiness

- The reconciliation correctness gate (req 6) and the graceful failure ladder (req 7) are in place; recon-failure (selling-state (a), the −1250.00 math-visible case) and the Needs-Attention/manual-entry path are ready for the API/FE surface (10-08 / 10-15) and the spine e2e (10-16).
- `ReconResult` rows carry `{computed_closing, stated_closing, delta, passed, inputs}` for the explanation layer; the parse_job `needs_attention` terminal state + structured `warnings` reason are ready to drive the Needs-Attention queue UI.
- Concern: the pre-existing `test_claim.py` shared-DB pollution should be cleaned up (deferred item) before the claim suite is relied on in CI.

---
*Phase: 10-mca-parser*
*Completed: 2026-06-12*

## Self-Check: PASSED

All 5 created source/test files verified present on disk; all 4 task commit hashes
(`9bd2bcd`, `fb440bd`, `ee76064`, `db9905b`) verified in git history.
