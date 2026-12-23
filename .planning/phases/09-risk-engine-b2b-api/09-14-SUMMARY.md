---
phase: 09-risk-engine-b2b-api
plan: 14
subsystem: docs
tags: [lendapi, marketplace, flow-builder, research-deliverable, d-26, req-15, d-29, ecoa, adapter-phase-seed, no-code]

# Dependency graph
requires:
  - phase: 09-06
    provides: "the built Mode-A synchronous underwrite path + the tiered report + the D-29 ECOA reason-code comment on the denied path — the real /v1 surface the MD maps onto"
  - phase: 09-11
    provides: "the versioned OpenAPI 3 spec at /docs + GETTING-STARTED.md + the FIELD_TIERS-injected UnderwriteReport_<tier> schemas — the real request/response shapes the MD references"
provides:
  - "4. Code/b2b-api/LENDAPI-INTEGRATION-RESEARCH.md: the D-26 / Req-15 research deliverable — marketplace listing path, flow-builder node model, auth handshake, request/response mapping, data+consent flow, the folded open integration questions, and the seed for a future LendAPI-adapter phase"
affects: []

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Research-only deliverable grounded in the ACTUAL built API surface (the prior 13 plans merged), not a pre-build scout: every mapping references the real /v1 endpoints, the sk_<env>_ keys, the FIELD_TIERS tiers, and the OpenAPI /docs"
    - "Vendor-facing naming honored: 23 Street (entity) / Standard (product); 23-street is the internal codename only; the @23-street/* npm scope appears only in code-path references"

key-files:
  created:
    - "4. Code/b2b-api/LENDAPI-INTEGRATION-RESEARCH.md"
  modified: []

key-decisions:
  - "Recommended primary flow-node mode = Mode C (delegated Plaid token, verified, synchronous) falling back to Mode A (self-reported, sync); Mode B (Hosted Link) is async and parked as a deferred/referred branch because a flow node that blocks on a consumer redirect is awkward in LendAPI's Decision Engine (D-19)"
  - "Standard is positioned as a decisioning DATA-SOURCE node (emits credit_limit/decision/apr_tier as custom attributes), NOT a terminal decision — the LendAPI tenant's own Rules Studio decides approve/decline, mirroring the sovereign-engine seam (APR-tier transition logic lives in LendAPI rules)"
  - "One LendAPI tenant maps to one Standard subscriber/account (D-03) with a per-tenant sk_<env>_ key as the recommended credential model — reuses the already-built multi-tenant account/key/tier/BOLA model"
  - "The D-29 ECOA wrinkle (reason_codes are full-tier-only, so a base/standard-tier flow consumer gets a denial with no reason codes — possibly conflicting with their adverse-action duty) is SURFACED as counsel-gated with candidate framings, explicitly NOT resolved as policy"

requirements-completed: ["Req 15", "D-26", "D-29 (surfaced, not resolved)"]

# Metrics
duration: 13min
completed: 2026-06-03
---

# Phase 09 Plan 14: LendAPI Integration Research Markdown Summary

**A 34.8 KB research-only deliverable (`4. Code/b2b-api/LENDAPI-INTEGRATION-RESEARCH.md`) describing how the built 3-mode tiered-report B2B API (the Standard Risk Underwriting API) would be listed on LendAPI's marketplace and integrated into LendAPI's flow-builder / Decision Engine — the marketplace listing path, the flow-builder node model (inputs/outputs/placement, with Mode C recommended + Mode B parked async), the opaque-bearer-key auth handshake, the request/response mapping of the cumulative tiered report onto LendAPI custom attributes, the subject-ref/no-raw-input/Plaid-CoR data+consent flow, the folded LendAPI open integration questions (Appendix A technical mechanics, tagged adapter-phase-MUST-resolve), and a gated seed (entry conditions + next-steps + setup walkthrough) for a future LendAPI-adapter phase — grounded throughout in the real /v1 surface, with the D-29 ECOA reason-code-gating wrinkle surfaced as counsel-gated.**

## Performance

- **Duration:** ~13 min
- **Completed:** 2026-06-03
- **Tasks:** 1 (`type="auto"`, no checkpoints — fully autonomous Pattern A)
- **Files:** 1 created

## Accomplishments

- **Task 1 — wrote the LendAPI integration research markdown (no code).** Eight sections per the
  plan's action spec:
  1. **Overview & posture** — what was actually built (the real `/v1` table + the full-tier report
     envelope), the demo/sandbox shape, the adapter-code-is-deferred boundary, IP-sovereignty, and
     the "two LendAPI seams, don't conflate them" clarification (23 Street's own lending side
     integrating LendAPI vs. Standard as a marketplace *vendor module* — this MD is the latter).
  2. **Marketplace / vendor listing path** — where Standard sits (net-new decisioning data source;
     LendAPI has no investments category), the 6-step listing/onboarding sequence, the
     credential-provisioning model, and the T-09-53 information-disclosure guard (public surface +
     scopes only).
  3. **Flow-builder node model** — an ASCII diagram of the Standard node inside a tenant flow; which
     input mode fits (Mode C primary, Mode A fallback, Mode B parked async per D-19); node placement
     as a data source, not a terminal decision.
  4. **Auth handshake** — a pseudo-flow sequence diagram of key provisioning → decision-time bearer
     call → 401/429 handling; notes on no-OAuth-v1, rotation/revocation (D-06), rate-limit posture
     (D-11/12), env discipline.
  5. **Request/response mapping** — request table (subject_ref/positions/token/Idempotency-Key) +
     response table mapping the cumulative tier ladder onto suggested LendAPI custom attributes, with
     the structured-object-vs-flat-scalars open question, and the **D-29 ECOA wrinkle** written out
     as counsel-gated with three candidate framings (not pre-decided).
  6. **Data + consent flow** — an ASCII diagram across the three modes; subject-ref pseudonymization,
     no-raw-input persistence (Req 8), no-raw-brokerage-data-crosses (PLAID-LENDAPI-BOUNDARY), the
     Plaid CoR + ES256-verified Hosted Link webhook (T-09-34), audit (D-09).
  7. **Open questions (folded)** — the open integration questions: the
     Appendix A technical mechanics (A1–A7) tagged `[adapter-phase MUST resolve]` where the adapter
     contract can't be fixed without the answer; called out A1 as the highest-value answer.
  8. **Seed for the adapter phase** — entry-condition gates (A1 seam answers,
     custom-attribute schema, Plaid CoR, D-29-to-counsel), an 8-item next-steps list, and a
     setup-walkthrough sketch (bash to stand up the API + the adapter's reading list).

  Includes the required ASCII pseudo-flow diagrams (flow node → `/v1` endpoint → tiered report → back
  into the flow). Vendor-facing naming honored throughout (23 Street / Standard; 23-street only as the
  internal codename / `@23-street/*` code-path scope).

## Decisions Made

- **Mode C is the recommended primary flow-node mode** (verified provenance, synchronous), Mode A the
  fallback, Mode B parked as a deferred async/referred branch — because a synchronous LendAPI decision
  node cannot cleanly block on a consumer Plaid-Link redirect (D-19 "low-traffic, revisit once the
  integration shape is known").
- **Standard = a decisioning data-source node, not a terminal decision** — the LendAPI tenant's Rules
  Studio owns approve/decline using Standard's emitted custom attributes (mirrors the sovereign-engine
  seam in LENDAPI-INTEGRATION.md §4.1).
- **One LendAPI tenant ≙ one Standard subscriber/account** (D-03) with a per-tenant `sk_<env>_` key —
  the recommended credential model, reusing the built account/key/tier/BOLA machinery.
- **D-29 ECOA wrinkle surfaced, not resolved** — described as counsel-gated with candidate framings
  (require full-tier for adverse-action consumers / always emit but gate display / contractual
  carve-out); explicitly left for counsel per the content guard + SPEC Boundaries.

## Deviations from Plan

None — plan executed exactly as written (single autonomous task, no checkpoints). One within-scope
clarification added that the plan implies but does not name: an explicit "two LendAPI seams"
note distinguishing 23 Street's own lending-side integration of LendAPI (Stack B) from Standard offered
*as* a marketplace vendor module (the subject of this MD), to prevent a future session conflating the
two directions of the same Decision-Engine seam. No Rule 1/2/3/4 items.

## Threat Surface

- **T-09-53** (research MD over-exposing internals/secrets) — mitigated: the MD documents only the
  public `/v1` surface + the tiered output fields + the key scopes; no real keys, no internal secrets,
  no engine internals. An explicit information-disclosure guard note is written into §2.2.

No new security surface (research document; no runtime trust boundary). No threat flags.

## Known Stubs

None. This is a complete research deliverable, not a stub. The *adapter code* it seeds is an
intentionally deferred future phase (CONTEXT Deferred Ideas), gated on the §7 open integration
answers — documented as such in §1.2 and §8.1, not a stub.

## Test Results

- Plan automated gate (node content-lint on `LENDAPI-INTEGRATION-RESEARCH.md`):
  **`LendAPI research MD OK (34768 chars)`** — all required sections present
  (`marketplace`, `flow-builder`, `auth`, `consent`, `tiered`, `Mode A`, `open question`); no fenced
  `ts`/`typescript`/`js` code blocks (Req 15 research-only); length ≥ 3000 chars.

## Next Phase Readiness

- The MD is the entry point for the deferred **LendAPI-adapter phase** — §8 gives the gates,
  next-steps, and a setup walkthrough. The adapter phase starts only after the §7 A1 seam
  mechanics are answered.
- **Counsel handoff:** the D-29 ECOA reason-code/adverse-action wrinkle (§5.3) is on counsel's plate
  before any production lender uses Standard via LendAPI.
- With this plan complete, the remaining open Phase-9 item is Plan 09-13 (dashboard + subscriber
  auth, `autonomous:false`) and the batched global manual-verify sweep (D-28: 09-08 migration, 09-12
  gateway bring-up, 09-13 dashboard UX).

## Self-Check: PASSED

- `4. Code/b2b-api/LENDAPI-INTEGRATION-RESEARCH.md` exists on disk (34768 chars).
- Task commit `1c96337` is in history (`docs(09-14): LendAPI integration research MD ...`).
