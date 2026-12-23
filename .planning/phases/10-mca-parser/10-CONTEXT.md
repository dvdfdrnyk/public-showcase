# Phase 10: Standard Underwriting System (SUS) - Context

**Gathered:** 2026-06-12
**Status:** Ready for planning

<domain>
## Phase Boundary

Implement the full P1 *functional* MVP of the Standard Underwriting System (a B2B MCA-broker underwriting web app) at internal-testing fidelity, built spine-first then refinement waves. This CONTEXT captures the HOW; `10-SPEC.md` locks the WHAT/WHY. Security/encryption/compliance hardening is a separate Phase 11. SUS is a distinct 23 Street product — no consumer-card / 23-street / securities surface appears in it.

</domain>

<spec_lock>
## Requirements (locked via SPEC.md)

**16 requirements are locked.** See `10-SPEC.md` for full requirements, boundaries, and acceptance criteria. Downstream agents MUST read `10-SPEC.md` before planning or implementing. Requirements are not duplicated here.

**In scope (from SPEC.md):** Full P1 functional MVP, spine-first → refinement waves. Spine = intake + consent → Tier-0/1/2 parse → per-month reconciliation → scrub + explanation layer → lender criteria → knockouts + fit score → review + simulated submission-package send → response tracking + offer comparison. Structural foundation (dedicated segregated Postgres, multi-tenant data model, basic email+password auth + rep/admin roles, functional audit log). Cross-cutting invariants (explainability, ≤5min processing, per-deal metering, design-system compliance) + acceptance fixtures (5 selling states + e2e spine). Refinement-wave features (post-spine, in scope): duplicate detection, lender criteria questionnaire, analytics dashboard, full team/identity admin, fraud-signal breadth.

**Out of scope (from SPEC.md):** Security/encryption/SOC-2 hardening (→ Ph11); email transmission (send is simulated); external LLM in the parsing path; P2 features (auto-send, SSO, email-in, outcome-trained model, Stripe, etc.); P3 (public API, securities guarantor hook, broker benchmarks); lender-side response portal; CRM sync; any movement of funds; any card/23-street/securities reference.

</spec_lock>

<decisions>
## Implementation Decisions

### Frontend build & data
- **D-01:** **Hybrid build from the v1 mockup.** Preserve the AI-generated v1 mockup's visuals pixel-faithfully; rebuild only the data-bearing components (deal tables, reconciliation panel, scrub metrics, match list, offer comparison) to read from a **customizable seed file** that mimics real data for testing, then swap to the live API. Screen visuals stay identical to the mockup output.
- **D-02:** **Parse-status updates = SSE-as-invalidation + TanStack Query REST read**, mirroring standard-app's `useVerdict.ts` ("push-then-read over the DB-as-bus"). An SSE `deal_updated`/`file_parsed` event invalidates a TanStack Query that REST-reads the deal + per-file parse status + canonical results. SSE auth via **`@microsoft/fetch-event-source`** with the **Authorization header** (never `?token=`); graceful fallback to the last REST read if SSE drops. (Verified against the real code, not assumed.)
- **D-03:** **FE stack mirrors standard-app** (`vite_react_shadcn_ts`): Vite + React 18 + TS + shadcn/ui (Radix) + Tailwind + TanStack Query + `@microsoft/fetch-event-source` + react-hook-form + zod + recharts + lucide + sonner. **Tailored for SUS:** use **Inter** (not standard-app's DM Sans) per the SUS design system, and **OMIT** standard-website's `lenis`/`three`/heavy `gsap` — the SUS design-prompt mandates restrained motion (300ms color/border transitions, no entrance animations).

### Backend architecture
- **D-04:** **Standalone product that reuses the b2b-api architectural patterns** (dedicated DB, multi-tenant scoping, append-only audit, guards) — reimplemented standalone, not coupled to the card monorepo. Additional security/features are layered on in Phase 11.
- **D-05:** **NestJS API (TypeScript, pnpm)** owns auth, multi-tenant scoping, append-only audit, intake, lender criteria, the matching engine, review/package generation, response tracking, analytics, and SSE. Reuses b2b-api patterns directly and stays inside the repo's pnpm-only rule.
- **D-06:** **Python parse-worker** owns: parse (opendataloader) → canonical schema → reconciliation → scrub metrics + existing-position detection + fraud signals; writes results to the dedicated Postgres. Python is confined to the data/parsing core (and the future Phase A/B modeling), NOT the web/API layer. *(Resolved the founder's "why Python" question: Python is for the parsing/OCR/data/ML ecosystem, not the API.)*
- **D-07:** **Async pipeline boundary = DB-backed job table in Phase 10** (NestJS enqueues a parse job; the Python worker claims it and updates status rows that feed the SSE-invalidation + REST read) → **upgrade to a Redis broker (Celery/RQ) in Phase 11.**
- **D-08:** **Schema ownership:** Prisma (NestJS) owns migrations/schema on the dedicated Postgres; the Python worker reads/writes the same DB via its own models kept in sync with the Prisma schema.
- **D-09:** **opendataloader facts (verified):** Java core with both a Python package (`pip install opendataloader-pdf`, `[hybrid]` for OCR) and a Node binding (`@opendataloader/pdf`); OCR lives in "hybrid mode"; **no per-element confidence scores.** → reconciliation is the correctness gate; the SPEC's "confidence-routing if available" resolves to **not available.**

### Document parsing & scanned strategy
- **D-10:** **Scanned PDFs handled fully locally:** research first confirms whether opendataloader hybrid OCR is local-only; if yes, use it; else add a local Tesseract (pytesseract) OCR step for scanned files; anything still unextractable routes to manual entry. No external LLM.
- **D-11:** **Spine uses Tier-2 generic (opendataloader) parsing only.** Per-bank **Tier-1 templates are a later refinement wave** (to speed up commonly-input PDF types). Generic parsing is sufficient to close the spine.
- **D-12:** ⚠️ **RESEARCH GATE:** verify opendataloader hybrid-OCR local-vs-cloud BEFORE committing the scanned path — it bumps the no-external-LLM lock.

### Matching: fit-score & positions
- **D-13:** **Each lender has a profile** capturing what they look for, what they deny, and optional affinity inputs (e.g., the broker↔lender relationship). A **deterministic, explainable 0–100 similarity/fit score** is computed from these per-lender values to rank best-fit lenders. **Per-lender weights with sane defaults.**
- **D-14:** **The agent designs the 0–100 weighted-similarity formula** (per-criterion headroom × weight, normalized, with per-criterion contribution shown). **USER REVIEWS the formula before it is locked** (not pure discretion).
- **D-15:** **Funder-signature dictionary = seeded starter list + grow incrementally.** Starter values are **mock/test-only and MUST NOT carry into Phase 11.** A signature is added **only when confirmed** (avoid false positives). **Match on stable fingerprints** (description text, ACH originator/company IDs, cadence) — **NOT on amounts** (amounts vary per merchant).
- **D-16:** **Existing positions are auto-detected and shown as "detected, review"** with the matching evidence (funder guess, cadence) — the broker confirms or dismisses.

### Lender criteria intake
- **D-17:** **Lender criteria sheet = a standardized STRUCTURED questionnaire** (dropdowns, scales, mostly closed-ended; minimal open-ended only where unavoidable). This **REPLACES the SPEC's "AI-assisted PDF criteria parse"** — structured input means **no LLM is needed** for criteria intake.
- **D-18:** The structured questionnaire is **filled in-app by the admin in Phase 10.** The **shareable broker→lender link** (lender fills via a public tokenized link) is **DEFERRED to Phase 11** (external public surface → hardening). The criteria engine is fully functional internally in Phase 10.

### Foundation / infrastructure
- **D-19:** **Multi-tenancy = app-layer org scoping** (NestJS guard + Prisma, mirroring b2b-api tenancy). Postgres RLS deferred to Phase 11.
- **D-20:** **Auth = email+password with session/JWT** (lightweight, internal-testing), rep/admin roles. MFA/SSO → Phase 11.
- **D-21:** **Dedicated Postgres for SUS** (own instance/container/connection), segregated from `23_street_dev` (:5432) and `standard_b2b` (:5433). (Locked in SPEC.)
- **D-22:** **Run target = local-first → Railway dev by the END of Phase 10** (docker-compose locally: NestJS API + Python worker + dedicated Postgres + Vite FE; then a Railway dev deployment so it's shareable for internal bug-testing). Phase 11 revisits a proper setup (possibly AWS, decided via provider-benefit research).
- **D-23:** **PII / corpus: no real bank-statement data ever lives in the repo** — statements are always uploaded / from an external source (the intended usage). The real corpus stays outside git; the 5 selling-state fixtures + FE seed data + starter funder signatures are **synthetic/curated, committed as test-only, and do not carry into Phase 11.**

### Agent's Discretion
Canonical-schema field types (Pydantic ↔ Prisma); submission-package PDF generation approach (application PDF + summary-sheet PDF) and the addressed-but-unsent email body; the exact NestJS guard / Prisma-middleware tenancy implementation; the worker's job-claim mechanism on the DB job table; duplicate-detection (EIN + fuzzy business-name) library choice; analytics computation. *(Exception: the fit-score formula is agent-designed but USER-REVIEWED before lock — see D-14.)*

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Locked requirements
- `.planning/phases/10-mca-parser/10-SPEC.md` — **Locked requirements — MUST read before planning.** (16 reqs, boundaries, acceptance criteria.)
- `.planning/phases/10-mca-parser/10-PHASE-INTENT.md` — seed context (product overview, distinct-product boundary, P1/P2/P3 framing).

### Founder source docs (the product contract)
- `underwriting-system/code/docs/sus-capabilities.md` — capabilities + screen inventory + design posture.
- `underwriting-system/code/docs/sus-feature-list.md` — full P1/P2/P3 feature inventory (which features are spine vs refinement wave).
- `underwriting-system/code/docs/sus-design-prompt.md` — **the design contract**: exact token block (Midnight/Charcoal/Ash/Smoke + Ivory/Silver/Stone + Error/Positive/`--warning #D9A55B`), typography (Playfair titles only, Inter + tabular-nums elsewhere), component specs, the 10-screen spec, the 5 acceptance states, and the voice rules (no exclamation marks / em dashes / emoji).
- `underwriting-system/code/frontend/reference/standard-underwriting-system-v1.html` — the v1 mockup; **visual SOT to preserve pixel-faithfully** (D-01).

### Patterns to reuse (verified against real code)
- `standard-app/standard-card/src/lib/useVerdict.ts` — the **SSE-as-invalidation + TanStack-Query** pattern to mirror for parse-status updates (D-02).
- `standard-app/standard-card/package.json` — the FE stack to mirror (`vite_react_shadcn_ts`) (D-03).
- `b2b-api/` (backend) — the **NestJS multi-tenant + dedicated-DB + append-only-audit + guard** patterns to reuse for the SUS API (D-04/D-05/D-19).

### External / vendor
- https://github.com/opendataloader-project/opendataloader-pdf — the PDF parser. Java core; Python pkg `opendataloader-pdf` (+ `[hybrid]` for OCR); Node binding `@opendataloader/pdf`. **RESEARCH MUST verify hybrid-OCR local-vs-cloud** (D-12). No per-element confidence (D-09).

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- **`useVerdict.ts` SSE pattern** — push-then-read (SSE invalidates a TanStack Query that REST-reads the snapshot); directly adaptable to SUS deal/parse-status streaming.
- **standard-app shadcn component library + Tailwind setup** — the FE component foundation to mirror (tailored to SUS tokens/Inter).
- **b2b-api NestJS backend** — guards, app-layer tenant scoping, append-only audit, Prisma schema + migration approach, dedicated-DB wiring — the API-layer blueprint.
- **The v1 mockup JSX** — visual reference and partial source for screen layouts/components (preserve visuals; rebuild data parts).

### Established Patterns
- **DB-as-bus push-then-read** (SSE invalidation + REST) — proven in Phase 8.
- **Dedicated per-product Postgres** — precedent: `standard-b2b-db:5433` (Phase 9). SUS gets its own.
- **App-layer tenant scoping + append-only audit** — proven in b2b-api.
- **pnpm-only** for JS/TS (CLAUDE.md); the Python worker uses its own toolchain (poetry/pip).
- **Atomic commits; user pushes manually** (never `git push` from the agent).

### Integration Points
- **NestJS API ↔ Python worker** via the DB-backed job table (Phase 10) → Redis broker (Phase 11).
- **FE ↔ API** via REST + SSE (header-auth `@microsoft/fetch-event-source`).
- **Worker ↔ opendataloader** via the Python package; canonical-schema output persisted to the shared Postgres (Prisma-owned schema).

</code_context>

<specifics>
## Specific Ideas

- Visuals must stay **pixel-faithful** to the AI-generated v1 mockup output (D-01).
- The 5 selling states (recon failure with math, fraud flag, plain-English disqualification, duplicate-submission guard, multi-offer comparison) must be demonstrable on curated fixtures (per SPEC).
- Fit score is framed as a **"similarity score"** over a lender profile (look-for / deny / affinity incl. the broker↔lender relationship), per-lender weighted (D-13).
- Lender criteria intake is a **structured questionnaire** (dropdowns/scales), shareable-to-lender later (D-17/D-18).
- Funder signatures: **don't key on amounts** — fingerprints (description/originator) + cadence (D-15).
- The product name ("SUS") is flagged for rename; Phase 10 is internal-testing only and needs no external name.

</specifics>

<deferred>
## Deferred Ideas

- **Shareable broker→lender criteria questionnaire link** (public tokenized form a lender fills directly) → **Phase 11** (external public surface needs the security hardening).
- **Per-bank Tier-1 parser templates** → a Phase-10 **refinement wave** (post-spine), to speed up commonly-input PDF types.
- **Proper hosting decision (AWS/EKS vs Railway prod)** → **Phase 11**, with research into provider-benefit tradeoffs.
- **Phase A / Phase B modeling tracks** (corpus-derived industry benchmarks; outcome-trained default-probability risk score) → future (P2/P3 per SPEC).
- **All SPEC-deferred P2/P3 features** — auto-send, SSO, email-in intake, outcome-trained fit model, criteria-deviation tracking, inbound email parsing, Stripe billing, broker-facing benchmark stats, the securities-engine guarantor hook — stay out of Phase 10.

</deferred>

---

*Phase: 10-mca-parser*
*Context gathered: 2026-06-12*
