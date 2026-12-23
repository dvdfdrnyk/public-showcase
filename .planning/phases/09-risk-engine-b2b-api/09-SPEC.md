# Phase 9: Risk Engine B2B Underwriting API (LendAPI Vendor Module) — Specification

**Created:** 2026-06-03
**Ambiguity score:** 0.08 (gate: ≤ 0.20)
**Requirements:** 15 locked

## Goal

Expose the existing risk engine as a **paid-API-key-gated, multi-tenant B2B REST API** that accepts
a consumer's portfolio (via three input modes) and returns a **tiered underwriting report** (credit
limit + decision status + APR, with LTV / reason-codes / inputs gated to higher token tiers) — built
as a **demo/sandbox vertical slice** (production-SHAPE code, sandbox keys, synthetic/sandbox data, no
real consumer PII, no real billing enforcement), with a tenant-facing self-service developer
dashboard and a research-only markdown for the future LendAPI flow-builder integration.

## Background

The risk engine and its outputs already exist in `apps/api` (Phase 8). `RiskEngineService.assess()`
produces a `RiskAssessment` = `{ aprTier ('connected_12pct'|'unconnected_30pct'), aprBps (1200|3000),
creditLimitRecommendation (USD), ltv (0–0.65|null), reasonCodes[], computedAt, inputs{portfolioValue,
itemCount, lastRefresh} }`. Credit-limit math is the deterministic `computeBlendedCredit` LTV-ladder
(confirms the engine is **rules-based**, not ML — no model-governance burden, though ECOA/Reg B
adverse-action reason codes still apply). Phase 8 also shipped the eligibility gate, a real
`react-plaid-link` + transactional token-exchange path, and a demo auth model: opaque bearer tokens →
`{userId, role∈{cardholder,devops}}` from a `DEMO_BEARER_TOKENS` env map, with `assertOwnScope()` as
the only object-level-authz control and **no rate limiting, no per-key scoping, no metering**.

**What does NOT exist today:** any external/paid API surface, API-key auth with scopes, rate limiting,
an underwriting-report endpoint, output field-scoping, usage/cost metering, report-access audit
logging, multi-tenant isolation, a tenant-facing dashboard, or a consumer-data store separate from the
demo seed. Phase 9 builds that surface as a wrapper around the unchanged engine.

This is the **largest compliance/security escalation in the roadmap** — the first time the system
handles consumer financial data over a public, paid API. Authoritative advisory context lives in
`09-CISO-SECURITY-ADVISORY.md` (23 Street CISO Agent, DRAFT/unreviewed) and the seed in
`09-PHASE-INTENT.md`. Decided-first forks: **D1 = B2B** (resolved); **D2** (BaaS-vs-own-NY-license) =
OPEN, counsel/leadership; **D3 = rules-based** (resolved). The fair-lending legal layer
(FCRA/ECOA/TILA/UDAAP) requires counsel and gates **launch**, not this build.

## Requirements

1. **Three input-mode endpoints**: The API accepts a portfolio via three modes, each as its own endpoint with its own request contract.
   - Current: no external input endpoint exists; the engine is fed internally from Plaid-refreshed DB holdings
   - Target: **Mode A** (raw holdings JSON — v1 default), **Mode B** (API initiates Plaid Link → token-exchange → holdings, reusing Phase 8 Plaid code), **Mode C** (caller supplies a Plaid access token; API pulls holdings) — all three built and reachable as distinct endpoints; all three feed the unchanged engine
   - Acceptance: each of Modes A/B/C accepts a valid input and produces a schema-valid underwriting report in an automated test; an invalid input to any mode returns a safe validation error (not a 500/stack trace)

2. **Synchronous + async-bulk job classes**: The underwrite surface offers a synchronous path for small jobs and an async path for bulk/large jobs.
   - Current: no API job model exists
   - Target: a **synchronous** underwrite path enforces a max request body size + max positions-per-portfolio (oversize → 413/422) and targets p95 < ~5s; an **async bulk** path accepts a (size-uncapped) request, returns a job id, computes asynchronously, and lets the tenant poll for the report
   - Acceptance: a small valid request to the sync path returns a report inline; an oversize request to the sync path returns 413/422; a bulk request returns a job id and a subsequent poll returns the completed report

3. **Tiered underwriting report**: The report is one schema whose returned fields are gated by the calling key's output tier.
   - Current: the internal `GET /risk/:userId` returns the full snapshot (reason codes stripped only for the `cardholder` role)
   - Target: a **base tier** returns credit limit + decision status (approved/denied) + APR tier; **extended tier(s)** additionally return LTV + reason codes + input summary + computedAt; field gating is enforced server-side
   - Acceptance: a base-tier key receives only base fields (extended fields absent from the payload); an extended-tier key receives the extended fields; both verified by automated test against a known portfolio

4. **Single source-of-truth field→tier map**: One file declares every report field's minimum tier and type.
   - Current: no such mapping exists; field exposure is hard-coded per-role in `risk-read.controller.ts`
   - Target: a single declarative module (e.g. `{ credit_limit: tier0, bps: tier1, ltv: tier1, reason_codes: tier2, ... }` with types) is the sole authority for which tier exposes which field; the serializer derives the response shape from it
   - Acceptance: a test proves that editing only the field→tier map changes which fields a given tier returns — no other code change required

5. **Long-lived opaque API keys with scopes**: Access is gated by opaque secret API keys carrying scopes, with rotation + revocation.
   - Current: opaque bearer tokens map to `{userId, role}` with no scopes, rotation, or revocation
   - Target: each tenant holds opaque API key(s); a key carries **rate-limit tier**, **output field tier**, and **environment (sandbox|prod)** scopes; keys can be rotated and revoked; key values are never logged (counts/shapes only)
   - Acceptance: a request with a valid key succeeds; a revoked/rotated-out/unknown key returns 401; a key's scopes are resolved server-side and drive enforcement (verified by test)

6. **Per-key rate limiting (structure)**: Requests are throttled by named tiers, per-key and per-IP.
   - Current: no rate limiting exists anywhere in `apps/api`
   - Target: ≥2 named rate tiers; limits enforced **per-key AND per-IP**; over-limit returns HTTP 429 with a `Retry-After` header; a limit-hit emits an alert/log signal. (Concrete request/min + quota numbers are deferred to discuss-phase; the structure + 429 contract are locked here.)
   - Acceptance: exceeding a key's configured limit returns 429 + `Retry-After`; a separate key on a higher tier is unaffected; the limit-hit produces a log/alert record

7. **Edge enforcement: in-app guards + gateway/WAF**: Auth, scope, and throttle are enforced in-app AND behind an API gateway/WAF.
   - Current: only an in-app bearer guard exists; no gateway/WAF
   - Target: NestJS in-app guards enforce key auth + scope + throttle; the API is additionally fronted by a **local/containerized API gateway/WAF** in the demo. (An AWS-hosted gateway is gated on workload-stack restoration — see Constraints.)
   - Acceptance: the API is reachable only through the gateway in the demo topology; in-app guards still reject unauthorized/over-limit requests if hit directly (defense in depth) — both verified

8. **Stateless compute + pseudonymous report persistence**: Raw input is never persisted; the report is stored under a caller-supplied opaque subject ref.
   - Current: no external request data is stored; internal snapshots are keyed by real `userId`
   - Target: the raw input portfolio is **never persisted**; the generated report is stored keyed by a **caller-supplied opaque subject ref** (no consumer names/PII stored); data is pseudonymized + encrypted-in-transit, not "anonymized"
   - Acceptance: after an underwrite call, no raw input portfolio row exists in storage; a report row exists keyed by the opaque subject ref; no consumer PII field is present in the stored report

9. **Per-request audit log**: Every underwrite and every report fetch writes a tamper-evident audit record.
   - Current: no report-access audit logging exists (the DETECT function is the project's weakest area)
   - Target: each request writes an audit record = `{ apiKeyId, endpoint, subjectRef, timestamp, outcome, sourceIP }`; raw input + key values are never in the record
   - Acceptance: an underwrite request and a report fetch each produce exactly one audit record with all six fields populated and no PII/secret leakage (verified by test)

10. **Tenant-scoped report retrieval (BOLA)**: A stored report is retrievable only by the tenant that created it, re-verified every request.
    - Current: `assertOwnScope()` is `userId`-based for internal reads; no tenant concept exists
    - Target: a `GET` report endpoint returns a report **only** to the API key/tenant that created it; ownership is re-verified server-side on every fetch (never trusting a client-supplied id alone); report ids are opaque + non-enumerable (UUID). (Short-lived signed report URLs are a noted later MVP upgrade — out of v1.)
    - Acceptance: tenant A fetching tenant B's report id returns 403 (BOLA test in CI); a tenant fetching its own report by its opaque id succeeds

11. **Usage + cost shadow meter (no billing enforcement)**: Usage and would-be cost are metered per tenant/tier without charging.
    - Current: no metering exists
    - Target: a counter records requests per key/tier and computes a **simulated** cost (what production billing *would* incur), to inform pricing + rate-tier design; **no real billing/payment is enforced**
    - Acceptance: the meter increments per request; a query returns per-key/per-tier counts + simulated cost that match a known request sequence (verified by test)

12. **Tenant-facing self-service developer dashboard**: The API subscriber (= the dashboard admin) manages their own keys, tier, and cost view.
    - Current: no dashboard exists; the existing token map is env-only
    - Target: a dashboard, accessed by **the API subscriber/client** (auth separate from the B2B API keys), provides: a **simulated cost-breakdown view** (wired to the shadow meter), self-service **tier upgrade/downgrade**, **key generate/regenerate/delete**, and supporting usage/dev-panel views
    - Acceptance: from the dashboard a subscriber can generate a key, regenerate it (old value stops working → 401), delete/revoke it, change their tier, and see a cost breakdown reflecting their usage — verified end-to-end

13. **Multi-tenant isolation + API documentation**: At least two isolated sandbox tenants, with versioned API docs.
    - Current: single demo identity space; no API docs / OpenAPI
    - Target: ≥2 sandbox tenants each with their own key(s)/tier, isolated such that one tenant cannot see another's reports/keys/usage; a versioned **OpenAPI spec** (`/v1`) + a getting-started doc are produced
    - Acceptance: cross-tenant access (reports, keys, usage) is denied; the OpenAPI spec validates and documents every public endpoint; the getting-started doc walks a sandbox key from issuance to a first report

14. **Output minimization + safe errors**: Responses never leak engine internals; denials are generic.
    - Current: internal controllers return raw snapshots; error handling is internal-grade
    - Target: API responses return only fields the key's tier entitles; error + denial responses never expose stack traces, raw inputs, internal ids, model features, or raw scores; an ineligible/denied portfolio returns a generic decision (reason detail only at the entitled tier)
    - Acceptance: a forced engine/error path returns a sanitized error (no stack trace/internal id); a denied portfolio returns a generic denial at base tier; reason detail appears only for an entitled extended-tier key

15. **LendAPI integration research markdown (no code)**: A research deliverable describes how this API would integrate with LendAPI.
    - Current: the LendAPI flow-builder integration mechanics are unknown
    - Target: a markdown document researching how to place this API on LendAPI's marketplace / integrate into their flow-builder (node model, auth handshake, expected response shape, marketplace/vendor path) — **research only, no integration code**
    - Acceptance: the markdown exists in the phase dir, covers the marketplace + flow-builder integration paths, and is concrete enough to seed planning for a later LendAPI-adapter phase

## Boundaries

**In scope:**
- A generic, multi-tenant B2B REST API (`/v1`) wrapping the unchanged Phase 8 engine
- Three input-mode endpoints (A raw holdings [default], B we-run-Plaid, C delegated Plaid token), all built
- Synchronous (size-capped, p95 ~5s) + async-bulk (job id + poll, uncapped) job classes
- Tiered underwriting report + a single field→tier source-of-truth map
- Opaque API keys with scopes (rate-tier, output-field-tier, environment), rotation + revocation
- Per-key + per-IP rate limiting (≥2 tiers, 429 + Retry-After, limit-hit alerting); structure locked, numbers deferred
- In-app guards + a local/containerized API gateway/WAF
- Stateless compute (no raw-input persistence) + pseudonymous report persistence + per-request audit log
- Tenant-scoped report retrieval with BOLA enforcement + opaque non-enumerable ids
- Usage + cost **shadow meter** (counts + simulated cost; no charging)
- Tenant-facing self-service developer dashboard (cost breakdown, tier up/down, key lifecycle)
- ≥2 isolated sandbox tenants; versioned OpenAPI + getting-started docs
- Output minimization + safe error handling + generic denials
- Explicit automated tests for **every feature, especially CISO-compliance controls**
- A LendAPI-integration **research markdown** (no code)

**Out of scope:**
- Real billing / payment enforcement (Stripe/invoicing) — shadow meter only; money is not moved
- Modifying the risk-engine math — reused verbatim from Phase 8; handled on a separate track entirely outside these phases
- LendAPI flow-builder adapter **code** — research markdown only; the adapter is deferred to a later phase
- Real consumer PII / production data store — sandbox/synthetic data only
- Cognito/JWT for B2B keys — opaque keys for the demo (Cognito deferred project-wide to AWS migration)
- Hybrid key→short-lived-token credential model, signed report URLs, input-mode-permission scope — noted later-MVP upgrades, not v1
- Fair-lending **legal sufficiency** of reason codes / adverse-action notices — counsel-gated; reason codes are surfaced (extended tier) but legal adequacy is deferred
- D2 regulatory determination + AWS-hosted production gateway/WAF — gated on counsel/leadership + workload-stack restoration

## Constraints

- **Built in `apps/api` (NestJS, pnpm monorepo)**; reuses the Phase 8 engine (`RiskEngineService`, `computeBlendedCredit`, eligibility gate, `RiskAssessment` shape) **without modifying the math**.
- **Demo gateway/WAF is local/containerized.** The AWS workload stacks are torn down (standing restoration flag); an AWS-hosted gateway is gated on stack restoration and is out of v1.
- **Auth transport:** keys travel in the `Authorization` header over TLS — never in a URL/query param.
- **API versioning:** all public endpoints under `/v1`; a deprecation/versioning posture is documented.
- **Performance:** sync underwrite p95 < ~5s (reuses the Phase 8 engine assess budget); sync path enforces payload + holdings caps; bulk path has no size cap.
- **Data:** pseudonymous caller-supplied subject ref; no raw-input retention; encryption in transit; sandbox/non-prod segregation enforced via the environment key scope.
- **Testing:** every feature has explicit automated tests; compliance controls (BOLA, field-scope, no-leak, key lifecycle, audit, metering) are test-covered; MVP functionality is signed off by **manual pass-throughs + the test results**.
- **Deferred to discuss-phase (HOW):** concrete rate-tier numbers/quotas, exact endpoint routing/route matrix, async job-store + poll mechanics, the gateway/WAF product choice, dashboard tech + location, and the report/key/tenant persistence schema.

## Acceptance Criteria

- [ ] Each of Modes A, B, C accepts valid input and returns a schema-valid tiered underwriting report (sync); the async-bulk path returns a job id then a completed report on poll
- [ ] Oversize request to the sync path → 413/422; invalid input → safe validation error (no 500/stack trace)
- [ ] Base-tier key receives only base fields; extended-tier key receives extended fields (LTV/reason codes/inputs) — enforced server-side
- [ ] Editing only the field→tier source-of-truth map changes which fields a tier returns (no other code change) — proven by test
- [ ] Valid key succeeds; revoked / rotated-out / unknown key → 401
- [ ] Over-limit request → 429 with `Retry-After`; per-key and per-IP limits both enforced; limit-hit logged/alerted
- [ ] Cross-tenant report access → 403 (BOLA test in CI); report ids are opaque/non-enumerable
- [ ] Raw input portfolio is never persisted; report stored under the opaque subject ref with no consumer PII
- [ ] Every underwrite + every report fetch writes one audit record `{apiKeyId, endpoint, subjectRef, timestamp, outcome, sourceIP}` with no secret/PII leakage
- [ ] Shadow meter increments per request and a query returns per-key/per-tier counts + simulated cost matching a known sequence; no real charge occurs
- [ ] From the dashboard, a subscriber can generate/regenerate/delete a key (old value → 401), change tier, and view a cost breakdown reflecting usage
- [ ] ≥2 sandbox tenants are isolated (no cross-tenant reports/keys/usage); OpenAPI spec validates and documents every public endpoint; getting-started doc runs a key to a first report
- [ ] Error/denial responses never expose stack traces, raw inputs, internal ids, or engine internals; denials are generic at base tier
- [ ] The API is reachable only via the gateway/WAF in the demo topology; in-app guards still reject unauthorized/over-limit direct hits
- [ ] The LendAPI-integration research markdown exists and covers the marketplace + flow-builder integration paths
- [ ] Every feature — especially the compliance controls above — has explicit automated tests; the suite is green and the manual pass-through checklist is signed off

## Ambiguity Report

| Dimension          | Score | Min  | Status | Notes                                                                 |
|--------------------|-------|------|--------|-----------------------------------------------------------------------|
| Goal Clarity       | 0.93  | 0.75 | ✓      | Demo-grade generic B2B API; tiered report; 3 modes; scoped opaque keys |
| Boundary Clarity   | 0.92  | 0.70 | ✓      | Explicit in/out incl. shadow-meter, dashboard, research-MD, math-out   |
| Constraint Clarity | 0.90  | 0.65 | ✓      | Stateless, audit, BOLA, sync+async, in-app+WAF; rate numbers→discuss   |
| Acceptance Criteria| 0.91  | 0.70 | ✓      | 16 pass/fail checks + per-feature test mandate + manual pass-through   |
| **Ambiguity**      | 0.08  | ≤0.20| ✓      | User-set bar: every dimension ≥ 0.90 — met                            |

Status: ✓ = met minimum, ⚠ = below minimum (planner treats as assumption)

## Interview Log

| Round | Perspective        | Question summary                          | Decision locked                                                                 |
|-------|--------------------|-------------------------------------------|---------------------------------------------------------------------------------|
| 1     | Researcher         | Phase altitude given gated dependencies?  | Demo/sandbox vertical slice (prod-shape, sandbox keys, no real PII/billing)      |
| 1     | Researcher         | v1 input mode?                            | All three; Mode A default, B/C alternatives; preferred mode refined later        |
| 1     | Researcher         | LendAPI-specific vs generic API?          | Generic B2B API now; LendAPI adapter deferred                                    |
| 2     | Simplifier         | Report contract?                          | Tiered (base+extended) + single field→tier source-of-truth file                 |
| 2     | Simplifier         | Credential model?                         | Long-lived opaque keys + scopes; hybrid token = later upgrade                    |
| 2     | Researcher         | Which scopes does a key gate?             | Rate-limit tier + output field tier + environment (sandbox/prod)                |
| 3     | Boundary Keeper    | Mode build scope?                         | Build all 3, one endpoint per mode                                              |
| 3     | Boundary Keeper    | Data lifecycle?                           | Stateless compute; persist report + audit metadata only                          |
| 3     | Boundary Keeper    | What's out of scope?                      | Billing enforcement out (shadow meter in); engine math out; dashboard in; LendAPI=research MD |
| 4     | Failure Analyst    | Report retrieval / BOLA?                  | Tenant-scoped, ownership re-checked, opaque ids; signed URL = later upgrade       |
| 4     | Failure Analyst    | Rate-limit + error shape?                 | ≥2 tiers, per-key+IP, 429+Retry-After; numbers → discuss                        |
| 4     | Failure Analyst    | Must-guard failure modes?                 | 403/field-scope/no-leak/401 + every feature tested + manual pass-through         |
| 5     | Seed Closer        | Enforcement mechanism?                     | In-app guards AND local/containerized gateway/WAF                                |
| 5     | Seed Closer        | Perf + input caps?                        | Sync (size-capped, p95~5s) + async bulk (job/poll, uncapped) endpoints           |
| 5     | Seed Closer        | Subject id + audit fields?                | Caller-supplied opaque subject ref; audit = key+endpoint+ref+ts+outcome+IP       |
| 6     | Seed Closer        | Tenancy + docs?                           | Multi-tenant + OpenAPI + getting-started; dashboard admin = the API subscriber   |
| 6     | Seed Closer        | Full acceptance set?                      | 3-mode reports + field-tier-map + shadow meter + dashboard/key lifecycle + research MD |

---

*Phase: 09-risk-engine-b2b-api*
*Spec created: 2026-06-03*
*Next step: /gsd-discuss-phase 9 — implementation decisions (rate-tier numbers, route matrix, async job mechanics, dashboard tech + location, persistence schema, gateway product). Spec consumed automatically.*
