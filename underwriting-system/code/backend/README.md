# SUS backend

The Python parse-worker for the Standard Underwriting System: the document-processing pipeline
(classify → parse → normalize → reconcile → scrub → §8 obligations / §10 fraud / §12 capacity)
plus the canonical statement schema. Implemented across Phase 10 + 10.5 (`app/` packages, managed
with **uv**; tests in `tests/`).

## Running

- **The worker** (the DB-backed claim loop) and the rest of the stack: see the centralized run
  guide in [`../README.md`](../README.md) ("Running locally"). In short, from this directory with
  `uv` on PATH and `SUS_DATABASE_URL` exported: `uv run python -m app.main`.
- **The PDF-parser dev tool** (drive the full parse → scrub pipeline on a single synthetic PDF in
  the browser; no DB/API/worker needed): see [`tools/README.md`](tools/README.md) —
  `uv run python tools/devserver.py` then open http://127.0.0.1:5099.
- **Tests:** `uv run pytest` (digital path needs `JAVA_HOME`; run per-file if the shared :5434 DB
  causes cross-suite flakiness).

## Scope (from the product feature list)

- Async per-file processing: queued, parsing, validating, complete, failed.
- Tier 0 classification: digital-native vs scanned detection; bank identification from layout.
- Tier 1 per-bank template parsers: config-driven, add a bank without code changes.
- Tier 2 generic OCR/VLM parser to a canonical statement schema (selected by a benchmark harness).
- Reconciliation gate: beginning + credits − debits vs stated ending balance, $0.01 tolerance, per
  month; pass/fail stored.
- Retry ladder: template failure reroutes to generic; generic failure routes to Needs Attention
  with re-upload or manual-entry fallback.
- Fraud signals: PDF metadata inspection, reconciliation breaks, missing statement months, font
  inconsistency.
- Derived-metrics engine (the "scrub"): true monthly revenue, average daily balance, negative days,
  NSF count, deposit consistency, existing-position detection, with an explanation layer on every
  number.

## Stack and notes

Python + Postgres, multi-tenant. Handles merchant PII and bank-statement data, so it was built
with a security review in the loop. This service never touches funds.
