---
phase: 10-mca-parser
plan: 09
subsystem: api
tags: [python, decimal, scrub-metrics, rapidfuzz, reportlab, sqlalchemy, mca-underwriting]

# Dependency graph
requires:
  - phase: 10-05
    provides: CanonicalStatement/CanonicalTransaction schema + persist_statement (the canonical txns all scrub math reads)
  - phase: 10-07
    provides: reconcile_month + reconcile_and_store (the recon gate the scrub runs after; recon verdicts feed the fraud reconciliation_break flag)
  - phase: 10-03
    provides: synthetic_statements + funder_signatures fixtures + the fraud_flag selling-state metadata
provides:
  - Scrub-metrics engine (true_revenue, ADB, negative_days, nsf_count, deposit_count/consistency, MoM trend) computed from canonical transactions, Decimal end-to-end
  - Explanation layer (req 13) — every metric returns (value, inputs) and persists as a {name, value, inputs} ScrubMetric row
  - Existing-position detection by fingerprint (ACH Company ID / name pattern / cadence, NEVER amount, D-15), persisted as "detected, review" DetectedPosition rows (D-16)
  - Named fraud signals (pdf_metadata_modified, reconciliation_break, font_inconsistency, missing_month)
  - One-page summary-sheet PDF (reportlab) for a scrubbed deal
  - Runner wiring: process_job computes the scrub profile + position detection after reconciliation
affects: [10-11 matching/fit-score, 10-13 submission-package assembly, FE scrub/fraud selling states]

# Tech tracking
tech-stack:
  added: []  # rapidfuzz + reportlab were already pinned in pyproject.toml (10-01)
  patterns:
    - "Each metric is a pure function over canonical txns returning (value, inputs) — the explanation invariant is structural, not a free-text afterthought"
    - "Fingerprint-only position matching: ACH Company ID anchor -> rapidfuzz name pattern (>=90) -> cadence; amount is used ONLY for median payment ESTIMATION, never matching"
    - "Idempotent org-scoped persistence (delete-then-insert) matching the persist_statement / reconcile_and_store convention; caller commits"
    - "Decimals serialized to strings in JSON columns to preserve exactness (same convention as recon_result.inputs)"

key-files:
  created:
    - "underwriting-system/code/backend/app/scrub/metrics.py"
    - "underwriting-system/code/backend/app/scrub/explanation.py"
    - "underwriting-system/code/backend/app/positions/__init__.py"
    - "underwriting-system/code/backend/app/positions/detect.py"
    - "underwriting-system/code/backend/app/fraud/signals.py"
    - "underwriting-system/code/backend/app/reporting/__init__.py"
    - "underwriting-system/code/backend/app/reporting/summary_pdf.py"
    - "underwriting-system/code/backend/tests/test_scrub.py"
    - "underwriting-system/code/backend/tests/test_positions.py"
    - "underwriting-system/code/backend/tests/test_fraud.py"
    - "underwriting-system/code/backend/tests/test_summary_pdf.py"
  modified:
    - "underwriting-system/code/backend/app/jobs/runner.py"
    - "underwriting-system/code/backend/app/scrub/__init__.py"
    - "underwriting-system/code/backend/app/fraud/__init__.py"

key-decisions:
  - "Fraud flags are computed + surfaced (consumed by the summary PDF), not persisted to a new table — the Prisma schema has no fraud table and adding one would be a Rule-4 architectural change deferred to a dedicated plan"
  - "Funder signatures are loaded from the per-org funder_signature DB table in the runner (not the test fixture), keeping the test-only seed (D-15/D-23) out of production code paths"
  - "Per-statement scrub at process_job time; the deal-level cross-month series (consistency / MoM trend) is assembled in 10-11 where all 3 months are present"

patterns-established:
  - "Explanation invariant: a metric is never a bare number — (value, inputs) is the return contract for every scrub function"
  - "Amount-independence: position matching keys only on stable fingerprints; a same-funder different-amount test proves it"
  - "Voice-rule ASCII sanitizer for generated PDFs (no exclamation marks / em dashes / emoji, req 14)"

requirements-completed: ["Req 8", "Req 13"]

# Metrics
duration: ~55min
completed: 2026-06-12
---

# Phase 10 Plan 09: Merchant Scrub Profile Summary

**Decimal scrub-metrics engine (true revenue with rule-attributed exclusions, carry-forward ADB, negative days, NSF, deposit count/consistency, MoM trend) with a per-number explanation layer, fingerprint-only existing-position detection (never amount, D-15), named fraud signals, and a one-page reportlab summary sheet — all wired into the worker runner after reconciliation.**

## Performance

- **Duration:** ~55 min
- **Started:** 2026-06-12T16:05Z (Fri Jun 12, 12:05 PM EDT)
- **Completed:** 2026-06-12T17:00Z (Fri Jun 12, 1:00 PM EDT)
- **Tasks:** 3
- **Files modified:** 14 (11 created, 3 modified)

## Accomplishments

- **Scrub-metrics engine (`app/scrub/metrics.py`)** — pure functions over `list[CanonicalTransaction]`, each returning `(value: Decimal, inputs: dict)`:
  - `true_revenue` sums qualifying credits and strips four named exclusion classes — `transfer` (between own accounts), `mca_advance` (incoming funder proceeds), `return_reversal` (returns / reversals / chargebacks), `windfall` (one-time non-business deposits) — with each excluded deposit attributable to the rule that stripped it (the explainable inputs). Debits are never revenue.
  - `average_daily_balance` carries the prior day's closing balance FORWARD on every calendar day with no transaction (verbatim from the RESEARCH ADB reference); `sum_eod / days`.
  - `negative_days`, `nsf_count` (description tokens: NSF / INSUFFICIENT FUNDS / RETURNED ITEM / OD FEE / OVERDRAFT), `deposit_count`, `deposit_consistency` (Decimal coefficient of variation across the months), `month_over_month_trend` (net change + direction).
- **Explanation layer (`app/scrub/explanation.py`, req 13)** — `MetricRecord {name, value, inputs}` + `as_record` + `build_scrub_records` + `compute_and_store_scrub`. Every derived number persists as a `scrub_metric` row whose `value` carries the headline figure plus a declarative basis line and whose `inputs` carries the full derivation. Decimals serialized to strings so exactness survives the JSON column. Idempotent, org-scoped.
- **Position detection (`app/positions/detect.py`, D-15)** — fingerprint-only matching: exact ACH Company ID (strongest anchor) -> `rapidfuzz.fuzz.partial_ratio(name_pattern, description) >= 90` -> cadence inferred from the debit rhythm. Amount is NEVER a match key; it is used only to ESTIMATE the per-cycle payment (the median of the matched debits) and the monthly burden. Emits `status="detected"` (D-16 detected, review). `detect_and_store_positions` persists org-scoped `detected_position` rows idempotently.
- **Fraud signals (`app/fraud/signals.py`)** — named flags, not a score: `pdf_metadata_modified` (modified-after-statement-date or an editor producer), `reconciliation_break` (any failed recon month, with the delta in the detail), `font_inconsistency` (font metadata variance where the parser surfaces it), `missing_month` (a gap in the consecutive month sequence). Each flag is `{name, detail, severity}`.
- **Summary PDF (`app/reporting/summary_pdf.py`)** — `generate_summary_pdf` renders a single letter page (headline metrics with value + basis, the detected-positions table, the per-month recon verdicts) via reportlab. ASCII sanitizer enforces the voice rules (no exclamation marks / em dashes / emoji, req 14). Verified: 1 page, 0 non-ASCII characters, `%PDF` magic + `%%EOF`.
- **Runner wiring (`app/jobs/runner.py`)** — `process_job` computes + persists the scrub profile and detects + persists positions after the reconciliation gate, loading the org's funder signatures from the `funder_signature` table.

## Task Commits

1. **Pre-flight: deferred-items note** - `0ffcc9d` (docs)
2. **Task 1: Scrub metrics + explanation layer (TDD)** - `d0cbb04` (test, RED) -> `f8273a7` (feat, GREEN)
3. **Task 2: Position detection + fraud signals (TDD)** - `a371757` (test, RED) -> `4349517` (feat, GREEN)
4. **Task 3: Summary-sheet PDF** - `d507b71` (feat)

**Plan metadata:** (this commit) `docs(10-09): complete merchant scrub profile plan`

## Files Created/Modified

- `app/scrub/metrics.py` - Decimal MCA scrub formulas, each returning (value, inputs)
- `app/scrub/explanation.py` - MetricRecord + compute_and_store_scrub (explanation invariant, req 13)
- `app/scrub/__init__.py` - package docstring (was a stub)
- `app/positions/__init__.py` + `app/positions/detect.py` - fingerprint position detection (D-15)
- `app/fraud/signals.py` - named fraud flags
- `app/fraud/__init__.py` - package docstring (was a stub)
- `app/reporting/__init__.py` + `app/reporting/summary_pdf.py` - reportlab summary sheet
- `app/jobs/runner.py` - compute scrub + detect positions after reconciliation
- `tests/test_scrub.py`, `tests/test_positions.py`, `tests/test_fraud.py`, `tests/test_summary_pdf.py` - coverage

## Decisions Made

- **Fraud flags are not persisted to a dedicated table.** The Prisma schema (the single source of DDL truth, D-08) has no fraud table; adding one would be a Rule-4 architectural change. Fraud signals are computed and surfaced (consumed by the summary PDF / downstream selling states); a fraud-storage table, if needed, belongs to a dedicated schema plan. No deviation taken.
- **Funder signatures load from the DB, not the test fixture.** The runner reads the per-org `funder_signature` table so the test-only seed (D-15/D-23) never enters a production code path. The fixture is used only inside the test suite.
- **Per-statement scrub timing.** `process_job` is per-file (one statement). The scrub computes the per-period metrics the moment a statement reconciles; the deal-level cross-month consistency / MoM-trend series (which needs all 3 months) is assembled in the matching plan (10-11). `build_scrub_records` accepts an optional `monthly_revenue` series so 10-11 can recompute the cross-month metrics without changing the engine.

## Deviations from Plan

None - plan executed exactly as written. The scrub formulas are verbatim from the RESEARCH MCA Domain Reference, the explanation invariant and fingerprint-not-amount detection are implemented as the binding locks specify, and all three tasks landed their planned tests green.

## Threat Model Compliance

- **T-10-41 (Tampering — hiding a position by varying the amount):** mitigated. `detect_positions` keys only on ACH Company ID / name pattern / cadence; `test_two_different_amount_debits_from_one_funder_still_match` proves amount-independence.
- **T-10-42 (Repudiation — a metric whose basis cannot be shown):** mitigated. Every metric returns and persists its `inputs`; each excluded deposit is rule-attributed; `test_every_metric_record_has_non_empty_inputs` asserts the invariant.
- **T-10-43 (Info disclosure — real funder lists):** respected. Signatures load from the per-org table (test-only seed in Phase 10); no real brands; production code never imports the fixture.
- **T-10-44 (summary PDF PII):** as planned — the PDF content is structural metrics, not raw account numbers; PII masking is the deferred Phase-11 item.

## Issues Encountered

- **Pre-existing `test_claim.py` failures (out of scope).** 6 failures in `tests/test_claim.py` from the documented shared-DB pollution (32 leftover `parse_job` rows from 10-05). Unrelated to 10-09 (which does not touch `parse_job` / `claim.py`); logged in `deferred-items.md`. All 10-09 DB-touching tests insert + drive their own rows under a unique per-run org and clean up in a `finally`.

## Test Results

`uv run pytest` with `SUS_DATABASE_URL=postgresql://sus:sus@localhost:5434/sus`:
- **90 passed, 6 failed** (the 6 are the pre-existing `test_claim.py` DB-pollution failures, out of scope).
- 10-09 added **30 passing tests** (12 scrub, 9 positions, 7 fraud, 3 summary PDF — the DB-touching scrub/position persist tests run because the SUS DB is up).
- **Row-leak check:** `scrub_metric` = 0, `detected_position` = 0 after the run (my tables leak zero rows). `parse_job` unchanged at 32. The 2 `recon_result` rows are pre-existing 10-07 leftovers (`org_recon_*`), not from this session.

## User Setup Required

None - no external service configuration required. reportlab and rapidfuzz were already pinned in `pyproject.toml`.

## Next Phase Readiness

- **10-11 (matching / fit score):** the scrub records (with the explanation layer) and the detected positions are persisted org-scoped and ready; `build_scrub_records` accepts a cross-month `monthly_revenue` series for the deal-level consistency / MoM-trend recompute.
- **10-13 (submission-package assembly):** `generate_summary_pdf` returns the output path ready to persist to `SubmissionPackage.summaryPath`.
- **No blockers.** The funder-signature table is seeded test-only and must not carry to Phase 11 (D-15/D-23) — already enforced by loading from the per-org table rather than the fixture.

## Self-Check: PASSED

All 11 created files verified present on disk; all 6 task commits (`0ffcc9d`, `d0cbb04`, `f8273a7`, `a371757`, `4349517`, `d507b71`) verified in the git log.

---
*Phase: 10-mca-parser*
*Completed: 2026-06-12*
