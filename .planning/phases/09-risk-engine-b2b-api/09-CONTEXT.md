# Phase 9: Risk Engine B2B Underwriting API (LendAPI Vendor Module) - Context

**Gathered:** 2026-06-03
**Status:** Ready for planning

<domain>
## Phase Boundary

A paid-API-key-gated, **multi-tenant B2B REST API** that wraps the existing (unchanged) risk
engine and returns a **tiered underwriting report**, plus a tenant-facing self-service developer
dashboard — built as a **demo/sandbox vertical slice** (production-shape code, sandbox keys,
synthetic/sandbox data, no real consumer PII, no real billing enforcement). Counsel (FCRA/ECOA/
TILA/UDAAP), the D2 regulatory-structure decision, the LendAPI integration contract, and real billing
gate the **launch**, not this build. New code lives in `4. Code/b2b-api/` (`frontend/` + `backend/`).

</domain>

<spec_lock>
## Requirements (locked via SPEC.md)

**15 requirements are locked.** See `09-SPEC.md` for full requirements, boundaries, and acceptance criteria.

Downstream agents MUST read `09-SPEC.md` before planning or implementing. Requirements are not duplicated here.

**In scope (from SPEC.md):** Generic multi-tenant `/v1` B2B API wrapping the unchanged engine; three input-mode endpoints (A raw holdings default, B we-run-Plaid, C delegated token); sync + async-bulk job classes; tiered report + single field→tier SoT; opaque scoped API keys (rate-tier, output-field-tier, environment) with rotation/revocation; per-key+per-IP rate limiting (429 + Retry-After); in-app guards + a local/containerized gateway/WAF; stateless compute + pseudonymous report persistence + per-request audit log; tenant-scoped report retrieval with BOLA enforcement; usage+cost shadow meter (no charging); tenant self-service dashboard; ≥2 isolated sandbox tenants; versioned OpenAPI + getting-started docs; output minimization + safe errors; explicit tests for every feature (esp. compliance controls); a LendAPI-integration research markdown (no code).

**Out of scope (from SPEC.md):** Real billing/payment enforcement (shadow meter only); modifying the risk-engine math (separate track, outside these phases); LendAPI flow-builder adapter **code** (research MD only); real consumer PII / production data store; Cognito/JWT for B2B keys; hybrid key→short-lived-token, signed report URLs, input-mode-permission scope (later-MVP upgrades); fair-lending legal sufficiency of reason codes/adverse-action (counsel-gated); D2 + AWS-hosted production gateway.

</spec_lock>

<decisions>
## Implementation Decisions

### Output Tiers & Field→Tier Source-of-Truth
- **D-01:** **3 output tiers, cumulative/inclusive** — `base` (credit_limit, decision_status, apr_tier) → `standard` (+ ltv, apr_bps, computedAt) → `full` (+ reason_codes, inputs summary). A higher tier returns everything below it. Reason codes (the sensitive adverse-action surface) sit at the top (`full`) tier.
- **D-02:** **Single field→tier source-of-truth = a typed TS module** exporting e.g. `FIELD_TIERS: Record<ReportField, { minTier; type }>`. The response serializer AND the OpenAPI/docs generator both read it; adding a report field = one edit to this file. This is a hard architectural requirement (not a convention).

### Account (Tenant) & API-Key Model
- **D-03:** **Account subscription tier** is the umbrella (`base` | `standard` | `full`). New accounts default to `base` (overridable for testing). The subscription tier caps **max concurrent active keys: base 1 / standard 5 / full 23**, and sets the **default (highest available) output tier** for newly created keys. Invariant: **per-key output tier ≤ account subscription tier.**
- **D-04:** **Keys = prefixed, env-scoped opaque secrets** — `sk_sandbox_<random>` / `sk_live_<random>`. The prefix encodes environment (enforces the sandbox/prod scope) and signals secrecy; single secret key (no publishable key — pure server-to-server). High-entropy random body.
- **D-05:** **Hash-only storage at rest** — store a one-way hash (sha256/argon2) + a short display prefix; the full secret is shown **once** at creation and is never recoverable. Lookups hash the presented key.
- **D-06:** **Rotate = mint new key + configurable grace window on the old; revoke = immediate 401.** Disabled (vs deleted) keys also return 401 but are reactivatable (see D-15).

### Report Ownership, Retrieval & Persistence
- **D-07:** **Report ownership is subscriber-configurable, with a HARD DEFAULT** = owned by the **account AND isolated by environment** (sandbox reports never visible to live keys and vice-versa — reinforces CISO prod/non-prod segregation). On top of that mandatory default, subscribers can define **access groups** mapping which keys own/see which reports.
- **D-08:** **BOLA enforcement** — report retrieval re-verifies account (+ env + access-group) ownership **server-side on every request**; report ids are opaque/non-enumerable (UUID). (Phase-8 `assertOwnScope` is the analog to generalize from `userId` to account/tenant.)
- **D-09:** **Persistence = Postgres** — a `reports` table (pseudonymous subject-ref, env-tagged) + an **append-only `audit` table** (queryable for the dashboard report browser + audit view; tamper-evident). **Raw input portfolio is NEVER persisted.** Upgrade noted: mirror audit to structured logs (DB + pino) before production.
- **D-10:** **Subscriber ≠ subject.** Two identities: the API *subscriber* (tenant/account — the LendAPI customer who owns keys + reports) vs the report *subject* (the end consumer being underwritten, referenced only by a caller-supplied **opaque subject-ref**, never PII). Reports/audit are subscriber-owned, subject-referenced.

### Rate Limiting & Cost Metering
- **D-11:** **Hybrid rate limits** — account-tier pool + per-key sub-caps, with a per-IP safety cap underneath. Algorithm: fixed-window/min + rolling daily quota + small burst.
- **D-12:** **Demo rate numbers are deliberately tiny for testability** — e.g. **6 / 30 / 60 req-per-min** (base/standard/full) — so limit-hitting is exercisable and the limiter is tested for robustness across valid usage. Numbers are configurable.
- **D-13:** **Over-limit → HTTP 429 + `Retry-After` + structured body** `{error, limit, remaining, reset}`; a limit-hit emits a log/alert signal.
- **D-14:** **Cost shadow-meter tracks ALL dimensions** (per-request/per-underwrite, compute + market-data, would-be subscription + overage, per-tier output premium). **No real billing.** Pricing/tier-contents/what-to-charge are all TBD later. **Hard requirement:** every cost value is a **one-line-editable constant in a central pricing config**, plus a companion **`COSTS.md`** that lists every value with its **file:line reference** so a future Claude session can find-and-edit instantly. (Same SoT philosophy as `FIELD_TIERS`.)

### Developer Dashboard
- **D-15:** **New dedicated React/Vite frontend app** at `4. Code/b2b-api/frontend`. **Auth = pre-seeded demo subscriber accounts only** (no self-registration); the seed roster must cover **all paths** (every subscription tier, accounts with/without keys, at-cap accounts, sandbox + live keys) — Phase-8-roster-style. Features: key lifecycle + subscription/tier management; simulated cost-breakdown + usage; report browser (env-isolated + access-group-aware); access-group management.
- **D-16:** **Downgrade UX — keys are never deleted, only disabled.** Tier change is immediate/self-serve; downgrade prompts a confirm. On downgrade below the active-key cap, excess keys are **disabled (grayed), not destroyed**; the newest N (N = new cap) stay active by default; a **drag-and-drop** active-set lets the subscriber promote a grayed key (bumping the oldest active one out). Disabled keys → 401, reactivatable within cap. Designed as a sandbox→production QoL aid.

### Input Modes & Underwriting Semantics
- **D-17:** **All 3 modes built, one endpoint each.** Mode A (raw holdings JSON) is the v1 default. **Mode A schema mirrors the full engine + Phase 5.1 eligibility input shape** (per-position ticker, quantity, value, cost basis, security type + the 5.1a fields: subtype, option_contract, fixed_income, MIC, CFI, is_cash_equivalent) so eligibility + denial paths run; all 3 modes converge on one internal shape.
- **D-18:** **APR tier by data provenance + a credit-limit floor gates denial.** Plaid-verified collateral (Modes B/C) → `connected_12pct`; self-reported raw JSON (Mode A) → `unconnected_30pct` (unverified). `decision_status = denied` on an eligibility hard-reject (e.g. naked short / no eligible collateral) **OR** when the computed limit is below a **configurable floor**; otherwise `approved`.
- **D-19:** **Mode B uses Plaid Hosted Link** — mint a hosted `link_token`, return the Plaid-hosted URL, the caller redirects the consumer, we ingest holdings via webhook/exchange (no Link UI for us to build). Mode B is expected to be low-traffic / revisited once the LendAPI integration shape is known.
- **D-20:** **Idempotency:** recompute + create a new report by default; an **optional `Idempotency-Key` header** (Stripe-style) returns the prior report for that key within a TTL. Upgrade noted: auto-dedupe by subject-ref + portfolio-hash — revisit before closing Phase 9.

### Async / Job Model
- **D-21:** **Two job classes.** Synchronous (small jobs: enforced payload + holdings cap, p95 ~5s); async-bulk (large jobs: **Postgres-backed job state + result**, tenant polls `GET /v1/jobs/:id`, result kept for a configurable TTL then purged, no payload-size cap). Upgrades noted: Redis/BullMQ queue and/or webhook callback on completion — **revisit before closing Phase 9.**

### Edge: Gateway/WAF
- **D-22:** **In-app guards are the primary enforcement; a local/containerized reverse-proxy + WAF** (e.g. Traefik or nginx+ModSecurity / Caddy in docker-compose) fronts the API as defense-in-depth + to demonstrate the prod edge topology. **Provisional — revisit once LendAPI determines hosting** (AWS / Railway / LendAPI's own platform).

### Monorepo Placement & Engine Extraction
- **D-23:** **New top-level `4. Code/b2b-api/` module** with `frontend/` + `backend/` subfolders (alongside `4. Code/risk-engine/`), **not** in the root `apps/api`.
- **D-24:** **Extract the engine compute into a SHARED package** that BOTH `apps/api` and `4. Code/b2b-api/backend` import — one source of engine truth, no math duplication. **Parity-gated: write tests proving identical behavior AND performance, run them BEFORE and AFTER the extraction** (Phase-8 parity discipline). Boundary: **extract the shared engine only; leave `apps/api` in place** — the full `relocate-nestjs-monorepo-to-4-code` relocation stays its own todo (this de-risks part of it).

### API Surface, Docs & Versioning
- **D-25:** **`/v1` path versioning**; keys travel in the `Authorization` header over TLS (never in a URL). **Full OpenAPI 3 spec** (generated from the Nest decorators / `FIELD_TIERS` map) covering every public endpoint, **plus a getting-started walkthrough** that runs a sandbox key from issuance to a first report.

### LendAPI Integration Research Deliverable
- **D-26:** **Comprehensive research markdown + diagrams + pseudo-flows (NO code).** Covers: marketplace/vendor listing path, flow-builder node model, auth handshake, mapping our 3-mode API + tiered report into LendAPI's request/response, data + consent flow; pulls in the open LendAPI integration questions. Must contain enough context for a future Claude session to seed the LendAPI-adapter phase + a setup walkthrough.

### Compliance / Security (implementation framing)
- **D-27:** Treat `09-CISO-SECURITY-ADVISORY.md` as **authoritative advisory, NOT ratified policy** (DRAFT, pending leadership review). Apply its controls (BOLA, output minimization, safe errors, audit, pseudonymize-not-anonymize, segregation) but do not encode it as approved policy.
- **D-28:** **Test mandate:** every feature — especially the compliance controls (BOLA cross-tenant 403, server-side field-scope, no-internal-leak errors, revoked/expired 401, env isolation, audit completeness, meter correctness) — has explicit automated tests. MVP functionality is validated by **manual pass-throughs + the test results** (RED→GREEN discipline; key-gated smokes for external deps per Phase 8).
- **D-29: ⚠️ ECOA wrinkle (counsel flag).** Gating `reason_codes` to the `full` tier means a base/standard-tier lender can't see denial reasons, which may conflict with their ECOA/Reg B adverse-action-notice duty. Legally out of scope for this build (counsel-gated) but flagged so it is not missed at launch.

### Claude's Discretion
- **Subject-ref:** caller-supplied opaque string, validated for length/charset, never PII.
- **Sync-path input caps:** starting defaults (e.g. ≤100 positions, ≤256 KB body), configurable; async uncapped.
- **Error taxonomy:** structured `{error, code, message}`, no internals leaked; consistent across modes.
- **"Production" env in the demo** = a logical scope/flag (sandbox vs live) over the same demo infra with **no real prod data**; env isolation enforced, no separate production deployment this phase.
- **Multi-tenancy** = row-level (`tenant_id`/`account_id` scoping enforced in a guard/repository layer), not separate schemas/DBs.
- **Report envelope** = `{ report_id, subject_ref, env, schema_version, computedAt }` wrapping the tiered engine fields.
- **Retention** = a documented schedule note (synthetic data → demo-light); real secure-deletion engine is out of scope.

### Folded Todos
- **LendAPI integration questions** — the open LendAPI integration questions feed the LendAPI integration research markdown (SPEC Req 15 / D-26). The research MD must surface and incorporate these open questions.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Phase 9 locked artifacts
- `.planning/phases/09-risk-engine-b2b-api/09-SPEC.md` — **Locked requirements — MUST read before planning.**
- `.planning/phases/09-risk-engine-b2b-api/09-PHASE-INTENT.md` — founding concept, the A/B/C data-flow fork, dependencies, full open-question list.
- `.planning/phases/09-risk-engine-b2b-api/09-CISO-SECURITY-ADVISORY.md` — 23 Street CISO Agent security/compliance advisory (DRAFT/unreviewed; advisory only per D-27). Source of the BOLA / pseudonymization / audit / breach-matrix / OWASP-API guidance.

### Engine + eligibility (reuse, do NOT modify the math)
- `apps/api/src/risk-engine/risk-engine.service.ts` — `RiskAssessment` output shape + `assess()`; the compute to extract into the shared package (D-24).
- `apps/api/src/risk-engine/compute/credit.ts` — `computeBlendedCredit` credit-limit math (rules-based; confirms D3).
- `apps/api/src/risk-engine/risk-read.controller.ts` — the internal tiered/role read + `denied` derivation (the pattern to generalize into the B2B tiered serializer + BOLA).
- `apps/api/src/auth/token-registry.ts`, `apps/api/src/auth/roles.decorator.ts` — the opaque-token + scoped-guard + `assertOwnScope` pattern the B2B key/scope/BOLA model extends.
- `apps/api/src/eligibility/` (eligibility.service.ts, eligibility-gate.ts, types.ts) + `.planning/research/COLLATERAL-ELIGIBILITY.md` — the classifier + reason-code namespace the Mode-A schema (D-17) must satisfy for denial paths.
- Phase 5.1a `Security` fields — the eligibility input fields Mode A must accept.

### Carry-forward context
- `.planning/phases/08-mobile-app-live-integration/08-CONTEXT.md` — Phase 8 decisions (bearer/role auth, Cognito-deferred, DB-as-bus, Plaid exchange, parity discipline, seed-roster pattern).
- `.planning/phases/08-mobile-app-live-integration/08-SPEC.md` — the demo-grade posture precedent (production-shape, sandbox keys).

### Cross-cutting todos
- The LendAPI integration-questions todo — **folded** (feeds D-26 research MD).
- `.planning/todos/pending/2026-05-28-relocate-nestjs-monorepo-to-4-code.md` — **reviewed, not folded** (relocation stays its own todo; D-24 only extracts the shared engine + de-risks it).

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- **Risk engine** (`apps/api/src/risk-engine/*`): `RiskEngineService.assess()`, `computeBlendedCredit`, the `RiskAssessment` type — wrapped by the B2B API, extracted into a shared package (D-24).
- **Eligibility** (`apps/api/src/eligibility/*`): `classifyHoldings` / `evaluateEligibility` + the closed reason-code namespace — drives Mode-A denial paths.
- **Auth pattern** (`apps/api/src/auth/*`): opaque-token registry + `@Roles`/guard + `assertOwnScope` — generalize to scoped API keys + account-level BOLA.
- **Plaid** (Phase 8 `apps/api/src/portfolio/*`): transactional token-exchange + holdings ingest — reused for Modes B (Hosted Link) / C (delegated token).
- **Seed-roster pattern** (`apps/api/src/dev/seed-roster.ts`): the all-paths roster model to mirror for the B2B subscriber roster (D-15).
- **docker-compose** (db `:5432` + redis `:6379`): the local stack the gateway/WAF container (D-22) + Postgres job/report/audit tables (D-09/D-21) attach to.

### Established Patterns
- NestJS module-per-domain, Prisma/Postgres, pnpm-only (CLAUDE.md), RED→GREEN jest, key-gated smokes for external deps, structured pino logging with secret redaction.
- **Parity discipline** (Phase 8): any engine-touching change is parity-gated with before/after tests — directly governs the D-24 extraction.

### Integration Points
- **Shared engine package seam** (D-24) — the new dependency boundary between `apps/api`, the shared package, and `4. Code/b2b-api/backend`.
- **Plaid Hosted Link** (D-19) — `link_token` mint + webhook/exchange ingest for Mode B.
- **Postgres** — new `accounts`, `api_keys`, `reports`, `audit`, `jobs`, `access_groups` tables (names TBD by planner) with row-level tenant scoping.
- ⚠️ **Stale maps:** `.planning/codebase/*.md` (dated 2026-03-23) predate `apps/api` entirely — do NOT trust them for backend state; use the engine/auth/eligibility source directly.

</code_context>

<specifics>
## Specific Ideas

- **"Like Plaid/Stripe"** is the explicit north star for the key + dashboard ergonomics (env-prefixed secret keys, shown-once, hashed at rest, a self-service developer dashboard with usage + cost views).
- **Two single-source-of-truth knob files** are a deliberate design value: `FIELD_TIERS` (output gating, D-02) and the central pricing config + `COSTS.md` with file:line refs (D-14). The user wants "change a price $2→$1 in one line" ergonomics and a markdown index a future session can navigate.
- **Drag-and-drop key activation** (D-16) is a specifically-requested QoL feature for sandbox→production transitions.
- **`23`** active-key cap at the full tier is an intentional 23 Street nod.

</specifics>

<deferred>
## Deferred Ideas

- **Hybrid credential model** (long-lived key mints short-lived token) — later MVP upgrade once LendAPI integration mechanics are known.
- **Signed report URLs** — later MVP upgrade for handing a report into a flow.
- **Async upgrades** (Redis/BullMQ queue, webhook callback on completion) — revisit before closing Phase 9.
- **Idempotency auto-dedupe** (by subject-ref + portfolio hash) — revisit before closing Phase 9.
- **Audit → structured-logs mirror** (DB + pino) — production hardening.
- **Real billing / payment enforcement** — future phase (shadow meter informs pricing first).
- **AWS-hosted gateway/WAF + real production environment** — gated on workload-stack restoration + the LendAPI hosting decision.
- **LendAPI flow-builder adapter CODE** — future phase, seeded by the D-26 research MD once the integration contract is known.
- **Input-mode-permission key scope** — a 4th key scope dimension, deferred from v1.

### Reviewed Todos (not folded)
- **`2026-05-28-relocate-nestjs-monorepo-to-4-code.md`** — Phase 9 extracts the shared engine + builds under `4. Code/` (partially de-risking it) but does NOT relocate `apps/api`; the full relocation remains a separate todo (D-24 boundary).

</deferred>

---

*Phase: 09-risk-engine-b2b-api*
*Context gathered: 2026-06-03*
