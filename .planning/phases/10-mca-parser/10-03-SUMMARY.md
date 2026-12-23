---
phase: 10-mca-parser
plan: 03
subsystem: testing
tags: [pytest, vitest, fixtures, synthetic-data, ofx, mca, reconciliation, seed-data, react, python]

# Dependency graph
requires:
  - phase: 10-01
    provides: backend pytest scaffold (uv venv, pyproject, tests/), frontend vitest scaffold (standalone lockfile, src/test/setup.ts), FE App shell with 10 screen stubs
  - phase: 10-02
    provides: Prisma schema (19 models) + SQLAlchemy mirror (app/db/models.py) defining the canonical OFX/STMTTRN Statement + Transaction + FunderSignature shapes
provides:
  - Five synthetic selling-state corpora (recon_failure, fraud_flag, disqualification, duplicate_guard, multi_offer) each engineered to one anchor state (SPEC req 15)
  - Canonical OFX/STMTTRN-shaped synthetic statement builders (clean PASS, May injected-discrepancy delta -1250.00, scanned stand-in, unparseable sentinel)
  - e2e fixture merchant + 3 statements for the spine end-to-end run (SPEC req 16)
  - two-org tenant seed for the cross-tenant isolation test (SPEC req 1)
  - synthetic test-only funder-signature starter dictionary (D-15, fingerprint on ach_company_id + name_pattern + cadence, never amount)
  - FE customizable seed file (seedData.ts) mirroring live API shapes for the data-bearing parts of all 10 screens (D-01)
  - synthetic-data PII lint guard (test_fixtures_shape.py) failing on real-SSN / real-account-number patterns
affects: [10-04, 10-05, 10-06, 10-07, 10-08, 10-10, 10-15, 10-16]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Centralized synthetic fixtures: one source of truth under tests/fixtures/ exposed as pytest fixtures via conftest.py"
    - "Selling-state corpus dict keyed by anchor state, each carrying expected outcomes for downstream assertions"
    - "FE seed file mirrors live API response shapes so the 10-15 swap to live is a source change, not a shape change (D-01)"
    - "Synthetic-data lint: a test walks every fixture string and fails on real-PII patterns (D-23 backstop)"

key-files:
  created:
    - "underwriting-system/code/backend/tests/fixtures/__init__.py"
    - "underwriting-system/code/backend/tests/fixtures/synthetic_statements.py"
    - "underwriting-system/code/backend/tests/fixtures/selling_states.py"
    - "underwriting-system/code/backend/tests/fixtures/funder_signatures.py"
    - "underwriting-system/code/backend/tests/conftest.py"
    - "underwriting-system/code/backend/tests/test_fixtures_shape.py"
    - "underwriting-system/code/frontend/src/seed/seedData.ts"
    - "underwriting-system/code/frontend/src/seed/seedData.test.ts"
  modified: []

key-decisions:
  - "Verify commands run via uv (uv run pytest) and pnpm exec vitest run, not bare `python` (broken Windows Store alias) or watch-mode `vitest`"
  - "Statement-builder pytest fixtures named with a _data suffix (clean_statement_data, etc.) to avoid shadowing the imported builder functions; the underlying data is still surfaced as fixtures"
  - "Synthetic placeholder EINs use the NN-NNNNNNN form (00-0000001) which by construction cannot match the real-SSN regex NNN-NN-NNNN"
  - "Synthetic 10-digit ACH company IDs are allow-listed in the account-number lint (they are intentional NACHA-style fingerprints, D-15)"
  - "Best-offer = lowest total payback (amount * factor); Basalt Cove 50k*1.28=64,000 is the emphasized row"

patterns-established:
  - "Pattern 1: tests/fixtures/ holds the synthetic corpora; conftest.py adapts them into pytest fixtures consumed by later worker plans"
  - "Pattern 2: each selling-state payload carries an `expected` block so 10-04/10-06/10-07/10-10 assert against authored expectations, not re-derived values"
  - "Pattern 3: FE seedData.ts is the single typed seed source for the D-01 hybrid build; data-bearing screens read it first, then swap to live in 10-15"

requirements-completed: ["Req 15", "Req 16", "Req 13"]

# Metrics
duration: 32min
completed: 2026-06-12
---

# Phase 10 Plan 03: Synthetic Acceptance Fixtures Summary

**Five synthetic selling-state corpora (recon failure with -1250.00 math, PDF-metadata fraud flag, plain-English disqualification, duplicate-submission lock, multi-offer comparison) plus the e2e merchant, two-org tenant seed, test-only funder-signature dictionary, and the D-01 FE seed file — all synthetic, test-only, with a PII lint guard.**

## Performance

- **Duration:** ~32 min
- **Started:** 2026-06-12T14:46:00Z (Wed Jun 12, 10:46 AM EDT)
- **Completed:** 2026-06-12T15:18:00Z (Wed Jun 12, 11:18 AM EDT)
- **Tasks:** 2
- **Files modified:** 8 created

## Accomplishments

- Authored the five SPEC req-15 selling-state corpora as a single `SELLING_STATES` dict, each engineered to exactly one anchor state and carrying an `expected` block for downstream assertions:
  - **recon_failure** — the May injected-discrepancy statement; computed 39,868.07 vs stated 41,118.07 -> delta exactly **-1,250.00** (math visible, req 6 / selling-state (a))
  - **fraud_flag** — PDF metadata `producer 'PDF Editor 6.1'` + `modified_after_statement_date` -> `pdf_metadata_modified`
  - **disqualification** — merchant monthly revenue 61,200 below a lender 75,000 floor -> "Monthly revenue below $75k minimum"
  - **duplicate_guard** — a prior send dated 5/22 inside a 30-day window -> locked, unlock 6/21
  - **multi_offer** — three offers (45k/1.32/8mo/daily, 50k/1.28/10mo/weekly, 40k/1.35/6mo/daily) compared side by side
- Built canonical OFX/STMTTRN-shaped synthetic statement builders matching the 10-02 SQLAlchemy `Statement`/`Transaction` columns: `clean_statement` (March/April, recon PASS), `injected_discrepancy_statement` (May, FAIL), `scanned_statement` (is_scanned stand-in for Tier-0 routing), and an `unparseable_marker` sentinel for the Needs-Attention path (req 7).
- Added the `e2e_merchant` (merchant + 3 statements, two PASS one FAIL) and `two_org_seed` (org A + org B, one deal each) pytest fixtures for the spine e2e (req 16) and cross-tenant isolation test (req 1).
- Authored the synthetic, test-only funder-signature starter dictionary (5 fictional funders) fingerprinted on `ach_company_id` + `name_pattern` + `cadence`, never amount (D-15), every entry `test_only=True`.
- Added `test_fixtures_shape.py`: a synthetic-data PII lint that walks every fixture string and fails on a real-SSN pattern or a real-looking account-number digit run, plus shape assertions for the 5 states and the -1,250.00 delta (18 tests).
- Authored the D-01 FE seed file (`seedData.ts`): typed exported seed objects mirroring live API response shapes for the data-bearing parts of all 10 screens, with every scrub metric carrying a `howCalculated` inputs layer (explanation invariant, req 8/13), plus `seedData.test.ts` (11 vitest tests) asserting the exports, all 7 status chips, and the -1,250.00 May variance.

## Task Commits

Each task was committed atomically:

1. **Task 1: pytest fixtures — synthetic statements + 5 selling-states + e2e merchant + two-org + funder signatures** - `5e42075` (test)
2. **Task 2: FE customizable seed file (D-01)** - `3c20eea` (feat)

**Plan metadata:** committed by the orchestrator (STATE.md/ROADMAP.md owned upstream; this executor wrote SUMMARY only).

## Files Created/Modified

- `underwriting-system/code/backend/tests/fixtures/synthetic_statements.py` - canonical OFX/STMTTRN-shaped statement builders + recon helpers; the May -1,250.00 fixture
- `underwriting-system/code/backend/tests/fixtures/selling_states.py` - the 5 anchor-state corpora as `SELLING_STATES`
- `underwriting-system/code/backend/tests/fixtures/funder_signatures.py` - synthetic test-only funder-signature starter dict (D-15)
- `underwriting-system/code/backend/tests/fixtures/__init__.py` - package doc + synthetic/test-only contract
- `underwriting-system/code/backend/tests/conftest.py` - pytest fixtures (clean/injected/scanned statement data, two_org_seed, e2e_merchant, funder_signatures, selling_states)
- `underwriting-system/code/backend/tests/test_fixtures_shape.py` - PII lint + shape/state assertions (18 tests)
- `underwriting-system/code/frontend/src/seed/seedData.ts` - the D-01 typed FE seed file for all 10 screens
- `underwriting-system/code/frontend/src/seed/seedData.test.ts` - vitest seed-shape + status-coverage + variance tests (11 tests)

## Decisions Made

- Ran verifies via `uv run pytest` and `pnpm exec vitest run` rather than the plan's literal `python -m pytest` / `pnpm test -- --run`: bare `python` is the broken Windows Store alias (environment note), and `pnpm test` resolves to watch-mode `vitest` which hangs; `vitest run` is the deterministic single-run equivalent. Same assertions, same green result.
- Named the statement-builder pytest fixtures with a `_data` suffix (`clean_statement_data`, `injected_discrepancy_data`, `scanned_statement_data`) to avoid shadowing the imported builder functions of the same name. The plan's acceptance criterion ("fixtures exposing clean_statement / injected_discrepancy_statement / scanned_statement") is met — the data is surfaced as fixtures; only the fixture identifiers carry the suffix.
- Used synthetic placeholder EINs of the form `00-0000001` (NN-NNNNNNN) so they cannot match the real-SSN regex `\d{3}-\d{2}-\d{4}`, and a masked `XXXXXX4242` account form, keeping the PII lint green by construction.

## Deviations from Plan

None - plan executed exactly as written. (The verify-command tooling substitutions above are environment adaptations, not scope changes: identical assertions, identical green outcome. No Rule 1/2/3 auto-fixes were needed.)

## Issues Encountered

- A first attempt to run the FE smoke test via `pnpm test -- --run` hung because the `test` script is bare `vitest` (watch mode). Switched to `pnpm exec vitest run` for a deterministic single run; both the seed test (11) and the smoke test pass.

## Known Stubs

None that block this plan's goal. By design, `seedData.ts` is the D-01 seed scaffold that the data-bearing screens read FIRST and then swap to the live API in plan 10-15 — this is the intended hybrid-build pattern, not an unresolved stub. The funder-signature dictionary and all fixtures are explicitly synthetic/test-only and MUST NOT carry into Phase 11 (D-15/D-23).

## PII Cleanliness (D-23)

All fixtures are synthetic and fictional. `test_fixtures_shape.py` enforces this as a CI backstop: it walks every string in every fixture corpus and fails on a real-SSN pattern or a real-looking account-number digit run (synthetic 10-digit ACH company IDs are explicitly allow-listed as intentional NACHA-style fingerprints). No real SSNs, EINs, account numbers, names, or MCA funder/lender brand names appear anywhere. The funder list passes a real-brand denylist check.

## Next Phase Readiness

- The SPEC acceptance fixtures (req 15/16) exist as synthetic, test-only data; the canonical statement DATA is consistent with the 10-02 SQLAlchemy model shapes, ready for the 10-05 pydantic canonical TYPE to validate.
- `conftest.py` exposes `e2e_merchant`, `two_org_seed`, `funder_signatures`, and the statement-data fixtures for the recon (10-06), scrub (10-07), matching/cross-tenant (10-04), and spine e2e (10-16) plans to assert against.
- The FE seed file is ready for the data-bearing screens (10-15) to read first, then swap to live API. Root `pnpm-lock.yaml` confirmed unchanged (no FE install occurred).

## Self-Check: PASSED

All 8 created fixture/seed files plus the SUMMARY exist on disk; both task commits (`5e42075`, `3c20eea`) are present in git history. Backend suite green (23 tests via `uv run pytest`), FE suite green (12 tests via `pnpm exec vitest run`), FE typecheck clean (`tsc --noEmit` exit 0), root `pnpm-lock.yaml` unchanged.

---
*Phase: 10-mca-parser*
*Completed: 2026-06-12*
