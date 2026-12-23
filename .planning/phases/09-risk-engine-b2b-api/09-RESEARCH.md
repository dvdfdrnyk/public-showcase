# Phase 9: Risk Engine B2B Underwriting API (LendAPI Vendor Module) - Research

**Researched:** 2026-06-03
**Deepening pass:** 2026-06-03 (resolved the 3 carried-forward open questions against actual source + current docs — see `## Open Questions — Resolved`)
**Domain:** Multi-tenant B2B REST API (NestJS) wrapping a rules-based underwriting engine — API-key auth, tiered output gating, rate limiting, BOLA, async jobs, Plaid Hosted Link, a React/Vite developer dashboard, and a parity-gated cross-tree shared-engine extraction inside a pnpm monorepo.
**Confidence:** HIGH on stack/patterns/extraction (verified against existing code + official docs + npm registry); HIGH on the eligibility + compute extraction manifest (read all source, file:line); MEDIUM on Plaid Hosted Link runtime `status` enum on non-success (verified payload shape + array against Plaid docs, but no live sandbox run — crisp residual + smoke specified); HIGH on the pnpm landmine (verified directly in the repo's own lockfile).

## Summary

Phase 9 is a wrapper, not a rewrite. The risk math already exists and is locked-not-to-change; the work is the production-shaped B2B *surface* around it: API-key auth with hash-at-rest, three tiered output levels driven by a single `FIELD_TIERS` source-of-truth, hierarchical rate limiting, server-side object-level authorization (BOLA), Postgres-backed report/audit/job persistence, a shadow cost meter, three input modes (raw JSON / Plaid Hosted Link / delegated token), a self-service React dashboard, OpenAPI docs, and a local containerized gateway/WAF. Everything aligns to the existing **NestJS 11 + Prisma 7 + Postgres + pnpm 10.7.1** stack already proven in `apps/api`.

The single highest-risk item is **D-24, the cross-tree shared-engine extraction**. The repo's `pnpm-workspace.yaml` only globs `apps/*`, `packages/*`, `infra` — yet the root `pnpm-lock.yaml` *already contains* `4. Code/risk-engine/backend` and `4. Code/standard-app/standard-card` as importers. That is the residue of the documented clobber landmine: standalone `pnpm --ignore-workspace` installs in those non-member trees injected their dependency graphs into the root lockfile. The prescriptive fix is to make `4. Code/b2b-api/*` a **first-class workspace member** (add the glob), consume the shared engine via `workspace:*`, and never run a standalone install in that tree. The extraction target is the **pure compute** (`compute/*.ts` + `math/*.ts`) plus the **pure eligibility** (`strategy-classifier.ts` + `eligibility-gate.ts` + `reason-codes.ts` + `types.ts`), not the `@Injectable()` orchestrators `RiskEngineService` / `EligibilityService` (which are welded to Prisma, the DB-as-bus, EventBridge, and the read-path de-dupe). The deepening pass confirmed by reading every file that the seam is already drawn exactly where we need it — see `## Open Questions — Resolved` for the file-by-file manifest.

**Primary recommendation:** New top-level pnpm workspace package `@standard/risk-core` (extract pure compute from `apps/api/src/risk-engine/compute` + `math`, plus the pure eligibility classifier + gate + reason-codes + types), parity-gated; add `4. Code/b2b-api/*` to the workspace globs so the B2B backend (a second NestJS app) and `apps/api` both import `@standard/risk-core` via `workspace:*`. Build the B2B surface with `@nestjs/throttler` (named hierarchical throttlers + custom `getTracker`/`generateKey` for per-key + per-IP), `@nestjs/swagger` (OpenAPI generated from decorators + `FIELD_TIERS` via generated `SchemaObject`s — see Resolved Q3), Plaid Hosted Link (`hosted_link` config + `SESSION_FINISHED` LINK webhook delivering a `public_tokens` array — see Resolved Q2), `pg-boss` (Postgres async jobs with `singletonKey` idempotency), SHA-256 hash-at-rest API keys (`sk_sandbox_`/`sk_live_` prefix + indexed prefix lookup), and **Traefik + Coraza WAF (OWASP CRS) in docker-compose** for the local edge.

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| API-key authentication (resolve `sk_*` → account/scopes) | API / Backend (NestJS guard) | Gateway (optional pre-filter) | Key hashing + scope resolution is server-side state; never trust the edge alone (defense in depth, SPEC Req 7). |
| Object-level authorization / BOLA (report ownership) | API / Backend (guard + repository) | — | Per-request, server-side, never derivable at the edge. OWASP API #1. CISO §1.1 load-bearing. |
| Output field-tier gating (`FIELD_TIERS`) | API / Backend (serializer) | — | Sensitive field minimization must be enforced server-side, after the key's tier is resolved. OWASP API #3. |
| Rate limiting (per-key pool + per-key sub-cap + per-IP) | API / Backend (`@nestjs/throttler`) | Gateway/WAF (coarse per-IP + DoS) | In-app is authoritative (knows the key/account); the WAF adds a coarse IP-level + DoS layer (SPEC Req 6/7). |
| Risk compute (VaR / LTV ladder / credit limit) | Shared package `@standard/risk-core` | — | One source of engine truth consumed by `apps/api` AND `b2b-api/backend` (D-24). Pure, deterministic, no I/O. |
| Eligibility classification + reason codes | Shared package (extract pure `strategy-classifier` + `eligibility-gate` + `reason-codes` + `types` from `apps/api/src/eligibility`) | API / Backend (orchestrator stays) | Mode-A denial paths need the Phase 5.1 classifier; reuse the PURE functions, don't re-implement (D-17). The Prisma-coupled `EligibilityService` stays in apps/api. |
| Report / audit / job persistence | Database (Postgres + Prisma) | API / Backend | Row-level tenant scoping (`account_id`/`env`) enforced in repository layer (D-09, Claude's discretion: row-level). |
| Async bulk underwrite (job id + poll) | API / Backend (`pg-boss` worker) | Database (job state) | Postgres-backed job store; tenant polls `GET /v1/jobs/:id` (D-21). |
| Plaid Hosted Link (Mode B) | API / Backend (link-token mint + webhook ingest) | Plaid (hosts the UI) | Plaid hosts the Link UI; we only mint the token and ingest holdings via webhook (D-19). No frontend Link code for Mode B. |
| Developer dashboard (key/tier/cost UI) | Frontend Server (React/Vite SPA) | API / Backend | New SPA at `4. Code/b2b-api/frontend`; separate subscriber auth, not B2B keys (D-15). |
| Edge TLS / WAF / coarse throttle | CDN / Gateway (Traefik + Coraza, containerized) | — | Local/containerized demo edge; AWS-hosted gateway deferred (D-22, SPEC Constraint). |

---

## Standard Stack

### Core
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| `@nestjs/common` / `@nestjs/core` | `^11.0.0` | The B2B backend app framework | Already the proven stack in `apps/api`; the second app uses the same major. [VERIFIED: apps/api/package.json] |
| `@nestjs/throttler` | `6.5.0` (latest) | Per-key + per-IP hierarchical rate limiting | Already a dependency in `apps/api`; supports named throttlers + custom `getTracker`/`generateKey`. [VERIFIED: npm registry + apps/api/package.json] |
| `@nestjs/swagger` | `11.4.4` (latest) | OpenAPI 3 generation from decorators + `FIELD_TIERS` | Official Nest OpenAPI module; pairs with the Nest major 11. Supports generated-`SchemaObject` injection + `getSchemaPath`/`oneOf` (Resolved Q3). [VERIFIED: npm registry, 2026-06-03] |
| `@prisma/client` / `prisma` | `^7.5.0` / `^7.5.0` | Postgres ORM for accounts/keys/reports/audit/jobs/access-groups | Already the persistence layer in `apps/api`; reuse the same Prisma + `@prisma/adapter-pg`. [VERIFIED: apps/api/package.json] |
| `plaid` | `42.2.0` (latest) | Plaid Hosted Link (Mode B) + delegated token (Mode C) | Same SDK already wired in `apps/api/src/portfolio`; latest matches the pinned version. [VERIFIED: npm registry, 2026-06-03 + apps/api/package.json] |
| `pg-boss` | `12.18.2` (latest) | Postgres-backed async-bulk job queue + idempotency (`singletonKey`) | JS-native API, simplest NestJS integration, no Redis needed for demo grade; built-in `SELECT … FOR UPDATE SKIP LOCKED`. [VERIFIED: npm registry] [CITED: github.com/timgit/pg-boss] |
| `class-validator` / `class-transformer` | `^0.14.1` / `^0.5.1` | Input-mode DTO validation (safe errors, oversize → 422) | Already in `apps/api`; the Nest-idiomatic validation pipe. [VERIFIED: apps/api/package.json] |

### Supporting
| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| `helmet` | `^8.0.0` | Security headers on the B2B app | Already in `apps/api`; apply to the new app's bootstrap. [VERIFIED: apps/api/package.json] |
| `nestjs-pino` / `pino` | `^4.6.1` / `^10.3.1` | Structured logging w/ secret redaction (key values never logged) | Reuse the existing pino redaction config; extend `redact` to `authorization` + `x-api-key`. [VERIFIED: apps/api/package.json] |
| `@23-street/shared` | `workspace:*` | Existing shared types/constants package | The proven `workspace:*` consumption pattern; mirror it for `@standard/risk-core`. [VERIFIED: packages/shared/package.json] |
| `node:crypto` | built-in | API-key generation (`randomBytes`) + SHA-256 hash-at-rest | No dependency needed; `crypto.randomBytes` + `crypto.createHash('sha256')`. [ASSUMED: standard Node crypto] |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| `pg-boss` | `graphile-worker` | graphile-worker is faster (≈100–200 jobs/s, <3ms latency) and more SQL-centric, but pg-boss's JS-native API + built-in `singletonKey` idempotency is the better fit for demo-grade NestJS with the least integration code. graphile-worker shines in PostGraphile-centric stacks (not this one). [CITED: github.com/graphile/worker, github.com/timgit/pg-boss] |
| `pg-boss` | hand-rolled `SELECT … FOR UPDATE SKIP LOCKED` | A hand-rolled queue is the classic "don't hand-roll" trap — you reimplement retries, visibility timeouts, archival, and the idempotency primitive pg-boss already provides. Only justified if a hard dependency-minimization constraint existed (it doesn't). |
| Traefik + Coraza | nginx + ModSecurity | nginx+ModSecurity is heavier (separate ModSecurity container, more config surface) and ModSecurity is in maintenance mode — Coraza is its Go successor. [CITED: traefik.io/blog/zero-to-production-grade-waf] |
| Traefik + Coraza | Caddy + coraza-caddy | Caddy is a viable single-binary option with automatic HTTPS, but Traefik's docker-compose + label-based routing is more demonstrative of a prod edge topology and has the most mature OWASP-CRS examples. Pick Traefik. |
| `@nestjs/throttler` storage (in-memory) | `@nest-lab/throttler-storage-redis` (Redis backend) | In-memory is correct for the single-instance demo. Redis storage is the documented multi-instance upgrade — note it as a "revisit before multi-instance" upgrade, not v1. Redis is already in the local docker-compose (`:6379`) if needed. [CITED: docs.nestjs.com/security/rate-limiting] |
| Opaque API keys | Cognito / OAuth short-lived tokens | Explicitly OUT of scope (SPEC + D-04): opaque keys for the demo; Cognito deferred project-wide. Do not research/plan OAuth. |
| 3 hand-written tier DTOs / runtime DTO mixins (OpenAPI) | Generated `SchemaObject` from `FIELD_TIERS` (Resolved Q3) | Hand-written DTOs break D-02's single-SoT promise; runtime mixin classes add moving parts. Generating raw `SchemaObject`s from the map and `$ref`-ing them is the minimal-drift choice. [CITED: docs.nestjs.com/openapi] |

**Installation (B2B backend — run from the b2b-api/backend dir AFTER it is a workspace member; never `--ignore-workspace`):**
```bash
# From repo root, NOT inside the non-member tree:
pnpm --filter @standard/b2b-api-backend add @nestjs/swagger pg-boss
# @nestjs/throttler, plaid, prisma, class-validator etc. mirror apps/api's versions
```

**Version verification (run 2026-06-03 against the npm registry):**
- `@nestjs/throttler` → `6.5.0` (matches apps/api) [VERIFIED]
- `@nestjs/swagger` → `11.4.4` [VERIFIED via `pnpm view`, 2026-06-03]
- `pg-boss` → `12.18.2` [VERIFIED]
- `graphile-worker` → `0.16.6` [VERIFIED]
- `plaid` → `42.2.0` (matches apps/api pin) [VERIFIED via `pnpm view`, 2026-06-03]

---

## Architecture Patterns

### System Architecture Diagram

```
                          ┌─────────────────────────────────────────────┐
   Tenant's backend  ──►  │  Traefik + Coraza WAF (docker-compose)        │  ← local containerized edge (D-22)
   (sk_sandbox_…       │  │   • TLS terminate  • coarse per-IP rate cap   │     AWS edge deferred
    in Authorization)  │  │   • OWASP CRS request inspection              │
                       │  └───────────────────┬───────────────────────────┘
                       │                       │ (in-app guards still reject if hit directly — defense in depth)
                       ▼                       ▼
   ┌───────────────────────────────────────────────────────────────────────────────┐
   │  b2b-api/backend  (NestJS 11, second app, /v1)                                  │
   │                                                                                 │
   │  ┌──────────────┐   ┌────────────────┐   ┌──────────────────┐                  │
   │  │ ApiKeyGuard  │──►│ ThrottlerGuard  │──►│ Route handler     │                 │
   │  │ hash sk_* →  │   │ named tiers:    │   │ Mode A / B / C    │                 │
   │  │ {account,    │   │ acct-pool +     │   │ + sync | bulk     │                 │
   │  │  env, tier,  │   │ per-key cap +   │   └────────┬──────────┘                 │
   │  │  rateTier}   │   │ per-IP (429+    │            │                            │
   │  └──────────────┘   │ Retry-After)    │            ▼                            │
   │       │             └────────────────┘   ┌─────────────────────────────┐       │
   │       │                                   │ Input adapter (A/B/C → one   │      │
   │       │                                   │  internal shape, 5.1 fields) │      │
   │       │                                   └────────┬─────────────────────┘      │
   │       │   ┌──────────────────────────────┐         │                           │
   │       │   │ Mode B: Plaid Hosted Link     │         ▼                           │
   │       │   │  mint hosted_link_url → caller │   ┌──────────────────────────┐     │
   │       │   │  SESSION_FINISHED webhook →    │   │ @standard/risk-core       │    │
   │       │   │  exchange public_tokens[] →    │──►│ (PURE compute, no I/O):   │    │
   │       │   │  holdings                      │   │  eligibility + VaR + LTV   │    │
   │       │   └──────────────────────────────┘   │  ladder + credit limit     │    │
   │       │                                       └────────┬───────────────────┘    │
   │       │                                                │ verdict                │
   │       ▼                                                ▼                         │
   │  ┌────────────────┐   ┌───────────────────────────────────────────────┐         │
   │  │ Shadow meter   │   │ Tiered serializer (reads FIELD_TIERS SoT)       │        │
   │  │ (counts + sim  │   │  base / standard / full → response shape        │        │
   │  │  cost; no bill)│   └───────────────────┬───────────────────────────┘         │
   │  └───────┬────────┘                       │                                     │
   │          │                                ▼                                     │
   │          │     ┌──────────────────────────────────────────────────┐            │
   │          └────►│ Postgres (Prisma) — row-level tenant scoping        │           │
   │   write audit  │  accounts │ api_keys │ reports(env, subject_ref)    │           │
   │   on every     │  audit(append-only) │ jobs(pg-boss) │ access_groups │           │
   │   request ────►│  BOLA: ownership re-verified server-side on read    │           │
   │                └──────────────────────────────────────────────────┘            │
   └───────────────────────────────────────────────────────────────────────────────┘
            ▲                                            ▲
            │ async-bulk: pg-boss worker pulls job,      │ shared engine ALSO imported by
            │ computes, writes report; tenant polls       │ apps/api (one source of truth, D-24)
            │ GET /v1/jobs/:id                            │
   ┌────────┴──────────────┐                    ┌─────────┴─────────────────────────┐
   │ b2b-api/frontend       │                   │ apps/api (UNCHANGED placement;     │
   │ React/Vite dashboard   │                   │  parity-gated to verify identical  │
   │ key/tier/cost/reports  │                   │  behavior before & after extract)  │
   │ (subscriber auth ≠     │                   └────────────────────────────────────┘
   │  B2B keys)             │
   └───────────────────────┘
```

A reader can trace the primary use case (Mode A sync underwrite): tenant → Traefik/WAF → ApiKeyGuard (resolve scopes) → ThrottlerGuard (rate check) → Mode-A handler → input adapter → `@standard/risk-core` compute → tiered serializer (FIELD_TIERS) → response, with a shadow-meter increment + an append-only audit row written on the way out.

### Recommended Project Structure
```
4. Code/b2b-api/
├── backend/                         # second NestJS 11 app, workspace member @standard/b2b-api-backend
│   ├── src/
│   │   ├── auth/                    # ApiKeyGuard, key hashing, scope resolution (generalizes apps/api/src/auth)
│   │   ├── keys/                    # key lifecycle: generate/rotate/revoke/disable (D-04/05/06)
│   │   ├── accounts/                # subscriber accounts, subscription tier, key-cap invariant (D-03)
│   │   ├── underwrite/              # Mode A/B/C controllers + input adapter → one internal shape (D-17)
│   │   │   ├── field-tiers.ts       # FIELD_TIERS single source-of-truth (D-02) — HARD requirement
│   │   │   ├── field-tiers.openapi.ts # buildTierSchema() — generates 3 SchemaObjects from FIELD_TIERS (Resolved Q3)
│   │   │   ├── report.serializer.ts # derives response shape FROM field-tiers.ts
│   │   │   └── eligibility.adapter.ts # request-DTO → Plaid-shape → classifyHoldings/evaluateEligibility (Resolved Q1)
│   │   ├── plaid/                   # Hosted Link mint + SESSION_FINISHED webhook ingest (Mode B, D-19)
│   │   ├── jobs/                    # pg-boss async-bulk worker + GET /v1/jobs/:id (D-21)
│   │   ├── reports/                 # persistence + BOLA repository (account+env+access-group, D-07/08)
│   │   ├── audit/                   # append-only audit writer (D-09)
│   │   ├── metering/                # shadow cost meter + central pricing config (D-14)
│   │   │   └── pricing.config.ts    # every cost = one-line-editable constant
│   │   ├── ratelimit/               # custom ThrottlerGuard (per-key pool + sub-cap + per-IP)
│   │   └── docs/                    # OpenAPI bootstrap from decorators + FIELD_TIERS (D-25)
│   ├── prisma/                      # accounts/api_keys/reports/audit/jobs/access_groups schema
│   ├── COSTS.md                     # file:line index of every pricing constant (D-14)
│   └── package.json                 # name: @standard/b2b-api-backend, deps incl. @standard/risk-core: workspace:*
├── frontend/                        # React/Vite developer dashboard, workspace member (D-15)
│   └── src/                         # key lifecycle UI, cost breakdown, report browser, drag-to-activate (D-16)
└── LENDAPI-INTEGRATION-RESEARCH.md  # research-only markdown (D-26, SPEC Req 15)

packages/
└── risk-core/                       # NEW shared pure-compute package @standard/risk-core (D-24)
    └── src/
        ├── compute/                 # MOVED from apps/api/src/risk-engine/compute (credit/var/concentration) + run.ts (ex-RiskComputeService body)
        ├── math/                    # MOVED from apps/api/src/risk-engine/math (correlation/stats/prng/volatility)
        └── eligibility/             # MOVED: strategy-classifier.ts + eligibility-gate.ts + reason-codes.ts + types.ts (pure only)

pnpm-workspace.yaml                  # ADD: "4. Code/b2b-api/*"  (make the new APP tree first-class members; packages/* already globs risk-core)
```

### Pattern 1: Shared pure-compute package, parity-gated extraction (D-24 — highest risk)
**What:** Extract the *pure* compute (no NestJS, no Prisma, no I/O) into `packages/risk-core` (`@standard/risk-core`). Both `apps/api` and `b2b-api/backend` import it via `workspace:*`.
**When to use:** This is the one-time extraction. Do it FIRST, parity-gated, before any B2B feature consumes the engine.
**Critical boundary (CONFIRMED file-by-file in the deepening pass — see Resolved Q1 for the full manifest):** MOVE `compute/*.ts` + `math/*.ts` (pure: `computeBlendedCredit`, `parametricVaR`, `mcVaR`, `histVaR`, `computeConcentration`, `buildCorrMatrix`) and the pure eligibility files `strategy-classifier.ts` (`classifyHoldings`), `eligibility-gate.ts` (`evaluateEligibility`), `reason-codes.ts`, `types.ts`. SPLIT `RiskComputeService.compute()` — its `@Injectable` body is pure (no Prisma/I/O, empty ctor), so move the body to a pure `runRiskCompute()` and keep a 3-line `@Injectable` wrapper in `apps/api`. Do NOT move `RiskEngineService` (Prisma + DB-as-bus NOTIFY + read-path de-dupe), `RiskInputAdapter` (Prisma `findMany`), `EligibilityService` (Prisma + EventBridge), or `EligibilityEventsService` (EventBridge). The only third-party import in the moved set is `import type … from 'plaid'` — erased at compile time, so `plaid` is a dev/peer dep of the package, keeping it zero-runtime-dependency.
**Parity gate:** Capture the existing `apps/api` parity harness output (`apps/api/tools/parity-harness.mjs` → `parity-report.json`, tolerance `1e-6`, 4 Beta-6 presets — proven in Phase 8 commit `1640cd8`) BEFORE extraction. After extraction, `apps/api` must reproduce identical output (diffs empty within 1e-6) AND a new harness run from `@standard/risk-core` directly must match. Tests prove identical behavior; never loosen the tolerance.
```typescript
// packages/risk-core/src/index.ts — pure, no @Injectable, no Prisma
export { computeBlendedCredit } from './compute/credit';
export { parametricVaR, haircut10dFromParametric } from './compute/var';
export { runRiskCompute } from './compute/run';               // ex-RiskComputeService.compute body
export { classifyHoldings } from './eligibility/strategy-classifier';
export { evaluateEligibility } from './eligibility/eligibility-gate';
// apps/api/src/risk-engine/risk-compute.service.ts becomes a thin wrapper:
//   @Injectable() class RiskComputeService { compute(i) { return runRiskCompute(i); } }
import { computeBlendedCredit } from '@standard/risk-core';  // workspace:*
```

### Pattern 2: Hierarchical rate limiting — named throttlers + custom keying (D-11/12)
**What:** Three named throttlers (account-pool tiers) plus a custom `ThrottlerGuard` that keys by API key (the account pool) AND a per-IP throttler, returning 429 + `Retry-After`.
**When to use:** The B2B app's global guard.
**Example:**
```typescript
// Source: docs.nestjs.com/security/rate-limiting [CITED]
// Demo numbers from D-12 (tiny, for testability): 6 / 30 / 60 req/min
ThrottlerModule.forRoot([
  { name: 'base',     ttl: 60_000, limit: 6  },
  { name: 'standard', ttl: 60_000, limit: 30 },
  { name: 'full',     ttl: 60_000, limit: 60 },
  { name: 'per-ip',   ttl: 60_000, limit: 120 }, // coarse per-IP safety cap (hybrid, D-11)
]);

// Custom guard: per-key for tier throttlers, per-IP for the safety cap.
@Injectable()
export class ApiKeyThrottlerGuard extends ThrottlerGuard {
  protected async getTracker(req: Record<string, any>, ctx: ExecutionContext): Promise<string> {
    // req.apiKeyId set by ApiKeyGuard upstream; fall back to IP for the per-ip throttler.
    return req.apiKeyId ?? (req.ips?.length ? req.ips[0] : req.ip);
  }
  protected generateKey(ctx: ExecutionContext, tracker: string, name: string): string {
    return `${name}:${tracker}`; // namespace by throttler so account-pool and per-IP don't collide
  }
}
```
`getTracker(req, ctx)` and `generateKey(ctx, tracker, name)` are the documented override points; throttler-level `getTracker`/`generateKey` can also be passed in the `throttlers` array per the v6 advanced-usage docs. [CITED: docs.nestjs.com, github.com/nestjs/throttler]

### Pattern 3: FIELD_TIERS single source-of-truth → serializer + OpenAPI (D-02/25)
**What:** One typed module declares each report field's minimum tier and type. The response serializer derives the payload shape from it; the OpenAPI generator reads the same map. Adding a field = one edit.
**Example:**
```typescript
// field-tiers.ts — the sole authority (SPEC Req 4, D-02)
export const FIELD_TIERS = {
  credit_limit:    { minTier: 'base',     type: 'number' },
  decision_status: { minTier: 'base',     type: 'string' },
  apr_tier:        { minTier: 'base',     type: 'string' },
  ltv:             { minTier: 'standard', type: 'number' },
  apr_bps:         { minTier: 'standard', type: 'number' },
  computedAt:      { minTier: 'standard', type: 'string' },
  reason_codes:    { minTier: 'full',     type: 'string[]' }, // sensitive adverse-action surface at top tier
  inputs:          { minTier: 'full',     type: 'object' },
} as const satisfies Record<string, { minTier: Tier; type: string }>;

// serializer derives the shape — no per-field if/else
function serialize(report: FullReport, tier: Tier) {
  const order: Tier[] = ['base', 'standard', 'full'];
  const allowed = order.slice(0, order.indexOf(tier) + 1); // cumulative/inclusive (D-01)
  return Object.fromEntries(
    Object.entries(FIELD_TIERS)
      .filter(([, m]) => allowed.includes(m.minTier))
      .map(([k]) => [k, (report as any)[k]]),
  );
}
```
For OpenAPI, generate three per-tier `SchemaObject`s from the SAME `FIELD_TIERS` map and inject them into the OpenAPI document, then `$ref` them per-endpoint with `getSchemaPath` + `oneOf`. The serializer and the schema generator iterate the same object, so they cannot drift. **See `## Open Questions — Resolved` Q3 for the complete copy-pasteable `buildTierSchema()` + bootstrap injection + controller decorator.** [CITED: docs.nestjs.com/openapi/types-and-parameters]

### Pattern 4: API-key hash-at-rest with prefix lookup (D-04/05)
**What:** `sk_sandbox_<random>` / `sk_live_<random>`. Store SHA-256 hash + a short display prefix; show the full secret once. On a request, hash the presented key and look it up — index by prefix first, never scan by full key.
**Example:**
```typescript
import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';

function mintKey(env: 'sandbox' | 'live') {
  const secret = randomBytes(32).toString('base64url'); // high entropy body
  const full = `sk_${env}_${secret}`;
  const displayPrefix = full.slice(0, 14);              // e.g. sk_sandbox_AbC — shown in dashboard
  const hash = createHash('sha256').update(full).digest('hex');
  return { full, displayPrefix, hash };                  // store {displayPrefix, hash}; return full ONCE
}
// lookup: SELECT by displayPrefix (indexed) then timing-safe compare hashes
```
[CITED: docs.stripe.com/keys; vjay15.github.io/blog/apikeys] — index by prefix, verify by hash; breach yields only useless hashes.

### Pattern 5: Plaid Hosted Link for Mode B (D-19) — distinct from Phase 8's embedded widget
**What:** Mint a `link_token` with a populated `hosted_link` config object; return Plaid's `hosted_link_url` to the caller (no Link UI for us to build). Plaid fires a `LINK` / `SESSION_FINISHED` webhook on completion carrying a `public_tokens` **array**; exchange each token server-side and ingest holdings via the existing `investmentsHoldingsGet` path.
**Example (UPDATED in the deepening pass — `hosted_link` is a populated object, and `public_tokens` is an array; see Resolved Q2 for the full evidence + corrected webhook handler + the exact key-gated smoke):**
```typescript
// Mint (extends the existing PortfolioService.createLinkToken pattern, but with a populated hosted_link)
const resp = await plaid.linkTokenCreate({
  user: { client_user_id: subjectRef },
  client_name: 'Standard Risk API',
  products: [Products.Investments],
  country_codes: [CountryCode.Us],
  language: 'en',
  webhook: HOSTED_LINK_WEBHOOK_URL,
  hosted_link: {
    completion_redirect_uri: B2B_COMPLETION_REDIRECT_URI, // optional caller-facing landing
    url_lifetime_seconds: 900,
    // is_mobile_app omitted for the web redirect flow
  },
});
return { hostedLinkUrl: resp.data.hosted_link_url, linkToken: resp.data.link_token };

// Webhook: webhook_type==='LINK' && webhook_code==='SESSION_FINISHED'; status==='SUCCESS' carries public_tokens[].
// Iterate the array; exchange each. Webhook is PRIMARY delivery; fallback is /link/token/get (results.item_add_results[].public_token).
```
[CITED: plaid.com/docs/link/hosted-link/, plaid.com/docs/link/multi-item-link/] **MEDIUM confidence** — payload shape (`public_tokens` array, `status:'SUCCESS'`, `webhook_type:'LINK'`/`webhook_code:'SESSION_FINISHED'`, `link_session_id`, `link_token`, `environment`) confirmed against current Plaid docs; the only residual is the `status` string on a NON-success/abandoned session (docs enumerate only `SUCCESS`). The handler's "anything-not-SUCCESS ⇒ don't compute" branch is robust regardless. Confirm with the exact key-gated sandbox smoke in Resolved Q2 (D-28 discipline).

### Pattern 6: Postgres async-bulk jobs with idempotency (D-20/21)
**What:** Sync path computes inline (capped). Bulk path enqueues a `pg-boss` job, returns a job id, worker computes + writes the report, tenant polls `GET /v1/jobs/:id`. Optional `Idempotency-Key` header (Stripe-style) returns the prior report within a TTL.
**Example:**
```typescript
// Idempotency: use the header as pg-boss singletonKey so a retried submit dedupes to one job.
await boss.send('underwrite-bulk', payload, {
  singletonKey: idempotencyKey,   // only one active/queued job per key (D-20)
  retryLimit: 2,
});
// Sync-path idempotency (recompute-by-default): if Idempotency-Key seen within TTL, return stored report.
```
[CITED: github.com/timgit/pg-boss issue #548 — singletonKey] For the sync path, recompute is the default (D-20); the `Idempotency-Key` header short-circuits to the prior report within a TTL — a small `idempotency_keys` table keyed by `(account_id, idempotency_key)` → `report_id`.

### Pattern 7: BOLA — server-side ownership re-verification on every read (D-08, CISO §1.1)
**What:** Every `GET /v1/reports/:id` resolves the principal's `account_id` + `env` from the API key (server-side), then queries `WHERE report_id = :id AND account_id = :acct AND env = :env (AND access-group)`. Never `findById(id)` then check. Report ids are opaque UUIDs (non-enumerable).
**Example:**
```typescript
// CORRECT — ownership is part of the query, not a post-hoc check
const report = await reports.findOne({
  where: { id, accountId: req.account.id, env: req.account.env, /* access-group filter */ },
});
if (!report) throw new ForbiddenException();  // 403 for both "not found" and "not yours" — non-enumerable
```
Generalizes the Phase 8 `assertOwnScope()` (`apps/api/src/auth/roles.decorator.ts:46-51`, used at `risk-read.controller.ts:51`) from `userId` to account/env/access-group — but UPGRADES the mechanism from param-equality to WHERE-clause scoping (see Resolved sub-question for why param-equality is insufficient here). CI must include a cross-tenant 403 test (SPEC Req 10). [CITED: 09-CISO-SECURITY-ADVISORY.md §1.1, §4.2/4.3; VERIFIED: roles.decorator.ts, risk-read.controller.ts]

### Anti-Patterns to Avoid
- **Extracting `RiskEngineService` / `RiskInputAdapter` / `EligibilityService` / `EligibilityEventsService` into the shared package.** They are welded to Prisma + the DB-as-bus + EventBridge + read-path de-dupe. Extract only the pure compute + pure eligibility classifier/gate (Pattern 1, Resolved Q1).
- **Running `pnpm install --ignore-workspace` (or any standalone install) inside `4. Code/b2b-api/*`.** This is the documented clobber — it strips workspace importers from the root lockfile. The repo's own lockfile already shows the residue. Make the tree a workspace member instead (see Common Pitfalls).
- **`findById(id)` then checking ownership.** BOLA #1 leak vector — ownership must be in the query (Pattern 7). Note: the Phase 8 `assertOwnScope` is param-equality — do NOT copy it verbatim for reports (Resolved sub-question).
- **Per-role/per-field `if` branches in the controller** (Phase 8's `risk-read.controller.ts` pattern). Derive the response shape AND the OpenAPI schema from `FIELD_TIERS` instead (Pattern 3 + Resolved Q3, SPEC Req 4 acceptance: editing only the map changes output).
- **Hand-writing three tier DTOs or three OpenAPI schemas.** Generate them from `FIELD_TIERS` (Resolved Q3) — anything else breaks D-02's single-SoT requirement.
- **Logging key values.** Hash-only at rest; pino redaction must cover `authorization`. Audit records store `apiKeyId`, never the secret (SPEC Req 9).
- **Persisting raw input portfolios.** Stateless compute — only the report (pseudonymous subject_ref) + audit metadata persist (SPEC Req 8).
- **Calling stored data "anonymized."** It is pseudonymized + encrypted + minimized (CISO §1.3 — load-bearing language correction).
- **Building a Plaid Link UI for Mode B.** Hosted Link means Plaid hosts the UI; we only mint the token + ingest the webhook (D-19). Expect a `public_tokens` ARRAY, not an `onSuccess` callback (Resolved Q2).
- **Expecting `public_token` (scalar) from the Hosted Link webhook.** It is `public_tokens` (array) — iterate it (Resolved Q2).

---

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Async job queue / SKIP LOCKED | Custom polling table + locking + retries | `pg-boss` (`singletonKey`, retries, archival) | Visibility timeouts, retry backoff, dedupe, and archival are easy to get subtly wrong; pg-boss is battle-tested. [CITED: github.com/timgit/pg-boss] |
| Rate limiting (per-key + per-IP + tiers) | Custom counter/window store | `@nestjs/throttler` named throttlers + custom `getTracker` | Already a dependency; named throttlers + override hooks cover the hybrid model. [CITED: docs.nestjs.com] |
| OpenAPI spec / per-tier schemas | Hand-written YAML or 3 hand-kept DTOs | `@nestjs/swagger` + generated `SchemaObject` from `FIELD_TIERS` | Hand-written specs/DTOs drift from code; generation keeps the single-SoT promise (D-25, Resolved Q3). [CITED: docs.nestjs.com/openapi] |
| API-key hashing | Custom KDF / reversible encryption | `node:crypto` SHA-256 + prefix index | Reversible storage is a breach liability; SHA-256 + prefix lookup is the documented Stripe-style pattern. [CITED: docs.stripe.com/keys] |
| Plaid Link UI (Mode B) | Custom OAuth/Link flow | Plaid Hosted Link (`hosted_link` + `SESSION_FINISHED` webhook) | Plaid hosts the UI; building it duplicates a maintained, compliance-sensitive flow. [CITED: plaid.com/docs/link/hosted-link] |
| Eligibility classification / reason codes | Re-implement the strategy classifier in the B2B app | `@standard/risk-core` pure `classifyHoldings`/`evaluateEligibility` | The 5.1 classifier is ~850 lines of audited pure logic with a closed reason-code namespace; re-implementing risks divergent denial decisions. Reuse the pure functions (Resolved Q1). |
| WAF / OWASP rules | Custom request-inspection middleware | Traefik + Coraza (OWASP CRS) in docker-compose | OWASP CRS is a maintained ruleset; hand-rolled WAF rules miss known attack classes. [CITED: traefik.io/blog/zero-to-production-grade-waf] |
| Risk math | Re-implement VaR/LTV in the B2B app | `@standard/risk-core` shared package | Math duplication = drift = the exact failure D-24 + the parity gate exist to prevent. |
| Object-level authz | New ad-hoc ownership check per endpoint | A `reports.findOwned({id,accountId,env,accessGroup})` repository method (Pattern 7) | One scoped query, reused on every read path; mirrors the Phase 8 principal-attach pattern (`auth.guard.ts`) but upgrades the mechanism (Resolved sub-question). |
| Cross-workspace linking | `file:` paths / manual symlinks | pnpm `workspace:*` (make the tree a member) | `file:` to a non-member tree can't resolve `workspace:*` deps and corrupts the lockfile. [CITED: github.com/pnpm/pnpm#7462] |

**Key insight:** Almost everything novel in Phase 9 is a *surface* concern with a mature off-the-shelf solution already in (or one `pnpm add` from) the existing stack. The only bespoke code is the glue: `FIELD_TIERS`, the tiered serializer + its generated OpenAPI schemas, the input-mode adapter (which calls the reused pure eligibility functions), the BOLA repository, the shadow meter, and the dashboard. The compliance controls (BOLA, output minimization, audit, hash-at-rest) are *patterns*, not libraries — they must be coded carefully and test-covered, but they are well-documented patterns, not inventions.

---

## Runtime State Inventory

> Phase 9 is greenfield surface code (new app + new package), not a rename/refactor of stored state. The one migration-flavored task is the D-24 extraction (a code move + import rewrite, parity-gated — no stored data migrates). For completeness:

| Category | Items Found | Action Required |
|----------|-------------|------------------|
| Stored data | None new at extraction time. New Postgres tables (accounts/api_keys/reports/audit/jobs/access_groups) are created fresh; raw input portfolios are NEVER persisted (SPEC Req 8). | Prisma migrations for the new tables; no data migration. |
| Live service config | **Plaid sandbox** webhook URL must be registered for Hosted Link `SESSION_FINISHED` delivery (separate from Phase 8's embedded-Link webhook). Demo subscriber roster is code-seeded (D-15), not external. | Register the Hosted Link webhook URL in the Plaid dashboard; key-gated smoke (Resolved Q2). |
| OS-registered state | None. | None — verified: no Task Scheduler / pm2 / systemd registrations touch this phase. |
| Secrets/env vars | New: `PLAID_*` (reused from Phase 8) + a Hosted-Link `HOSTED_LINK_WEBHOOK_URL` + optional `B2B_COMPLETION_REDIRECT_URI`, API-key hashing salt/pepper (if used), pricing-config constants (in-repo, not secret). The existing `LOCAL_SECRET_ENCRYPTION_KEY` pattern (apps/api crypto) is the analog for any at-rest encryption. | Add B2B `.env` keys; never log key values. |
| Build artifacts | **The root `pnpm-lock.yaml` already lists `4. Code/risk-engine/backend` + `4. Code/standard-app/standard-card` as importers despite NOT being in the workspace globs** — residue of prior standalone installs (the documented clobber). Adding `4. Code/b2b-api/*` as a member is clean; but any standalone install in the new tree would re-trigger the clobber. | Make `4. Code/b2b-api/*` a workspace member; verify `pnpm install --frozen-lockfile` is clean before/after; restore root lockfile from HEAD if a standalone install ever sneaks in. [VERIFIED: pnpm-lock.yaml importers list] |

---

## Common Pitfalls

### Pitfall 1: pnpm lockfile clobber from standalone install in the non-member tree (D-24 LANDMINE)
**What goes wrong:** Running `pnpm install` (or `--ignore-workspace`) from inside `4. Code/b2b-api/backend` strips the workspace importers from the root `pnpm-lock.yaml`, breaking `--frozen-lockfile` for every real workspace member.
**Why it happens:** `4. Code/` is outside the workspace globs (`apps/*`, `packages/*`, `infra`). pnpm treats a standalone install there as a separate project and rewrites the root lock. The repo's lockfile *already* shows this happened to `4. Code/risk-engine/backend` and `4. Code/standard-app/standard-card`. [VERIFIED: pnpm-lock.yaml lines 24, 46]
**How to avoid:** Add `"4. Code/b2b-api/*"` to `pnpm-workspace.yaml` so the new backend + frontend are first-class members. (`packages/*` already globs the new `packages/risk-core` — no change needed there.) Then `@standard/risk-core: "workspace:*"` resolves correctly, and all installs run from the repo root (`pnpm --filter @standard/b2b-api-backend add …`). Never `cd` into the tree and install. [CITED: pnpm.io/workspaces; github.com/pnpm/pnpm#7462; memory: reference_pnpm_ignore_workspace_clobbers_root_lock]
**Warning signs:** `pnpm install --frozen-lockfile` fails with "lockfile is not up to date" or missing-importer errors; `git diff pnpm-lock.yaml` shows workspace importers removed. Restore with `git checkout HEAD -- pnpm-lock.yaml` and verify with `--frozen-lockfile`.

### Pitfall 2: Extracting the wrong layer (the orchestrator, not the pure compute)
**What goes wrong:** Trying to move `RiskEngineService` / `EligibilityService` into the shared package drags in `PrismaService`, `RiskBusService`, `EligibilityEventsService` (EventBridge), the DB-as-bus NOTIFY, and the read-path de-dupe — none of which belong in a pure shared package, and the B2B app doesn't want any of it.
**Why it happens:** `RiskEngineService.assess()` and `EligibilityService.evaluate()` are the obvious "engine"/"eligibility" entry points, but they are orchestrators, not the math/logic. The pure logic lives in `compute/*.ts`, `math/*.ts`, `strategy-classifier.ts`, and `eligibility-gate.ts`.
**How to avoid:** Follow the Resolved Q1 manifest exactly. **Tripwire:** if `@standard/risk-core`'s `package.json` ends up with `@nestjs/common`, `@prisma/client`, or a *runtime* (non-`type`) `plaid` import, you extracted too much. [VERIFIED: read all of risk-engine/* + eligibility/*]
**Warning signs:** `@standard/risk-core` depends on `@nestjs/common`, `@prisma/client`, or `PrismaService`. If so, you extracted too much.

### Pitfall 3: Parity gate run too late (after B2B code already consumes the engine)
**What goes wrong:** The extraction silently changes a numeric result; it's discovered only when the demo shows a different credit limit, with the B2B layer already built on top.
**How to avoid:** Capture the parity baseline (Phase 8's `parity-harness.mjs` → `parity-report.json`, tolerance `1e-6`, 4 Beta-6 presets, commit `1640cd8`) BEFORE the extraction. Run it again from `apps/api` AND directly from `@standard/risk-core` AFTER. Both must match within 1e-6 (Phase 8 achieved empty diffs — exact match). Do this as the FIRST plan, gating everything else. [VERIFIED: STATE.md Phase 08-12]
**Warning signs:** Non-empty diffs; any temptation to loosen the tolerance.

### Pitfall 4: BOLA via post-hoc ownership check
**What goes wrong:** `findById(id)` then `if (report.accountId !== principal.accountId) throw 403` leaks existence/enumeration timing and is the easiest place to forget the check on a new endpoint.
**How to avoid:** Ownership is part of the WHERE clause (Pattern 7). Return 403 for both not-found and not-yours. UUID ids. A cross-tenant 403 test in CI is a SPEC acceptance criterion (Req 10). The Phase 8 `assertOwnScope` (param-equality) is the principle to generalize, NOT the mechanism to copy (Resolved sub-question). [CITED: CISO §1.1; VERIFIED: roles.decorator.ts:46-51]

### Pitfall 5: Plaid Hosted Link confused with the embedded widget
**What goes wrong:** Reusing Phase 8's `react-plaid-link` for Mode B — but Hosted Link has no frontend widget; Plaid hosts the UI and delivers a `public_tokens` array via the `LINK`/`SESSION_FINISHED` webhook.
**How to avoid:** Mode B = mint `link_token` with a populated `hosted_link` config → return `hosted_link_url` → caller redirects the consumer → ingest `SESSION_FINISHED` webhook → for each token in `public_tokens[]` exchange + `investmentsHoldingsGet`. Reuse only the *exchange + holdings ingest* half of Phase 8 (`portfolio.service.ts:95`), not the Link widget. [CITED: plaid.com/docs/link/hosted-link, multi-item-link]
**Warning signs:** Any `react-plaid-link` import in the Mode B path; expecting an `onSuccess` callback instead of a webhook; expecting a scalar `public_token`.

### Pitfall 6: Throttler in a hybrid/multi-instance context losing state
**What goes wrong:** In-memory throttler storage doesn't share counts across instances; a multi-replica deploy would under-count.
**How to avoid:** Single-instance in-memory is correct for the demo. Note the Redis storage backend (`@nest-lab/throttler-storage-redis`, Redis already at `:6379` in docker-compose) as the documented multi-instance upgrade — flag, don't build (consistent with the deferred-upgrade pattern). [CITED: docs.nestjs.com/security/rate-limiting]

### Pitfall 7: Re-running the D-07 grace logic in the stateless Mode-A path
**What goes wrong:** The 5.1 `EligibilityService` downgrades a lone-leg `hard_reject` to `pending_classification` on first observation (a 24h grace window driven by DB refresh history, `eligibility.service.ts:368-416`). A stateless single-request Mode-A underwrite has NO history — attempting to replicate the grace either always grants it (security hole) or always denies it (semantic mismatch with apps/api).
**How to avoid:** Intentionally OMIT the D-07 grace in the B2B Mode-A adapter. A `lone_leg_no_cover` hard_reject is returned directly as a denial (no grace). Document this as a deliberate Mode-A semantic difference. The grace stays an apps/api-only concern (it depends on `eligibilityEvaluation` row history that the B2B path doesn't keep). [VERIFIED: eligibility.service.ts:368-416]
**Warning signs:** The B2B eligibility adapter reading any prior-evaluation table; a `pending_classification` outcome surfacing on the B2B API (it should never — that state is internal to the DB-history machine).

---

## Code Examples

(See Architecture Patterns above for verified, cited examples: shared-package extraction boundary (Pattern 1 + Resolved Q1 manifest), named throttlers + custom guard (Pattern 2), FIELD_TIERS serializer + OpenAPI generation (Pattern 3 + Resolved Q3), API-key hash-at-rest (Pattern 4), Plaid Hosted Link corrected mint + webhook (Pattern 5 + Resolved Q2), pg-boss idempotent jobs (Pattern 6), BOLA query (Pattern 7 + Resolved sub-question). Each carries its source tag.)

---

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| ModSecurity (C, Apache/nginx) | Coraza (Go, ModSecurity's successor, SecLang-compatible) | ~2023–2024 | Use Traefik + Coraza for the demo WAF; ModSecurity is maintenance-mode. [CITED: traefik.io] |
| Redis-backed job queues (Bull/BullMQ) | Postgres-backed queues (pg-boss / graphile-worker) for modest scale | ongoing | No Redis dependency for demo-grade async; SKIP LOCKED is sufficient. [CITED: dev.to "I Removed Redis…"] |
| Long-lived API keys everywhere | Hash-at-rest + prefix lookup, short-lived tokens as the upgrade | mature | Opaque keys hashed at rest is the demo baseline; hybrid key→short-token is the noted later upgrade (deferred). [CITED: docs.stripe.com/keys] |
| Embedded `react-plaid-link` | Plaid Hosted Link for backend-driven flows | GA | Mode B needs no frontend Link code; completion delivers a `public_tokens` array via the LINK/SESSION_FINISHED webhook. [CITED: plaid.com/docs/link/hosted-link, multi-item-link] |
| Single `public_token` exchange | Multi-Item Link `public_tokens[]` (Hosted Link rides this) | current | Mode-B ingest must iterate the array. [CITED: plaid.com/docs/link/multi-item-link] |

**Deprecated/outdated:**
- Standalone `pnpm --ignore-workspace` in `4. Code/*` — proven harmful in this repo (lockfile clobber). Make trees workspace members.
- Scalar `public_token` from Hosted Link — superseded by the `public_tokens` array.

---

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | `node:crypto` SHA-256 + `randomBytes` is sufficient for demo-grade key hashing (vs argon2). | Standard Stack / Pattern 4 | Low — D-05 explicitly allows sha256 OR argon2; SHA-256 is fine for high-entropy random keys (not passwords). Argon2 only matters for low-entropy secrets. |
| A2 | Plaid `SESSION_FINISHED` webhook delivers `public_tokens` (array), `status:'SUCCESS'`, `webhook_type:'LINK'`. | Pattern 5 / Resolved Q2 | **Lowered to Low–Medium** — payload shape now CONFIRMED against current Plaid docs (array + status + types). Residual is ONLY the non-success `status` string; handler is robust to it. Key-gated smoke captures it (Resolved Q2). |
| A3 | `pg-boss` `singletonKey` is the right idempotency primitive for the async-bulk path. | Pattern 6 | Low — confirmed by pg-boss docs/issues; the sync-path Idempotency-Key still needs its own small table. |
| A4 | Single-instance in-memory throttler storage is acceptable for the demo. | Pitfall 6 | Low — demo is single-instance; Redis upgrade is noted and Redis is already in docker-compose. |
| A5 | Adding `"4. Code/b2b-api/*"` to the workspace globs will not disturb the existing (already-injected) `4. Code/risk-engine/backend` + `standard-card` importers. | Pitfall 1 | Medium — should be additive, but run `pnpm install --frozen-lockfile` immediately after the glob change to confirm the lockfile only gains the new members and doesn't reshuffle. |
| A6 | ~~The eligibility classifier is pure enough to extract.~~ **RESOLVED** — confirmed by reading all source: `strategy-classifier.ts`, `eligibility-gate.ts`, `reason-codes.ts`, `types.ts` are pure (no Nest/Prisma); `EligibilityService`/`EligibilityEventsService` are the coupled orchestrators that stay. | Resolved Q1 | None remaining — was Medium, now VERIFIED. |
| A7 | `getSchemaPath('UnderwriteReport_base')` (string arg) resolves to `#/components/schemas/UnderwriteReport_base` and `$ref`s a schema injected into `document.components.schemas`. | Resolved Q3 | Low — confirmed by nestjs/swagger source (`get-schema-path.util.ts` accepts class OR string); verify with a one-time OpenAPI-validates assertion in the docs plan (already a Req 13 acceptance). |
| A8 | The B2B Mode-A path intentionally omits the D-07 grace (stateless, no refresh history). | Pitfall 7 / Resolved Q1 | Low — this is a deliberate semantic decision flagged for the planner/discuss; if the user wants grace parity it needs a stored-history mechanism (out of v1 scope). |

## Open Questions — Resolved (deepening pass, 2026-06-03)

> Pass-1 carried three open questions. This pass resolves all three against ACTUAL source + current official docs. Each carries an evidence trail with file:line refs or doc citations. The BOLA-reuse sub-question is resolved at the end.

### Resolved Q1 — Eligibility-service coupling + the file-by-file extraction manifest (HIGH confidence)

**Verdict: the pure layer and the Prisma/Nest layer are already cleanly separated in the source. No refactor of the eligibility seam is required — only a *move* of the two pure functions plus their two pure dependency files.** [VERIFIED: read all of `apps/api/src/eligibility/*`]

What the source actually shows:

| File | Coupling | Evidence | Destination |
|------|----------|----------|-------------|
| `strategy-classifier.ts` (`classifyHoldings`) | **PURE** — imports only `plaid` *types* (`import type`), `./types`, `./reason-codes`. No `@nestjs/*`, no `PrismaService`. Header lines 19-21: "Exceptions are NOT caught here — caller (EligibilityService …) catches." | classifier:1-3, 514-518 | **MOVE → `@standard/risk-core/eligibility/strategy-classifier.ts`** |
| `eligibility-gate.ts` (`evaluateEligibility`) | **PURE** — header lines 224-225: "Pure function of (classification, refreshTrigger) — no I/O, no history, no exceptions for valid inputs." Imports only `./types`, `./reason-codes`. | gate:1-8, 235-238 | **MOVE → `@standard/risk-core/eligibility/eligibility-gate.ts`** |
| `reason-codes.ts` (`REASON_CODES`, `SEVERITY_BY_CODE`, `ReasonCode`) | **PURE** — plain const objects + type. The closed namespace (T-5.1-05 mitigation). | reason-codes:13-126 | **MOVE → `@standard/risk-core/eligibility/reason-codes.ts`** |
| `types.ts` (`EligibilityOutcome`, `ClassifiedPosition`, `DetectedStrategy`, `EligibilityReasonCode`, `RefreshTrigger`) | **PURE** — type-only module; imports only `./reason-codes`. | types:1-77 | **MOVE → `@standard/risk-core/eligibility/types.ts`** |
| `eligibility.service.ts` (`EligibilityService`) | **HEAVILY COUPLED** — `@Injectable()`, ctor injects `PrismaService` + `EligibilityEventsService` (svc:65-72); does `portfolioHolding.findMany` (svc:97), `eligibilityEvaluation.create` (svc:292), the D-07 grace lookup (svc:389), `deserializeRow`, the DB-row↔Plaid-shape adapter (svc:139-199). | svc:1-16, 65-321 | **STAYS in `apps/api`** — becomes a thin orchestrator importing the two pure functions from `@standard/risk-core`. |
| `eligibility-events.service.ts` (`EligibilityEventsService`) | **COUPLED** — `@Injectable()`, EventBridge publisher, env-gated. | events:75-78 | **STAYS in `apps/api`** (B2B app does not need EventBridge fan-out). |
| `eligibility.module.ts` | **NestJS module** — `imports: [PrismaModule]`. | module:20-25 | **STAYS in `apps/api`**. |

The seam is already drawn exactly where we need it: the orchestrator calls two pure functions and adapts DB rows in/out. Line `svc:11-12` (`import { classifyHoldings } from './strategy-classifier'; import { evaluateEligibility } from './eligibility-gate';`) becomes `import { classifyHoldings, evaluateEligibility } from '@standard/risk-core';` — a one-line import rewrite, body unchanged.

**The B2B app does NOT reuse `EligibilityService`** — it cannot (no `userId`, no `portfolioHolding` rows; Mode A receives raw holdings JSON in the request). Instead the B2B input adapter (`underwrite/eligibility.adapter.ts`) constructs Plaid-shaped `Holding[]`/`Security[]`/`AccountBase[]` *directly from the Mode-A request DTO* (the D-17 schema already mirrors the Plaid shape — see svc:143-198 for the exact field set the adapter must produce: `account_id`, `security_id`, `quantity`, `institution_value`, `cost_basis`, `iso_currency_code`, and the 5.1a fields `subtype`, `option_contract`, `fixed_income`, `market_identifier_code`, `cfi_code`, `is_cash_equivalent`) and calls the two pure functions itself, replicating the `try/catch → classifier_error` fail-closed wrap from svc:209-242 (~30 lines of pure application logic; it is NOT in `@standard/risk-core` because the fail-closed-to-`classifier_error` policy is an application decision, not engine math). The D-07 grace window (svc:368-416) is DB-history-dependent and is **out of scope for the stateless B2B path** (see Pitfall 7).

**Companion compute manifest (confirms + sharpens pass-1 Pattern 1):**

| File | Coupling | Evidence | Destination |
|------|----------|----------|-------------|
| `risk-engine/compute/credit.ts` (`computeBlendedCredit` + ladder helpers) | **PURE** — no imports at all; pure math. | credit.ts:1-143 | **MOVE → `@standard/risk-core/compute/credit.ts`** |
| `risk-engine/compute/var.ts` (`parametricVaR`, `mcVaR`, `histVaR`, `haircut10dFromParametric`) | **PURE** — imports only sibling `../math/*`. | var.ts:14-16 | **MOVE → `@standard/risk-core/compute/var.ts`** |
| `risk-engine/compute/concentration.ts` | **PURE** (sibling math only) | (same module family) | **MOVE → `@standard/risk-core/compute/concentration.ts`** |
| `risk-engine/math/*.ts` (`correlation`, `stats`, `prng`, `volatility`) | **PURE** | imported by compute/var (var.ts:14-16) | **MOVE → `@standard/risk-core/math/*.ts`** |
| `risk-engine/risk-compute.service.ts` (`RiskComputeService.compute()`) | **`@Injectable()` but the body is PURE** — empty ctor (rcs:94, no constructor params); `compute()` does only arithmetic + calls the pure compute/math functions; no Prisma, no I/O. | rcs:23, 93-218 | **SPLIT**: move the body to a pure exported `runRiskCompute(input): RiskComputeResult` in `@standard/risk-core`; keep a 3-line `@Injectable RiskComputeService { compute(i) { return runRiskCompute(i); } }` thin wrapper in `apps/api` so existing DI consumers are untouched. The B2B app imports `runRiskCompute` directly. |
| `risk-engine/risk-input.adapter.ts` (`RiskInputAdapter`) | **COUPLED** — `@Injectable()`, injects `PrismaService`, `portfolioHolding.findMany` (adapter:80). | adapter:7-8, 64-83 | **STAYS in `apps/api`.** The B2B app writes its OWN request-DTO→`RiskComputeHolding[]` adapter (no DB read; per-position vol/market-data sourcing is the B2B app's concern). |
| `risk-engine/risk-engine.service.ts` (`RiskEngineService`) | **HEAVILY COUPLED** — injects `PrismaService`, `RiskInputAdapter`, `MarketDataService`, `RiskBusService`; does `riskAssessment.create` (res:186), write-on-read de-dupe (res:179-184), DB-as-bus NOTIFY (res:222). | res:47-57 | **STAYS in `apps/api`** (pass-1 anti-pattern confirmed). |

**`@standard/risk-core` final public surface (`index.ts`):**
```typescript
// PURE — zero RUNTIME deps. Only `import type … from 'plaid'` (erased at compile). No @nestjs/*, no @prisma/client.
export { computeBlendedCredit } from './compute/credit';
export { parametricVaR, mcVaR, histVaR, haircut10dFromParametric } from './compute/var';
export { computeConcentration } from './compute/concentration';
export { runRiskCompute } from './compute/run';              // extracted RiskComputeService.compute body
export { classifyHoldings } from './eligibility/strategy-classifier';
export { evaluateEligibility } from './eligibility/eligibility-gate';
export { REASON_CODES, SEVERITY_BY_CODE } from './eligibility/reason-codes';
export type {
  EligibilityOutcome, EligibilityReasonCode, ClassifiedPosition,
  DetectedStrategy, ReasonCode, RefreshTrigger,
} from './eligibility/types';
export type { RiskComputeInput, RiskComputeResult, RiskComputeHolding } from './compute/run';
export type { BlendedCreditResult /* … */ } from './compute/credit';
```
**Package dependency check:** the only third-party import across all moved files is `import type { Holding, Security, AccountBase, OptionContract, FixedIncome } from 'plaid'` — *erased at compile time*, so `plaid` belongs in `devDependencies`/`peerDependencies` of `@standard/risk-core`, NOT `dependencies`. This keeps the package zero-runtime-dependency — the cleanest possible parity surface. If the planner sees `@standard/risk-core` pull `@nestjs/common`, `@prisma/client`, or a *runtime* `plaid` import, **the extraction took too much** (Pitfall 2 tripwire).

**Wave-0/1 sequencing implication (sharpens the plan):**
- **Wave 0:** create `packages/risk-core` skeleton — `packages/*` ALREADY globs it (no workspace-glob change for the PACKAGE; only the `4. Code/b2b-api/*` APP tree needs the new glob, Pitfall 1). Capture the parity baseline FIRST.
- **Wave 1 (the extraction, single atomic move):** `git mv` the 4 pure eligibility files + 3 compute files + 4 math files into `packages/risk-core/src/`; extract `RiskComputeService.compute` body → `runRiskCompute`; rewrite imports in `apps/api` (`./strategy-classifier` → `@standard/risk-core`, `./compute/var` → `@standard/risk-core`, etc.) and add the two thin `@Injectable` wrappers; re-run parity (1e-6) from `apps/api` AND directly from `@standard/risk-core`. Both green = gate passes. ONLY THEN does any B2B feature consume the engine.

### Resolved Q2 — Plaid Hosted Link `SESSION_FINISHED` payload + link-token config (MEDIUM confidence, with a crisp residual)

**Pinned against current official Plaid docs (plaid.com/docs/link/hosted-link/ + .../link/multi-item-link/ + .../api/link/, fetched 2026-06-03):**

- **Completion webhook:** `webhook_type: "LINK"`, `webhook_code: "SESSION_FINISHED"`. This is the LINK-type webhook (NOT a product webhook), and it is the **primary** `public_token` delivery channel for Hosted Link. [CITED: plaid.com/docs/link/hosted-link/]
- **`public_tokens` is an ARRAY** (`string[]`), e.g. `["public-sandbox-b0e2c4ee-…"]` — NOT a scalar `public_token`. Hosted Link rides the Multi-Item Link infrastructure (one session can add multiple Items); even a single-Item completion delivers a one-element array. [CITED: plaid.com/docs/link/multi-item-link/ — quoted example payload]
- **Other confirmed payload fields:** `status`, `link_session_id`, `link_token`, `environment`. [CITED: plaid.com/docs/api/link/ + multi-item-link]
- **`status` enum:** `"SUCCESS"` confirmed in the docs example. **The full enum (the value on user-exit-without-completion / error) is NOT explicitly enumerated in the public docs** — the one residual ambiguity (below).
- **Fallback retrieval:** `/link/token/get` returns the public token(s) for a completed session at **`results.item_add_results[].public_token`** (Multi-Item-safe; `on_success.public_token` is the legacy single-Item field). Use `results.item_add_results[]` for forward-compat. [CITED: plaid.com/docs/api/link/]

**`link_token/create` `hosted_link` config object fields (confirmed):**

| Field | Type | Purpose |
|-------|------|---------|
| `completion_redirect_uri` | string | Where Plaid redirects the consumer after they finish/exit the hosted flow. |
| `url_lifetime_seconds` | number | Lifetime of the generated `hosted_link_url`. |
| `is_mobile_app` | boolean | True when the URL opens in `AsWebAuthenticationSession` (iOS) / Android Custom Tab. For the B2B "caller redirects the consumer" web flow (D-19), leave false/omit. |
| `delivery_method` | `"sms" \| "email"` | Optional Link-Delivery (Plaid sends the link directly). Not needed for D-19 (the API returns the URL to the caller). |

[CITED: plaid.com/docs/link/hosted-link/]

**Corrected Mode-B mint (supersedes pass-1 Pattern 5's `hosted_link: {}` empty-object hint):**
```typescript
// Mode B — Hosted Link mint. hosted_link is a populated config object, not {}.
const resp = await plaid.linkTokenCreate({
  user: { client_user_id: subjectRef },          // opaque subject-ref, never PII (D-10)
  client_name: 'Standard Risk API',
  products: [Products.Investments],
  country_codes: [CountryCode.Us],
  language: 'en',
  webhook: HOSTED_LINK_WEBHOOK_URL,               // SESSION_FINISHED delivered here (primary)
  hosted_link: {
    completion_redirect_uri: B2B_COMPLETION_REDIRECT_URI, // optional caller-facing landing
    url_lifetime_seconds: 900,
    // is_mobile_app omitted (web redirect flow)
  },
});
return { hostedLinkUrl: resp.data.hosted_link_url, linkToken: resp.data.link_token };
```

**Webhook ingest (corrected — iterate the array, exchange each — reuses Phase 8 `itemPublicTokenExchange` at `portfolio.service.ts:95`):**
```typescript
// POST /v1/plaid/webhook (Mode B). Verify Plaid-Verification JWT first (reuse Phase 8 webhook guard).
if (body.webhook_type === 'LINK' && body.webhook_code === 'SESSION_FINISHED') {
  if (body.status === 'SUCCESS' && Array.isArray(body.public_tokens)) {
    for (const publicToken of body.public_tokens) {
      const { data } = await plaid.itemPublicTokenExchange({ public_token: publicToken });
      // → investmentsHoldingsGet(data.access_token) → feed @standard/risk-core (Mode B converges on internal shape)
    }
  } else {
    // status !== 'SUCCESS' → session did not complete; record outcome, do NOT compute. (See residual.)
  }
}
```

**Residual risk + EXACT smoke (stays MEDIUM until a live run):**
- **Unknown:** the precise `status` string on consumer abandon/error (docs enumerate only `"SUCCESS"`). The handler treats "anything not SUCCESS" as non-completion, so it is **robust to whatever the non-success value is** — the residual is purely *observability* (logging the right outcome string in the audit row), not correctness.
- **Exact key-gated sandbox smoke the plan MUST include** (`describe.skip` without `PLAID_SECRET`/`PLAID_CLIENT_ID`, per D-28 / Phase 8 discipline):
  1. `linkTokenCreate` with the `hosted_link` config above against the Plaid **sandbox** → assert `resp.data.hosted_link_url` is present + non-empty.
  2. Drive the sandbox Hosted Link session to completion (sandbox test institution `ins_109508` / `user_good`) via the hosted URL (or `/sandbox/public_token/create` for the exchange-half assertion).
  3. Capture the real `SESSION_FINISHED` webhook payload → **assert: `webhook_type==='LINK'`, `webhook_code==='SESSION_FINISHED'`, `Array.isArray(public_tokens)`, `public_tokens.length>=1`, `status==='SUCCESS'`.** Snapshot the full payload to a fixture so the non-success `status` value is captured the first time an abandoned session is observed.
  4. `itemPublicTokenExchange({ public_token: public_tokens[0] })` → assert `access_token` returned.
  - Mitigation if the smoke can't run before planning closes: the "not SUCCESS ⇒ don't compute" branch is already safe; lock the contract on `public_tokens` (array) + `status==='SUCCESS'` and treat the abandoned-session `status` string as a logged-but-not-branched value until the smoke captures it. Mode B is shippable without a blocking live dependency.

### Resolved Q3 — FIELD_TIERS → three OpenAPI schemas from one map (HIGH confidence, version-confirmed)

**Chosen approach: build three `SchemaObject`s programmatically from `FIELD_TIERS` at bootstrap, inject them directly into `document.components.schemas`, then reference per-endpoint with `getSchemaPath('UnderwriteReport_<tier>')` + `oneOf`.** Single source of truth (`FIELD_TIERS`); ZERO hand-maintained DTO classes. [VERIFIED: @nestjs/swagger 11.4.4 on npm registry, 2026-06-03] [CITED: docs.nestjs.com/openapi/types-and-parameters; github.com/nestjs/swagger #852; nestjs/swagger get-schema-path.util.ts]

Why not the alternatives:
- **Three hand-written DTO classes** — violates D-02 (the map stops being the sole authority; adding a field touches 4 places). Rejected.
- **Dynamically-built DTO *classes* (mixin pattern)** — works, but the class-based plugin reflects decorator metadata at compile time; runtime class generation needs `@ApiProperty` applied imperatively per field and still builds a `SchemaObject` underneath. More moving parts. Rejected as over-engineered.
- **Raw `SchemaObject` factory from the map** — the map already declares `{ minTier, type }` per field; converting to OpenAPI `properties` is a trivial transform. Chosen.

**Copy-pasteable pattern (hand this to the executor):**
```typescript
// field-tiers.openapi.ts — ONE pure transform over the same FIELD_TIERS object (Pattern 3).
import type { SchemaObject } from '@nestjs/swagger/dist/interfaces/open-api-spec.interface';
import { FIELD_TIERS } from './field-tiers';

const TIER_ORDER = ['base', 'standard', 'full'] as const;
type Tier = (typeof TIER_ORDER)[number];

const OPENAPI_TYPE: Record<string, SchemaObject> = {
  number:     { type: 'number' },
  string:     { type: 'string' },
  'string[]': { type: 'array', items: { type: 'string' } },
  object:     { type: 'object', additionalProperties: true },
};

/** Build one response SchemaObject for a tier: cumulative/inclusive (D-01). */
export function buildTierSchema(tier: Tier): SchemaObject {
  const allowed = TIER_ORDER.slice(0, TIER_ORDER.indexOf(tier) + 1);
  const properties: Record<string, SchemaObject> = {};
  for (const [field, meta] of Object.entries(FIELD_TIERS)) {
    if (allowed.includes(meta.minTier as Tier)) {
      properties[field] = OPENAPI_TYPE[meta.type] ?? { type: 'string' };
    }
  }
  // report envelope (Claude's-discretion): report_id, subject_ref, env, schema_version, computedAt
  return {
    type: 'object',
    properties: {
      report_id:      { type: 'string', format: 'uuid' },
      subject_ref:    { type: 'string' },
      env:            { type: 'string', enum: ['sandbox', 'live'] },
      schema_version: { type: 'string' },
      ...properties,
    },
    required: ['report_id', 'subject_ref', 'env', 'schema_version'],
  };
}
```
```typescript
// main.ts bootstrap — inject the three generated schemas; ONE source of truth.
const document = SwaggerModule.createDocument(app, config);
document.components ??= {};
document.components.schemas ??= {};
for (const tier of ['base', 'standard', 'full'] as const) {
  document.components.schemas[`UnderwriteReport_${tier}`] = buildTierSchema(tier) as any;
}
SwaggerModule.setup('docs', app, document);
```
```typescript
// underwrite.controller.ts — reference the generated schemas with oneOf + getSchemaPath (string arg).
// The actual tier is resolved server-side from the key; oneOf documents the three possible shapes.
@ApiOkResponse({
  schema: {
    oneOf: [
      { $ref: getSchemaPath('UnderwriteReport_base') },
      { $ref: getSchemaPath('UnderwriteReport_standard') },
      { $ref: getSchemaPath('UnderwriteReport_full') },
    ],
  },
})
@Post('underwrite')
async underwrite(/* … */) { /* … */ }
```
**Why the string arg works:** `getSchemaPath(model)` accepts a class OR a string and returns `#/components/schemas/<name>` (confirmed: nestjs/swagger `get-schema-path.util.ts`). Passing `'UnderwriteReport_base'` resolves to `#/components/schemas/UnderwriteReport_base`, matching the injected keys. This is the seam that lets generated (non-class) schemas be `$ref`'d from decorators. [CITED: github.com/nestjs/swagger/blob/master/lib/utils/get-schema-path.util.ts]

**D-02 acceptance test (Req 4) this enables:** a unit test asserts that adding one entry to `FIELD_TIERS` makes `buildTierSchema('full').properties` contain the new key AND the runtime serializer (Pattern 3) emit it — proving "edit only the map" with no DTO/schema edits. Both iterate the SAME `FIELD_TIERS` object, so they cannot drift. The Req 13 acceptance ("OpenAPI spec validates") doubles as the A7 verification.

### Resolved sub-question — BOLA per-request ownership analog (HIGH confidence — reuse the principle, upgrade the mechanism)

**An analog EXISTS: `assertOwnScope(req, targetUserId)` in `apps/api/src/auth/roles.decorator.ts:46-51`, used by `RiskReadController.read` at `risk-read.controller.ts:51`.** [VERIFIED: read both files]

The Phase 8 own-scope guard (the principle to generalize):
```typescript
// roles.decorator.ts:46-51
export function assertOwnScope(req: AuthedRequest, targetUserId: string): void {
  if (req.userRole === 'devops') return;                 // all-scope role bypass
  if (req.userId !== targetUserId) {
    throw new ForbiddenException('cardholder may only access its own resources');
  }
}
```

**Two reuse caveats for the planner (copy the intent, NOT the anti-pattern):**
1. The Phase 8 version is a **post-resolution check on a route param** (`:userId`) — the controller does `findLatest(userId)` then relies on param==principal. For a single-user app that's fine. **The B2B BOLA control (Pattern 7, D-08) must be STRICTER:** ownership goes INTO the `WHERE` clause (`account_id + env + access-group`), not a post-hoc equality check, because reports are cross-tenant-enumerable UUIDs and `findById-then-compare` leaks via existence/timing (Pitfall 4). So the B2B path **generalizes the principle** (server-side, every request, all-scope bypass for an admin context if any) but **upgrades the mechanism** from param-equality to query-scoping.
2. The B2B principal is resolved by the new `ApiKeyGuard` (it attaches `req.account.id` + `req.account.env`, mirroring how `BearerAuthGuard` attaches `req.userId`/`req.userRole` at `auth.guard.ts:53-54`). The control becomes a repository method `reports.findOwned({ id, accountId, env, accessGroup })` returning null→403, not a standalone assert. Mirror the FILE LOCATION + the guard-attaches-principal + `@Public()` skip pattern from `auth.guard.ts:34-67`.

**Net:** reuse (a) the guard-attaches-principal-to-request pattern (`auth.guard.ts`), (b) the all-scope-bypass idea, (c) the 403-on-mismatch contract — but implement ownership as a WHERE-clause query (Pattern 7), NOT a copy of the param-equality `assertOwnScope`. Pass-1 Pattern 7 already specifies the correct query form; this confirms the reuse target and flags the one upgrade.

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| pnpm | All install/build | ✓ | `10.7.1` (pinned via packageManager) | — (corepack enable if absent) |
| Node.js | NestJS runtime | ✓ (assumed; apps/api runs) | ES2022 target | — |
| Postgres | reports/audit/jobs/accounts/keys (Prisma) + pg-boss | ✓ | docker-compose `:5432` | — |
| Redis | (optional) multi-instance throttler storage | ✓ | docker-compose `:6379` | In-memory throttler (demo default) |
| Docker / docker-compose | Traefik+Coraza WAF, db, redis | ✓ (compose exists) | — | In-app guards alone (loses the edge demo) |
| Plaid sandbox key | Mode B (Hosted Link) + Mode C smokes | Conditional | sandbox | `describe.skip` key-gated smokes (D-28 pattern); Mode A needs no Plaid |
| Traefik + Coraza images | Local gateway/WAF (D-22) | ✗ (to be added to compose) | latest | nginx+ModSecurity or Caddy+coraza-caddy (alternatives) |

**Missing dependencies with no fallback:** None block execution. Mode A (default) needs no external service.
**Missing dependencies with fallback:** Plaid sandbox key (key-gated smokes skip cleanly); Traefik/Coraza images (in-app guards are the primary enforcement — the WAF is defense-in-depth, SPEC Req 7).

## Validation Architecture

> `workflow.nyquist_validation` is `true` in config.json — section included.

### Test Framework
| Property | Value |
|----------|-------|
| Framework | Jest `^29.7.0` + `ts-jest` `^29.2.5` + `supertest` `^7.0.0` (same as apps/api) |
| Config file | `apps/api/jest.config.ts` (mirror for `4. Code/b2b-api/backend/jest.config.ts` — Wave 0) |
| Quick run command | `pnpm --filter @standard/b2b-api-backend test` (per-package) |
| Full suite command | `pnpm test` (turbo, all packages) — plus `node tools/parity-harness.mjs` for the engine gate |

### Phase Requirements → Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| Req 1 | Modes A/B/C valid input → schema-valid report; invalid → safe error | integration | `pnpm --filter @standard/b2b-api-backend test underwrite.modes` | ❌ Wave 0 |
| Req 2 | Sync inline; oversize → 413/422; bulk → job id then poll | integration | `… test underwrite.jobs` | ❌ Wave 0 |
| Req 3 | base vs extended tier field gating | unit+integration | `… test field-tiers.serializer` | ❌ Wave 0 |
| Req 4 | Editing only FIELD_TIERS changes output AND OpenAPI schema | unit | `… test field-tiers.sot` (serializer + buildTierSchema) | ❌ Wave 0 |
| Req 5 | Valid key 200; revoked/rotated/unknown → 401 | integration | `… test keys.lifecycle` | ❌ Wave 0 |
| Req 6 | Over-limit → 429 + Retry-After; per-key & per-IP; limit-hit logged | integration | `… test ratelimit` | ❌ Wave 0 |
| Req 8 | No raw-input row; report under subject_ref; no PII | integration | `… test persistence.stateless` | ❌ Wave 0 |
| Req 9 | One audit record/request, six fields, no leak | integration | `… test audit` | ❌ Wave 0 |
| Req 10 | Cross-tenant fetch → 403 (BOLA) | integration | `… test bola` | ❌ Wave 0 |
| Req 11 | Meter increments; counts + sim cost match sequence | integration | `… test metering` | ❌ Wave 0 |
| Req 12 | Dashboard key generate/regenerate/delete, tier change, cost view | e2e | dashboard e2e (frontend) | ❌ Wave 0 |
| Req 13 | ≥2 tenants isolated; OpenAPI validates; getting-started runs | integration | `… test tenancy` + OpenAPI validate | ❌ Wave 0 |
| Req 14 | Errors/denials sanitized; generic base denial | integration | `… test safe-errors` | ❌ Wave 0 |
| Mode-B | Hosted Link mint + SESSION_FINISHED ingest (public_tokens[] + status SUCCESS) | key-gated smoke | `… test plaid.hosted-link` (`describe.skip` w/o sandbox key) | ❌ Wave 0 (Resolved Q2) |
| D-24 | Engine parity before/after extraction (1e-6) | parity | `node apps/api/tools/parity-harness.mjs` + new `@standard/risk-core` harness | ✓ (apps/api harness exists; extend) |

### Sampling Rate
- **Per task commit:** `pnpm --filter @standard/b2b-api-backend test` (the relevant spec)
- **Per wave merge:** `pnpm test` (turbo full) + parity harness
- **Phase gate:** Full suite green + parity diffs empty + manual pass-through signed off (D-28)

### Wave 0 Gaps
- [ ] `4. Code/b2b-api/backend/jest.config.ts` — mirror apps/api
- [ ] `4. Code/b2b-api/backend/test/` conftest-equivalent fixtures (seed subscriber roster, sandbox/live keys, known portfolios incl. an eligibility hard-reject portfolio for Mode-A denial coverage)
- [ ] BOLA cross-tenant 403 fixture (two tenants, two reports)
- [ ] Extend `parity-harness.mjs` to also run against `@standard/risk-core` directly
- [ ] Key-gated Plaid Hosted Link smoke (`describe.skip` without sandbox key) — asserts `public_tokens[]` + `status:'SUCCESS'` + snapshots full payload (Resolved Q2)
- [ ] FIELD_TIERS → OpenAPI unit (buildTierSchema + serializer iterate same map, Req 4 + Resolved Q3)

---

## Security Domain

> `security_enforcement` not set to `false` — section included. The CISO advisory (D-27) is authoritative *advisory* (apply controls; do not encode as ratified policy).

### Applicable ASVS Categories

| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2 Authentication | yes | Opaque `sk_*` API keys, SHA-256 hash-at-rest, prefix lookup, rotation/revocation (D-04/05/06). No Cognito (deferred). |
| V3 Session Management | partial | No human sessions on the B2B API (machine-to-machine keys). Dashboard subscriber auth is separate (D-15) — pre-seeded demo accounts. |
| V4 Access Control | yes | BOLA: per-request server-side object-level authz (account+env+access-group), UUID ids (D-08, OWASP API #1). |
| V5 Input Validation | yes | `class-validator` DTOs per mode; payload + positions caps (sync); safe errors, no stack traces (SPEC Req 14). |
| V6 Cryptography | yes | `node:crypto` SHA-256 for key hashing; TLS in transit (gateway); never hand-roll. Reuse `LOCAL_SECRET_ENCRYPTION_KEY` aes-gcm pattern for any at-rest field encryption. |
| V7 Error/Logging | yes | Append-only audit (Req 9); pino secret redaction (key values never logged); limit-hit alert signal (Req 6). |
| V8 Data Protection | yes | Stateless compute (no raw-input persistence, Req 8); pseudonymous subject_ref; env isolation (sandbox/live); pseudonymize-not-anonymize (CISO §1.3). |
| V11 Business Logic (rate/abuse) | yes | Hierarchical rate limiting (per-key pool + sub-cap + per-IP), 429 + Retry-After (Req 6); WAF (Req 7). |
| V13 API Security | yes | OpenAPI versioning `/v1`; output minimization (FIELD_TIERS, OWASP API #3); keys in Authorization header over TLS, never URL. |

### Known Threat Patterns for NestJS B2B credit-data API

| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| BOLA — enumerate `/v1/reports/:id` | Information Disclosure / Elevation | Ownership in WHERE clause; UUID; 403-for-both; CI cross-tenant test (Pattern 7, Req 10) |
| Broken object-property authz (over-returning fields) | Information Disclosure | FIELD_TIERS server-side serializer; OWASP API #3 (Pattern 3, Req 3/14) |
| Broken auth (key leakage/replay) | Spoofing | Hash-at-rest, prefix lookup, rotation/revocation, env-scoped prefix; keys in header over TLS (Pattern 4, Req 5) |
| Unrestricted resource consumption | Denial of Service | Named throttlers per-key + per-IP, payload/positions caps, WAF DoS layer (Pattern 2, Req 6/7) |
| Injection in portfolio input | Tampering | `class-validator` DTOs + Prisma parameterized queries (Req 14) |
| Stack-trace / internal-id leak in errors | Information Disclosure | Global exception filter → sanitized `{error, code, message}`; generic denials at base tier (Req 14) |
| Cross-tenant data bleed | Information Disclosure | Row-level `account_id` + `env` scoping in repository layer; access groups (D-07) |
| Secret in logs | Information Disclosure | pino redaction of `authorization`; audit stores `apiKeyId` only (Req 9) |
| SSRF / token-handoff (Mode C delegated Plaid token) | Tampering / Info Disclosure | Validate delegated tokens server-side; never echo; treat Mode B/C provenance as `connected_12pct` only when Plaid-verified (D-18) |

**ECOA wrinkle (D-29, counsel-flagged, NOT in this build's scope):** gating `reason_codes` to the `full` tier means base/standard lenders can't see denial reasons, potentially conflicting with their ECOA/Reg B adverse-action duty. Surfaced so it is not missed at launch; legally out of scope (counsel-gated).

---

## Project Constraints (from CLAUDE.md)

- **pnpm ONLY — never npm/npx/yarn/bun.** `npx`/`pnpm dlx` of untrusted packages was blocked in this very research session (correctly). All installs via `pnpm`/`corepack pnpm`/`pnpm exec`. Version pinned `pnpm@10.7.1`. This makes the D-24 workspace-membership approach (not standalone install) mandatory, not just preferred.
- **Supply-chain hardening is gated** (`3. Compliance/policies/pre-launch-checklist.md`) — do NOT pre-emptively apply the 7-day cooldown / guard hook / CI gate. The only binding install rule now is pnpm-only.
- **Naming:** internal `.planning/` artifacts may use "23-street" as codename; external/AWS-visible identifiers use "Standard*" / "23 Street". The new package/app should follow "standard" naming (`@standard/risk-core`, `@standard/b2b-api-backend`) for any externally-visible identifier; internal-only can mirror `@23-street/*` convention if preferred — confirm with planner. [ASSUMED: naming convention applied to package names]

---

## User Constraints (from CONTEXT.md)

### Locked Decisions (29 implementation decisions, D-01 … D-29 — verbatim authority; research HOW, not WHETHER)

- **D-01:** 3 output tiers, cumulative/inclusive — `base` (credit_limit, decision_status, apr_tier) → `standard` (+ ltv, apr_bps, computedAt) → `full` (+ reason_codes, inputs summary). Reason codes at top tier.
- **D-02:** Single field→tier SoT = a typed TS module (`FIELD_TIERS: Record<ReportField,{minTier;type}>`). Serializer AND OpenAPI generator both read it. Hard architectural requirement.
- **D-03:** Account subscription tier (`base`|`standard`|`full`) is the umbrella; default `base`; caps max active keys 1/5/23; sets default output tier. Invariant: per-key output tier ≤ account subscription tier.
- **D-04:** Keys = prefixed env-scoped opaque secrets `sk_sandbox_<random>`/`sk_live_<random>`; single secret key, server-to-server; high-entropy body.
- **D-05:** Hash-only at rest (sha256/argon2) + short display prefix; full secret shown once, never recoverable; lookups hash the presented key.
- **D-06:** Rotate = mint new + configurable grace window on old; revoke = immediate 401; disabled keys → 401 but reactivatable.
- **D-07:** Report ownership subscriber-configurable, HARD DEFAULT = owned by account AND isolated by environment; access groups map which keys own/see which reports.
- **D-08:** BOLA — re-verify account+env+access-group ownership server-side every request; opaque/non-enumerable UUID ids. (Generalize Phase 8 `assertOwnScope`.)
- **D-09:** Persistence = Postgres: `reports` table (pseudonymous subject-ref, env-tagged) + append-only `audit` table. Raw input NEVER persisted. Upgrade noted: mirror audit to pino before prod.
- **D-10:** Subscriber ≠ subject. API subscriber (tenant/account, owns keys+reports) vs report subject (end consumer, opaque subject-ref, never PII).
- **D-11:** Hybrid rate limits — account-tier pool + per-key sub-caps + per-IP safety cap. Algorithm: fixed-window/min + rolling daily quota + small burst.
- **D-12:** Demo rate numbers tiny for testability — 6/30/60 req-per-min (base/standard/full). Configurable.
- **D-13:** Over-limit → 429 + Retry-After + structured body `{error, limit, remaining, reset}`; limit-hit emits log/alert.
- **D-14:** Cost shadow-meter tracks ALL dimensions (per-request/underwrite, compute+market-data, would-be subscription+overage, per-tier premium). No real billing. Every cost = one-line-editable constant in a central pricing config + companion `COSTS.md` with file:line refs.
- **D-15:** New dedicated React/Vite frontend at `4. Code/b2b-api/frontend`. Auth = pre-seeded demo subscriber accounts only (no self-registration); roster covers all paths. Features: key lifecycle + tier mgmt, sim cost-breakdown + usage, report browser (env-isolated + access-group-aware), access-group mgmt.
- **D-16:** Downgrade UX — keys never deleted, only disabled. Tier change immediate/self-serve; downgrade prompts confirm. Excess keys grayed not destroyed; newest N stay active; drag-and-drop active-set promotes a grayed key (bumps oldest). Disabled → 401, reactivatable within cap.
- **D-17:** All 3 modes built, one endpoint each. Mode A (raw holdings JSON) = v1 default; schema mirrors full engine + Phase 5.1 eligibility input shape (per-position ticker, quantity, value, cost basis, security type + 5.1a fields: subtype, option_contract, fixed_income, MIC, CFI, is_cash_equivalent). All 3 converge on one internal shape.
- **D-18:** APR tier by data provenance + credit-limit floor gates denial. Plaid-verified (B/C) → `connected_12pct`; self-reported raw (A) → `unconnected_30pct`. `decision_status=denied` on eligibility hard-reject OR computed limit below configurable floor; else `approved`.
- **D-19:** Mode B uses Plaid Hosted Link — mint hosted `link_token`, return Plaid-hosted URL, caller redirects consumer, ingest holdings via webhook/exchange (no Link UI to build). Low-traffic; revisited once LendAPI shape known.
- **D-20:** Idempotency — recompute + new report by default; optional `Idempotency-Key` header (Stripe-style) returns prior report within TTL. Upgrade noted: auto-dedupe by subject-ref + portfolio-hash — revisit before closing Phase 9.
- **D-21:** Two job classes. Synchronous (payload + holdings cap, p95 ~5s); async-bulk (Postgres-backed job state + result, poll `GET /v1/jobs/:id`, result TTL then purge, no size cap). Upgrades noted: Redis/BullMQ + webhook callback — revisit before closing.
- **D-22:** In-app guards primary; a local/containerized reverse-proxy + WAF (e.g. Traefik or nginx+ModSecurity/Caddy in docker-compose) fronts the API as defense-in-depth. Provisional — revisit once LendAPI determines hosting.
- **D-23:** New top-level `4. Code/b2b-api/` module with `frontend/` + `backend/`, NOT in root `apps/api`.
- **D-24:** Extract engine compute into a SHARED package both `apps/api` and `4. Code/b2b-api/backend` import — one source of engine truth. Parity-gated: tests proving identical behavior AND performance, run before AND after extraction. Boundary: extract shared engine only; leave `apps/api` in place (full relocation stays its own todo).
- **D-25:** `/v1` path versioning; keys in Authorization header over TLS (never URL). Full OpenAPI 3 (generated from Nest decorators / FIELD_TIERS) covering every public endpoint + getting-started walkthrough (sandbox key → first report).
- **D-26:** Comprehensive LendAPI research markdown + diagrams + pseudo-flows (NO code). Covers marketplace/vendor listing, flow-builder node model, auth handshake, mapping our 3-mode API + tiered report into LendAPI, data+consent flow; pulls in the open LendAPI integration questions.
- **D-27:** Treat CISO advisory as authoritative advisory, NOT ratified policy (DRAFT). Apply controls (BOLA, output minimization, safe errors, audit, pseudonymize-not-anonymize, segregation); do not encode as approved policy.
- **D-28:** Test mandate — every feature, especially compliance controls (BOLA cross-tenant 403, server-side field-scope, no-internal-leak errors, revoked/expired 401, env isolation, audit completeness, meter correctness), has explicit automated tests. RED→GREEN; key-gated smokes for external deps. MVP validated by manual pass-throughs + test results.
- **D-29 ⚠️:** ECOA wrinkle (counsel flag) — gating reason_codes to `full` tier may conflict with base/standard lenders' ECOA/Reg B adverse-action duty. Legally out of scope (counsel-gated) but flagged.

### Claude's Discretion (research options, recommend)

- Subject-ref: caller-supplied opaque string, validated for length/charset, never PII.
- Sync-path input caps: starting defaults (e.g. ≤100 positions, ≤256 KB body), configurable; async uncapped.
- Error taxonomy: structured `{error, code, message}`, no internals leaked; consistent across modes.
- "Production" env in demo = a logical scope/flag (sandbox vs live) over the same demo infra, no real prod data; env isolation enforced, no separate production deployment this phase.
- Multi-tenancy = row-level (`tenant_id`/`account_id` scoping in a guard/repository layer), not separate schemas/DBs.
- Report envelope = `{report_id, subject_ref, env, schema_version, computedAt}` wrapping tiered engine fields.
- Retention = a documented schedule note (synthetic data → demo-light); real secure-deletion engine out of scope.

### Deferred Ideas (OUT OF SCOPE — do not research/plan)

- Hybrid credential model (long-lived key mints short-lived token) — later MVP upgrade.
- Signed report URLs — later MVP upgrade.
- Async upgrades (Redis/BullMQ queue, webhook callback on completion) — revisit before closing Phase 9.
- Idempotency auto-dedupe (subject-ref + portfolio hash) — revisit before closing.
- Audit → structured-logs mirror — production hardening.
- Real billing / payment enforcement — future phase (shadow meter informs pricing first).
- AWS-hosted gateway/WAF + real production environment — gated on stack restoration + LendAPI hosting decision.
- LendAPI flow-builder adapter CODE — future phase, seeded by the D-26 research MD.
- Input-mode-permission key scope (4th scope dimension) — deferred from v1.
- Full `relocate-nestjs-monorepo-to-4-code` relocation — stays its own todo; D-24 only extracts the shared engine.

---

## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| Req 1 | Three input-mode endpoints (A/B/C), all feed unchanged engine, safe validation errors | Input adapter (Structure); Mode B = Plaid Hosted Link (Pattern 5 + Resolved Q2); Mode-A eligibility adapter reuses pure `classifyHoldings`/`evaluateEligibility` (Resolved Q1); class-validator DTOs (Pitfall, V5) |
| Req 2 | Sync (capped, p95<5s) + async-bulk (job id + poll) | pg-boss async jobs (Pattern 6); payload caps (Claude's discretion) |
| Req 3 | Tiered report, server-side field gating | FIELD_TIERS serializer (Pattern 3) |
| Req 4 | Single field→tier SoT; edit-only-the-map test (serializer + OpenAPI) | FIELD_TIERS module + buildTierSchema (Pattern 3 + Resolved Q3, D-02) |
| Req 5 | Opaque keys w/ scopes, rotation/revocation, never logged | Hash-at-rest (Pattern 4); pino redaction (V7) |
| Req 6 | Per-key + per-IP rate limiting, 429 + Retry-After, limit-hit alert | Named throttlers + custom guard (Pattern 2) |
| Req 7 | In-app guards + gateway/WAF; reachable only via gateway in demo | Traefik+Coraza (Stack/SOTA); defense-in-depth (Diagram) |
| Req 8 | Stateless compute; pseudonymous report persistence | No-raw-input persistence (Anti-patterns, V8); Prisma reports table |
| Req 9 | Per-request audit log, 6 fields, no leak | Append-only audit (Structure, V7) |
| Req 10 | Tenant-scoped retrieval (BOLA), opaque ids | BOLA query (Pattern 7); reuse-analog confirmed (Resolved sub-question); UUID |
| Req 11 | Usage + cost shadow meter, no billing | Metering module + pricing.config + COSTS.md (Structure, D-14) |
| Req 12 | Self-service developer dashboard | React/Vite frontend (Structure, D-15/16) |
| Req 13 | ≥2 isolated tenants + versioned OpenAPI + getting-started | Row-level scoping; @nestjs/swagger generated schemas (Pattern 3 + Resolved Q3, D-25) |
| Req 14 | Output minimization + safe errors + generic denials | Global exception filter; FIELD_TIERS (Pattern 3, V7) |
| Req 15 | LendAPI integration research markdown (no code) | `LENDAPI-INTEGRATION-RESEARCH.md` (Structure, D-26) |

---

## Sources

### Primary (HIGH confidence)
- Repo source — `apps/api/src/risk-engine/risk-engine.service.ts`, `risk-compute.service.ts`, `risk-input.adapter.ts`, `compute/credit.ts`, `compute/var.ts`, `auth/auth.guard.ts`, `auth/token-registry.ts`, `auth/roles.decorator.ts`, `risk-engine/risk-read.controller.ts`, `eligibility/eligibility.service.ts`, `eligibility/strategy-classifier.ts`, `eligibility/eligibility-gate.ts`, `eligibility/reason-codes.ts`, `eligibility/types.ts`, `eligibility/eligibility-events.service.ts`, `eligibility/eligibility.module.ts`, `portfolio/portfolio.service.ts` — engine/auth/eligibility/Plaid patterns to reuse + the EXACT extraction boundary + the BOLA analog (read in full in the deepening pass)
- Repo config — `pnpm-workspace.yaml` (globs `apps/*`,`packages/*`,`infra`), `pnpm-lock.yaml` (confirmed `4. Code/*` importer residue — the clobber landmine), `apps/api/package.json` (proven stack + versions), `package.json` (pnpm@10.7.1)
- npm registry (verified 2026-06-03 via `pnpm view`) — @nestjs/throttler 6.5.0, @nestjs/swagger 11.4.4, pg-boss 12.18.2, graphile-worker 0.16.6, plaid 42.2.0
- docs.nestjs.com/security/rate-limiting — named throttlers, getTracker/generateKey, 429/Retry-After, Redis storage
- docs.nestjs.com/openapi/types-and-parameters — @ApiExtraModels, getSchemaPath, oneOf
- github.com/nestjs/swagger/blob/master/lib/utils/get-schema-path.util.ts — getSchemaPath accepts class OR string (Resolved Q3 seam)
- plaid.com/docs/link/hosted-link — hosted_link config fields, hosted_link_url, SESSION_FINISHED webhook, /link/token/get fallback
- plaid.com/docs/link/multi-item-link — `public_tokens` array, status SUCCESS, SESSION_FINISHED payload example (Resolved Q2)
- 09-SPEC.md, 09-CONTEXT.md, 09-CISO-SECURITY-ADVISORY.md, 09-PHASE-INTENT.md, STATE.md — locked scope, decisions, controls

### Secondary (MEDIUM confidence)
- github.com/timgit/pg-boss + issue #548 — singletonKey idempotency
- github.com/graphile/worker — SKIP LOCKED, performance comparison
- docs.stripe.com/keys + vjay15.github.io/blog/apikeys — prefix + hash-at-rest key pattern
- traefik.io/blog/zero-to-production-grade-waf + github.com/thaolt/traefik-modsec-docker-compose — Traefik + Coraza WAF
- github.com/pnpm/pnpm#7462 + pnpm.io/workspaces — file:-protocol foot-gun, workspace membership
- github.com/nestjs/swagger#852 — @ApiExtraModels for oneOf parameter
- Project memory — `reference_pnpm_ignore_workspace_clobbers_root_lock`, `reference_git_stash_staged_splits_renames`

### Tertiary (LOW confidence — flagged for validation)
- Plaid SESSION_FINISHED `status` enum value on NON-success/abandoned session (A2 residual) — confirm via the key-gated sandbox smoke (Resolved Q2). Shape + array + SUCCESS are now HIGH.

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH — versions verified against npm registry (`pnpm view`, 2026-06-03) + already-proven in apps/api
- Architecture/extraction: HIGH — file-by-file manifest produced by reading ALL of risk-engine/* + eligibility/* source; seam confirmed already-clean; parity gate proven in Phase 8 (was HIGH-on-boundary, now HIGH-with-manifest)
- Eligibility coupling (Resolved Q1): HIGH — every file read; pure vs coupled verdict cited to file:line
- pnpm landmine: HIGH — confirmed directly in the repo's own lockfile
- Plaid Hosted Link (Resolved Q2): MEDIUM — payload SHAPE (`public_tokens` array, `status:'SUCCESS'`, LINK/SESSION_FINISHED, link_session_id/link_token/environment) + `hosted_link` config fields CONFIRMED against current Plaid docs; only the non-success `status` string is residual (handler is robust; smoke specified). Upgraded from "MEDIUM, payload unverified" to "MEDIUM, only the abandoned-session status string unverified."
- OpenAPI FIELD_TIERS generation (Resolved Q3): HIGH — pattern chosen + copy-pasteable + version-confirmed (swagger 11.4.4); getSchemaPath string-arg seam cited to source
- BOLA reuse analog (Resolved sub-question): HIGH — analog located + the param-equality→WHERE-clause upgrade specified
- Rate limiting / jobs / key hashing: HIGH (official docs + existing deps)
- Pitfalls: HIGH — grounded in repo state + documented memory

**Research date:** 2026-06-03 (deepening pass same day)
**Valid until:** 2026-07-03 (30 days — stable stack; re-verify only the Plaid Hosted Link abandoned-session `status` string with a sandbox smoke before locking Mode-B audit-outcome strings — the rest of Mode B is now HIGH)
