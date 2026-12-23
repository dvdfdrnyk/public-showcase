# Phase 10: Standard Underwriting System (SUS) — Specification

**Created:** 2026-06-11
**Ambiguity score:** 0.045 (gate: ≤ 0.05 — minimums raised to 0.95 by user directive this session)
**Requirements:** 16 locked

> **Working name:** "Standard Underwriting System (SUS)" — the SUS acronym is flagged as unfortunate; the external/product name is **OPEN** and decided separately before any external surface. Phase 10 is **internal testing only**, so no external-facing name is required to ship it. Internal slug: `mca-parser`.
>
> **Distinct product.** SUS is the B2B underwriting surface of **23 Street**. It is NOT the consumer card / 23-street / securities-portfolio module. No consumer-card, 23-street, or securities surface may be referenced anywhere in this app. The only future link is a P3 interface-only guarantor hook (out of scope here).

## Goal

Deliver the **full P1 *functional* MVP** of a B2B MCA-broker underwriting web app — built **spine-first, then refinement waves** — at **internal-testing fidelity** with a **real, locally-run document-parsing core**. Phase 10 is "done" when a seeded fixture merchant with 3 bank statements flows the entire spine end-to-end (intake → parse → reconcile → scrub → match → submission-package → logged offer) **and** all five "selling-state" fixtures are demonstrable. **Security, encryption, and SOC-2/compliance hardening are explicitly excluded and move to a new Phase 11** (CISO-driven); by the end of Phase 11 the beta/MVP handoff must carry that hardening.

## Background

**What exists today (scaffold only, 2026-06-11):**
- Founder source docs folded into `underwriting-system/code/docs/` (`sus-capabilities.md`, `sus-feature-list.md` with P1/P2/P3 tags across 13 feature areas, `sus-design-prompt.md`).
- An AI-generated **v1 mockup** at `underwriting-system/code/frontend/reference/standard-underwriting-system-v1.html` — 10 screens, hardcoded sample data.
- A bare code skeleton: `frontend/` (Vite + React + TS + Tailwind shell — `App.tsx`/`main.tsx`/`index.css`/`lib`, deps not installed) and `backend/` (Python package skeleton with empty `parsing/`, `reconciliation/`, `fraud/`, `scrub/`, `schema/`, `db/` module dirs + `main.py`/`pyproject.toml`/`tests/`).
- **No real implementation. No prior SPEC/CONTEXT/PLAN.**

**The gap:** essentially everything functional. The product vision is well-documented; this spec defines what *Phase 10 itself* delivers and at what fidelity. A real sample corpus of bank-statement PDFs exists for testing (both digital-native/"highlightable" and scanned/non-highlightable variants); `opendataloader-pdf` (open-source, local) is the ~95%-likely parser and is expected to cover most/all parsing needs without an external LLM.

**Phasing model (decided this session):**
- **Phase 10 = full P1 functional MINUS security hardening**, sequenced spine-first then refinement waves.
- **Phase 11 (new) = security/encryption/compliance hardening** (field-level PII encryption, encrypted-at-rest + signed/expiring URLs, SOC-2-grade access logging, MFA/SSO, enforced cross-tenant isolation/RLS, anonymization utility, retention/deletion jobs, and possibly email transmission as pre-ship polish). Gated on a CISO advisory provided later. Required before beta/MVP handoff.

## Requirements

### A. Structural foundation (Phase 10 gets *structural*, not *hardening*)

1. **Dedicated segregated datastore + multi-tenant data model**: SUS persists to its own Postgres, with every record org-scoped.
   - Current: no datastore; no data model. The repo segregates per product (dedicated `standard-b2b-db:5433`).
   - Target: SUS runs on its **own dedicated Postgres instance/database** (own container + connection string), segregated from `23_street_dev` (:5432) and `standard_b2b` (:5433). Every table carries an org (tenant) identifier; the query layer scopes all reads to the caller's org so cross-tenant reads are not possible.
   - Acceptance: a query issued in org A's context cannot return org B's rows (proven by a test seeding two orgs); SUS connects to a distinct Postgres, not the existing two.

2. **Basic auth + roles**: email + password authentication with rep/admin roles.
   - Current: no auth.
   - Target: email+password login, session management, password reset; two roles — **Rep** (submit, review, send) and **Admin** (rep abilities + lender criteria, team, settings). MFA/SSO are NOT in this phase (Ph11).
   - Acceptance: a rep cannot access admin-only lender-criteria/team/settings actions; an unauthenticated request to a protected route is rejected.

3. **Functional audit/event log**: every view, edit, send, criteria change, and login is recorded.
   - Current: none.
   - Target: an append-only event log capturing actor, action, target, and timestamp for view/edit/send/criteria-change/login. *Functional* completeness only — SOC-2-grade attestation/retention hardening is Ph11.
   - Acceptance: performing each tracked action writes a corresponding log row with actor + timestamp; the log is queryable per deal.

### B. The spine (the Phase-10 acceptance gate)

4. **Deal intake + consent gate**: broker creates a deal with merchant/business info and uploads documents; sends are hard-blocked without consent.
   - Current: none.
   - Target: a new-deal form (merchant personal info; business: legal name, DBA, EIN, NAICS/industry, state, time-in-business, entity type), drag-and-drop multi-file upload (statement PDFs, signed application, voided check) with per-file type tagging, and a **consent gate** — a signed merchant-authorization artifact is required and all send actions are hard-blocked until it is present. Deal status chips: Processing, Needs Review, Matched, Sent, Funded, Declined, Flagged. Filterable/searchable deal list.
   - Acceptance: a deal with no consent artifact cannot reach any send action (blocked in UI and at the API); a created deal appears in the list with the correct status chip.

5. **Document processing pipeline (Tier 0/1/2 → canonical schema)**: statements are parsed to a canonical structure for both digital-native and scanned PDFs.
   - Current: empty `backend/app/parsing/` skeleton.
   - Target: async per-file status (queued → parsing → validating → complete/failed); **Tier 0** classification (digital-native vs scanned; bank identification from header/layout); **Tier 2** generic parser (`opendataloader-pdf`, local) to the **canonical statement schema** (account, period, beginning/ending balances, transaction list of {date, raw description, amount, direction, balance_after}, parse metadata {path, version, latency, resource, warnings}); **Tier 1** config-driven per-bank templates for high-volume banks (add a bank without code change). No external LLM in the parsing path.
   - Acceptance: both a digital-native and a scanned corpus statement parse to a canonical record whose fields validate against the schema; Tier-0 correctly labels each as digital-native vs scanned.

6. **Per-month reconciliation gate**: each statement month is reconciled to its stated ending balance.
   - Current: empty `backend/app/reconciliation/` skeleton.
   - Target: compute beginning balance + credits − debits vs stated ending balance **per statement month at $0.01 tolerance**; daily running-balance recomputation where printed; store pass/fail per month.
   - Acceptance: a known-good statement reconciles to pass within $0.01; a statement with an injected discrepancy reconciles to fail with the computed-vs-stated delta shown.

7. **Graceful parse-failure handling**: failures route to a visible, recoverable state — never silent, never an infinite spinner.
   - Current: none.
   - Target: a retry ladder (template failure reroutes to the generic path; generic failure → **Needs Attention** with re-upload or **manual-entry fallback**). Baseline acceptance bar = graceful failure (no fixed auto-parse-rate gate). **If `opendataloader` exposes per-extraction confidence**, low-confidence scans also route to manual review. Reconciliation remains the correctness backstop regardless of confidence signals.
   - Acceptance: a deliberately unparseable PDF lands in Needs Attention with a manual-entry path and produces no silent failure; the per-file outcome (success or Needs Attention) is visible within the ≤5-minute bound.

8. **Merchant scrub profile + position detection + explanation layer**: derived metrics computed only from canonical transactions, each explainable, plus a summary PDF.
   - Current: empty `backend/app/scrub/` skeleton.
   - Target: derived metrics — true monthly revenue (with transfer/MCA-deposit/return exclusion rules), average daily balance, negative days, NSF/OD count, deposit count + consistency, month-over-month trend; **existing-position detection** (recurring-debit matching against a funder-signature dictionary → funder guess, cadence daily/weekly, estimated payment + combined burden); an **explanation affordance on every derived number** (the inputs used); a one-page **summary-sheet PDF** for submission packages.
   - Acceptance: each headline metric and each detected position exposes a "how this is calculated" view listing its inputs; the summary-sheet PDF generates for a scrubbed deal.

9. **Lender criteria engine**: structured, versioned lender criteria.
   - Current: none.
   - Target: lender CRUD with status (active/paused); a **structured criteria model** (min monthly revenue, min time-in-business, FICO floor, restricted industries [NAICS], restricted states, max existing positions, position appetite 1st–3rd, max negative days, NSF tolerance, advance-size range, min average daily balance); **criteria versioning** with change history and effective dates. (AI-assisted criteria-sheet PDF parsing is a refinement-wave item, not the spine.)
   - Acceptance: a lender can be created/edited with the full structured criteria set; editing criteria creates a new version while prior versions remain retrievable.

10. **Matching engine**: deterministic, explainable knockouts + fit score with a duplicate-submission guard.
    - Current: none.
    - Target: **Stage 1 knockouts** — binary disqualification per criterion with plain-English reason strings; **Stage 2 fit score** — deterministic, explainable weighted-headroom score with per-criterion detail on every score; **duplicate-submission guard** — a lender is locked for a merchant within a configurable resubmission window, with the unlock date shown; every match run is **persisted with the criteria version used** (dispute reproducibility).
    - Acceptance: for a fixture deal, matching returns ≥1 qualified lender (with fit score + per-criterion headroom) and ≥1 disqualified lender (with a specific plain-English knockout reason); re-running the same inputs yields the same score (deterministic); a lender inside the resubmission window shows as locked.

11. **Review + simulated send**: package generation and a recorded send artifact, with **no actual email transmission**.
    - Current: none.
    - Target: a review queue (deals awaiting action, sorted by age, with assignment); lender selection from ranked matches; a **submission-package generator** (standardized application PDF populated from intake data + the statements + the summary sheet); generation of the **email body + recipient list addressed to the real lender**; a **per-send record** (package contents hash, recipients, timestamp). **Phase 10 transmits nothing** — email automation/delivery is out of scope (revisit Ph11).
    - Acceptance: selecting lenders and "sending" generates the package PDF + the addressed email body and writes a per-send record (hash + recipients + timestamp); a network trace shows **no outbound email** is sent.

12. **Submission tracking + manual responses + offer comparison**: per-deal response timeline and multi-offer comparison.
    - Current: none.
    - Target: a per-deal timeline (sent → response events); **manual response logging** — approved / declined (with reason) / offer received (amount, factor rate, term, payment cadence); an **offer-comparison view** across lenders for a deal.
    - Acceptance: logging two offers for a deal renders a comparison showing amount/factor/term/cadence side by side; a declined response records its reason on the timeline.

### C. Cross-cutting invariants (non-functional)

13. **Explainability + responsiveness + metering**: numbers are traceable, processing is bounded, deals are metered.
    - Current: none.
    - Target: (a) **explanation-layer invariant** — every user-facing derived number is traceable to its inputs; (b) statement processing **completes or fails visibly within 5 minutes** (no indefinite spinner); (c) **per-deal metering** of parse **latency + a resource/compute proxy**, stored in parse metadata (no dollar-cost model required while parsing is local).
    - Acceptance: a spot-check of any three derived numbers each resolves to a stated-inputs view; a processing run that cannot complete surfaces a terminal state within 5 minutes; the parse metadata for a completed deal contains latency + a resource figure.

14. **Design-system + UI-copy compliance**: the app renders in the 23 STREET institutional register with the documented copy rules.
    - Current: only the v1 mockup; the scaffold has no real screens.
    - Target: the 23 STREET institutional/Bloomberg-terminal dark register from `docs/sus-design-prompt.md` (Midnight/Charcoal/Ash/Smoke + Ivory/Silver/Stone tokens, the added `--warning #D9A55B` for fraud/needs-review, alongside Error/Positive); Playfair Display only for screen titles + headline stat figures, **Inter** everywhere else with tabular-nums for figures; 23 STREET wordmark from SVG only. **UI copy rules**: declarative, sentence-case body, uppercase tracked labels, **no exclamation marks, no em dashes, no emoji.**
    - Acceptance: no color or font outside the token block appears in the built UI; an automated/lint check (or documented review) finds no exclamation mark, em dash, or emoji in UI copy.

### D. Acceptance fixtures (how "done" is proven)

15. **Five selling-state fixtures (automated + manual)**: the anchor states are deterministically demonstrable.
    - Current: none.
    - Target: a seeded set of fixture deals, each engineered to trigger exactly one anchor state — (a) reconciliation **failure with the math visible**, (b) a **fraud flag** (e.g., PDF-metadata/recon-break/font-inconsistency/missing-month), (c) a **plain-English disqualification**, (d) the **duplicate-submission guard** locking a lender, (e) a **multi-offer comparison**. Each fixture has an **automated test** asserting its state; a **final manual sweep** confirms all five visually.
    - Acceptance: 5 automated tests pass (one per state) and the manual sweep checklist is signed off.

16. **Spine end-to-end acceptance (e2e flow + per-stage gates)**: the whole spine runs unaided on a fixture, with each stage independently gated.
    - Current: none.
    - Target: a seeded fixture merchant + 3 statements flows **intake → parse → reconcile → scrub → match → submission-package → logged offer** with no manual intervention except where the retry-ladder intends it, every derived number carrying its explanation; **each stage (parse, recon, scrub, match, package, track) also has its own pass/fail gate**.
    - Acceptance: one automated end-to-end run completes the full fixture flow green, AND the six per-stage gates each report pass.

## Boundaries

**In scope (Phase 10 = full P1 functional, spine-first then refinement waves):**
- All spine requirements (4–12) built and gated first.
- The structural foundation (1–3): dedicated segregated Postgres, multi-tenant data model, basic email+password auth + rep/admin roles, functional audit log.
- Cross-cutting invariants (13–14) and acceptance fixtures (15–16).
- **Refinement-wave features (in scope for Phase 10, built after the spine passes):** duplicate detection (EIN + fuzzy business-name), AI-assisted lender criteria-sheet PDF parsing (admin confirms field-by-field; never auto-activates), the analytics dashboard (placement rate, lender performance, operational metrics), full team/identity admin (invitations, role assignment, sending-identity config display, plan/usage display, retention-policy *configuration*), and breadth of fraud signals (PDF metadata, font inconsistency, missing months beyond the single fixture).
- Local statement parsing via `opendataloader-pdf` (tool choice firmed in discuss/plan); React FE + Python backend + dedicated Postgres; multi-tenant from day one.

**Out of scope:**
- **Security/encryption/compliance hardening → Phase 11** — field-level PII encryption, encrypted-at-rest documents + signed/expiring URLs, SOC-2-grade access logging, MFA/SSO, enforced cross-tenant isolation/RLS, anonymization utility, document retention/deletion *jobs*. (Phase 10 is internal testing; this is the explicit split.)
- **Email transmission / delivery automation** — Phase 10 generates the package + addressed email body and records the send, but never transmits. (Revisit Ph11 as pre-ship polish.)
- **External LLM in the parsing path** — parsing is local (opendataloader); no statement content egresses to a hosted model in the spine.
- **P2 features** — auto-send (per-lender opt-in, gates, kill switch, Desk-tier gating), email-in intake, outcome-trained fit model, expected-economics ranking, criteria-deviation tracking, inbound email parsing, send templates, Stripe billing, notification preferences, cohort/CSV analytics, statement-image tamper heuristics. (Deferred; architecture should account for them.)
- **P3 features** — public API + key management, the securities-engine guarantor hook (interface only), broker-facing benchmark stats.
- **Lender-side response portal**, CRM two-way sync, **any movement of funds (ACH/payments) — the system never touches funds**, and any reference to The Standard Card / 23-street / the securities-portfolio module.
- **External product naming** — the SUS rename is decided separately; Phase 10 ships internal-testing only and needs no external name.

## Constraints

- **Stack:** React front end + **Python** parsing backend + a **dedicated Postgres** (own instance/container/connection); **multi-tenant from day one**. Standalone code dir under `underwriting-system/code/` (not a root pnpm-workspace member), frontend target Vite + TS + Tailwind + shadcn/ui mirroring `standard-app`. *The Python-in-pnpm/NestJS-monorepo build/deploy integration approach is a discuss-phase (HOW) decision.*
- **Parsing:** `opendataloader-pdf` (open-source, local) is the ~95%-likely Tier-2 parser; must handle **both digital-native and scanned** PDFs; **no external LLM** in the spine parsing path. Confidence-based routing is used *if* the library exposes it.
- **Reconciliation tolerance:** $0.01 per statement month.
- **Responsiveness:** processing completes or fails visibly within **5 minutes**; async queue; no indefinite spinner.
- **Metering:** per-deal parse **latency + resource proxy** in parse metadata (no dollar-cost model required now).
- **Explainability is a system invariant**, not a feature — every user-facing number traceable to inputs.
- **Never touches funds** — no ACH/payment code path of any kind.
- **Design system:** 23 STREET institutional dark register + `--warning #D9A55B`; Playfair only for titles/headline figures, Inter elsewhere (tabular-nums); wordmark SVG only. UI copy: declarative, sentence-case body, uppercase tracked labels, no exclamation marks / em dashes / emoji.
- **Fidelity:** internal testing — security hardening is explicitly deferred to Phase 11.
- **Naming:** "23 Street" for the entity in any prose; "Standard Underwriting System" is an internal working mark; never "23-street"/the card in this product.

## Acceptance Criteria

- [ ] A seeded fixture merchant + 3 statements flows intake → parse → reconcile → scrub → match → submission-package → logged offer end-to-end, unaided except where the retry-ladder intends it.
- [ ] Each of the six spine stages (parse, recon, scrub, match, package, track) has an independent automated pass/fail gate, all green on the fixture.
- [ ] Tier-0 classification labels digital-native vs scanned correctly for a corpus sample of each.
- [ ] A digital-native and a scanned statement each parse to a schema-valid canonical record.
- [ ] Reconciliation passes a known-good statement within $0.01 and fails an injected-discrepancy statement with the computed-vs-stated delta shown; result stored per month.
- [ ] Every statement either yields a recon-evaluated canonical record OR routes deterministically to Needs Attention with a manual-entry fallback; no silent failure; terminal outcome within 5 minutes.
- [ ] If opendataloader exposes per-extraction confidence, low-confidence scans route to manual review.
- [ ] Each scrub metric and detected position exposes a "how calculated" view listing its inputs; the summary-sheet PDF generates.
- [ ] A lender is created/edited with the full structured criteria model; editing criteria creates a retained new version; a match run persists the criteria version used.
- [ ] Matching returns ≥1 qualified (fit score + per-criterion headroom) and ≥1 disqualified (plain-English knockout reason) for the fixture; identical inputs yield an identical score.
- [ ] The duplicate-submission guard locks an in-window lender with an unlock date shown.
- [ ] "Send" generates the package PDF + addressed email body + a per-send record (contents hash, recipients, timestamp) and transmits NO email.
- [ ] Manual response logging records approved / declined+reason / offer (amount, factor, term, cadence); offer comparison renders multiple offers side by side.
- [ ] Per-deal parse latency + resource proxy are recorded in parse metadata.
- [ ] A cross-tenant read is impossible at the query layer (two-org seed test); SUS runs on its own dedicated Postgres, separate from :5432 and :5433.
- [ ] Rep vs admin role gating enforced; unauthenticated access to protected routes rejected.
- [ ] The 5 selling-state fixtures pass automated assertions (recon-failure-with-math, fraud flag, plain-English disqualification, duplicate guard locks, multi-offer comparison) AND a final manual sweep confirms them visually.
- [ ] Built UI uses no color/font outside the token block; UI copy contains no exclamation marks, em dashes, or emoji.
- [ ] No fund-movement code path exists; no Standard Card / 23-street / securities-module reference appears in the app surface.

## Ambiguity Report

| Dimension          | Score | Min  | Status | Notes                                                                 |
|--------------------|-------|------|--------|-----------------------------------------------------------------------|
| Goal Clarity       | 0.96  | 0.95 | ✓      | Full-P1-functional, spine-first, real local core, hardening → Ph11    |
| Boundary Clarity   | 0.95  | 0.95 | ✓      | Ph10/Ph11 split + P2/P3 + simulated-send + no-external-LLM explicit    |
| Constraint Clarity | 0.96  | 0.95 | ✓      | Dedicated DB, local opendataloader, $0.01 recon, ≤5min, metering       |
| Acceptance Criteria| 0.95  | 0.95 | ✓      | e2e + per-stage gates + 5 fixtures (automated + manual sweep)          |
| **Ambiguity**      | 0.045 | ≤0.05| ✓      | Minimums raised 0.70/0.65/0.75/0.70 → **0.95** by user directive       |

Status: ✓ = met minimum. All dimensions cleared the user-raised 0.95 bar.

**Deferred to discuss-phase (HOW, intentionally not specified here):** Python-in-pnpm/NestJS-monorepo build/deploy integration; opendataloader integration + confidence API + scanned-OCR specifics; canonical-schema field types; funder-signature dictionary sourcing; fit-score weighting formula; design-system component migration from the v1 mockup; hosting (Railway dev → EKS prod).

## Interview Log

| Round | Perspective              | Question summary                              | Decision locked                                                                                          |
|-------|--------------------------|-----------------------------------------------|----------------------------------------------------------------------------------------------------------|
| 1     | Researcher + Simplifier  | Phase-10 scope vs full product?               | Full P1 *functional* MVP, spine-first then waves; **security hardening → new Phase 11**                   |
| 1     | Simplifier               | Build fidelity?                               | Hybrid — real parsing/scrub/matching core, lightweight auth/tenancy now, harden in Ph11                  |
| 1     | Boundary Keeper          | Definition of done?                           | Both: end-to-end spine works AND the 5 selling states are demonstrable                                    |
| 2     | Boundary Keeper          | Exact Ph10/Ph11 foundation line?              | Structural (org-scoped model, basic auth, roles, audit log, basic storage) in 10; all hardening in 11     |
| 2     | Researcher               | Statement corpus available?                   | Yes — real samples (digital-native + scanned); `opendataloader-pdf` (~95%) parses locally, no LLM         |
| 2     | Failure Analyst          | How are the 5 states proven?                  | Curated fixtures per state, each deterministically engineered; spine also runs on real uploads            |
| 3     | Boundary Keeper          | What IS the spine?                            | Full demo spine: intake → parse → recon → scrub → criteria → match → review/package → response tracking   |
| 3     | Boundary Keeper          | Send fidelity in internal testing?            | Simulated — generate package + addressed email body, record the send, transmit nothing (email automation out) |
| 3     | Boundary Keeper          | AI / data-egress posture?                     | Local opendataloader covers parsing without an external LLM; AI criteria-parse is a deferred wave item    |
| 4     | Failure Analyst          | Parse-failure acceptance bar?                 | Graceful-failure baseline (route to Needs Attention + manual entry); confidence-routing if available      |
| 4     | Failure Analyst          | Rigor of the 5-state proof?                   | Both: automated assertion per state + a final manual sweep                                                |
| 4     | Failure Analyst          | "Spine works" definition?                     | Both: one end-to-end fixture flow + independent per-stage gates                                           |
| 5     | Seed Closer              | Postgres topology?                            | Dedicated DB + instance for SUS, segregated from :5432 and :5433                                          |
| 5     | Seed Closer              | Cost-metering requirement?                    | Meter latency + resource proxy per deal (no dollar model while parsing is local)                          |

---

*Phase: 10-mca-parser*
*Spec created: 2026-06-11*
*Next step: /gsd:discuss-phase 10 — implementation decisions (Python-in-monorepo integration, opendataloader wiring, canonical schema, fit-score formula, design-system migration, hosting). A new Phase 11 (security/compliance hardening, CISO-driven) is to be added to the roadmap.*
