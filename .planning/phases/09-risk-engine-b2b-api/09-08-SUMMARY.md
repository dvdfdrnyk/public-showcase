---
phase: 09-risk-engine-b2b-api
plan: 08
subsystem: api
tags: [nestjs, prisma, postgres, multi-tenancy, bola, api-keys, rate-limiting, e2e, supertest]

# Dependency graph
requires:
  - phase: 09-03
    provides: ApiKeyRepo interface + ApiKeyGuard + ApiKeyRegistry + keys/accounts services
  - phase: 09-05
    provides: schema.prisma (accounts/api_keys/reports/audit/access_groups) + ReportsRepository.findOwned + AuditService
  - phase: 09-06
    provides: UnderwriteService.underwriteModeA + global exception filter + ValidationPipe
  - phase: 09-07
    provides: ApiKeyThrottlerGuard + named-tier throttler config (D-11 full hybrid)
provides:
  - "Migrated standard_b2b Postgres schema (5 tables live; init_b2b migration committed)"
  - "PrismaKeyRepo backing the API_KEY_REPO token (live api_keys/accounts persistence)"
  - "Ordered global APP_GUARDs (ApiKeyGuard before ApiKeyThrottlerGuard) in AppModule"
  - "All-paths seed roster (4 tenants; >=2 sandbox) + NODE_ENV-gated /dev seed/roster/reset endpoints"
  - "DB-backed BOLA + tenancy e2e proving cross-tenant 403, env isolation, key/usage isolation, 401 on revoked/unknown"
affects: [09-09, 09-10, 09-11, 09-13]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Prisma 7 prisma.config.ts CLI datasource + PrismaPg adapter, env-driven DATABASE_URL"
    - "Dedicated b2b database (standard_b2b) segregated from apps/api 23_street_dev per CISO §3.4"
    - "e2e safety gate keyed on the b2b database NAME (not mere DATABASE_URL presence) to prevent wrong-DB runs"
    - "overrideProvider(ApiKeyThrottlerGuard) pass-through in isolation e2e — keeps ApiKeyGuard live, removes throttler interference"

key-files:
  created:
    - "4. Code/b2b-api/backend/prisma/migrations/20260603165407_init_b2b/migration.sql"
    - "4. Code/b2b-api/backend/.env.example"
    - "4. Code/b2b-api/backend/test/bola.e2e-spec.ts"
    - "4. Code/b2b-api/backend/test/tenancy.e2e-spec.ts"
  modified:
    - "4. Code/b2b-api/backend/test/tenancy.spec.ts"
    - "4. Code/b2b-api/backend/src/auth/prisma-key-repo.ts (Task 1)"
    - "4. Code/b2b-api/backend/src/app.module.ts (Task 1)"
    - "4. Code/b2b-api/backend/src/dev/* (Task 1)"

key-decisions:
  - "Migrated via `prisma migrate dev --name init_b2b` (NOT the db push fallback) — the shadow DB worked because the `standard` role owns standard_b2b"
  - "b2b database = standard_b2b on container standard-b2b-db (host :5433), SEPARATE from apps/api 23_street_dev (:5432)"
  - "e2e suites gate on DATABASE_URL matching /standard_b2b/ so a stray repo-root .env (23_street_dev) makes them SKIP, never run against the wrong DB"
  - "ApiKeyThrottlerGuard overridden to a pass-through in the isolation e2e (rate-limiting has dedicated specs); ApiKeyGuard stays LIVE"

patterns-established:
  - "Database segregation gate: destructive DB-backed e2e check the database NAME before running"
  - "Two-tenant (A/B) + extra (D) seed roster is the single SoT for isolation fixtures + the Plan-13 dashboard"

requirements-completed: ["Req 5", "Req 8", "Req 9", "Req 10", "Req 13", "D-03", "D-07", "D-08", "D-09", "D-15"]

# Metrics
duration: ~75min (Task 1 prior executor + Task 2/3 continuation)
completed: 2026-06-03
---

# Phase 9 Plan 08: Multi-tenant App Wiring + [BLOCKING] Migration + BOLA/Tenancy e2e Summary

**Applied the init_b2b Prisma migration to a dedicated standard_b2b Postgres (5 tables live), and proved end-to-end tenant isolation — cross-tenant report fetch → 403, env isolation, per-key meter/key isolation, revoked/unknown key → 401 — against the live schema with the full ApiKeyGuard chain.**

## Performance

- **Duration:** ~75 min across two executors (Task 1 prior; Task 2/3 + summary this continuation)
- **Started:** 2026-06-03T16:27:42Z (Task 1 commit)
- **Completed:** 2026-06-03T17:42:00Z
- **Tasks:** 3 (Task 1 prior, Task 2 migration, Task 3 e2e)
- **Files modified/created:** 7 this continuation (migration, .env.example, 2 e2e specs, tenancy stub; .env.local untracked)

## Accomplishments
- **[BLOCKING] migration applied** to standard_b2b via `prisma migrate dev --name init_b2b` (no db-push fallback needed); `prisma migrate status` reports up-to-date; all 5 tables (accounts/api_keys/reports/audit/access_groups) present + seeded.
- **DB segregation honored:** the b2b app/CLI target standard_b2b (:5433); apps/api's 23_street_dev (:5432) was never touched (verified separate containers).
- **BOLA e2e GREEN:** tenant A→B report = 403, own report = 200, random UUID = 403 (non-enumerable), sandbox-key-on-live-report = 403 (D-07 env isolation), unknown/revoked/missing key = 401.
- **Tenancy e2e GREEN:** key isolation (A's listing excludes B), /dev/roster per-account active-key counts, per-key meter isolation (Req 13/D-14), same-account cross-env findOwned → null (D-07), revoked/unknown → 401.
- **Full b2b backend suite GREEN:** 25 suites / 118 tests passed, 0 failed, 0 todo (was 23/105/5-todo before this plan); nest build + tsc clean.

## Task Commits

1. **Task 1: Prisma repos + ordered global guards + all-paths seed + dev endpoints** — `7dcc159` (feat) [prior executor]
2. **Task 2: Apply init_b2b migration to standard_b2b** — `420b29c` (feat)
3. **Task 3: DB-backed BOLA + tenancy e2e** — `ff8e409` (test)

**Plan metadata:** (this commit) `docs(09-08)`

## Files Created/Modified
- `prisma/migrations/20260603165407_init_b2b/migration.sql` — initial migration; creates the 5 tables + indexes (display_prefix, account_id+env composite for the BOLA WHERE clause).
- `.env.example` — committed placeholder DATABASE_URL (standard_b2b template) + dev-endpoint/CORS notes.
- `.env.local` — **created but GITIGNORED, not committed** — real local credential pointing at standard_b2b (:5433).
- `test/bola.e2e-spec.ts` — full-AppModule BOLA + env-isolation e2e against the migrated schema.
- `test/tenancy.e2e-spec.ts` — key/usage/env isolation + revoked/unknown 401 e2e.
- `test/tenancy.spec.ts` — RED todo stub retired (assertions moved to the e2e).

## Migration / DB Details (per plan output spec)
- **Path used:** `prisma migrate dev --name init_b2b` — the proper migration, **NOT** the `db push` fallback. The interactive shadow-DB prompt did not block (the `standard` role owns the database, so Prisma could create/drop a shadow DB non-interactively).
- **b2b DATABASE_URL / database:** `postgresql://user:password@localhost:5432/dbname` (container `standard-b2b-db`, postgres:16-alpine). Separate from apps/api's `23_street_dev` (:5432).
- **Seed-roster tenant ids** (consumed by the Plan-13 dashboard + Plan-11 docs):
  - Tenant A `11111111-1111-4111-8111-111111111111` — full tier; sandbox + live + a revoked sandbox key.
  - Tenant B `22222222-2222-4222-8222-222222222222` — base tier, at-cap; sandbox only.
  - Tenant C `33333333-3333-4333-8333-333333333333` — standard tier, no keys.
  - Tenant D `44444444-4444-4444-8444-444444444444` — standard tier; sandbox + live + a disabled key.

## Decisions Made
- See key-decisions in frontmatter. Notably: gate the destructive DB-backed e2e on the b2b database NAME, not the mere presence of DATABASE_URL (see Deviations Rule 1).

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] e2e safety gate hardened to require the standard_b2b database name**
- **Found during:** Task 3 (writing/running the e2e)
- **Issue:** The plan's skip-guard gated on `!!process.env.DATABASE_URL`. Importing AppModule loads `.env*` files; when `.env.local` is absent, a stray repo-root `.env` sets DATABASE_URL to apps/api's **23_street_dev** (:5432). With the presence-only gate, these DESTRUCTIVE seed/reset e2e would have RUN against 23_street_dev — violating CISO §3.4 segregation and the explicit "do NOT touch 23_street_dev" rule.
- **Fix:** Changed both e2e gates to `HAS_B2B_DB = /\/standard_b2b(\?|$)/.test(DATABASE_URL)`. Verified: with `.env.local` present → both suites RUN GREEN (12/12); with only the 23_street_dev root `.env` present → both suites SKIP cleanly (12 skipped, 0 run), never connecting to 23_street_dev.
- **Files modified:** test/bola.e2e-spec.ts, test/tenancy.e2e-spec.ts
- **Verification:** Three-state run (b2b present → pass; 23_street_dev-only → skip; CI no-env → skip).
- **Committed in:** `ff8e409`

**2. [Rule 3 - Blocking] Neutralized the per-key throttler in the isolation e2e**
- **Found during:** Task 3 (first e2e run)
- **Issue:** The live ApiKeyThrottlerGuard's tiny demo burst window (3 req / 2s) tripped a 429 mid-suite (tenant A makes several rapid requests across BOLA cases), masking the 403/401 assertions.
- **Fix:** `overrideProvider(ApiKeyThrottlerGuard).useValue({ canActivate: () => true })` in both e2e modules. ApiKeyGuard (auth) stays fully LIVE so the guard-chain order is still exercised; rate-limiting retains its own dedicated coverage (ratelimit.spec.ts + api-key-throttler.guard.spec.ts).
- **Files modified:** test/bola.e2e-spec.ts, test/tenancy.e2e-spec.ts
- **Verification:** 12/12 e2e green; the throttler unit specs still green (25/118 full suite).
- **Committed in:** `ff8e409`

---

**Total deviations:** 2 auto-fixed (1 bug, 1 blocking).
**Impact on plan:** Both were necessary for correctness/safety. Deviation #1 is a genuine segregation-safety fix beyond the plan's wording. No scope creep.

## Issues Encountered
- Two DB-backed e2e share one database; running them in parallel raced on the shared roster (reset/seed). Resolved by running with `--runInBand` (each suite resets + re-seeds in its own beforeAll). The full-suite CI invocation should use `--runInBand` (or jest serial for the e2e project).

## Known Stubs
None introduced by this plan. The shadow meter remains in-memory (documented production-upgrade flag from Plan 07, not a stub). The /dev endpoints are NODE_ENV-gated and intentional (D-15).

## Authentication Gates
None — the migration applied non-interactively; the Task 2 human-action checkpoint was approved by the user (dedicated standard-b2b-db container provisioned) before this continuation ran.

## User Setup Required
None at runtime for tests/CI. For local dev a developer copies `.env.example` → `.env.local` and points DATABASE_URL at a standard_b2b Postgres (the `standard-b2b-db` compose service on :5433).

## Next Phase Readiness
- Live multi-tenant app + migrated schema ready for Plan 09 (Modes B/C, Plaid) and Plan 10 (pg-boss bulk async).
- The seed roster tenant ids are the SoT the Plan-13 dashboard + Plan-11 docs consume.
- Note for CI: run the two DB-backed e2e with `--runInBand`; they SKIP cleanly when no standard_b2b DATABASE_URL is available.

## Self-Check: PASSED

- All created files exist (migration.sql, .env.example, both e2e specs, SUMMARY).
- All task commits present (7dcc159, 420b29c, ff8e409).
- .env.local is gitignored and NOT committed (real local credential).

---
*Phase: 09-risk-engine-b2b-api*
*Completed: 2026-06-03*
