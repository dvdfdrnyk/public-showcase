---
phase: 09-risk-engine-b2b-api
plan: 10
subsystem: api
tags: [pg-boss, postgres-queue, async-jobs, idempotency-key, nestjs-interceptor, bola, prisma, d-20, d-21]

# Dependency graph
requires:
  - phase: 09-06
    provides: "UnderwriteService.underwriteFromPortfolio (the shared provenance-parameterized persist+audit+meter engine tail) + serialize(report, tier) + report.types"
  - phase: 09-08
    provides: "Migrated standard_b2b Postgres + PrismaService + ordered global ApiKeyGuard (principal on req) + ReportsRepository.findOwned (BOLA) + AuditService"
provides:
  - "POST /v1/underwrite/bulk — size-uncapped async-bulk job class (D-21) on its OWN pg-boss lane; returns {jobId, status:'queued'} immediately"
  - "JobsService — pg-boss enqueue (singletonKey for D-20 queue-level dedupe) + tenant-scoped JobState lookup (account+env in WHERE; BOLA Req 10) + markDone/markFailed + TTL purge-on-read (JOB_RESULT_TTL_MS)"
  - "JobsWorker — boss.work runs each job through the SHARED UnderwriteService tail (one compute path for sync + bulk; no-raw-input + audit-once + meter-once-per-item enforced inside the tail; safe-error on failure)"
  - "GET /v1/jobs/:id — tenant-scoped poll (cross-tenant/unknown -> 403, no existence leak); done -> tier-serialized report"
  - "IdempotencyService — per-(account_id, key) lookup/store with IDEMPOTENCY_TTL_MS; resolves the prior report through reports.findOwned (per-account scoped, T-09-39)"
  - "IdempotencyInterceptor — Stripe-style Idempotency-Key as a self-gating global APP_INTERCEPTOR (no underwrite.controller edit); HIT short-circuits (no recompute/double-meter), MISS recomputes then stores the mapping; recompute is the default (D-20)"
  - "Prisma JobState + IdempotencyKey models + two incremental migrations (add_job_state, add_idempotency) applied to standard_b2b"
affects: [09-11, 09-13]

# Tech tracking
tech-stack:
  added: ["pg-boss@^12.18.2 (Postgres-backed job queue; no Redis)"]
  patterns:
    - "Postgres-backed job queue (pg-boss) owns its OWN queue tables via boss.start(); a Prisma JobState mirror carries the tenant-scoped poll state (id -> {accountId, env, status, reportId, expiresAt})"
    - "The async-bulk worker reuses the SAME UnderwriteService.underwriteFromPortfolio tail as the sync path — one compute path for sync + bulk, so no-raw-input + audit-once + meter-once-per-item hold on every path"
    - "Self-gating global APP_INTERCEPTOR: an interceptor bound globally but no-opping unless the route + header match — lets a cross-cutting behavior (Idempotency-Key) attach to one controller's routes WITHOUT editing that controller (avoids a same-wave file conflict)"
    - "Per-account idempotency: UNIQUE(account_id, idempotency_key) + the stored report resolved through the BOLA findOwned boundary, so a key can only ever replay the calling tenant's own report"
    - "ESM-only dep under Jest (pg-boss, like jose): a moduleNameMapper stub lets the static import load; the unit tests inject a MOCK boss (PG_BOSS token) and the live queue is verified against the running standard_b2b"

key-files:
  created:
    - "4. Code/b2b-api/backend/src/jobs/jobs.service.ts"
    - "4. Code/b2b-api/backend/src/jobs/jobs.worker.ts"
    - "4. Code/b2b-api/backend/src/jobs/jobs.controller.ts"
    - "4. Code/b2b-api/backend/src/jobs/jobs.module.ts"
    - "4. Code/b2b-api/backend/src/jobs/jobs.service.spec.ts"
    - "4. Code/b2b-api/backend/src/idempotency/idempotency.service.ts"
    - "4. Code/b2b-api/backend/src/idempotency/idempotency.interceptor.ts"
    - "4. Code/b2b-api/backend/src/idempotency/idempotency.module.ts"
    - "4. Code/b2b-api/backend/src/idempotency/idempotency.service.spec.ts"
    - "4. Code/b2b-api/backend/test/__mocks__/pg-boss.ts"
    - "4. Code/b2b-api/backend/prisma/migrations/20260603182146_add_job_state/migration.sql"
    - "4. Code/b2b-api/backend/prisma/migrations/20260603182834_add_idempotency/migration.sql"
  modified:
    - "4. Code/b2b-api/backend/prisma/schema.prisma (JobState + IdempotencyKey models + Account/Report back-relations)"
    - "4. Code/b2b-api/backend/src/app.module.ts (JobsModule + IdempotencyModule wired)"
    - "4. Code/b2b-api/backend/jest.config.ts (pg-boss ESM stub moduleNameMapper)"
    - "4. Code/b2b-api/backend/src/underwrite/underwrite.jobs.spec.ts (Wave-0 anchor turned GREEN)"
    - "4. Code/b2b-api/backend/package.json + pnpm-lock.yaml (pg-boss dep)"

key-decisions:
  - "Bulk job id = the app-facing JobState UUID (NOT the internal pg-boss id) so the tenant-scoped poll resolves by it; pg-boss owns its own queue tables, JobState is the BOLA mirror"
  - "The bulk worker reuses underwriteFromPortfolio with provenance 'unconnected_30pct' (bulk is raw-holdings, matching Mode A); the enqueuing key's apiKeyId/tier ride on the payload's __principal so the shared tail audits + meters under the right key (a queued job has no live request)"
  - "Idempotency-Key bound as a self-gating GLOBAL APP_INTERCEPTOR rather than @UseInterceptors on the controller — this is the no-underwrite.controller-edit binding the plan mandated (Plan 09 owns that file this wave)"
  - "The interceptor governs ONLY the sync underwrite POSTs (/v1/underwrite, /v1/underwrite/delegated); the bulk lane is explicitly excluded (it has its own queue-level singletonKey)"
  - "TTL purge-on-read for bulk results (status flips to 'purged', report unlinked) + expired idempotency keys treated as unseen (recompute) + best-effort deleted"

patterns-established:
  - "One compute path: sync + async-bulk both route through underwriteFromPortfolio — the audit-once/meter-once/no-raw-input invariants are structural, not per-call-site"
  - "Self-gating global interceptor as a no-controller-edit binding for cross-cutting behavior"

requirements-completed: ["Req 2", "Req 10", "D-20", "D-21"]

# Metrics
duration: 44min
completed: 2026-06-03
---

# Phase 9 Plan 10: Async-Bulk pg-boss Job Class + Idempotency-Key Interceptor Summary

**A size-uncapped `POST /v1/underwrite/bulk` enqueues a Postgres-backed pg-boss job (no Redis) and returns a job id immediately; a worker computes each item through the SAME `UnderwriteService.underwriteFromPortfolio` engine tail (no-raw-input + audit-once + meter-once-per-item) and writes the report; a tenant-scoped `GET /v1/jobs/:id` polls it (cross-tenant -> 403); plus a Stripe-style `Idempotency-Key` header — implemented as a self-gating global NestJS interceptor that touches NO controller — replays the prior report within a TTL instead of recomputing or double-metering, with recompute as the default (D-20).**

## Performance

- **Duration:** ~44 min
- **Started:** 2026-06-03T18:20:14Z (Wed Jun 3, 2:20 PM EDT)
- **Completed:** 2026-06-03T19:03:57Z (Wed Jun 3, 3:03 PM EDT)
- **Tasks:** 2 (both TDD)
- **Files:** 12 created + 5 modified

## Accomplishments

- **Task 1 — async-bulk job class (D-21, Req 2/10):** Added `pg-boss@12.18.2` (Postgres-backed; no Redis) via pnpm. `JobsService` manages the boss lifecycle (start/createQueue on init, stop on destroy), `enqueue` inserts a queued `JobState` mirror + `boss.send('underwrite-bulk', payload, {singletonKey: idempotencyKey, retryLimit: 2})` and returns the JobState UUID, and `getJob` does a BOLA-scoped lookup (account_id + env IN the WHERE clause; cross-tenant -> null -> controller 403, T-09-38) with a TTL purge-on-read (T-09-40). `JobsWorker` binds `boss.work` and runs each job through the SHARED `underwriteFromPortfolio` tail — the same compute path as the sync surface, so no-raw-input (Req 8) + one audit row (Req 9) + one meter increment per item (Req 11) are enforced structurally; a worker error marks the job failed with the safe-error discipline (no internals leaked, T-09-41). `JobsController` exposes the size-uncapped `POST /v1/underwrite/bulk` (own lane, exempt from the sync body cap) + the tenant-scoped `GET /v1/jobs/:id`, auditing each enqueue + each poll.
- **Task 2 — Idempotency-Key interceptor (D-20, Req 2):** `IdempotencyService` keys per `(account_id, idempotency_key)` (UNIQUE) with an `IDEMPOTENCY_TTL_MS` window and resolves the stored report through the BOLA-scoped `reports.findOwned`, so a key can only ever replay the calling tenant's OWN report (T-09-39). `IdempotencyInterceptor` is a `NestInterceptor` bound as a **self-gating global `APP_INTERCEPTOR`**: it no-ops on every route except a sync underwrite POST carrying an `Idempotency-Key` header; on a HIT within TTL it SHORT-CIRCUITS (the handler is never invoked -> no recompute, no new report row, no double-meter) returning the prior report tier-serialized; on a MISS it recomputes then stores the `key -> report_id` mapping. Recompute remains the default (no header -> pass-through). Crucially this required NO edit to `underwrite.controller.ts` (Plan 09 owns that file this wave) — verified via git diff.

## Task Commits

1. **Task 1: pg-boss async-bulk job class + tenant-scoped poll + JobState schema/migration** — `1ff50f0` (feat)
2. **Task 2: Stripe-style Idempotency-Key interceptor (no controller edit) + IdempotencyKey schema/migration** — `3b42a79` (feat)

**Plan metadata:** (this commit) `docs(09-10)`

_TDD: each task's spec was written + committed alongside its GREEN implementation; the Wave-0 `underwrite.jobs.spec.ts` anchor was turned GREEN in Task 1._

## Migrations Applied (per plan output spec)

- **`20260603182146_add_job_state`** — creates `job_state` (id, account_id FK, env, idempotency_key, status, report_id FK [SET NULL], created_at, completed_at, expires_at) + `@@index([account_id, env])`. Applied to **standard_b2b** (`:5433`) via `prisma migrate dev --name add_job_state`.
- **`20260603182834_add_idempotency`** — creates `idempotency_keys` (id, account_id FK, idempotency_key, report_id FK [CASCADE], created_at, expires_at) + `UNIQUE(account_id, idempotency_key)`. Applied to **standard_b2b** via `prisma migrate dev --name add_idempotency`.
- Both targeted the dedicated **standard_b2b** database on `localhost:5433` ONLY (DATABASE_URL passed explicitly — `prisma.config.ts` reads `process.env.DATABASE_URL` and does not load `.env.local`); **23_street_dev (:5432) was never touched**. The generated `migrations/**` are committed; `.env.local` is gitignored and not committed.

## Deferred Upgrades (revisit before closing Phase 9 — flagged, NOT built)

Per the plan's output spec, the following are documented as deferred (commented in-code at their seam):

- **Redis/BullMQ queue** — the bulk lane is Postgres-backed pg-boss, sufficient for v1 (jobs.service.ts header).
- **Webhook callback on completion** — the tenant polls `GET /v1/jobs/:id` instead (jobs.service.ts header).
- **Idempotency auto-dedupe by subject-ref + portfolio-hash** — v1 dedupes ONLY on the explicit `Idempotency-Key` header (idempotency.service.ts + interceptor headers, D-20).

## Interceptor Binding Approach

The Idempotency-Key behavior is bound as a **global `APP_INTERCEPTOR`** registered in `IdempotencyModule` that **no-ops unless** (a) the request is a sync underwrite POST and (b) an `Idempotency-Key` header is present. This satisfies the plan's hard constraint that Plan 10 must NOT edit `underwrite.controller.ts` (Plan 09 owns it this wave) while still attaching the behavior to that controller's routes. The global ApiKeyGuard runs first (APP_GUARD precedes APP_INTERCEPTOR in Nest's pipeline), so the interceptor reads the resolved principal off the request.

## Decisions Made

See key-decisions in frontmatter. Notably: the bulk job id is the app-facing JobState UUID (not the pg-boss id); the worker reuses `underwriteFromPortfolio` ('unconnected_30pct' provenance) so there is exactly one compute path; the enqueuing principal rides on the payload so the shared tail audits + meters correctly for a job with no live request.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] pg-boss v12 is pure ESM — broke ts-jest module load**
- **Found during:** Task 1 (first `jobs.service` spec run).
- **Issue:** `pg-boss@12`'s `dist/index.js` uses ESM `import` syntax; ts-jest's CommonJS transform threw `SyntaxError: Cannot use import statement outside a module` on the static `import { PgBoss } from 'pg-boss'` in jobs.service.ts. This is the EXACT precedent set by the `jose` ESM stub (09-09).
- **Fix:** Added `test/__mocks__/pg-boss.ts` (a no-op `PgBoss` class) + a `'^pg-boss$'` `moduleNameMapper` entry in `jest.config.ts`, mirroring the jose stub. Unit tests inject a MOCK boss via the `PG_BOSS` token; the real pg-boss class is never constructed under Jest. The live queue is verified against the running standard_b2b (DB-backed run, suite green).
- **Files modified:** `test/__mocks__/pg-boss.ts` (new), `jest.config.ts`.
- **Verification:** `jobs.service` spec 7/7 green; full suite 28 suites pass + 1 skip.
- **Committed in:** `1ff50f0` (Task 1 commit).

**2. [Rule 3 - Blocking] pg-boss is exported as a NAMED class, not a default**
- **Found during:** Task 1 (typecheck of the spec).
- **Issue:** `import PgBoss from 'pg-boss'` typed `PgBoss` as a namespace (`TS2709: Cannot use namespace 'PgBoss' as a type`). pg-boss v12 exports the class as a named `export declare class PgBoss`.
- **Fix:** Changed to `import { PgBoss } from 'pg-boss'` in jobs.service.ts and the spec's type import; the stub mirrors with both a named + default export.
- **Files modified:** `src/jobs/jobs.service.ts`, `src/jobs/jobs.service.spec.ts`.
- **Verification:** `tsc --noEmit -p tsconfig.spec.json` clean; `nest build` clean.
- **Committed in:** `1ff50f0` (Task 1 commit).

---

**Total deviations:** 2 auto-fixed (both Rule 3 - blocking, both ESM/packaging adaptations of the new pg-boss dep). No Rule 1/2/4. No scope creep — both were necessary to load the new dependency under the existing test harness, and both follow the established jose-stub precedent.

## Issues Encountered

- The `prisma.config.ts` reads `process.env.DATABASE_URL` and does NOT load `.env.local`, so `prisma migrate dev` initially failed with "Connection url is empty." Resolved by passing `DATABASE_URL=...standard_b2b` explicitly on the migrate command (same value as `.env.local`). 23_street_dev untouched.
- pnpm/jest buffers piped output until process exit, so the full `--runInBand` suite produced no interim output; redirected to a log file and polled it to confirm the green result (28 suites pass + 1 skip, 139 tests pass + 2 skip, 0 fail).

## Threat Surface

All four threat-register mitigations applied:

- **T-09-38** (cross-tenant job poll) — `getJob` scoped to account_id + env IN the WHERE clause; cross-tenant/unknown -> null -> 403 (no existence leak). Spec asserts owning-tenant sees the job, different account sees null.
- **T-09-39** (idempotency cross-tenant collision) — `UNIQUE(account_id, idempotency_key)` + the stored report resolved through `reports.findOwned`; spec asserts the SAME key under a different account resolves a different (own) report.
- **T-09-40** (unbounded bulk result retention) — `JOB_RESULT_TTL_MS` purge-on-read (status -> 'purged', report unlinked); spec asserts an expired done result is purged.
- **T-09-41** (worker error leaking internals) — worker errors -> `JobState(failed)` + the cause logged server-side only; spec asserts the internal cause is NOT on the job record.

No new security surface beyond the threat register. No stubs.

## User Setup Required

None at runtime for tests/CI. Env knobs have working defaults: `JOB_RESULT_TTL_MS` (24h), `IDEMPOTENCY_TTL_MS` (24h). For local/prod the pg-boss instance uses the same `DATABASE_URL` (standard_b2b) and creates its own queue tables on `boss.start()`.

## Next Phase Readiness

- **Plan 11 (OpenAPI):** decorate `POST /v1/underwrite/bulk` + `GET /v1/jobs/:id` (and note the optional `Idempotency-Key` header on the sync routes) when generating the versioned OpenAPI doc.
- **Plan 13 (dashboard):** the report browser can surface bulk jobs via `GET /v1/jobs/:id`; the JobState mirror is tenant-scoped and ready.
- **Before closing Phase 9:** revisit the three deferred upgrades above (Redis/BullMQ, webhook callback, idempotency auto-dedupe).

## Test Results

- `pnpm --filter @23-street/b2b-api-backend test jobs.service` -> 7 passed.
- `pnpm --filter @23-street/b2b-api-backend test idempotency.service` -> 8 passed (4 service + 4 interceptor).
- `underwrite.jobs` Wave-0 anchor -> 2 passed (GREEN).
- **Full b2b backend suite (`jest --runInBand`): 28 suites passed + 1 skipped (key-gated Plaid smoke), 139 tests passed + 2 skipped, 0 failed.** (was 26 pass + 1 skip before this plan.)
- `nest build` clean; `tsc --noEmit -p tsconfig.spec.json` clean.
- Gates: Task 1 (`boss.send`/`boss.work` + `singletonKey`; `v1/jobs`; account-scoped poll) ✅; Task 2 (idempotency + TTL; `Idempotency-Key` + `NestInterceptor`; `model IdempotencyKey`) ✅; `underwrite.controller.ts` untouched (git diff empty) ✅.

## Self-Check: PASSED

---
*Phase: 09-risk-engine-b2b-api*
*Completed: 2026-06-03*
