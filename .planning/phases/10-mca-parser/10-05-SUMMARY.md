---
phase: 10-mca-parser
plan: 05
subsystem: parsing
tags: [opendataloader, pydantic, sqlalchemy, postgres, skip-locked, docling, easyocr, ofx, tier0, subprocess]

# Dependency graph
requires:
  - phase: 10-01
    provides: "Python worker scaffold (uv venv, pyproject pinning opendataloader-pdf[hybrid]/SQLAlchemy/psycopg/pydantic/pdfplumber)"
  - phase: 10-02
    provides: "Prisma-owned SUS schema + SQLAlchemy 2.0 mirror models (ParseJob SKIP-LOCKED queue columns, Statement/Transaction) + session.py (psycopg3, SUS_DATABASE_URL)"
  - phase: 10-03
    provides: "Synthetic statement fixtures (clean/injected-discrepancy/scanned/unparseable) + conftest fixtures"
provides:
  - "CanonicalStatement/CanonicalTransaction/ParseMetadata pydantic schema (OFX/STMTTRN-shaped, signed Decimal amount + sign<->direction validator, req 5)"
  - "Tier-0 classifier (digital vs scanned via extractable-text-layer-with-transaction-content, Pitfall 6)"
  - "opendataloader Tier-2 parse in a per-job subprocess (digital Java core + LOCAL scanned hybrid docling/EasyOCR, D-09/D-10/D-12) + normalize to canonical"
  - "process_job orchestration with idempotent Statement+Transaction upsert keyed on (deal_id, deal_file_id)"
  - "SKIP-LOCKED job claim with visibility timeout + zombie reclaim + ownership-guarded terminal writes (D-07, RESEARCH Pattern 1)"
affects: [10-06, 10-07, 10-16, 10-19]

# Tech tracking
tech-stack:
  added: []  # all deps were pinned in 10-01 pyproject; this plan installed/exercised them
  patterns:
    - "Per-job subprocess parse isolation (Pattern 3 / D-10 — EasyOCR memory-leak mitigation)"
    - "FOR UPDATE SKIP LOCKED claim with visibility-timeout lease + ownership-guarded terminal write (Pattern 1)"
    - "pydantic canonical schema as the validated parse-output contract (req 5)"
    - "Multi-strategy element->canonical normalization (table cells / line / date-boundary)"

key-files:
  created:
    - "underwriting-system/code/backend/app/schema/canonical.py"
    - "underwriting-system/code/backend/app/parsing/tier0.py"
    - "underwriting-system/code/backend/app/parsing/parse.py"
    - "underwriting-system/code/backend/app/parsing/normalize.py"
    - "underwriting-system/code/backend/app/jobs/__init__.py"
    - "underwriting-system/code/backend/app/jobs/claim.py"
    - "underwriting-system/code/backend/app/jobs/runner.py"
    - "underwriting-system/code/backend/tests/test_canonical_schema.py"
    - "underwriting-system/code/backend/tests/test_tier0.py"
    - "underwriting-system/code/backend/tests/test_parsing.py"
    - "underwriting-system/code/backend/tests/test_claim.py"
  modified:
    - "underwriting-system/code/backend/pyproject.toml"

key-decisions:
  - "Scanned path uses --hybrid docling-fast --hybrid-mode full (force backend) — default auto-triage misroutes a full-page image to the Java core (no OCR); proven against the real stack"
  - "ParseMetadata uses pydantic extra=allow (vs extra=forbid elsewhere) — the metering surface is an open bag (ocr backend label, sentinel markers) per req 13"
  - "Normalization has three strategies (table cells, line-based, date-boundary segmentation) because the real Java core emits a statement as one space-joined paragraph with no newlines"
  - "Claim lease default 600s (>= worst-case scanned parse), distinct from the UI 5-min display bound (Pitfall 4)"

patterns-established:
  - "Per-job subprocess for the parse step (Pattern 3); JAVA_HOME forwarded into the child env"
  - "SKIP-LOCKED claim + visibility lease + worker_id ownership guard for at-least-once delivery"
  - "Structured parse/normalize failures (ParseError/NormalizationError) routed to Needs Attention (req 7), never a silent crash"

requirements-completed: ["Req 5", "Req 7", "Req 13"]

# Metrics
duration: 14min
completed: 2026-06-12
---

# Phase 10 Plan 05: Python Parse-Worker Core Summary

**The full worker spine — SKIP-LOCKED DB job claim, OFX/STMTTRN canonical pydantic schema, Tier-0 digital/scanned classifier, and opendataloader Tier-2 parse (digital Java core + LOCAL scanned hybrid docling/EasyOCR) in a per-job subprocess — proven end-to-end against the real Java/OCR stack and the dedicated :5434 Postgres.**

## Performance

- **Duration:** 14 min
- **Started:** 2026-06-12T15:36:46Z (Fri Jun 12, 11:36 AM EDT)
- **Completed:** 2026-06-12T15:50:43Z (Fri Jun 12, 11:50 AM EDT)
- **Tasks:** 3
- **Files created:** 11 (+1 modified)

## Accomplishments

- **Real-stack parse PROVEN both paths.** A generated digital PDF parses through the actual bundled opendataloader Java core (~0.5s) and a rasterized image-only PDF OCRs through the LOCAL `--hybrid docling-fast --hybrid-mode full` docling+EasyOCR backend (~8s warm, ~24s cold w/ model download). Both normalize to a schema-valid `CanonicalStatement` with all 5 transactions and correct OFX signs. No cloud, no LLM (server log: `enrichments=none`, force_ocr=True, device=cpu).
- **SKIP-LOCKED concurrency PROVEN against real :5434 Postgres.** Two concurrent claimers on separate connections get DIFFERENT jobs; an expired-lease zombie is reclaimed (attempts++); a fresh lease is NOT reclaimed; a stale-worker terminal write is a no-op (ownership guard, T-10-23).
- **Canonical OFX/STMTTRN pydantic schema** with signed `Decimal` amount, a redundant-but-explicit `direction` cross-check validator (req 5), and `parse_metadata` carrying the req-13 metering surface.
- **Tier-0 classifier** distinguishing digital from scanned by an extractable-text-layer-WITH-transaction-content check (Pitfall 6), defaulting to scanned when ambiguous; advisory `bank_guess`.
- **Idempotent persist** (`process_job` -> Statement + Transaction upsert keyed on `(deal_id, deal_file_id)`) carrying `org_id` and writing latency/resource_proxy/warnings onto the parse_job row (req 13).

## Task Commits

Each task was committed atomically:

1. **Task 1: Canonical pydantic schema + Tier-0 classifier** (tdd) - `8fea7e1` (feat)
2. **Task 2: opendataloader parse in per-job subprocess + normalize** - `be0792d` (feat)
3. **Task 3: SKIP-LOCKED job claim with visibility timeout + zombie reclaim** (tdd) - `5aa5e10` (feat)

**Plan metadata:** _this commit_ (docs: complete plan)

## Files Created/Modified

- `app/schema/canonical.py` - `CanonicalStatement`/`CanonicalTransaction`/`ParseMetadata` (pydantic 2.x); signed Decimal + sign/direction validator; metering metadata (req 5/13).
- `app/parsing/tier0.py` - `classify(pdf_path)` via pdfplumber (Pitfall-6 text+content check); `classify_text` seam; advisory bank fingerprints.
- `app/parsing/parse.py` - `parse_file(pdf_path, is_scanned)` shells opendataloader-pdf in a fresh subprocess per job (Pattern 3 / D-10); digital = Java core, scanned = LOCAL hybrid docling-fast `--hybrid-mode full`; `ParseError` structured failure; 600s timeout; JAVA_HOME forwarded.
- `app/parsing/normalize.py` - `to_canonical(elements, tier0, metadata)` walks element JSON (table cell / line / date-boundary strategies), OFX sign convention, OCR-tolerant header extraction; `NormalizationError` on zero-txn/missing-header (req 7).
- `app/jobs/claim.py` - `claim`/`mark_complete`/`mark_failed` (RESEARCH Pattern 1 SQL via `text()` + bound params, T-10-21); visibility-timeout lease, zombie reclaim, worker_id ownership guard.
- `app/jobs/runner.py` - `process_job` orchestration; `persist_statement` idempotent upsert keyed on (deal_id, deal_file_id); org_id carried; parse metering recorded.
- `app/jobs/__init__.py` - package docstring.
- `tests/test_canonical_schema.py`, `tests/test_tier0.py`, `tests/test_parsing.py`, `tests/test_claim.py` - unit + monkeypatched-normalize + real-stack `@integration` + real-:5434 DB tests.
- `pyproject.toml` - registered `integration` marker; default `addopts` exclude it.

## Test Results

| Invocation | Result |
|------------|--------|
| `uv run pytest` (no DB env, no Java) | **43 passed, 6 skipped, 2 deselected** (DB tests skip when SUS_DATABASE_URL unset; integration deselected by default) |
| `+ SUS_DATABASE_URL=:5434` | **49 passed** (DB-backed claim tests now run) |
| `+ Java + SUS_HYBRID_URL` , `-m "integration or not integration"` | **51 passed** (incl. the 2 real-stack digital + scanned-OCR integration tests) |

The 6 default "skips" are the DB-backed claim tests guarded on `SUS_DATABASE_URL` (project policy: never unset/never :5432/:5433); they PASS when the env var points at :5434. The 2 "deselected" are the real-stack `@integration` tests (need Java + the hybrid OCR server); both PASS when run with the environment. No skip-with-reason was needed — the scanned/OCR path is fully GREEN on this machine.

## Decisions Made

- **Scanned hybrid uses `--hybrid-mode full`** (see Deviation 4). The plan's interface referenced a `--force-ocr` CLI flag; in opendataloader-pdf 2.4.7 OCR is engaged through the `opendataloader-pdf-hybrid` server (force_ocr is a server flag), and the Java triage must be told to send the image page to the backend.
- **`ParseMetadata` is `extra="allow"`** while the other models are `extra="forbid"` — the metering bag legitimately carries parser-emitted keys (the shared scanned fixture's `ocr` label, the unparseable fixture's `sentinel`).
- **Three normalization strategies** because the real Java core collapses a statement into one space-joined paragraph with no newlines — table-cell and line-based parsing both miss it, so a date-boundary segmenter (header stripped first) was added.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] `ParseMetadata` strict config rejected the shared scanned fixture**
- **Found during:** Task 1 (canonical schema)
- **Issue:** `extra="forbid"` rejected the 10-03 `scanned_statement()` fixture's legitimate `parse_metadata.ocr` key, failing a schema test.
- **Fix:** Set `ParseMetadata` to `extra="allow"` (the metering surface is an open bag per req 13); the other models stay strict.
- **Files modified:** app/schema/canonical.py
- **Verification:** `test_scanned_fixture_validates_and_is_scanned` passes; the named fields stay enforced.
- **Committed in:** `8fea7e1`

**2. [Rule 1 - Bug] Header lines mis-parsed as transactions**
- **Found during:** Task 2 (normalize)
- **Issue:** The statement header line (`Period: 03/01/2026 ... Beginning Balance: 38,412.20 ...`) contains a date + money, so the line/segment parser counted it as a 6th transaction and the zero-transaction guard never fired.
- **Fix:** Added a header-keyword guard in `_line_to_txn` (period/account/balance/statement/page) and `_strip_header_prefix` for the date-boundary strategy.
- **Files modified:** app/parsing/normalize.py
- **Verification:** digital recording yields exactly 5 txns; `test_zero_transactions_raises_normalization_error` and `test_missing_header_raises_normalization_error` pass.
- **Committed in:** `be0792d`

**3. [Rule 1 - Bug] Real Java core emits one newline-free paragraph (no transactions reconstructed)**
- **Found during:** Task 2 (real-stack integration test)
- **Issue:** The bundled opendataloader Java core emits the entire digital statement as a single space-joined `paragraph.content` with NO line breaks, so the line-based fallback (split on `\n`) found zero transactions and raised NormalizationError on a valid statement.
- **Fix:** Added `_segment_by_dates` (Strategy 3) — strip the header prefix, then segment the blob on date-token boundaries, one transaction per segment.
- **Files modified:** app/parsing/normalize.py
- **Verification:** `test_real_opendataloader_digital_parse` (real Java) reconstructs all 5 transactions with correct signs.
- **Committed in:** `be0792d`

**4. [Rule 1 - Bug] Scanned hybrid auto-triage produced empty OCR output**
- **Found during:** Task 2 (real-stack scanned parse)
- **Issue:** `--hybrid docling-fast` in the default `--hybrid-mode auto` routed a full-page-image PDF to the Java core (`Triage: JAVA=1, BACKEND=0`), which emits only an `image` element — the docling/EasyOCR backend was never invoked, yielding empty text.
- **Fix:** Pass `--hybrid-mode full` on the scanned path to force every page to the OCR backend.
- **Files modified:** app/parsing/parse.py
- **Verification:** `test_real_opendataloader_scanned_ocr_parse` — real EasyOCR ran (8s warm), OCR text reconstructed all 5 transactions, `is_scanned=True`.
- **Committed in:** `be0792d`

**5. [Rule 1 - Bug] OCR drops the period-range dash**
- **Found during:** Task 2 (real-stack scanned parse)
- **Issue:** EasyOCR produced `Period: 03/01/2026 03/31/2026` (no dash), so `_PERIOD_RE` (which required `-`/`to`/`through`) failed to extract the period and normalization raised on a valid OCR'd statement.
- **Fix:** Made the period-range separator optional (whitespace-only allowed).
- **Files modified:** app/parsing/normalize.py
- **Verification:** scanned OCR statement normalizes to a valid CanonicalStatement.
- **Committed in:** `be0792d`

**6. [Rule 1 - Bug] tz-naive vs tz-aware comparison in the claim test**
- **Found during:** Task 3 (claim test against :5434)
- **Issue:** Postgres returned `visible_at` tz-naive in this driver config; comparing against a tz-aware `now()` raised TypeError (test-only).
- **Fix:** Added an `_is_future` helper tolerant of both forms.
- **Files modified:** tests/test_claim.py
- **Verification:** all 6 claim tests pass against :5434, no warnings.
- **Committed in:** `5aa5e10`

---

**Total deviations:** 6 auto-fixed (1 blocking, 5 bugs)
**Impact on plan:** All fixes were necessary for the parse/normalize/claim paths to work against the REAL stack and DB. The four normalization/parse bugs (2-5) were only discoverable by running the actual opendataloader binary + OCR, which validates the plan's emphasis on this being the biggest novel-risk surface. No scope creep — every fix is inside the plan's stated file set.

## Issues Encountered

- The opendataloader 2.4.7 OCR architecture differs from the plan's `--force-ocr` interface reference: OCR runs via the separate `opendataloader-pdf-hybrid` FastAPI server (docling+EasyOCR), engaged by `--hybrid docling-fast --hybrid-mode full` from the Java CLI. This is fully LOCAL (no cloud), consistent with D-12. Documented for the 10-19 deploy image (which must run the hybrid server + prefetch EasyOCR/docling models and set `DOCLING_ARTIFACTS_PATH` for offline operation).

## Known Stubs

None. `process_job`/`persist_statement` are fully wired (no mock data sources); the only intentional test seam is `parse_file` (the subprocess boundary), monkeypatched in unit tests and exercised for real in the `@integration` tests.

## Threat Flags

No new security surface beyond the plan's `<threat_model>`. The mitigations for T-10-20 (subprocess isolation + timeout), T-10-21 (bound-param claim SQL), T-10-22 (per-job subprocess), T-10-23 (idempotent upsert + ownership guard), and T-10-24 (LOCAL OCR, no LLM, SmolVLM off) are all implemented and, where testable, proven.

## Next Phase Readiness

- **10-06 (recon):** the `CanonicalStatement` contract + persisted Statement/Transaction rows are ready for the reconciliation gate (the recon math consumes signed amounts + beginning/ending balances).
- **10-07 (Needs Attention):** structured `ParseError`/`NormalizationError` failures are raised (not swallowed) for the failure-routing layer to catch.
- **10-19 (deploy):** the worker image must install Java 21+, run `opendataloader-pdf-hybrid`, prefetch docling/EasyOCR models, set `DOCLING_ARTIFACTS_PATH`, and provision >=4 GB (EasyOCR). `SUS_HYBRID_URL` and `SUS_PARSE_TIMEOUT_S` are env-overridable.
- **Concern (none blocking):** `process_job` has no dedicated DB integration test in this plan (the persist path is unit-covered for shape + idempotency logic, and its building blocks — claim, parse, normalize — are each proven). A full claim->process->mark-complete e2e against :5434 is a natural addition in 10-16 (the spine e2e).

## Self-Check: PASSED

All 11 created files verified present on disk; all 3 task commits (`8fea7e1`, `be0792d`, `5aa5e10`) verified in git log.

---
*Phase: 10-mca-parser*
*Completed: 2026-06-12*
