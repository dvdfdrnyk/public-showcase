---
phase: 10-mca-parser
plan: 02
subsystem: database
tags: [prisma, prisma7, postgres, sqlalchemy, psycopg3, nestjs, multi-tenant, schema-drift, uv]

# Dependency graph
requires:
  - phase: 10-01
    provides: standalone @sus/api NestJS app (own pnpm lockfile), dedicated SUS Postgres on :5434, Python worker pyproject + uv venv
provides:
  - "Prisma schema with all 19 SUS models (snake_case @@map, org_id tenancy column + @@index on every tenant-owned table)"
  - "Applied migration 20260612145819_init_sus on the dedicated SUS Postgres :5434 (19 tables created)"
  - "PrismaService (SUS_DATABASE_URL via PrismaPg adapter, $connect deferred to onModuleInit) + @Global PrismaModule wired into AppModule"
  - "prisma.config.ts (Prisma 7 migration-datasource config) reading SUS_DATABASE_URL"
  - "Hand-kept SQLAlchemy 2.0 mirror models (9 worker-touched tables) + lazy psycopg3 engine/session"
  - "Schema-drift test that fails if any SQLAlchemy __tablename__ diverges from a Prisma @@map"
  - "test/schema.spec.ts no-DB schema-shape guard (TS side) wired into the fast unit runner"
affects: [10-03, 10-04, parse-worker, deals, lenders, matching, tracking, audit, tenancy, RLS-phase-11]

# Tech tracking
tech-stack:
  added: ["prisma@7.8.0", "@prisma/client@7.8.0", "@prisma/adapter-pg@7.8.0", "SQLAlchemy 2.0.50", "psycopg 3 (binary)"]
  patterns: ["Prisma-owns-DDL / Python-reads-writes-only (D-08)", "snake_case @@map mirrored by SQLAlchemy __tablename__", "org_id tenancy column + @@index on every tenant-owned table", "append-only AuditEvent with no actor FK", "DB-backed parse_job queue (SKIP-LOCKED columns)", "schema-drift test as cross-language sync guard"]

key-files:
  created:
    - "underwriting-system/code/api/prisma/schema.prisma"
    - "underwriting-system/code/api/prisma.config.ts"
    - "underwriting-system/code/api/prisma/migrations/20260612145819_init_sus/migration.sql"
    - "underwriting-system/code/api/src/prisma/prisma.service.ts"
    - "underwriting-system/code/api/src/prisma/prisma.module.ts"
    - "underwriting-system/code/api/test/schema.spec.ts"
    - "underwriting-system/code/backend/app/db/models.py"
    - "underwriting-system/code/backend/app/db/session.py"
    - "underwriting-system/code/backend/tests/test_schema_drift.py"
    - "underwriting-system/code/backend/uv.lock"
  modified:
    - "underwriting-system/code/api/src/app.module.ts"
    - "underwriting-system/code/api/package.json"
    - "underwriting-system/code/api/jest.config.js"

key-decisions:
  - "Prisma 7.8.0 requires the datasource url to move out of schema.prisma into prisma.config.ts and drops the now-built-in driverAdapters preview flag — config adapted to the Prisma 7 shape (the b2b analog is Prisma 6)."
  - "prisma.config.ts reads SUS_DATABASE_URL from process.env directly (not prisma/config's env() helper) so a missing var fails loud with our own message and never silently falls back to a wrong DB."
  - "Python venv installed only SQLAlchemy + psycopg + pytest for the drift test (light), but uv run synced the full pyproject and produced uv.lock — committed as the reproducibility lockfile."
  - "test/schema.spec.ts placed at the plan's named path and wired into the fast unit runner via roots + a negative-lookbehind testRegex so it runs without a DB while e2e specs stay on test:e2e."

patterns-established:
  - "Prisma-owns-DDL, Python-reads/writes-only (D-08): Prisma is the sole migrator; the worker mirrors @@map tables in hand-kept SQLAlchemy and never runs DDL."
  - "Tenant scoping is a plain org_id column + @@index([orgId]) on every tenant-owned table (structural precondition for query-layer isolation; RLS is Phase 11)."
  - "Cross-language schema sync is enforced by a drift test, not codegen (prisma-client-py is deprecated)."

requirements-completed: ["Req 1", "Req 3"]

# Metrics
duration: 28min
completed: 2026-06-12
---

# Phase 10 Plan 02: Prisma Schema + SQLAlchemy Mirror Summary

**All 19 SUS models authored in Prisma (snake_case @@map, org_id tenancy, append-only audit, SKIP-LOCKED parse_job queue), migration applied to the dedicated SUS Postgres :5434, and a hand-kept SQLAlchemy 2.0 mirror kept in lockstep by a schema-drift test.**

## Performance

- **Duration:** ~28 min
- **Started:** 2026-06-12T14:37:00Z (Wed Jun 12, 10:37 AM EDT)
- **Completed:** 2026-06-12T15:05:22Z (Wed Jun 12, 11:05 AM EDT)
- **Tasks:** 2
- **Files modified:** 15 (10 created, 3 modified, + the API scoped pnpm-lock.yaml and uv.lock)

## Accomplishments
- Prisma schema with all 19 SUS models: Org, User, AuditEvent, Deal, DealFile, ParseJob, Statement, Transaction, ReconResult, ScrubMetric, DetectedPosition, Lender, LenderCriteriaVersion, MatchRun, MatchResult, SubmissionPackage, SendRecord, Offer, FunderSignature. Every model snake_case `@@map`'d; every tenant-owned model carries `org_id` + `@@index([orgId])`; opaque uuid ids; createdAt/updatedAt where mutable.
- Migration `20260612145819_init_sus` generated and applied to the dedicated SUS Postgres on :5434 (19 snake_case tables created); `prisma migrate status` reports "Database schema is up to date".
- PrismaService copied from the b2b analog (SUS_DATABASE_URL, PrismaPg adapter, `$connect` deferred to `onModuleInit`) + `@Global` PrismaModule wired into AppModule; the API builds clean.
- SQLAlchemy 2.0 hand-kept mirror of the 9 worker-touched tables (parse_job, deal, deal_file, statement, statement_txn, recon_result, scrub_metric, detected_position, funder_signature), each carrying `org_id`; lazy psycopg3 engine/session; `create_all` forbidden; no prisma-client-py.
- Schema-drift test (4 cases) that parses `schema.prisma` `@@map` names and fails if any SQLAlchemy `__tablename__` has no match — hand-verified it FAILS on an injected fake table and passes after revert.
- TS-side `test/schema.spec.ts` (8 cases) pinning the 19-model set, @@map coverage, org_id+index on tenant-owned tables, the append-only no-FK AuditEvent, the ParseJob queue columns, FunderSignature test-only, and the OFX/STMTTRN Transaction shape — all green in the fast unit runner with no DB.
- Root `pnpm-lock.yaml` verified byte-identical (hash 054afc8...) before and after; `pnpm install --frozen-lockfile` at the repo root passes (exit 0).

## Task Commits

Each task was committed atomically:

1. **Task 1: Author schema.prisma (19 models) + PrismaService + apply migration** - `23e0eb5` (feat)
2. **Task 2: SQLAlchemy 2.0 mirror models + session + drift test** - `c6bd718` (feat)

## Files Created/Modified
- `underwriting-system/code/api/prisma/schema.prisma` - 19 SUS models, the single source of DDL truth
- `underwriting-system/code/api/prisma.config.ts` - Prisma 7 migration-datasource config (reads SUS_DATABASE_URL, fails loud if unset)
- `underwriting-system/code/api/prisma/migrations/20260612145819_init_sus/migration.sql` - the applied initial migration (19 CREATE TABLE + indexes)
- `underwriting-system/code/api/prisma/migrations/migration_lock.toml` - Prisma migration lock (postgresql)
- `underwriting-system/code/api/src/prisma/prisma.service.ts` - PrismaService (SUS_DATABASE_URL, deferred $connect)
- `underwriting-system/code/api/src/prisma/prisma.module.ts` - @Global PrismaModule exporting PrismaService
- `underwriting-system/code/api/src/app.module.ts` - imports PrismaModule
- `underwriting-system/code/api/package.json` - adds prisma@7.8.0 / @prisma/client@7.8.0 / @prisma/adapter-pg@7.8.0 + prisma scripts
- `underwriting-system/code/api/jest.config.js` - test/ added to roots; negative-lookbehind testRegex keeps e2e on test:e2e
- `underwriting-system/code/api/test/schema.spec.ts` - no-DB schema-shape guard (TS)
- `underwriting-system/code/backend/app/db/models.py` - SQLAlchemy 2.0 mirror of 9 worker tables
- `underwriting-system/code/backend/app/db/session.py` - lazy psycopg3 engine + sessionmaker on SUS_DATABASE_URL
- `underwriting-system/code/backend/tests/test_schema_drift.py` - drift guard (Prisma @@map vs SQLAlchemy __tablename__)
- `underwriting-system/code/backend/uv.lock` - resolved Python dependency tree (reproducibility lockfile)
- `underwriting-system/code/api/pnpm-lock.yaml` - the API's OWN scoped lockfile (root lock untouched)

## Decisions Made
- **Prisma 7 config shape (vs the Prisma 6 b2b analog).** Prisma 7.8.0 rejects `url` in the datasource block and treats `driverAdapters` as built-in. Moved the migration connection URL to `prisma.config.ts` and removed the preview flag. Documented inline; the runtime adapter (PrismaPg in PrismaService) is unchanged.
- **Fail-loud datasource resolution.** prisma.config.ts and session.py both read `SUS_DATABASE_URL` from the env and raise a clear error if unset, so neither the CLI nor the worker can silently fall back to a wrong database (project memory: never unset, never :5432/:5433).
- **Light Python install, full uv.lock.** Only SQLAlchemy + psycopg + pytest are needed for the drift test, but `uv run` resolves the whole pyproject; the resulting `uv.lock` (150 packages, requires-python >=3.11) is committed as the canonical lockfile for later worker plans.
- **Schema spec placement.** Authored at the plan's named path `test/schema.spec.ts` and made it actually execute by adding `test/` to the unit-runner roots with a `(?<!\.e2e)\.spec\.ts$` regex so DB-backed e2e suites stay isolated on `test:e2e`.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Adapted Prisma config to the Prisma 7 shape**
- **Found during:** Task 1 (schema authoring / `prisma validate`)
- **Issue:** The plan's interface block (copied from the Prisma 6 b2b analog) put `url = env("SUS_DATABASE_URL")` in the datasource and `previewFeatures = ["driverAdapters"]` in the generator. Prisma 7.8.0 (the pinned version) errors P1012 on the datasource `url` ("no longer supported in schema files") and warns that `driverAdapters` is deprecated/built-in. Migration could not be generated as written.
- **Fix:** Removed `url` from the datasource and the `driverAdapters` preview flag; created `prisma.config.ts` (the Prisma 7 mechanism) supplying the Migrate connection URL from `SUS_DATABASE_URL`. The PrismaPg runtime adapter in PrismaService is unchanged.
- **Files modified:** `prisma/schema.prisma`, `prisma.config.ts` (new)
- **Verification:** `prisma validate` passes; `prisma migrate dev --name init_sus` generated + applied; `prisma migrate status` clean.
- **Committed in:** `23e0eb5` (Task 1 commit)

**2. [Rule 3 - Blocking] Wired test/schema.spec.ts into the unit runner**
- **Found during:** Task 1 (schema spec authoring)
- **Issue:** The plan lists `api/test/schema.spec.ts`, but the unit jest config only rooted at `src/` and the e2e config matches `*.e2e-spec.ts` — so a `test/schema.spec.ts` would be discovered by neither runner and never execute.
- **Fix:** Added `<rootDir>/test` to the unit `roots` and changed the unit `testRegex` to `.*(?<!\.e2e)\.spec\.ts$` so the no-DB schema spec runs in the fast runner while the DB-backed `*.e2e-spec.ts` suites stay on `test:e2e` (gated on an explicit SUS_DATABASE_URL).
- **Files modified:** `jest.config.js`
- **Verification:** `pnpm test` runs only `test/schema.spec.ts` (8 pass); `pnpm test:e2e --listTests` still lists only `health.e2e-spec.ts` (no double-run).
- **Committed in:** `23e0eb5` (Task 1 commit)

---

**Total deviations:** 2 auto-fixed (2 blocking)
**Impact on plan:** Both were required to make the plan's own pinned tooling (prisma@7.8.0) and named artifact (test/schema.spec.ts) actually work. No scope creep — the model set, tenancy, audit, and queue shapes are exactly as specified.

## Issues Encountered
- `pnpm install --ignore-workspace` in the API dir reported "Ignored build scripts: @prisma/engines, prisma" (pnpm 10 default). The Prisma CLI and schema engine still work (`prisma --version` resolves the schema-engine binary), so no approve-builds step was needed for migrate/generate.

## Threat Model Coverage
- **T-10-05 (cross-tenant disclosure):** mitigated structurally — `org_id` + `@@index([orgId])` on all 18 tenant-owned models; pinned by both the TS schema spec and the Python drift test's tenant-table set.
- **T-10-07 (audit tampering):** AuditEvent is append-only with a plain `actorId` column and no `@relation` to User (schema spec asserts no `@relation`/`User` in the block).
- **T-10-08 (worker vs Prisma drift):** the drift test fails on divergence (hand-verified) and Python runs no DDL (`create_all` only appears in prohibition comments).
- T-10-06 (SQL-injection on the SKIP-LOCKED claim) and T-10-09 (PII-at-rest) are out of scope for this plan (claim loop is 10-03/04; PII encryption is Phase 11).

## Known Stubs
None. All authored artifacts are functional: the schema is applied, the migration is on disk and on :5434, the SQLAlchemy models map real columns, and both test suites are green. The Python `app/db/__init__.py` retains its "Stub." docstring from 10-01 (unchanged, not in this plan's scope).

## Next Phase Readiness
- The 19-table schema, the `org_id` tenancy column, the append-only `audit_event`, and the `parse_job` queue table are live on :5434 — the foundation 10-03/10-04 build on.
- PrismaService is injectable globally for the API feature modules (deals, lenders, parse-jobs, audit).
- The SQLAlchemy mirror + drift test are ready for the worker's claim loop (10-03 `app/jobs/claim.py`, FOR UPDATE SKIP LOCKED on `parse_job`).
- Reminder for 10-03+: always supply an explicit `SUS_DATABASE_URL=postgresql://sus:sus@localhost:5434/sus` for any DB-touching jest/pytest; never unset, never :5432/:5433.

## Self-Check: PASSED

All 11 claimed artifacts exist on disk (schema, prisma.config.ts, migration.sql, PrismaService, PrismaModule, schema.spec.ts, models.py, session.py, test_schema_drift.py, uv.lock, SUMMARY) and both task commits (`23e0eb5`, `c6bd718`) are present in git history.

---
*Phase: 10-mca-parser*
*Completed: 2026-06-12*
