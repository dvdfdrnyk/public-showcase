# Phase 10 — Standard Underwriting System (MCA broker underwriting platform)

**Working slug:** `mca-parser` (code dir). **Working product name:** Standard Underwriting
System (SUS). The founder flags **"SUS" as an unfortunate acronym — naming is OPEN** (decide
before any external surface).

**Status:** SEED CONTEXT — captured 2026-06-11 from the founder's feature documentation
(`underwriting-system/code/docs/`). **This is NOT a spec, discussion, or plan.** It seeds
`/gsd:spec-phase 10` → `/gsd:discuss-phase 10` → `/gsd:plan-phase 10`. Every "OPEN" item is
left for those workflows. Treat nothing here as locked.

---

## 1. The concept

A **B2B web application for MCA (merchant cash advance) brokers**. A broker uploads a
merchant's personal + business info and **3 months of bank statements**; the system:

1. **Parses + validates** the statements (the hard technical core),
2. builds a **merchant risk profile** ("the scrub"),
3. **matches** the deal against the broker's own **lender criteria**, and
4. **queues ranked submissions** for broker review or **auto-sends** to opted-in lenders.

The broker keeps their existing CRM — **this is a destination, not an integration.** The
system **never touches funds** (no ACH/payments, ever).

**Users:** Broker **rep** (submit, review, send) and broker **admin** (+ lender criteria,
team, settings, auto-send). A lender-side response portal is explicitly **future / out of
scope**.

## 2. ⚠️ Distinct product — NOT the Standard Card / 23-street

The docs are emphatic: **do not reference the consumer card, 23-street, the securities/portfolio
underwriting module, or any consumer-brand surface anywhere in this app.** SUS is the **B2B
underwriting surface of 23 Street** — a different product from the securities-backed consumer
card that the rest of this repo (`risk-engine` / `b2b-api` / `standard-app` / `standard-website`
+ Phases 1–9) builds. The only future link is a **P3 interface-only hook**: a "guarantor
portfolio module" integration point to the securities engine (no implementation).

**→ This strongly reframes the phase-vs-milestone question (see §9).**

## 3. Core modules (from the capabilities + feature docs)

1. **Deal intake** — new-deal form (merchant + business: legal name, DBA, EIN, NAICS, state,
   TIB, entity type); drag-drop multi-file upload (statement PDFs, signed app, voided check);
   **consent gate** (signed merchant authorization required — all sends hard-blocked without
   it); **duplicate detection** (EIN + fuzzy business-name); status chips (Processing, Needs
   Review, Matched, Sent, Funded, Declined, Flagged).
2. **Document processing pipeline** *(the riskiest/most novel work)* — async per-file status;
   **Tier 0** classification (digital-native vs scanned, bank ID from layout); **Tier 1**
   per-bank template parsers (config-driven, add-a-bank-without-code); **Tier 2** generic
   OCR/VLM parser to a **canonical statement schema**; **reconciliation gate** (begin + credits
   − debits vs stated ending, $0.01 tolerance, per month); **retry ladder** → "Needs Attention"
   + manual entry; **fraud signals** (PDF metadata, recon breaks, missing months, font
   inconsistency); a **benchmark harness** picks the winning generic parser.
3. **Merchant profile / "the scrub"** — derived metrics from canonical transactions only (true
   monthly revenue with transfer/MCA/return exclusions, avg daily balance, negative days, NSF,
   deposit count + consistency, MoM trend); **existing-position detection** (recurring-debit
   matching vs a funder-signature dictionary → cadence + burden); **explanation layer** ("how
   this is calculated" on every derived number — a system invariant, not a feature); one-page
   summary-sheet PDF.
4. **Lender criteria engine** — lender CRUD; structured criteria model (min revenue, min TIB,
   FICO floor, restricted industries/states, max positions, position appetite 1st–3rd, max
   negative days, NSF tolerance, advance range, min ADB); **versioning** with history;
   **AI-assisted criteria-sheet parsing** (upload PDF → draft → admin confirms field-by-field;
   **never auto-activates**).
5. **Matching engine** — Stage 1 binary **knockouts** with plain-English reasons; Stage 2
   **deterministic, explainable fit score** (weighted headroom, per-criterion detail);
   **duplicate-submission guard** (lender locked within a resubmission window); match runs
   persisted with the **criteria version used** (dispute reproducibility).
6. **Review + send** — review queue by age; lender selection from ranked matches; **submission
   package generator** (standardized application PDF + statements + summary sheet); email from
   the **broker's own sending identity**; per-send record (contents hash, recipients, ts).
7. **Auto-send (P2, Desk-tier gated)** — per-lender opt-in; all-gates-required (fit threshold,
   zero fraud flags, recon pass, consent present, parser silent-error rate < 1%); activity log;
   tenant kill switch.
8. **Submission tracking + responses** — per-deal timeline; manual response logging
   (approved/declined+reason/offer: amount, factor rate, term, cadence); **offer comparison**;
   response data later feeds the outcome-trained model + lender analytics.
9. **Analytics** — placement rate, lender performance (approval rate, response time, offer
   quality), operational (intake→first-send, parse-failure rate, fraud-flag rate).
10. **Settings/admin** — team + roles, sending-identity domain verification, plan/usage, data
    retention config, **immutable audit log** (every view/edit/send/criteria-change/login).

## 4. The five "selling" states the v1 mockup proves
Recon **failure with the math visible**; a **fraud flag**; a **plain-English disqualification**;
the **duplicate-submission guard**; a multi-offer **comparison**. (These anchor the demo.)

## 5. Product build-phasing (the docs' OWN P1/P2/P3 — distinct from GSD phases)
- **[P1] MVP / contract scope** — foundation (multi-tenant, auth+MFA, roles, audit, encrypted
  docs), intake, the full parsing pipeline + reconciliation + fraud signals, the scrub metrics +
  position detection + explanation layer + summary PDF, lender criteria engine, matching
  (knockouts + fit score + dup guard), review+send, manual response tracking, P1 analytics,
  team/identity/retention admin, P1 security/compliance (field-level PII encryption, SOC-2-grade
  access logging from day one, anonymization utility for the modeling corpus).
- **[P2] post-MVP** — SSO, email-in intake, auto-send, criteria-deviation tracking, outcome-
  trained fit model, inbound email parsing, cohort analytics, Stripe billing, SOC 2 automation.
- **[P3] platform convergence** — public API + key management, **securities-engine guarantor
  hook (interface only)**, broker-facing benchmark stats. *(P3 is where SUS touches the rest of
  the repo — until then it is architecturally separate.)*
- **Future modeling tracks named in the docs:** **Phase A** (corpus-derived industry benchmarks
  → risk indicators) and **Phase B** (outcome-labeled default-probability risk score).

## 6. Stack + architecture (founder assumptions — confirm in spec)
- **React** front end, **Python** backend (the parsing pipeline), **Postgres**, **multi-tenant
  from day one** (org-scoped; no cross-tenant reads at the query layer).
- **Repo layout** (set up 2026-06-11): `underwriting-system/code/` → `frontend/` (React app; target
  Vite + TS + Tailwind + shadcn/ui mirroring `standard-app/standard-card`; the v1 mockup sits in
  `frontend/reference/` and is migrated into `frontend/src/` components during the build),
  `backend/` (Python processing, expanded later), `docs/` (source docs). Standalone (not a root
  pnpm-workspace member, like `standard-app`). See the per-dir READMEs.
- ⚠️ **Stack divergence from this repo:** the monorepo is **pnpm + NestJS/Turborepo** (`CLAUDE.md`:
  pnpm only). SUS introduces a **Python service** — a real architecture question for discuss:
  separate service vs. polyglot monorepo, how it's built/deployed, and whether the React FE is a
  Vite SPA (like `b2b-api-frontend`). **OPEN.**
- Non-functionals: parse completes/fails visibly **≤ 5 min** (no infinite spinners), **per-deal
  parsing cost metering** (unit economics), **every number traceable to inputs**, tenant data
  export, design-system compliance.

## 7. Design system (already aligned to 23 STREET DS V2)
- B2B **institutional / Bloomberg-terminal register** — explicitly **not** the consumer card's
  luxury identity (no card language, no Playfair for data). Dark theme reusing the **same 23
  STREET tokens** ingested earlier this session (Midnight/Charcoal/Ash/Smoke + Ivory/Silver/Stone),
  **plus a new app-surface accent `--warning #D9A55B`** (fraud/needs-review) alongside
  Error/Positive. Playfair Display only for screen titles + headline stat figures; **Inter**
  everywhere else (tabular-nums for all figures). **23 STREET wordmark from SVG only, never
  typeset.** Full token block + component specs in `docs/sus-design-prompt.md`.
- **UI copy rules (product constraint):** declarative, sentence-case body, uppercase tracked
  labels, **no exclamation marks, no em dashes, no emoji.** (Applies to SUS UI, not these
  internal planning docs.)

## 8. Compliance / security surface (flagged, like Phase 9)
SUS handles **merchant PII + 3 months of real bank-statement data** — a serious data surface.
Docs require, in P1: **field-level encryption for SSN/sensitive IDs (masked in UI, excluded from
logs)**, encrypted-at-rest documents + signed/expiring URLs, **SOC-2-grade access logging from
day one**, retention + deletion jobs, and an **anonymization utility** for the modeling corpus.
A DPA gate applies to any third-party API that sees statement contents (e.g. an OCR/VLM vendor).
**A dedicated security/CISO-advisory pass (mirroring `09-CISO-SECURITY-ADVISORY.md`) is likely
warranted** — resolve in spec/discuss. Per the compliance-folder-location note, compliance
artifacts belong at project-root `3. Compliance/`.

## 9. Open decisions — what spec + discuss must resolve (lead with #1)
1. **Phase vs. milestone — RESOLVED 2026-06-11:** kept as a **single Phase 10** (founder), to be
   planned with many waves/plans like Phase 9 (which ran 14 plans). SUS is a distinct product with
   its own P1/P2/P3 roadmap and ~13 feature areas; revisit a milestone split only if scope balloons
   during spec/plan.
2. **Naming** — "SUS" acronym is flagged unfortunate; product name OPEN.
3. **Backend stack integration** — Python parsing service inside a pnpm/NestJS monorepo (§6).
4. **Parsing pipeline approach** — Tier 0/1/2 design, the canonical schema, OCR/VLM vendor
   choice + benchmark harness, fraud-signal heuristics. The core technical risk.
5. **Security/CISO advisory** + compliance posture (§8); SOC 2 path.
6. **MVP cut** — confirm the P1 line vs. P2/P3 (the docs propose it; spec ratifies).
7. **Modeling tracks A/B** sequencing (corpus benchmarks, outcome-labeled scoring) — later.
8. **Securities-engine convergence (P3)** — the guarantor-portfolio interface hook; keep
   interface-only until then.

## 10. Inputs in this repo (folded from the founder's docs, 2026-06-11)
- `underwriting-system/code/docs/sus-capabilities.md` — capabilities + screen inventory + design posture.
- `underwriting-system/code/docs/sus-feature-list.md` — full production feature inventory, P1/P2/P3-tagged.
- `underwriting-system/code/docs/sus-design-prompt.md` — the AI design prompt: design tokens,
  component specs, 10-screen spec, acceptance checklist.
- `underwriting-system/code/frontend/reference/standard-underwriting-system-v1.html` — **existing
  frontend v1** (AI-generated React mockup, 10 screens, hardcoded sample data; ~7.5 MB bundled
  artifact). Migrated into `frontend/src/` components during the Phase 10 build.

---

*Seed authored 2026-06-11 from founder feature docs. Naming for any external-facing derivative:
product = "Standard Underwriting System" working mark (rename pending); entity verbs → "23 Street";
never "23-street"/the card here. `mca-parser` is an internal working slug.*
