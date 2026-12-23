---
phase: 09-risk-engine-b2b-api
verified: 2026-06-03T22:15:00Z
status: human_needed
score: 15/15 must-haves verified
overrides_applied: 0
re_verification:
  previous_status: none
  note: initial verification (no prior VERIFICATION.md)
human_verification:
  - test: "Defense-in-depth via gateway (09-12) — bring up Traefik+Coraza compose and confirm the API is reachable only through the gateway in the demo topology AND that ApiKeyGuard/ApiKeyThrottlerGuard still 401/429 on direct hits"
    expected: "API reachable through gateway; direct in-app hits still rejected (defense in depth)"
    why_human: "Requires docker compose up + live reachability probing through Traefik+Coraza vs direct in-app guard hits; config is built and validated but live bring-up is a runtime/visual check (KNOWN DEFERRED, tracked for global manual-verify sweep)"
  - test: "Dashboard flow + drag-to-activate UX (09-13) — run the Vite dev server, sign in as a seeded subscriber, generate a key (secret shown once), regenerate (old -> 401), change tier, view cost breakdown, drag a grayed key into the active set"
    expected: "Full key lifecycle works end-to-end in the UI; old key value 401s after regenerate; tier change persists; cost view reflects usage; drag promotes the grayed key"
    why_human: "Visual/interactive SPA verification (shown-once secret, drag-to-activate UX); component + build pass automated, but the interactive flow is eyeball-only (KNOWN DEFERRED)"
  - test: "Semantic confirmation of the 5 security behavior changes (CR-01..CR-04, WR-06) flagged requires-human-verification in 09-REVIEW-FIX.md"
    expected: "CR-01 no anonymous key minting; CR-02 rotated-out secret stops working after grace; CR-03 per-IP floor aggregates by source IP across multiple keys; CR-04 bare accountId cannot authenticate; WR-06 colliding-prefix keys each resolve correctly"
    why_human: "These change security/auth/logic behavior; unit + DB-backed e2e confirm them structurally (all green) but the fixer flagged each for human semantic sign-off (KNOWN DEFERRED, batched into the security review sweep)"
---

# Phase 9: Risk Engine B2B Underwriting API Verification Report

**Phase Goal:** Deliver a paid, API-key-gated, multi-tenant B2B underwriting-report API (LendAPI vendor module), demo/sandbox grade — exposing the Standard risk engine to external subscribers. 15 SPEC requirements + 29 CONTEXT decisions.
**Verified:** 2026-06-03T22:15:00Z
**Status:** human_needed
**Re-verification:** No — initial verification

## Goal Achievement

### Observable Truths

| #  | Truth (SPEC Req) | Status | Evidence |
|----|------------------|--------|----------|
| 1  | Modes A/B/C: three distinct input-mode endpoints, all feed the unchanged engine | ✓ VERIFIED | `underwrite.controller.ts`: `POST /v1/underwrite` (Mode A), `POST /v1/underwrite/plaid-link` (Mode B), `POST /v1/underwrite/delegated` (Mode C). `underwrite.modes.spec.ts` green. Mode C ingests via Plaid then runs shared `underwriteFromPortfolio` with `connected_12pct` provenance. |
| 2  | Sync (size-capped, p95~5s) + async-bulk (job id + poll, uncapped) job classes | ✓ VERIFIED | `main.ts` `useBodyParser('json',{limit:MAX_BODY_BYTES})` (413) + DTO `ArrayMaxSize` (422); bulk path = `jobs.controller.ts` + `jobs.service.ts` (pg-boss enqueue + tenant-scoped poll). `underwrite.jobs.spec.ts`, `jobs.service.spec.ts` green. |
| 3  | Tiered report; fields gated server-side by key output tier | ✓ VERIFIED | `field-tiers.ts` + `report.serializer.ts`; base omits ltv/reason_codes/inputs. `field-tiers.serializer.spec.ts` green. |
| 4  | Single field→tier source-of-truth map; edit-only-the-map proven | ✓ VERIFIED | `field-tiers.ts` `FIELD_TIERS` is the sole authority; both serializer + OpenAPI derive from it. `field-tiers.sot.spec.ts` (edit-only-map) green. |
| 5  | Opaque API keys (sk_sandbox_*/sk_live_*), hash-at-rest, timing-safe, rotate/revoke, never logged | ✓ VERIFIED | `api-key.registry.ts`: sha256 hash-at-rest, `timingSafeEqual`, mint logs masked prefix only. `keys.lifecycle.spec.ts`, `api-key.registry.spec.ts`, `keys.service.spec.ts` green. |
| 6  | Per-key + per-IP rate limiting, ≥2 tiers, 429 + Retry-After, limit-hit alert | ✓ VERIFIED | `throttler.config.ts` D-11 FULL: per-min tiers + rolling daily (DAY_MS=86_400_000) + burst + per-IP. `api-key-throttler.guard.ts`: 429 + Retry-After + `logger.warn` alert. `ratelimit.spec.ts`, `api-key-throttler.guard.spec.ts` green. |
| 7  | In-app guards AND containerized gateway/WAF | ✓ VERIFIED (config) / human for live | `gateway/docker-compose.gateway.yml` (Traefik v3.3 + Coraza CRS), `gateway/coraza/coraza.conf`, `traefik/dynamic.yml`. Config built + valid. Live bring-up is the DEFERRED human item. |
| 8  | Stateless compute — raw input never persisted; report keyed by opaque subject ref | ✓ VERIFIED | `schema.prisma` has NO raw-input/portfolio table (Account/ApiKey/Report/Audit/AccessGroup/JobState/IdempotencyKey only). `reports.repository.ts` persists summary + subjectRef only. `persistence.stateless.spec.ts` green. |
| 9  | Per-request append-only audit, six fields, no secret/PII leakage | ✓ VERIFIED | `audit.service.ts`: create + query only (no update/delete); six fields; type excludes secret/raw-input. `audit.spec.ts`, `audit.service.spec.ts` green. |
| 10 | Tenant-scoped report retrieval (BOLA), ownership in WHERE clause, 403 not leak | ✓ VERIFIED | `reports.repository.ts` `findOwned` puts id+accountId+env in WHERE; controller maps null→403. `bola.e2e-spec.ts` PASS against live standard_b2b DB (incl. random-UUID→403 non-enumerable). |
| 11 | Usage + cost shadow meter; no billing enforcement | ✓ VERIFIED | `metering.service.ts`: in-memory accumulators, simulated cost, NO stripe/charge/invoice. `metering.spec.ts`, `metering.service.spec.ts` green. |
| 12 | Tenant-facing self-service dashboard (key lifecycle, tier, cost) | ✓ VERIFIED (build/component) / human for UX | `subscriber.controller.ts` full route set (keys generate/rotate/disable/delete/reactivate, tier get/put, usage, reports, active-set). Frontend SPA: KeysPage, CostPage, ReportsPage, ActiveKeyDnd. FE vitest 6/6 green. Visual UX is the DEFERRED human item. |
| 13 | ≥2 isolated sandbox tenants + versioned OpenAPI + getting-started | ✓ VERIFIED | `tenancy.e2e-spec.ts` PASS against live DB (two-tenant isolation). `openapi.bootstrap.ts` mounts /docs (FIELD_TIERS-derived tier schemas, /v1 surface). |
| 14 | Output minimization + safe errors; generic denials | ✓ VERIFIED | `all-exceptions.filter.ts` + `safe-errors.spec.ts` green (no stack/internal-id leak); tier serializer minimizes output. |
| 15 | LendAPI integration research markdown (no code) | ✓ VERIFIED | `4. Code/b2b-api/LENDAPI-INTEGRATION-RESEARCH.md` — 36.8KB, sections: marketplace listing, flow-builder node model, auth handshake, request/response mapping, consent flow, open questions. |

**Score:** 15/15 truths verified

### BLOCKING Gate — Engine Parity

| Gate | Command | Result | Status |
|------|---------|--------|--------|
| @23-street/risk-core extraction preserves apps/api parity | `node apps/api/tools/parity-harness.mjs` | "PASS — all numeric fields within tolerance" (4 presets, tol 1e-6) | ✓ PASS (exit 0) |

The [BLOCKING] parity gate that governed the entire phase passes. `packages/risk-core/` exists (compute/math/eligibility + index), engine math untouched.

### Code Review Critical Fixes (verified present in code, not just claimed)

| Fix | Claim | Codebase Evidence | Status |
|-----|-------|-------------------|--------|
| CR-01 | @Public keys controller removed | `keys/keys.controller.ts` does NOT exist; `keys.module.ts` exposes no controller (KeysService only). bola.e2e CR-01 regression (`POST /v1/keys`→404) green. | ✓ VERIFIED |
| CR-02 | graceUntil enforced in resolveKey | `api-key.registry.ts:73-75` returns null once `graceUntil` lapses (real gate, not no-op). `keys.lifecycle.spec.ts` green. | ✓ VERIFIED |
| CR-03 | per-ip throttler keys by IP | `api-key-throttler.guard.ts:96-100` substitutes IP-only tracker for `per-ip` named throttler in `handleRequest`. Guard spec green. | ✓ VERIFIED |
| CR-04 | subscriber session is a signed token | `subscriber-auth.guard.ts`: token = `accountId.base64url(HMAC_SHA256(secret,accountId))`; guard timing-safe-compares signature. Frontend carries `sessionToken`. bola.e2e CR-04 regression (bare id→401) green. | ✓ VERIFIED |
| WR-06 | colliding-prefix keys resolve correctly | `api-key.registry.ts:62-63` `findByPrefix` returns candidates[], hash-compares each. Registry spec green. | ✓ VERIFIED |

### Test Suite (load-bearing evidence — run against LIVE standard_b2b DB on :5433)

| Suite | Result |
|-------|--------|
| `@23-street/b2b-api-backend` jest --runInBand --ci (DB-backed e2e included) | **30 suites passed / 1 skipped, 181 passed / 7 skipped, 0 failed** |
| `bola.e2e-spec.ts` (multi-tenant BOLA isolation) | PASS |
| `tenancy.e2e-spec.ts` (≥2 tenant isolation) | PASS |
| `@23-street/b2b-api-frontend` vitest | 6 passed, 0 failed |
| Engine parity harness | PASS (exit 0) |

The 1 skipped suite + 7 skipped tests are the intentional key-gated Plaid Hosted Link sandbox smoke (`describe.skip` without `PLAID_SECRET`), per VALIDATION map — not silent gaps. The `[JobsService] bulk job failed` ERROR log lines are asserted negative-path behaviors inside passing tests, not suite failures.

### Persistence Segregation

| Property | Evidence | Status |
|----------|----------|--------|
| Dedicated standard_b2b DB on :5433, segregated from apps/api 23_street_dev (:5432) | `.env.local`/`.env.example` `DATABASE_URL=...localhost:5433/standard_b2b`; container `standard-b2b-db` running on :5433 (confirmed via `docker ps`), separate from `23-street-db` on :5432 | ✓ VERIFIED |
| Prisma migrations applied | `prisma/migrations/`: init_b2b, add_job_state, add_idempotency. bola/tenancy e2e ran green against the migrated schema. | ✓ VERIFIED |

### Anti-Patterns Found

| File | Pattern | Severity | Impact |
|------|---------|----------|--------|
| `metering.service.ts` | in-memory meter resets on restart | ℹ️ Info | Documented (IN-04); filed launch-blocking #2 in pre-launch-checklist; cost is `simulated` only, no charge path — acceptable for v1 demo |
| `idempotency.interceptor.ts` | best-effort (not hard) idempotency under concurrency | ℹ️ Info | Documented (WR-07); hard ON-CONFLICT reservation deferred; v1 accepts best-effort per review |

No blocker or warning anti-patterns. All grep-flagged empty-data patterns trace to test fakes/type defaults or are overwritten by real DB queries — not stubs.

### Human Verification Required (KNOWN DEFERRED — batched for global manual-verify sweep)

These are intentional, tracked deferrals (per 09-VALIDATION.md Manual-Only Verifications + 09-REVIEW-FIX.md human-verify flags), NOT gaps. The automated evidence underneath each is green.

1. **Gateway defense-in-depth (09-12)** — bring up Traefik+Coraza compose; confirm API reachable only via gateway + in-app guards still 401/429 on direct hits. Config built + valid; live Docker bring-up deferred.
2. **Dashboard UX (09-13)** — run Vite dev server; generate key (shown once), regenerate (old→401), change tier, view cost, drag-to-activate. Build + component tests pass; interactive eyeball deferred.
3. **Security behavior semantics (CR-01..04, WR-06)** — semantic sign-off on the 5 auth/security changes the fixer flagged requires-human-verification. Unit + DB-backed e2e confirm them structurally (all green).

### Gaps Summary

No gaps. All 15 SPEC requirements are satisfied with substantive, wired, data-flowing implementations. The BLOCKING engine-parity gate passes (exit 0). The full DB-backed test suite is green (0 failed) including the BOLA and multi-tenant isolation e2e suites run against the live segregated standard_b2b database. All 4 critical code-review fixes plus WR-06 are verified present in the actual code (not merely claimed in SUMMARY/FIX docs), with their regression tests passing.

Status is `human_needed` (not `passed`) solely because three intentional, pre-tracked human-verification items remain (gateway live bring-up, dashboard visual UX, and security-behavior semantic sign-off) — explicitly classified as deferred-for-the-global-sweep, not as goal failures.

---

_Verified: 2026-06-03T22:15:00Z_
_Verifier: Claude (gsd-verifier)_
