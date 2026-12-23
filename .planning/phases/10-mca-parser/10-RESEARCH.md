# Phase 10: Standard Underwriting System (SUS) - Research

**Researched:** 2026-06-12
**Domain:** Local document-parsing pipeline (digital + scanned bank statements), MCA underwriting domain math, DB-backed job-queue bridge between NestJS and a Python parse-worker
**Confidence:** HIGH (the load-bearing D-12 gate and MCA math are multi-source verified; a few agent's-discretion items are MEDIUM)

> **Research type:** Narrow, de-risking. Phase 10's architecture is already decided across D-01..D-23. This document resolves the genuine open unknowns and verifies the load-bearing assumptions. It does NOT re-open locked decisions.

---

## Summary

The single highest-value finding: **opendataloader-pdf's hybrid OCR mode runs 100% locally — verified across the official README/FAQ and three independent sources.** The "AI backend" is **docling** (IBM's open-source, fully-offline document parser) invoked as `--hybrid docling-fast`, with **EasyOCR** as the default OCR engine, running on CPU with no GPU and no network calls at parse time. The chart-description vision model is **SmolVLM (256M)**, a tiny local model that is opt-in (`--enrich-picture-description`) and which this phase will not enable. **The D-12 gate resolves to LOCAL** — the scanned path can use opendataloader-hybrid directly without violating the no-external-LLM lock, and the Tesseract fallback (D-10) becomes a tertiary safety net rather than the primary scanned path.

The second-most-important finding corrects an open question inside D-08: **prisma-client-py is deprecated** (the repo archived it April 2025; it has no Prisma 6/7 support and the maintainer stopped work). Since the repo's NestJS side uses Prisma 7.8.0 for migrations, the Python worker MUST NOT use prisma-client-py. The SOTA recommendation is **SQLAlchemy 2.0 with hand-maintained models against the Prisma-owned schema** — Prisma owns all DDL/migrations; the Python worker only reads/writes existing tables and never migrates.

The MCA scrub math is well-established and unambiguous, and the OFX/STMTTRN schema is the de-facto transaction ontology to mirror for the canonical schema. The DB-job-table bridge uses `SELECT ... FOR UPDATE SKIP LOCKED` (confirmed in current Postgres official docs as the queue-table primitive) — at Phase 10's single-worker scale the only real risks are the visibility-timeout/zombie-job pattern and at-least-once idempotency, not the MVCC-bloat concerns that bite high-throughput queues.

**Primary recommendation:** Build the scanned path on opendataloader-hybrid (docling-fast + EasyOCR, fully local); keep Tesseract as a tertiary fallback only; bridge NestJS↔Python over a Postgres job table with `FOR UPDATE SKIP LOCKED` + a visibility timeout; let the Python worker invoke parsing per-job in an isolated subprocess (sidesteps the documented EasyOCR memory leak and the 4GB-RAM footprint); use SQLAlchemy 2.0 hand-kept models (never prisma-client-py); mirror the OFX/STMTTRN transaction shape in the canonical schema.

---

## D-12 Gate Resolution

**VERDICT: LOCAL.** opendataloader-pdf hybrid OCR runs fully on-machine, offline, with no external/cloud calls. This does NOT bump the no-external-LLM lock. The scanned path is cleared to use opendataloader-hybrid directly.

### Evidence (multi-source)

| Claim | Source | Confidence |
|-------|--------|------------|
| "OpenDataLoader runs 100% locally. No API calls, no data transmission - your documents never leave your environment. The hybrid mode backend also runs locally on your machine." | Official README/FAQ, quoted verbatim | HIGH [CITED: github.com/opendataloader-project/opendataloader-pdf] |
| The hybrid "AI backend" is **docling** (IBM open-source local doc parser), invoked `opendataloader-pdf --hybrid docling-fast …` | Official docs + multiple tutorials | HIGH [CITED: opendataloader.org/docs/hybrid-mode] |
| Default OCR engine under docling is **EasyOCR** (CPU, 80+ languages via `--ocr-lang`) | docling + tutorial sources | HIGH [CITED: dev.to docling RapidOCR article; opendataloader hybrid docs] |
| docling "is not using any remote service and can run in completely isolated air-gapped environments" — models downloaded once, then offline | docling official advanced-options docs | HIGH [CITED: docling-project.github.io/docling/usage/advanced_options] |
| OCR pipeline "runs locally on CPU without GPU"; table accuracy 0.489 → 0.928 in hybrid | opendataloader docs + press release | HIGH |
| Chart enrichment uses **SmolVLM (256M)** — a tiny LOCAL vision model, opt-in via `--enrich-picture-description` (NOT enabled by default, NOT used in this phase) | Official README | HIGH |
| **No per-element confidence scores** (confirms D-09) | Official docs — no confidence field in element JSON | HIGH |

### What the parser exposes for DIGITAL PDFs

Per-element JSON with: `type` (heading, paragraph, **table**, list, image, caption, formula), `id`, `page number`, **bounding box** `[left, bottom, right, top]` in PDF points, heading level, font, font size, text color, and `content`. **Reading order** is computed via the XY-Cut++ algorithm (handles multi-column layouts). Output formats: JSON, Markdown, HTML, annotated PDF, plain text. License: **Apache-2.0** (v2.0+).

### What "no confidence scores" means for the correctness gate

Since the parser exposes no per-element confidence, the SPEC's "confidence-routing if available" resolves to **not available** (matches D-09). **Reconciliation is the correctness backstop**: if a month reconciles (opening + credits − debits = stated closing, $0.01 tolerance), the extraction is trusted; if it fails to reconcile, the statement routes to Needs Attention / manual entry. Do not invent a synthetic confidence signal — recon pass/fail is the gate.

### Resulting recommendation for the scanned path

- **Primary scanned path = opendataloader `--hybrid docling-fast --force-ocr`** (local docling + EasyOCR). This is the same tool/pipeline as the digital path, just with OCR forced on for scanned pages — one integration, one canonical-schema output.
- **Tesseract (pytesseract) becomes a TERTIARY fallback** for the rare PDF that docling/EasyOCR cannot extract, before the final manual-entry rung. The D-10 "add a local Tesseract step" is satisfied but demoted: the spine does not need a hand-built Tesseract pipeline because opendataloader-hybrid already IS a local OCR pipeline.
- **Deployment constraint (real, must plan for):** docling+EasyOCR needs ~4 GB RAM CPU-only and downloads model artifacts (PyTorch layout/tableformer models + EasyOCR detection/recognition weights) into `$HOME/.cache/docling/models` on first run. **Prefetch these at image-build time** (`docling-tools models download`) and point the runtime at them via `DOCLING_ARTIFACTS_PATH` so the parse step needs NO internet. Railway dev must provision a service with ≥4 GB RAM for the worker (the API and FE are tiny by comparison).

---

## User Constraints (from CONTEXT.md)

### Locked Decisions (D-01..D-23 — DO NOT re-open)

- **D-01** Hybrid build from the v1 mockup: preserve visuals pixel-faithfully; rebuild only data-bearing components to read from a seed file, then swap to live API.
- **D-02** Parse-status updates = SSE-as-invalidation + TanStack Query REST read, mirroring standard-app `useVerdict.ts`. SSE auth via `@microsoft/fetch-event-source` with the Authorization header (never `?token=`); graceful fallback to last REST read.
- **D-03** FE stack mirrors standard-app (`vite_react_shadcn_ts`): Vite + React 18 + TS + shadcn/ui + Tailwind + TanStack Query + `@microsoft/fetch-event-source` + react-hook-form + zod + recharts + lucide + sonner. Use **Inter** (not DM Sans). OMIT lenis/three/heavy gsap.
- **D-04** Standalone product reusing b2b-api architectural patterns (dedicated DB, multi-tenant scoping, append-only audit, guards) — reimplemented standalone, not coupled to the card monorepo.
- **D-05** NestJS API (TypeScript, pnpm) owns auth, tenancy, audit, intake, lender criteria, matching, review/package, response tracking, analytics, SSE.
- **D-06** Python parse-worker owns: parse (opendataloader) → canonical schema → reconciliation → scrub metrics + position detection + fraud signals; writes to the dedicated Postgres. Python is confined to the data/parsing core, NOT the web/API layer.
- **D-07** Async boundary = DB-backed job table in Phase 10 (NestJS enqueues; Python worker claims + updates status rows feeding SSE+REST) → Redis broker (Celery/RQ) in Phase 11. **Do not pull Redis forward.**
- **D-08** Schema ownership: Prisma (NestJS) owns migrations/schema on the dedicated Postgres; the Python worker reads/writes the same DB via its own models kept in sync with the Prisma schema.
- **D-09** opendataloader facts: Java core, Python package (`pip install opendataloader-pdf`, `[hybrid]` for OCR), Node binding; OCR in hybrid mode; **no per-element confidence** → reconciliation is the correctness gate.
- **D-10** Scanned PDFs handled fully locally: opendataloader hybrid OCR if local (it is — see D-12 gate); else local Tesseract; anything unextractable → manual entry. No external LLM.
- **D-11** Spine uses Tier-2 generic (opendataloader) parsing only. Per-bank Tier-1 templates are a later refinement wave.
- **D-12** ⚠️ RESEARCH GATE: verify opendataloader hybrid-OCR local-vs-cloud. **RESOLVED: LOCAL** (see D-12 Gate Resolution above).
- **D-13** Each lender has a profile (look-for / deny / affinity incl. broker↔lender relationship); deterministic, explainable 0–100 similarity/fit score; per-lender weights with sane defaults.
- **D-14** the agent designs the 0–100 weighted-similarity formula; **USER REVIEWS before lock** (not pure discretion).
- **D-15** Funder-signature dictionary = seeded starter list + grow incrementally. Starter values are **mock/test-only, MUST NOT carry into Phase 11.** A signature added only when confirmed. **Match on stable fingerprints (description text, ACH originator/company IDs, cadence) — NOT on amounts.**
- **D-16** Existing positions auto-detected and shown as "detected, review" with matching evidence; broker confirms/dismisses.
- **D-17** Lender criteria sheet = standardized STRUCTURED questionnaire (dropdowns/scales). Replaces the SPEC's "AI-assisted PDF criteria parse" — no LLM needed for criteria intake.
- **D-18** Questionnaire filled in-app by admin in Phase 10. Shareable broker→lender link DEFERRED to Phase 11.
- **D-19** Multi-tenancy = app-layer org scoping (NestJS guard + Prisma). Postgres RLS deferred to Phase 11.
- **D-20** Auth = email+password with session/JWT, rep/admin roles. MFA/SSO → Phase 11.
- **D-21** Dedicated Postgres for SUS (own instance/container/connection), segregated from :5432 and :5433.
- **D-22** Run target = local-first docker-compose → Railway dev by END of Phase 10.
- **D-23** No real bank-statement data ever lives in the repo. Fixtures + seed data + starter funder signatures are synthetic/test-only and do not carry into Phase 11.

### Agent's Discretion

Canonical-schema field types (Pydantic ↔ Prisma); submission-package PDF generation approach; addressed-but-unsent email body; exact NestJS guard / Prisma-middleware tenancy implementation; worker's job-claim mechanism on the DB job table; duplicate-detection (EIN + fuzzy business-name) library choice; analytics computation. **Exception:** the fit-score formula is agent-designed but USER-REVIEWED before lock (D-14).

### Deferred Ideas (OUT OF SCOPE — ignore)

Shareable broker→lender criteria questionnaire link (Ph11); per-bank Tier-1 parser templates (Phase 10 refinement wave, post-spine); proper hosting decision AWS/EKS (Ph11); Phase A/B modeling tracks; all SPEC-deferred P2/P3 (auto-send, SSO, email-in, outcome-trained model, Stripe, securities guarantor hook). Security/encryption/SOC-2/MFA/RLS hardening → Phase 11 entirely.

---

## Project Constraints (from CLAUDE.md)

- **pnpm only, never npm** for all JS/TS (FE + NestJS API). `package.json` pins `packageManager: pnpm@10.7.1`; `pnpm-lock.yaml` is canonical. Never `npm install`/`npm add`/`npx --yes`/`yarn`/`bun`. Use `pnpm add`, `pnpm exec`, `pnpm <script>`.
- The Python worker uses its **own toolchain** (pip/poetry) — separate from the pnpm world. Do not mix.
- **Standalone pnpm caveat (from project memory):** installing deps in a non-workspace-member frontend with `pnpm --ignore-workspace` can clobber the root lockfile. `mca-parser` is standalone (not a root workspace member, like standard-app) — keep its install scoped and verify the root lock with `--frozen-lockfile` after.
- Supply-chain hardening (7-day cooldown, guard hook, CI gate) is a gated pre-launch TODO — **do NOT execute pre-emptively.** Only the pnpm-only rule binds now.
- **Naming:** "23 Street" for the entity in any prose; "Standard Underwriting System" is an internal working mark; never "23-street"/the card in this product surface. Internal `.planning/` artifacts may keep "23-street" as codename.
- **Atomic commits; user pushes manually** (never `git push` from the agent).

---

## Phase Requirements

Mapping the 16 locked SPEC requirements to the research findings that enable them. (Requirements not driven by external/novel unknowns are noted as "reuses verified in-repo pattern".)

| ID | Description | Research Support |
|----|-------------|------------------|
| 1 | Dedicated segregated Postgres + multi-tenant model | Reuses b2b-api dedicated-DB + app-layer tenancy (verified in CONTEXT). New: dedicated container/port (not :5432/:5433). |
| 2 | Email+password auth + rep/admin roles | Reuses b2b-api guard patterns (verified). Lightweight JWT/session. |
| 3 | Functional append-only audit log | Reuses b2b-api append-only audit (verified). |
| 4 | Deal intake + consent gate | NestJS form + multi-file upload; consent hard-block at API + UI (in-repo pattern). |
| 5 | Document pipeline Tier 0/1/2 → canonical schema | **opendataloader 2.4.7 (digital + hybrid OCR, both LOCAL)** → canonical schema mirroring OFX/STMTTRN. Tier-0 = digital-native vs scanned classification (see Pitfalls). |
| 6 | Per-month reconciliation gate ($0.01) | MCA domain math (see MCA Domain Reference): opening + credits − debits = closing. |
| 7 | Graceful parse-failure handling | Retry ladder; recon = correctness gate (no confidence signal per D-09); SKIP-LOCKED visibility timeout prevents stuck "parsing" forever. |
| 8 | Scrub profile + position detection + explanation + summary PDF | MCA scrub formulas (verified); funder fingerprinting on ACH Company ID + description (verified); WeasyPrint/ReportLab for the PDF. |
| 9 | Lender criteria engine (structured + versioned) | Structured questionnaire (D-17); versioning via new-row-per-edit pattern. |
| 10 | Matching: knockouts + fit score + dup guard | Knockout-then-score pattern (standard); deterministic weighted-headroom score (D-14, user-reviewed); dup guard = resubmission-window lock. |
| 11 | Review + simulated send + per-send record | PDF package generation (Python); addressed-but-unsent email body; per-send hash record. NO transmission. |
| 12 | Submission tracking + manual responses + offer comparison | NestJS CRUD + timeline; in-repo pattern. |
| 13 | Explainability + ≤5min + metering | Explanation layer = store inputs per metric; ≤5min via visibility timeout; metering = parse latency + a resource proxy in parse metadata. |
| 14 | Design-system + UI-copy compliance | shadcn/Tailwind tokens; lint for no exclamation/em-dash/emoji. |
| 15 | Five selling-state fixtures (automated + manual) | Synthetic fixtures (D-23); each engineered to one anchor state. |
| 16 | Spine e2e + per-stage gates | Six independent stage gates (parse, recon, scrub, match, package, track). |

---

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| Auth, tenancy, audit | NestJS API | — | Web/session concern; app-layer org scoping (D-19); never in the worker or browser |
| Deal intake, file upload, consent gate | NestJS API | Browser (form) | Business rule + persistence; consent hard-block enforced at API, mirrored in UI |
| Enqueue parse job | NestJS API | Postgres (job table) | API writes a job row; does not parse |
| **PDF parse → canonical schema** | **Python worker** | opendataloader (local) | Parsing/OCR/data ecosystem lives in Python (D-06) |
| **Reconciliation, scrub metrics, position detection, fraud signals** | **Python worker** | Postgres | Pure computation over canonical transactions (D-06) |
| Lender criteria engine | NestJS API | Postgres | Structured questionnaire CRUD + versioning (D-17) |
| Matching (knockouts + fit score + dup guard) | NestJS API | — | Deterministic business logic over already-computed scrub + criteria; no parsing |
| Submission package PDF + email body | NestJS API **or** Python worker | — | Discretion (D-63 list). Recommend Python (reportlab/weasyprint) IF it consumes the canonical/scrub data already in Python; else NestJS. See note. |
| Response tracking, offer comparison, analytics | NestJS API | Postgres | Web CRUD + aggregation |
| Parse-status streaming | NestJS API (SSE) | Browser (consume) | SSE-as-invalidation (D-02); worker only writes status rows to DB |
| Status persistence (the bus) | Postgres | — | DB-as-bus: worker writes status, API reads + emits SSE invalidation (D-07) |

> **Package-PDF tier note:** The submission package combines intake data (NestJS-owned) + statement files + the scrub summary sheet (Python-owned). Two clean options: (a) the **Python worker** generates the summary-sheet PDF (it has the scrub data) and the **NestJS API** assembles the final package (it has intake + files + email recipients); or (b) NestJS generates everything by reading the scrub results from the DB. Recommend **(a)** — summary-sheet PDF in Python (reportlab) at scrub time, final package assembly + addressed email body in NestJS. This keeps each tier generating from data it already owns and matches the "summary-sheet PDF generates for a scrubbed deal" acceptance criterion (req 8).

---

## Standard Stack

> JS/TS side is locked by D-03/D-05 (mirror standard-app + b2b-api). The tables below firm up the **Python worker** stack (the novel surface) and the cross-language bridge libraries, with verified current versions.

### Core (Python parse-worker)

| Library | Version (verified) | Purpose | Why Standard |
|---------|--------------------|---------|--------------|
| `opendataloader-pdf[hybrid]` | 2.4.7 (2026-05-27) | Tier-2 generic parser; digital + scanned (local OCR via docling+EasyOCR) | The locked parser (D-09); hybrid OCR confirmed fully local (D-12) |
| `SQLAlchemy` | 2.0.50 | Python ORM/Core for reading/writing the Prisma-owned Postgres | **prisma-client-py is deprecated** — SQLAlchemy 2.0 is the SOTA Python DB layer; hand-kept models, never migrates |
| `pydantic` | 2.13.4 | Canonical-statement-schema validation (transactions, balances, metadata) | De-facto Python data-validation/schema standard; validates parse output against the canonical schema (req 5) |
| `psycopg` (v3) | 3.x | Postgres driver under SQLAlchemy | Current Postgres driver; supports the `FOR UPDATE SKIP LOCKED` job-claim and SQLAlchemy 2.0 |

### Supporting (Python worker)

| Library | Version (verified) | Purpose | When to Use |
|---------|--------------------|---------|-------------|
| `pdfplumber` | 0.11.9 | Digital-PDF table/word extraction with coordinates | If a digital statement's tables need finer-grained reconstruction than opendataloader's table elements give (refinement, not spine) |
| `pytesseract` | 0.3.13 | Tesseract OCR binding | **Tertiary fallback only** (opendataloader-hybrid is the primary local OCR). Needs the `tesseract-ocr` system binary. |
| `opencv-python-headless` | 4.13.0.92 | Image preprocessing (deskew, denoise, binarize) for the Tesseract fallback | Only on the Tesseract rung; `-headless` avoids GUI/X11 deps in Docker |
| `pdf2image` | 1.17.0 | Rasterize PDF pages to images for the Tesseract fallback | Only on the Tesseract rung; needs `poppler-utils` system binary |
| `rapidfuzz` | 3.14.5 | Fuzzy business-name matching (duplicate detection) | MIT-licensed, C++-fast, drop-in for fuzzywuzzy/thefuzz; the clear current standard |
| `reportlab` | 4.5.1 | Summary-sheet PDF generation (data-heavy, precise layout) | Pure-Python, no system deps; the institutional data-PDF standard |
| `weasyprint` | 69.0 | HTML/CSS → PDF (alternative for design-token-faithful package PDF) | Use ONLY if you want the package PDF to reuse the design-system CSS; **requires Pango/Cairo/GDK-PixBuf system libs** (heavier Docker image) |

### Core (NestJS API + FE — locked, versions for the bridge)

| Library | Version (verified) | Purpose | Why Standard |
|---------|--------------------|---------|--------------|
| `prisma` / `@prisma/client` | 7.8.0 | Schema ownership + migrations on the dedicated Postgres (D-08) | Locked; owns all DDL. Python NEVER migrates. |
| `@microsoft/fetch-event-source` | 2.0.1 | SSE with Authorization header (D-02) | Locked; mirrors useVerdict.ts |

### Alternatives Considered

| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| SQLAlchemy 2.0 (hand-kept models) | prisma-client-py | **REJECTED — deprecated/archived April 2025, no Prisma 6/7 support.** Do not use. |
| SQLAlchemy hand-kept models | SQLAlchemy automap/reflection of the Prisma schema | Reflection works but "cannot restore aspects not stored in the DB" (enums-as-text, defaults). Hand-kept models are more explicit and avoid startup-time reflection coupling. Reflection acceptable for a read-mostly worker if you accept the caveats. |
| opendataloader-hybrid (scanned) | Hand-built pytesseract + OpenCV pipeline | opendataloader-hybrid IS already a local OCR pipeline (docling+EasyOCR) — building a parallel Tesseract pipeline for the spine duplicates effort. Keep Tesseract as fallback only. |
| reportlab (summary PDF) | weasyprint | weasyprint gives design-token fidelity via CSS but adds Pango/Cairo native deps to the Docker image; reportlab is pure-Python. Pick weasyprint only if pixel-faithful brand match on the PDF matters more than image simplicity. |
| rapidfuzz | thefuzz/fuzzywuzzy | thefuzz is GPL + slower; rapidfuzz is MIT + C++-fast. No reason to choose the older lib. |

**Installation (Python worker — uses pip/poetry, NOT pnpm):**
```bash
# Core
pip install "opendataloader-pdf[hybrid]==2.4.7" "SQLAlchemy==2.0.50" "psycopg[binary]" "pydantic==2.13.4"
# Supporting
pip install "pdfplumber==0.11.9" "rapidfuzz==3.14.5" "reportlab==4.5.1"
# Tesseract FALLBACK rung only
pip install "pytesseract==0.3.13" "opencv-python-headless==4.13.0.92" "pdf2image==1.17.0"
# System deps (Docker/Railway): Java 11+ (opendataloader core), tesseract-ocr + poppler-utils (fallback rung)
# Prefetch docling/EasyOCR models at image-build time for offline parsing:
docling-tools models download   # populates the model cache; set DOCLING_ARTIFACTS_PATH at runtime
```

**Version verification:** All versions above confirmed against the live PyPI/npm registry on 2026-06-12 (opendataloader-pdf 2.4.7 published 2026-05-27). Postgres `FOR UPDATE SKIP LOCKED` confirmed in the current official SELECT docs.

---

## Architecture Patterns

### System Architecture Diagram (data flow)

```
[Broker browser]
  │  (1) create deal + drag-drop statement PDFs (multipart)
  ▼
[NestJS API]  ── auth/tenancy guard ── append-only audit
  │  (2) persist deal + files (org-scoped); write parse_job rows (status=queued)
  ▼
[Dedicated Postgres]  ◄──────────── DB-as-bus (status rows) ──────────────┐
  │  (3) parse_job table: queued                                          │
  ▼                                                                       │
[Python parse-worker]                                                     │
  │  (3a) claim job: SELECT ... FOR UPDATE SKIP LOCKED + visibility ts    │
  │  (3b) Tier-0 classify: digital-native vs scanned (+ bank id)          │
  │  (3c) parse:                                                          │
  │        digital  → opendataloader-pdf (local)                         │
  │        scanned  → opendataloader-pdf --hybrid docling-fast --force-ocr (LOCAL OCR)
  │        fallback → pytesseract + OpenCV preprocess → manual entry      │
  │  (3d) → canonical schema (pydantic-validated; OFX/STMTTRN-shaped)     │
  │  (3e) reconcile per month (open+credits−debits = close, $0.01)        │
  │  (3f) scrub metrics + position detection (ACH fingerprints) + fraud   │
  │  (3g) write results + status (complete/failed) ──────────────────────┘
  ▼
[NestJS API]  (4) detects status change → emits SSE deal_updated/file_parsed
  │
  ▼
[Broker browser]  (5) SSE invalidates TanStack Query → REST-reads snapshot
                  (6) match (knockouts + fit score), review, simulated send (no transmit)
```

> The diagram traces the primary use case (upload → parsed/reconciled/scrubbed → matched → packaged). The worker NEVER serves HTTP; the API NEVER parses. The DB is the only contact surface (D-07).

### Recommended Project Structure (Python worker)

```
underwriting-system/code/backend/
├── app/
│   ├── db/             # SQLAlchemy engine + session; models hand-kept vs Prisma schema (NOT prisma-client-py)
│   ├── jobs/           # claim loop: FOR UPDATE SKIP LOCKED + visibility timeout + heartbeat
│   ├── parsing/        # opendataloader invocation (digital + hybrid OCR); Tier-0 classify; Tesseract fallback
│   ├── schema/         # pydantic canonical statement schema (OFX/STMTTRN-shaped)
│   ├── reconciliation/ # per-month recon ($0.01); daily running-balance recompute where printed
│   ├── scrub/          # true revenue, ADB, negative days, NSF, deposit consistency, MoM trend
│   ├── fraud/          # recon-break, missing-month, PDF-metadata, font-inconsistency flags
│   ├── positions/      # recurring-debit fingerprinting vs funder-signature dict (D-15)
│   └── reporting/      # summary-sheet PDF (reportlab)
├── tests/              # per-stage gates + 5 selling-state fixtures (synthetic, D-23)
└── pyproject.toml
```

### Pattern 1: DB-job-table claim with `FOR UPDATE SKIP LOCKED` + visibility timeout

**What:** The worker atomically claims one pending (or timed-out) job, marks it in-progress with a future `visible_at`, and processes it. Other workers skip locked rows instead of blocking.
**When to use:** The Phase 10 bridge (D-07). At single-worker scale this is comfortably sufficient; Phase 11 swaps in Redis/Celery.
**Example:**
```sql
-- Source: PostgreSQL official docs (current), FOR UPDATE ... SKIP LOCKED
-- "any selected rows that cannot be immediately locked are skipped ...
--  used to avoid lock contention with multiple consumers accessing a queue-like table."
UPDATE parse_job
SET status = 'in_progress',
    worker_id = :worker_id,
    visible_at = now() + interval '5 minutes',   -- the ≤5min SPEC bound doubles as the visibility timeout
    attempts = attempts + 1
WHERE id = (
  SELECT id FROM parse_job
  WHERE (status = 'queued')
     OR (status = 'in_progress' AND visible_at < now())   -- reclaim zombie/stuck jobs
  ORDER BY created_at
  FOR UPDATE SKIP LOCKED
  LIMIT 1
)
RETURNING id, deal_id, file_path;
```
- On success: `status='complete'`. On failure: `status='failed'` (or re-queue if `attempts < max`). Always write a terminal state within the 5-minute bound (req 13) so the UI never spins forever.
- **Idempotency:** treat delivery as **at-least-once** — a worker may crash after writing results but before marking complete, and the job gets reclaimed. Make result-writes upsert/idempotent (keyed on `(deal_id, file_id)`), so a re-run overwrites rather than duplicates.
- **Ownership check:** before writing a terminal status, verify `worker_id` still matches (another worker may have reclaimed a timed-out job). Avoids the "two workers both finish the same job" race.

### Pattern 2: Prisma-owns-DDL, Python-reads/writes-only

**What:** Prisma (NestJS) is the single source of schema truth and the only thing that runs migrations. The Python worker connects with SQLAlchemy 2.0 using hand-maintained model classes that mirror the Prisma schema; it INSERTs/UPDATEs rows but never issues DDL.
**When to use:** Always, for the D-08 split. **prisma-client-py is deprecated — do not use it.**
**Example:**
```python
# Source: SQLAlchemy 2.0 declarative pattern. Models mirror the Prisma-owned tables;
# Python never migrates. Keep these in lockstep with schema.prisma by hand (small, stable surface).
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column
from datetime import datetime

class Base(DeclarativeBase): ...

class ParseJob(Base):
    __tablename__ = "parse_job"            # matches Prisma @@map
    id: Mapped[str] = mapped_column(primary_key=True)
    deal_id: Mapped[str]
    org_id: Mapped[str]                    # tenant scoping carried into the worker
    status: Mapped[str]
    visible_at: Mapped[datetime | None]
    worker_id: Mapped[str | None]
    attempts: Mapped[int] = mapped_column(default=0)
```
- Keep the canonical-result tables (statement, transaction, recon_result, scrub_metric) authored in `schema.prisma`; the worker writes into them via these mirrored SQLAlchemy models.
- A CI check that diffs the SQLAlchemy model field set against `schema.prisma` (even a simple test) catches drift cheaply.

### Pattern 3: Per-job subprocess isolation for the parse step

**What:** Invoke opendataloader / docling parsing as a fresh subprocess per job (it ships a CLI: `opendataloader-pdf --hybrid docling-fast …`), rather than holding the docling/EasyOCR models resident in the long-lived worker.
**When to use:** Recommended given the documented EasyOCR memory leak (models retained indefinitely; no `gc.collect()`/`empty_cache()`), which causes OOM growth in a long-lived process. A per-job subprocess reclaims memory on exit and fits opendataloader's CLI-first design. Trade-off: model load cost per job (~seconds) — acceptable within the 5-minute bound, and mitigated by the prefetched local model cache.

### Pattern 4: Knockout-then-score matching

**What:** Stage 1 applies binary knockouts (any failed hard criterion → disqualified, with a plain-English reason); only survivors proceed to Stage 2, the deterministic weighted-headroom fit score.
**When to use:** The matching engine (req 10). Standard two-stage credit/eligibility pattern. The fit score formula itself is D-14 (agent-designed, user-reviewed) — see MCA Domain Reference for the inputs.

### Anti-Patterns to Avoid

- **Using prisma-client-py in the worker.** Deprecated, no Prisma 6/7 support. Use SQLAlchemy 2.0.
- **Keying funder/position detection on dollar amounts.** Amounts vary per merchant and MCA funders deliberately vary debit amounts by a few cents (verified). Fingerprint on ACH Company ID + description text + cadence (D-15).
- **Holding docling/EasyOCR models resident in a long-lived worker.** Documented memory leak → OOM. Use per-job subprocess (Pattern 3).
- **Treating job delivery as exactly-once.** It is at-least-once. Make result writes idempotent.
- **Inventing a confidence score.** opendataloader exposes none (D-09). Reconciliation pass/fail is the gate.
- **Running the parse step with runtime internet expected.** Prefetch models at build time; set `DOCLING_ARTIFACTS_PATH`.
- **A visibility timeout shorter than the worst-case parse.** If a real parse can take >5min on a large scanned PDF, the job gets reclaimed mid-flight and double-processed. Size the timeout to the actual ceiling (and the SPEC's 5-min bound is the UI deadline, not necessarily the reclaim deadline — keep them consistent or set reclaim slightly higher).

---

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| PDF layout/table/text extraction | A custom PDF text walker | `opendataloader-pdf` | Reading order (XY-Cut++), tables, bounding boxes, multi-column — all solved; the locked tool (D-09) |
| Local OCR for scanned statements | A bespoke Tesseract+CV pipeline as the *primary* path | `opendataloader-pdf --hybrid` (docling+EasyOCR) | It IS a local OCR pipeline already; only fall back to Tesseract for the residual |
| Image deskew/denoise/binarize (fallback rung) | Hand-tuned filters | OpenCV | Standard preprocessing; +15–30% OCR accuracy per benchmarks |
| Digital-PDF table reconstruction | Coordinate-clustering by hand | `pdfplumber` / opendataloader table elements | pdfplumber's coordinate analysis is mature; rebuilding it is a rabbit hole |
| Job-claim concurrency | Status-flag SELECT-then-UPDATE | `SELECT ... FOR UPDATE SKIP LOCKED` | The naive pattern double-processes under concurrency; SKIP LOCKED is the canonical Postgres queue primitive |
| Python DB models from a Prisma schema | Re-implementing prisma-client-py | SQLAlchemy 2.0 hand-kept models | prisma-client-py deprecated; SQLAlchemy is the SOTA Python DB layer |
| Fuzzy business-name matching | Custom Levenshtein/token-sort | `rapidfuzz` | MIT, C++-fast, includes token_sort/token_set/jaro_winkler; the standard |
| Summary-sheet / package PDF | A custom PDF byte-writer | `reportlab` (data PDF) or `weasyprint` (HTML/CSS PDF) | Layout engines, tables, fonts solved |
| Transaction data model | An ad-hoc field set | Mirror **OFX/STMTTRN** | A 25+ year de-facto bank-transaction standard; gives you the right fields + sign conventions for free |
| Bank-statement schema validation | Manual dict checks | `pydantic` | Validates parse output against the canonical schema; the acceptance criterion (req 5) needs schema validation |

**Key insight:** The riskiest part of this phase (parsing/OCR) is the part most thoroughly solved by a single local tool. The temptation is to build a "robust" custom OCR/table pipeline; resist it. opendataloader-hybrid + reconciliation-as-gate covers the spine. Spend the saved effort on the MCA domain math (scrub + position fingerprinting), which is where correctness — not extraction — actually lives.

---

## MCA Domain Reference

> Precise definitions so the planner and executor compute scrub metrics correctly. All metrics compute from canonical transactions ONLY (req 8, 13). Every number must expose its inputs (explanation invariant).

### Per-month reconciliation (req 6)

```
reconciled_pass  ⟺  | opening_balance + Σ(credits) − Σ(debits) − stated_closing_balance | ≤ $0.01
```
- credits = deposits / money in (TRNAMT positive); debits = withdrawals / money out (TRNAMT negative in OFX sign convention — DEBIT has a negative amount).
- Where a printed daily running balance exists, recompute it day-by-day and compare; a mid-month break localizes the extraction error.
- Store pass/fail + the computed-vs-stated delta per statement month. A failure routes the deal toward Needs Attention (it is also selling-state fixture (a): "recon failure with the math visible").

### True / adjusted monthly revenue

```
true_revenue(month) = Σ(qualifying credits)
qualifying credit  = a deposit that is NOT one of:
    - transfers between the merchant's own accounts
    - loan / MCA / funder proceeds (incoming advance disbursements)
    - returns / reversals / chargebacks credited back
    - one-time windfalls / non-business deposits
```
- Underwriters compute average monthly gross deposits across the 3 months, then strip the above to get organic revenue. (Verified: "A business showing $80,000 in monthly deposits might only have $55,000 in qualifying revenue once the noise is stripped out.")
- The exclusion rules are the explainable inputs — each excluded deposit must be attributable to a rule.

### Average daily balance (ADB)

```
ADB(period) = Σ(end_of_day_balance for each calendar day in period) / number_of_days_in_period
```
- Include EVERY day, even days with no transaction (carry the prior day's closing balance forward). [VERIFIED: Experian / Corporate Finance Institute — "sum of daily ending balances divided by the number of days in the period."]
- Industry heuristic: lenders prefer ADB ≥ ~5% of monthly gross deposits (a criterion input, not a formula).

### Negative-balance days

```
negative_days(period) = count of calendar days where end_of_day_balance < 0
```

### NSF / insufficient-funds count

```
nsf_count(period) = count of NSF / insufficient-funds / returned-item / overdraft events
```
- Detect from transaction description/type (e.g., "NSF FEE", "RETURNED ITEM", "OD FEE", "INSUFFICIENT FUNDS"). NSFs are a primary red flag — even 1–2 in a window triggers scrutiny (verified).

### Monthly deposit count + consistency

```
deposit_count(month)      = number of qualifying credit transactions
deposit_consistency       = a stability measure of deposit_count / true_revenue across the 3 months
                            (e.g., coefficient of variation; lower = steadier = better)
month_over_month_trend     = directional change in true_revenue across the 3 months
```

### Existing-position ("stacking") detection — fingerprints, NOT amounts (D-15)

Detect recurring debits that match a funder-signature dictionary on **stable fingerprints**:
- **ACH originator / Company Identification (NACHA Company ID)** — the single most stable anchor. In NACHA ACH records the originator's Company Name and Company Identification travel with the debit; a bank places an ACH block "on the specific company ID of the MCA lender." This is the canonical fingerprint field. [VERIFIED: NACHA/ACH compliance sources]
- **Description / payee text** — funder name strings in the memo/NAME field.
- **Cadence** — daily (every business day) or weekly debits is the MCA signature; detect the rhythm, not the amount.
- **DO NOT key on amount:** funders deliberately vary the debit by a few cents or split one debit into two (verified). Amounts also vary per merchant.

Output per detected position: funder guess, cadence (daily/weekly), estimated payment per cycle, estimated combined burden — shown as "detected, review" for broker confirm/dismiss (D-16). This is selling-state fixture-adjacent and feeds the "max existing positions" / "position appetite" criteria.

**Funder-signature dictionary (D-15):** seeded starter list is **synthetic/test-only**, grown only on confirmed matches, MUST NOT carry into Phase 11. Do NOT import real proprietary funder lists. The fingerprinting *approach* (Company ID + description + cadence) is what's reused; the *values* are mock for Phase 10.

### Fit score inputs (D-14 — the agent designs, USER reviews; do NOT lock here)

Standard pattern is **knockout-then-weighted-headroom**:
- Stage 1 knockouts (binary): min monthly revenue, min time-in-business, FICO floor, restricted industry (NAICS), restricted state, max existing positions, max negative days, NSF tolerance, advance-size range, min ADB. Any breach → disqualified with a plain-English reason.
- Stage 2 fit score (0–100, deterministic): per-criterion **headroom** (how far the merchant clears each threshold) × per-criterion **weight**, normalized, with each criterion's contribution shown. Position-appetite (1st–3rd) and the optional broker↔lender affinity feed it (D-13). The formula must be deterministic (identical inputs → identical score, req 10) and fully explainable. **Surface the formula to the user for review before locking (D-14).**

### Canonical transaction schema — mirror OFX/STMTTRN

The de-facto bank-transaction standard (OFX `STMTTRN`) gives the right field set and sign conventions:

| OFX field | Canonical field | Notes |
|-----------|-----------------|-------|
| `TRNTYPE` | `type` | CREDIT, DEBIT, DEP, INT, FEE, SRVCHG, ATM, POS, XFER, CHECK, PAYMENT, DIRECTDEP, DIRECTDEBIT, OTHER |
| `DTPOSTED` | `date` | post date |
| `TRNAMT` | `amount` | **signed by effect on account** — DEBIT is negative, CREDIT positive (OFX convention) |
| `FITID` | `external_id` | financial-institution transaction id (when present) |
| `NAME` / `MEMO` | `raw_description` | the fingerprint source for position detection |
| (derived) | `direction` | credit / debit (redundant w/ sign but explicit per SPEC req 5) |
| (derived) | `balance_after` | running balance where printed |

Plus statement-level: account, period (start/end), beginning/ending balance, and parse metadata (path, parser version, latency, resource proxy, warnings) per req 5/13.

---

## Common Pitfalls

### Pitfall 1: Treating the "AI backend" as an external LLM and over-engineering around it
**What goes wrong:** Seeing "AI backend" / "hybrid AI" in opendataloader docs and assuming a cloud call, then building a complex local-only workaround or rejecting the hybrid mode.
**Why it happens:** Marketing language ("AI-powered", "AI enrichment") obscures that the backend is local docling + EasyOCR.
**How to avoid:** It is LOCAL (D-12 verdict, multi-source). Use `--hybrid docling-fast --force-ocr` directly. The only opt-in vision model (SmolVLM, chart enrichment) is off by default and unused here.
**Warning signs:** A plan task that adds a cloud OCR/VLM, or one that builds a from-scratch Tesseract pipeline as the *primary* scanned path.

### Pitfall 2: EasyOCR memory leak in a long-lived worker
**What goes wrong:** Worker RAM climbs over many jobs → OOM kill on Railway (which has a hard memory ceiling).
**Why it happens:** Documented — EasyOCR retains loaded models indefinitely; docling does no explicit cleanup.
**How to avoid:** Per-job subprocess for the parse step (Pattern 3); the OS reclaims memory on exit. Provision ≥4 GB for the worker.
**Warning signs:** Memory monotonically increasing across jobs in local docker-compose before Railway even sees it.

### Pitfall 3: Missing the Java + model-prefetch runtime requirements
**What goes wrong:** Worker container has Python but no Java 11+ → opendataloader fails; or models try to download at parse time with no/slow internet → timeouts or failures.
**Why it happens:** opendataloader has a Java core (not bundled — must install JDK 11+); docling/EasyOCR download model artifacts on first use.
**How to avoid:** Dockerfile installs **Java 11+** (Adoptium) + Python 3.10+; run `docling-tools models download` at build time; set `DOCLING_ARTIFACTS_PATH`. Tesseract-fallback rung additionally needs `tesseract-ocr`, `tesseract-ocr-eng`, and `poppler-utils`.
**Warning signs:** "java: command not found" or a first-run network fetch in the parse path.

### Pitfall 4: SKIP LOCKED visibility-timeout double-processing
**What goes wrong:** A slow parse exceeds the visibility timeout; another worker reclaims the job; both write results.
**Why it happens:** SKIP-LOCKED queues are at-least-once; the timeout is a liveness guard, not a lease the original worker re-checks.
**How to avoid:** Idempotent result writes keyed on `(deal_id, file_id)`; verify `worker_id` ownership before writing a terminal status; size the reclaim timeout to the real worst-case parse, not the UI's 5-min display bound.
**Warning signs:** Duplicate transaction rows or two `complete` events for one file.

### Pitfall 5: prisma-client-py dead end
**What goes wrong:** A plan reaches for prisma-client-py to "share the Prisma schema" and hits an archived, Prisma-7-incompatible package.
**Why it happens:** It's the intuitive choice and older tutorials recommend it.
**How to avoid:** SQLAlchemy 2.0 hand-kept models (Pattern 2). Prisma owns DDL; Python never migrates.
**Warning signs:** `pip install prisma` in the worker, or a generate step pointed at `schema.prisma` from Python.

### Pitfall 6: Tier-0 mis-classification (digital vs scanned)
**What goes wrong:** A "digital" PDF that is actually a scanned image wrapped in a PDF gets routed to the no-OCR path → empty/garbage extraction → fails recon silently-ish.
**Why it happens:** Some bank PDFs embed a scanned image with no real text layer; a naive "has any text?" check misclassifies.
**How to avoid:** Tier-0 should check for an *extractable text layer with real transaction-like content*, not merely "any text object." When in doubt, route to hybrid OCR (it handles both). Recon remains the backstop — a misrouted digital PDF that yields no transactions fails recon and lands in Needs Attention rather than silently passing.
**Warning signs:** A statement that parses to zero or near-zero transactions but is labeled digital-native.

### Pitfall 7: Scanned→OCR→table accuracy ceiling
**What goes wrong:** Expecting perfect transaction tables from poor scans; the spine "auto-parse rate" target is missed.
**Why it happens:** OCR'd tables from low-DPI/skewed scans have a real accuracy ceiling even with docling (table accuracy ~0.93 on good inputs, lower on poor scans at <300 DPI).
**How to avoid:** The SPEC sets **graceful failure** (not a fixed parse-rate gate) as the bar — lean on it. Recon gate + manual-entry fallback catch what OCR misses. Preprocess (deskew/binarize) only on the Tesseract rung. Don't promise an extraction-accuracy SLA the OCR can't meet.
**Warning signs:** A plan task asserting a numeric auto-parse-rate gate (the SPEC explicitly does not set one).

---

## Code Examples

### Invoke opendataloader for a scanned statement (local hybrid OCR)
```bash
# Source: opendataloader-pdf official README / hybrid-mode docs
# 1) start the local hybrid backend (docling + EasyOCR; runs on-machine, no cloud)
opendataloader-pdf-hybrid --port 5002 --force-ocr --ocr-lang "en"
# 2) parse statements through the hybrid backend → JSON (per-element types, bbox, reading order)
opendataloader-pdf --hybrid docling-fast statement_jan.pdf statement_feb.pdf statement_mar.pdf
# digital-native statements: same tool WITHOUT --force-ocr (fast local path, ~0.02s/page)
```

### Per-month reconciliation (canonical transactions)
```python
# Source: MCA underwriting domain math (verified multi-source). $0.01 tolerance per SPEC req 6.
from decimal import Decimal

def reconcile_month(opening: Decimal, closing_stated: Decimal, txns) -> dict:
    credits = sum((t.amount for t in txns if t.amount > 0), Decimal("0"))
    debits  = sum((-t.amount for t in txns if t.amount < 0), Decimal("0"))  # debits stored negative (OFX)
    computed_closing = opening + credits - debits
    delta = computed_closing - closing_stated
    return {
        "computed_closing": computed_closing,
        "stated_closing": closing_stated,
        "delta": delta,
        "passed": abs(delta) <= Decimal("0.01"),
        "inputs": {"opening": opening, "credits": credits, "debits": debits},  # explanation layer
    }
```

### Average daily balance (carry-forward every day)
```python
# Source: Experian / Corporate Finance Institute ADB definition.
from decimal import Decimal
from datetime import timedelta

def average_daily_balance(opening: Decimal, txns_by_date, period_start, period_end) -> Decimal:
    bal = opening
    total = Decimal("0")
    days = 0
    d = period_start
    while d <= period_end:
        for t in txns_by_date.get(d, []):
            bal += t.amount            # signed; debits negative
        total += bal                   # end-of-day balance, every day (carry forward)
        days += 1
        d += timedelta(days=1)
    return total / days if days else Decimal("0")
```

### Position fingerprint match (Company ID + description + cadence; NOT amount)
```python
# Source: D-15 + NACHA/ACH fingerprinting (verified). Match on stable fields, never amount.
from rapidfuzz import fuzz

def match_funder(txn, funder_signatures):  # funder_signatures: synthetic/test-only (D-23)
    for sig in funder_signatures:
        if sig.get("ach_company_id") and txn.ach_company_id == sig["ach_company_id"]:
            return sig          # Company ID is the strongest anchor
        if sig.get("name_pattern") and fuzz.partial_ratio(
                sig["name_pattern"].lower(), txn.raw_description.lower()) >= 90:
            return sig          # description fingerprint fallback
    return None                 # amount is NEVER used as a match key
```

### Claim a job safely (SKIP LOCKED + visibility timeout)
See Architecture Pattern 1 (SQL above). Wrap in a SQLAlchemy `session.execute(text(...))`; commit the claim before processing so the lock releases and the `visible_at` lease governs reclaim.

---

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| prisma-client-py to share a Prisma schema with Python | SQLAlchemy 2.0 hand-kept models (Prisma owns DDL only) | prisma-client-py archived Apr 2025 | Must not use prisma-client-py; no Prisma 6/7 support |
| fuzzywuzzy / thefuzz (GPL, Python) | rapidfuzz (MIT, C++) | rapidfuzz now the default | Faster, permissive license; same API |
| Hand-built Tesseract+CV as the scanned primary | Local hybrid (docling+EasyOCR) as primary, Tesseract as fallback | opendataloader hybrid mode | One integration covers digital + scanned, fully local |
| Custom PDF table parsing | opendataloader / docling layout+table elements | — | Reading order + tables + bbox out of the box |

**Deprecated/outdated:**
- **prisma-client-py** — archived, read-only, no future-version support. Do not use.
- **fuzzywuzzy / thefuzz** — superseded by rapidfuzz for production.
- **camelot-py** for this use — usable (v2.0.0) but unnecessary given opendataloader's table elements + pdfplumber; not in the recommended spine path.

---

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | The Phase 10 single-worker scale makes SKIP-LOCKED MVCC bloat/SLRU contention a non-issue | Architecture | LOW — those problems appear at thousands of jobs/sec; an internal-testing worker is far below that. If volume surprises, Phase 11's Redis swap (D-07) resolves it. |
| A2 | docling+EasyOCR needs ~4 GB RAM (CPU-only) for the worker on Railway | D-12 / Pitfalls | MEDIUM — sourced from docling-serve sizing guidance; actual peak depends on PDF size/DPI. Spike: run the real corpus' largest scanned statement and watch RSS. |
| A3 | Per-job subprocess isolation is the right mitigation for the EasyOCR memory leak | Architecture Pattern 3 | LOW-MEDIUM — standard mitigation, but adds per-job model-load latency. If unacceptable, alternative is a periodic worker restart after N jobs. |
| A4 | OFX/STMTTRN is the right canonical-transaction shape to mirror | MCA Domain Reference | LOW — it's a 25-year de-facto standard; mirroring its field set is low-risk even if the wire format isn't used. |
| A5 | Bank-statement transaction descriptions reliably carry an extractable ACH Company ID | Position detection | MEDIUM — Company ID presence/format in a *printed statement* varies by bank; many statements show only a payee name + memo, not the raw NACHA Company ID. Fingerprinting must gracefully fall back to description + cadence when Company ID isn't printed. Spike: inspect the real corpus for whether Company IDs appear in statement text. |
| A6 | The Tesseract fallback rung will rarely fire (opendataloader-hybrid covers most scans) | Scanned path | MEDIUM — depends on corpus scan quality. If many scans are <300 DPI, the fallback (and manual entry) fire more often; the graceful-failure bar absorbs this. |

---

## Open Questions (RESOLVED)

> All three are non-blocking and addressed in the Phase-10 plans (see inline RESOLVED markers). Q1/Q2 carry a small pre-execution spike/benchmark; Q3 is a settled discretion call.

1. **Does the real statement corpus expose ACH Company IDs in printed text?** (A5)
   - What we know: Company ID is the strongest funder fingerprint and banks block on it; NACHA records carry it.
   - What's unclear: whether *printed PDF statements* (vs. raw ACH records) include the Company ID or only a payee/memo string.
   - Recommendation: a 30-minute spike inspecting the real (out-of-repo) corpus for Company-ID presence in transaction descriptions. Build the fingerprinter to use Company ID *when present*, else description + cadence. Do not block the spine on this.
   - **RESOLVED (plan):** 10-09 Task 1 builds the fingerprinter to key on ACH Company ID when present, else description + cadence (never amounts, D-15); the 30-min corpus spike is a non-blocking pre-execution check.

2. **Worst-case parse latency on the largest scanned statement vs. the 5-min bound and the reclaim timeout.** (A2/A6)
   - What we know: hybrid mode ~2 pages/sec on CPU; the SPEC bound is 5 min.
   - What's unclear: a multi-page, low-DPI scanned 3-statement set's real wall-clock and peak RAM.
   - Recommendation: benchmark the largest real scanned statement during the parsing-pipeline plan; size the reclaim timeout above that wall-clock and confirm ≤5-min UI bound is met (or route long ones to a terminal "still processing" state at 5 min).
   - **RESOLVED (plan):** 10-19 Task 2 runs an in-image real-stack latency/RAM benchmark; the ≤5-min terminal-state bound is enforced in 10-07 (parse-failure ladder) + 10-12 (metering / 5-min bound).

3. **Package-PDF generator: reportlab (pure-Python) vs weasyprint (design-token fidelity, native deps).**
   - What we know: reportlab is dependency-free and data-PDF-strong; weasyprint matches the design system via CSS but adds Pango/Cairo to the image.
   - Recommendation: default to **reportlab** for the summary sheet (simplest Docker), revisit weasyprint only if brand-faithful PDFs become a requirement. This is the agent's discretion (D-63 list) — not blocking.
   - **RESOLVED (plan):** reportlab chosen (agent discretion) for the summary-sheet PDF in 10-09 Task 2.

---

## Environment Availability

> The worker's external runtime dependencies. Probed against the developer machine where determinable; Docker/Railway provisioning notes included since that is the run target (D-22).

| Dependency | Required By | Available (dev) | Version | Fallback / Action |
|------------|------------|-----------------|---------|-------------------|
| Java (JDK 11+) | opendataloader-pdf core | Unverified (no python/java probed on PATH in sandbox) | — | Install Adoptium JDK 11+ in the worker Docker image |
| Python 3.10+ | parse-worker | Not on PATH in this sandbox (Windows store stub only) | — | Worker runs in its own container/venv; install 3.10+ |
| docling/EasyOCR model artifacts | hybrid OCR | downloaded on first use | — | Prefetch at build (`docling-tools models download`) + `DOCLING_ARTIFACTS_PATH` |
| tesseract-ocr (+ -eng) | Tesseract fallback rung | Unverified | — | `apt-get install tesseract-ocr tesseract-ocr-eng` (fallback rung only) |
| poppler-utils | pdf2image (fallback rung) | Unverified | — | `apt-get install poppler-utils` (fallback rung only) |
| PostgreSQL (dedicated) | the whole bridge | Repo precedent: per-product DBs at :5432/:5433 exist | — | New dedicated container/port for SUS (D-21); docker-compose |
| pnpm 10.7.1 | FE + NestJS | Repo-pinned | 10.7.1 | `corepack enable` if missing |

**Missing dependencies with no fallback:** None that block — all are install steps in the worker image. The only true unknowns are sizing (RAM) and corpus-specific behavior (Company-ID presence), tracked in Open Questions.

**Missing dependencies with fallback:** Tesseract/poppler are only needed for the tertiary fallback rung; the spine can demonstrate on the opendataloader path alone.

> Note: PyPI/npm registries are reachable from this environment (verified — used for version confirmation). No Python interpreter is on the sandbox PATH, so worker-side tools were not executed locally; they are provisioned in the worker container.

---

## Validation Architecture

> nyquist_validation is enabled (config.json). The SPEC mandates per-stage gates + 5 fixtures + an e2e gate (req 15/16) — this maps directly.

### Test Framework
| Property | Value |
|----------|-------|
| Framework (Python worker) | pytest (standard for the Python data/parsing stack) — none configured yet (Wave 0) |
| Framework (NestJS API) | Jest (b2b-api precedent; the repo uses Jest for NestJS) |
| Framework (FE) | Vitest (vite_react_shadcn_ts precedent) |
| Config file | none yet — `backend/pyproject.toml` exists (skeleton); add `[tool.pytest.ini_options]` (Wave 0) |
| Quick run command (worker) | `pytest backend/tests/ -x -q` |
| Full suite command | `pytest backend/tests/` + `pnpm --filter <api> test` + `pnpm --filter <fe> test` |

### Phase Requirements → Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| 5 | Digital + scanned each parse to schema-valid canonical record | integration | `pytest backend/tests/test_parsing.py -x` | ❌ Wave 0 |
| 5 | Tier-0 labels digital vs scanned correctly | unit | `pytest backend/tests/test_tier0.py -x` | ❌ Wave 0 |
| 6 | Known-good reconciles pass; injected-discrepancy fails with delta | unit | `pytest backend/tests/test_reconciliation.py -x` | ❌ Wave 0 |
| 7 | Unparseable PDF → Needs Attention, no silent fail, terminal ≤5min | integration | `pytest backend/tests/test_retry_ladder.py -x` | ❌ Wave 0 |
| 8 | Each scrub metric + position exposes inputs; summary PDF generates | unit | `pytest backend/tests/test_scrub.py backend/tests/test_positions.py -x` | ❌ Wave 0 |
| 10 | Matching: ≥1 qualified + ≥1 disqualified; identical inputs → identical score | unit | `pnpm --filter <api> test -- matching` | ❌ Wave 0 |
| 10 | Duplicate-submission guard locks in-window lender | unit | `pnpm --filter <api> test -- dup-guard` | ❌ Wave 0 |
| 11 | "Send" writes per-send record; transmits NO email | integration | `pnpm --filter <api> test -- send` | ❌ Wave 0 |
| 15 | 5 selling-state fixtures each assert their state | integration | `pytest backend/tests/test_fixtures.py` + API tests | ❌ Wave 0 |
| 16 | e2e spine + 6 per-stage gates green on a fixture | e2e | `pytest backend/tests/test_e2e_spine.py` | ❌ Wave 0 |

### Sampling Rate
- **Per task commit:** the relevant `pytest <file> -x` (worker) or `pnpm --filter <pkg> test -- <pattern>` (API/FE) — seconds.
- **Per wave merge:** full worker `pytest` + the affected pnpm package test + typecheck (per project memory: update tests in the same change; run test+typecheck, not just build).
- **Phase gate:** full suite green (worker pytest + API Jest + FE Vitest) before `/gsd:verify-work`; the 5 fixture tests + e2e spine test are the SPEC's acceptance gate.

### Wave 0 Gaps
- [ ] `backend/pyproject.toml` — add pytest config + dev deps (pytest, the worker libs)
- [ ] `backend/tests/conftest.py` — shared fixtures: synthetic statements (digital + scanned), seeded two-org tenant, a known-good + injected-discrepancy statement
- [ ] `backend/tests/fixtures/` — the 5 synthetic selling-state corpora (D-23: test-only, do not carry to Ph11)
- [ ] NestJS API test harness (Jest) wired to the dedicated test Postgres (mirror b2b-api; per project memory, run the suite with an explicit ephemeral DATABASE_URL — never against a live DB)
- [ ] FE Vitest config (mirror standard-app)
- [ ] Framework installs: `pip install pytest` (worker); Jest/Vitest come with the mirrored stacks

---

## Security Domain

> `security_enforcement` is absent from config.json (default = enabled), BUT the SPEC and CONTEXT **explicitly and repeatedly defer ALL security/encryption/compliance hardening to Phase 11** (field-level PII encryption, encrypted-at-rest + signed URLs, SOC-2 logging, MFA/SSO, RLS, retention/deletion jobs). Phase 10 is internal-testing fidelity with synthetic-only data (D-23). This section therefore documents the *structural* (non-hardening) controls that ARE in Phase 10 scope and flags the rest as Phase-11 — it does not pull Phase 11 work forward.

### Applicable ASVS Categories (Phase 10 structural scope only)

| ASVS Category | Applies (Ph10) | Standard Control |
|---------------|----------------|-----------------|
| V2 Authentication | yes (basic) | email+password + session/JWT, password reset (D-20). MFA → Ph11. |
| V3 Session Management | yes (basic) | JWT/session via NestJS guards (b2b-api pattern). Hardening → Ph11. |
| V4 Access Control | yes (structural) | App-layer org scoping (NestJS guard + Prisma, D-19); rep/admin role gating. RLS → Ph11. |
| V5 Input Validation | yes | zod (NestJS/FE) + pydantic (worker) on all intake + parse output |
| V6 Cryptography | **deferred → Ph11** | Field-level PII encryption, encrypted-at-rest documents are explicitly Phase 11. Phase 10 must NOT hand-roll crypto. |
| V8 Data Protection / Logging | yes (functional) | Append-only audit log (functional, not SOC-2-grade — req 3). SOC-2 attestation/retention → Ph11. |

### Known Threat Patterns for this stack

| Pattern | STRIDE | Standard Mitigation (Phase 10) |
|---------|--------|--------------------------------|
| Cross-tenant data read | Information Disclosure | App-layer org scoping enforced at the query layer; two-org seed test proves isolation (req 1). RLS is the Ph11 belt-and-suspenders. |
| SQL injection | Tampering | Parameterized queries — Prisma (API) + SQLAlchemy bound params (worker). Never string-format SQL (esp. the SKIP-LOCKED claim). |
| Malicious uploaded PDF (parser exploit) | Tampering / DoS | Parsing runs LOCAL (no egress); per-job subprocess isolation contains crashes; the 5-min terminal bound caps DoS-by-huge-PDF. |
| Consent-gate bypass | Elevation / Repudiation | Hard-block sends at the API (not just UI) until the consent artifact exists (req 4); append-only audit records the attempt. |
| Send-record tampering | Repudiation | Per-send record stores a package-contents hash + recipients + timestamp (req 11). |
| Real PII entering the repo | Information Disclosure | D-23: no real statements ever committed; fixtures synthetic. A test/lint guard that fails on real-looking SSNs/account numbers in fixtures is worth adding. |

---

## Sources

### Primary (HIGH confidence)
- opendataloader-pdf official GitHub README + FAQ — local-execution claim, hybrid mode, Java/Python requirements, output schema, no-confidence, Apache-2.0: https://github.com/opendataloader-project/opendataloader-pdf
- opendataloader-pdf PyPI (v2.4.7, 2026-05-27) — install, `[hybrid]` extra, requirements: https://pypi.org/project/opendataloader-pdf/
- opendataloader hybrid-mode docs — docling-fast backend, `--force-ocr`, local-on-CPU: https://opendataloader.org/docs/hybrid-mode (note: site 403s WebFetch; content corroborated via search + tutorials)
- docling advanced-options (offline/air-gapped, `docling-tools models download`, `DOCLING_ARTIFACTS_PATH`): https://docling-project.github.io/docling/usage/advanced_options/
- PostgreSQL official SELECT docs — FOR UPDATE / SKIP LOCKED ("inconsistent view ... queue-like table"): https://www.postgresql.org/docs/current/sql-select.html
- OFX STMTTRN / TRNTYPE schema (transaction fields + sign convention): https://schemas.liquid-technologies.com/ofx/2.1.1/stmttrn.html
- Experian / Corporate Finance Institute — average daily balance definition: https://www.experian.com/blogs/ask-experian/how-to-calculate-average-daily-balance/ , https://corporatefinanceinstitute.com/resources/commercial-lending/average-daily-balance-method/
- prisma-client-py deprecation (archived Apr 2025, issue #1073): https://github.com/RobertCraigie/prisma-client-py

### Secondary (MEDIUM confidence — verified against primary where possible)
- MCA underwriting / scrub math (true revenue exclusions, ADB ~5% heuristic, NSF red flags): https://www.fundingestimate.com/blog/how-mca-underwriting-works , https://clearvaluelending.com/answers/how-to-read-a-bank-statement-like-an-underwriter
- MCA stacking / ACH Company-ID fingerprinting, amount-varying tactics: NACHA/ACH compliance + Plaid NACHA explainer: https://plaid.com/resources/ach/what-is-nacha/ , https://crediblelaw.com/how-to-stop-mca-daily-withdrawals/
- docling+EasyOCR memory/sizing (~4GB CPU, EasyOCR memory leak): https://github.com/docling-project/docling/issues/1343 , https://github.com/docling-project/docling-serve/issues/234
- SKIP LOCKED queue pitfalls (visibility timeout, at-least-once, MVCC bloat at scale): https://www.netdata.cloud/academy/update-skip-locked/ , https://richyen.com/postgres/2026/05/04/postgres_job_queue.html , https://planetscale.com/blog/keeping-a-postgres-queue-healthy
- rapidfuzz vs thefuzz (MIT, C++, faster): https://github.com/rapidfuzz/RapidFuzz
- PDF gen comparison (reportlab vs weasyprint vs fpdf2; weasyprint native deps): https://templated.io/blog/generate-pdfs-in-python-with-libraries/
- pdfplumber vs camelot vs tabula (pdfplumber accuracy on stable formats): https://invoicedataextraction.com/blog/python-pdf-table-extraction-invoices
- Tesseract/OpenCV preprocessing (+15–30% accuracy; Debian/Docker deps): https://markaicode.com/tutorial/tesseract-tutorial-production-setup-guide/
- EasyOCR as docling default; RapidOCR alternative: https://dev.to/aairom/using-doclings-ocr-features-with-rapidocr-29hd

### Tertiary (LOW confidence — corroboration only)
- OpenDataLoader press release (table accuracy, CPU-only): https://express-press-release.net/news/2026/05/27/1755370
- BSWEN OCR tutorial (referenced via search summary; site 403s WebFetch): https://docs.bswen.com/blog/2026-06-04-ocr-scanned-pdfs/

---

## Metadata

**Confidence breakdown:**
- D-12 gate (opendataloader hybrid LOCAL): **HIGH** — verbatim official FAQ + docling air-gapped docs + 3 independent corroborating sources; the load-bearing claim is solid.
- Standard stack (Python worker): **HIGH** — all versions verified live against PyPI/npm 2026-06-12; prisma-client-py deprecation confirmed at source.
- Architecture (SKIP-LOCKED bridge, Prisma↔Python sync): **HIGH** — Postgres official docs + the deprecation finding redirect D-08's open option cleanly.
- MCA domain math: **HIGH** for the formulas (ADB, recon, true-revenue exclusions multi-source); **MEDIUM** for whether printed statements expose ACH Company IDs (corpus-dependent — A5/Open Q1).
- Pitfalls: **HIGH** — each tied to a primary/secondary source (memory leak, Java requirement, visibility timeout, deprecation).
- Light-touch discretion items (PDF gen, fuzzy match): **MEDIUM** — clear standard + one pitfall each, as scoped.

**Research date:** 2026-06-12
**Valid until:** ~2026-07-12 for the fast-moving libs (opendataloader 2.x and docling release frequently — re-check versions before locking the worker's pyproject); the MCA domain math and the SKIP-LOCKED/Prisma-ownership architecture are stable indefinitely.
