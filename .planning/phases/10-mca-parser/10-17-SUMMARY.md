---
phase: 10-mca-parser
plan: 17
subsystem: api
tags: [nestjs, prisma, duplicate-detection, dice-coefficient, fuzzy-match, fraud-signals, python, org-scoping]

# Dependency graph
requires:
  - phase: 10-06
    provides: the org-scoped DealsRepository / DealsService / CreateDealDto deal-intake spine
  - phase: 10-09
    provides: the baseline fraud-signal flag set (app/fraud/signals.py — four families)
  - phase: 10-07
    provides: the running-balance recon localization (the break day surfaced in reconciliation_break)
  - phase: 10-16
    provides: the e2e spine passing (the refinement wave builds after the spine)
provides:
  - "EIN-exact + fuzzy business-name duplicate detection against prior org deals (warning, org-scoped)"
  - "POST /deals returns a duplicates[] array; GET /deals/check-duplicate?ein=&name= intake-banner probe"
  - "A dependency-free Sorensen-Dice bigram fuzzy-name matcher (normalizeEin / normalizeName / diceCoefficient)"
  - "Broadened fraud signals: derived modified-after-date, font_elements distribution anomaly, localized recon break day"
affects: [frontend-intake-banner, review-send, fraud-surface]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Dependency-free Sorensen-Dice bigram string-similarity over normalized business names (no fuzzy-match package)"
    - "Org-scoped candidate query (orgId IN the WHERE) for duplicate detection (T-10-70)"
    - "Literal route declared above the :id param route so it is not captured (GET /deals/check-duplicate)"
    - "Element font/size distribution anomaly detection (share-ceiling) for font_inconsistency"

key-files:
  created:
    - "underwriting-system/code/api/src/deals/duplicate-detection.service.ts"
    - "underwriting-system/code/api/test/duplicate-detection.e2e-spec.ts"
    - "underwriting-system/code/backend/tests/test_fraud_breadth.py"
  modified:
    - "underwriting-system/code/api/src/deals/deals.service.ts"
    - "underwriting-system/code/api/src/deals/deals.controller.ts"
    - "underwriting-system/code/api/src/deals/deals.module.ts"
    - "underwriting-system/code/backend/app/fraud/signals.py"

key-decisions:
  - "Fuzzy name match = dependency-free Sorensen-Dice bigram coefficient (threshold 0.82, env-tunable) — honors the standalone-pnpm root-lock invariant; no new dependency added (root lock blob 054afc8 unchanged)"
  - "Duplicate detection is a WARNING surfaced on the create response + a check-duplicate probe, never a hard block (the broker decides)"
  - "font_inconsistency computes an anomalous (font, size) run from the opendataloader per-element distribution (<=10% share, non-dominant); the legacy font_anomaly boolean is kept for back-compat"
  - "modified-after-statement-date is derived from statement_date vs file_modified_date when the explicit boolean is absent"

patterns-established:
  - "Sorensen-Dice bigram similarity as the standard in-repo fuzzy-string approach (avoids a similarity dependency)"
  - "Org-scoped duplicate candidate set (the caller org's prior deals only) — cross-tenant never surfaces (T-10-70)"

requirements-completed: ["Req 4", "Req 8"]

# Metrics
duration: 26min
completed: 2026-06-12
---

# Phase 10 Plan 17: Duplicate Detection + Fraud-Signal Breadth Summary

**EIN-exact + dependency-free Sorensen-Dice fuzzy business-name duplicate detection (org-scoped warning + intake-banner probe), and broadened fraud signals (derived modified-after-date, element-distribution font anomaly, localized recon break day) beyond the single fixture.**

## Performance

- **Duration:** ~26 min
- **Started:** 2026-06-13T02:03:00Z (Wed Jun 12, 10:03 PM EDT)
- **Completed:** 2026-06-13T02:30:00Z (Wed Jun 12, 10:30 PM EDT)
- **Tasks:** 2 (both `type=auto tdd=true`)
- **Files modified:** 7 (3 created, 4 modified)

## Accomplishments
- **Duplicate detection (Task 1):** `DuplicateDetectionService.findDuplicates({orgId, ein, legalName, dba})` returns EIN-exact (normalized) + fuzzy business-name matches against the caller org's PRIOR deals, each carrying `{dealId, legalName, ein, lastSubmitted, matchType, score}`. Wired into `POST /deals` (the response now carries `duplicates[]` for the design-prompt screen-3 warning banner) and a new `GET /deals/check-duplicate?ein=&name=` intake-banner probe. Detection is a WARNING, never a hard block.
- **Org-scoped (T-10-70):** the candidate query carries `orgId` IN the Prisma WHERE — a same-EIN/same-name deal in another tenant is never flagged, proven by the cross-org e2e test (org B's identical EIN+name sees zero of org A's deals; the probe leaks no cross-org existence).
- **Fuzzy-match approach — no new dependency:** a dependency-free Sorensen-Dice bigram coefficient over normalized names (lowercased, punctuation-stripped, entity-suffix-trimmed) at a 0.82 env-tunable threshold. Fires on case/punctuation/"LLC vs L.L.C." variants without flagging unrelated businesses. The repo-root lock blob is UNCHANGED (`054afc833ce724e54e7698483410925c124804b6`).
- **Fraud-signal breadth (Task 2):** `pdf_metadata_modified` now derives modified-after-statement-date from `statement_date` vs `file_modified_date` (when the explicit boolean is absent) and widens the editor-producer token list; `font_inconsistency` computes an anomalous `(font, size)` run from the opendataloader per-element `font_elements` distribution (a pasted-in region) while keeping the legacy `font_anomaly` boolean; `reconciliation_break` localizes and surfaces the running-balance break day (10-07); `missing_month` is confirmed across a year boundary.
- **Tests green:** the api duplicate-detection e2e (5/5) and the python `test_fraud_breadth.py` (16/16) both pass; `deals.e2e`, `test_fraud.py`, and `test_selling_states.py` show no regression; zero net row leak (afterAll cleanup mirrors the existing e2e specs).

## Task Commits

Each task was committed atomically:

1. **Task 1: EIN-exact + fuzzy business-name duplicate detection + warning surface** — `f8c6ff8` (feat)
2. **Task 2: Broaden the fraud-signal set** — `5878ad7` (feat)

_Both tasks are `tdd=true`; in each, the failing test and the implementation that turns it green were committed together as a single feat commit (the test file ships alongside the code it exercises)._

## Files Created/Modified
- `underwriting-system/code/api/src/deals/duplicate-detection.service.ts` (created) — `findDuplicates` + `normalizeEin` / `normalizeName` / `diceCoefficient`; org-scoped EIN-exact + Dice fuzzy-name matching.
- `underwriting-system/code/api/src/deals/deals.service.ts` (modified) — `create` now returns `{...deal, duplicates}`; added `checkDuplicate(user, {ein, name})`.
- `underwriting-system/code/api/src/deals/deals.controller.ts` (modified) — added `GET /deals/check-duplicate` (declared ABOVE the `:id` param route so it is not captured).
- `underwriting-system/code/api/src/deals/deals.module.ts` (modified) — registers + exports `DuplicateDetectionService`.
- `underwriting-system/code/api/test/duplicate-detection.e2e-spec.ts` (created) — EIN match / fuzzy name / clean / check-duplicate probe / cross-org isolation; zero-row-leak cleanup.
- `underwriting-system/code/backend/app/fraud/signals.py` (modified) — broadened all four signal families.
- `underwriting-system/code/backend/tests/test_fraud_breadth.py` (created) — 16 breadth tests across the four families + a fully-clean statement.

## Decisions Made
- **Fuzzy library = dependency-free Sorensen-Dice bigram coefficient** (not an external similarity package, not a raw character-by-character hand-roll). Driven by the project rule: the SUS api is a standalone-pnpm project and a standalone install risks stripping workspace importers from the repo-root `pnpm-lock.yaml`. Dice over normalized bigrams is a standard, well-defined string-similarity algorithm that satisfies the "use a fuzzy approach, not custom Levenshtein" intent while adding zero dependencies. Root lock blob verified unchanged.
- **Duplicate detection surfaced as a warning** (on the create response + a pre-create probe), org-scoped, never a hard block — matches the SPEC ("the broker decides") and design-prompt screen 3.
- **`check-duplicate` route ordering** — declared above `GET :id` so the literal path is not swallowed by the param route (NestJS matches in declaration order).
- **font_inconsistency** moved from a pre-set boolean to an element-distribution computation (share-ceiling heuristic: a non-dominant `(font, size)` combo at <=10% of elements is an anomalous run), with the legacy boolean retained for back-compat.

## Deviations from Plan

None - plan executed exactly as written.

The plan's interface note offered "a JS fuzzy lib (e.g. fast-levenshtein / fuse.js / string-similarity) ... install via pnpm" OR a dependency-free path; the orchestration override and the project-specific rules STRONGLY PREFERRED the dependency-free path to protect the root-lock invariant. The dependency-free Sorensen-Dice implementation was chosen accordingly — this is the plan's stated fallback, not a deviation. No dependency was installed.

## Issues Encountered
None. The sus-db container was healthy on :5434, the `uv run pytest` toolchain ran cleanly, and both test suites went RED then GREEN as expected.

## User Setup Required
None - no external service configuration required.

## Next Phase Readiness
- The duplicate-warning `duplicates[]` payload (on `POST /deals`) and the `GET /deals/check-duplicate` probe are ready for the FE intake-banner wiring (design-prompt screen 3).
- The broadened fraud signals are ready to be consumed by the worker pipeline / deal-flag surface; note that `fraud_signals` is currently exercised by tests only (no worker call site yet) — wiring it into the parse pipeline output is a downstream concern, not in this plan's scope.
- T-10-72 (fuzzy-match cost on a large deal history) is accepted at internal-testing scale; the candidate set is the small org-scoped prior-deal list. Index/limit if volume grows (Phase 11 hardening).

## Self-Check: PASSED

- All 3 created files + the modified `signals.py` + the SUMMARY exist on disk.
- Both task commits (`f8c6ff8`, `5878ad7`) exist in the git log.
- Root lock blob unchanged (`054afc833ce724e54e7698483410925c124804b6`); no dependency added.

---
*Phase: 10-mca-parser*
*Completed: 2026-06-12*
