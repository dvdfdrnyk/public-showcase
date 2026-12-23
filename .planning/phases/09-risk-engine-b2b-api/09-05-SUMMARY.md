---
phase: 09-risk-engine-b2b-api
plan: 05
subsystem: persistence
tags: [prisma, postgres, bola, owasp-api1, append-only-audit, multi-tenant, env-isolation, metering, no-raw-input]

# Dependency graph
requires:
  - phase: 09-02
    provides: "@23-street/b2b-api-backend workspace member + jest harness + roster fixture (PrismaService/PrismaModule from Plan 01)"
  - phase: 09-03
    provides: "key-repo.interface.ts (KeyRecord shape the api_keys model satisfies) + AuthModule (ApiKeyGuard attaches req.account/{apiKeyId,outputTier})"
  - phase: 09-04
    provides: "report.types (FullReport/ReportEnvelope) + serialize(report, tier) the controller projects with"
  - phase: 09-07
    provides: "MeteringService.increment + MeteringModule (the report-fetch call site meters once)"
provides:
  - "schema.prisma — accounts/api_keys/reports/audit/access_groups (NO raw-input table); reports.id opaque uuid + composite @@index([account_id, env]) for BOLA; api_keys hash-only (satisfies Plan-03 KeyRecord)"
  - "ReportsRepository.findOwned({id,accountId,env,accessGroup?}) — ownership IN the WHERE clause (never fetch-by-id-then-compare); create() + listForAccount()"
  - "ReportsController GET /v1/reports/:id — BOLA findOwned → 403-for-both, one append-only audit row + one metering.increment per successful fetch (Req 11 fetch-side wiring)"
  - "AuditService.record(entry) — append-only six-field writer; arg type excludes secrets/raw input; no update/delete; queryByAccount tenant-scoped for the dashboard (Plan 13)"
affects: [09-06, 09-08, 09-10, 09-13]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "BOLA via WHERE-clause ownership: findOwned scopes id+accountId+env in one query; null → 403 for both not-found and not-yours (opaque non-enumerable uuid, no existence leak)"
    - "Append-only audit: record-only + tenant-scoped query; no update/delete method; record() arg TYPE excludes any secret/raw-portfolio field"
    - "Stateless-compute schema: only the report (pseudonymous subject_ref, env-tagged) + audit row persist; inputs_summary is a counts/masked summary, never raw holdings"
    - "Prisma client uses model field names (camelCase) in code; @map snake_case is the DB column only — both the repo create/where and audit create use camelCase"

key-files:
  created:
    - "4. Code/b2b-api/backend/src/reports/reports.repository.ts"
    - "4. Code/b2b-api/backend/src/reports/reports.controller.ts"
    - "4. Code/b2b-api/backend/src/reports/reports.module.ts"
    - "4. Code/b2b-api/backend/src/reports/reports.repository.spec.ts"
    - "4. Code/b2b-api/backend/src/audit/audit.service.ts"
    - "4. Code/b2b-api/backend/src/audit/audit.module.ts"
    - "4. Code/b2b-api/backend/src/audit/audit.service.spec.ts"
  modified:
    - "4. Code/b2b-api/backend/prisma/schema.prisma (5 models added)"
    - "4. Code/b2b-api/backend/src/reports/persistence.stateless.spec.ts (Wave-0 RED anchor → GREEN, Req 8)"
    - "4. Code/b2b-api/backend/test/bola.spec.ts (Wave-0 RED anchor → GREEN, Req 10)"
    - "4. Code/b2b-api/backend/src/audit/audit.spec.ts (Wave-0 RED anchor → GREEN, Req 9)"

key-decisions:
  - "Prisma field names (camelCase) are used in all repo/audit code — the @map snake_case is the physical column only; the audit RED spec was authored against snake_case and corrected to camelCase during GREEN (a spec-authoring fix, not a behavior change)"
  - "Audit table is intentionally decoupled (no FK relation to api_keys); queryByAccount resolves the account's own key ids first, then filters — keeps the append-only log immutable and independent of key-row lifecycle"
  - "reports specs inline the tenantA/tenantB accountIds (aligned with roster.ts) rather than importing the roster into a src-rooted spec, preserving the Plan-03 rootDir discipline; the test/-rooted bola.spec.ts imports the roster directly"

patterns-established:
  - "findOwned is the single ownership boundary; controller maps null → ForbiddenException; meter + audit run ONLY on the success path (never on 403)"
  - "Report.create field shape (Plan 06 writes this): {accountId, env, subjectRef, schemaVersion, decisionStatus, aprTier, aprBps?, creditLimit, ltv?, reasonCodes, inputsSummary?, computedAt} — id is the schema uuid default"

requirements-completed: ["Req 8", "Req 9", "Req 10", "Req 11", "D-07", "D-08", "D-09", "D-10", "D-27"]

# Metrics
duration: 12min
completed: 2026-06-03
---

# Phase 09 Plan 05: Postgres Persistence Schema + BOLA Reports Repository + Append-Only Audit Summary

**The B2B persistence layer: a Prisma schema with no raw-input table (stateless-compute promise), a query-scoped BOLA reports repository (`findOwned` with ownership in the WHERE clause, opaque UUID ids, 403-for-both), and an append-only six-field audit writer — with the GET /v1/reports/:id handler auditing and metering exactly once per successful fetch.**

## Performance

- **Duration:** ~12 min
- **Started:** 2026-06-03T15:49:28Z (Wed Jun 3, 11:49 AM EDT)
- **Completed:** 2026-06-03T16:01:00Z (Wed Jun 3, 12:01 PM EDT)
- **Tasks:** 3 (Tasks 2 & 3 TDD)
- **Files:** 7 created + 4 modified (schema + 3 Wave-0 anchors turned GREEN)

## Accomplishments

- **Task 1 — Prisma schema:** Added `Account`, `ApiKey`, `Report`, `Audit`, `AccessGroup` following apps/api conventions (`@id @default(uuid())`, snake_case `@map`, `@@map`, `@@index`, `created_at`/`updated_at`). `reports` has an opaque-uuid id, a composite `@@index([account_id, env])` for the BOLA query, a pseudonymous `subject_ref`, and an `inputs_summary Json?` — there is **NO** raw-input portfolio table or column. `api_keys` stores only `display_prefix` (indexed) + `hash` (unique), satisfying the Plan-03 `KeyRecord` shape. `audit` carries the six logical fields with `api_key_id` (never the key value). `prisma validate` + `prisma generate` clean; the migration is deferred to Plan 08 (BLOCKING human checkpoint).
- **Task 2 — BOLA reports repository + controller:** `findOwned` issues ONE `report.findFirst` with `id + accountId + env` IN the where object (asserted on the mock call args) — never a fetch-by-id-then-compare. `GET /v1/reports/:id` reads the guard-attached principal, calls `findOwned`, throws `ForbiddenException` on null (403 for both not-found and not-yours), then writes exactly one audit row AND calls `metering.increment` exactly once; neither runs on the 403 path. Cross-tenant, env-mismatch, and non-existent all return 403. `ReportsModule` imports `AuthModule + AuditModule + MeteringModule`.
- **Task 3 — append-only audit service:** `record(entry)` writes exactly one immutable row mapping the six fields; the arg TYPE excludes any secret/raw-portfolio field. No `update`/`delete`/`remove` method (append-only). `queryByAccount` is tenant-scoped (resolves the account's own key ids, then filters).
- Turned three Wave-0 RED anchors GREEN: `persistence.stateless.spec.ts` (Req 8), `bola.spec.ts` (Req 10), `audit.spec.ts` (Req 9).

## Task Commits

1. **Task 1: Prisma schema (5 models, no raw-input)** — `05dd791` (feat)
2. **Task 3 RED: append-only audit service** — `f298c07` (test)
3. **Task 3 GREEN: AuditService** — `3a51a01` (feat)
4. **Task 2 RED: BOLA findOwned + fetch 403/audit/meter** — `347ce03` (test)
5. **Task 2 GREEN: reports repo + controller** — `8a9e494` (feat)

_TDD gates present for Tasks 2 & 3: a `test(...)` RED commit precedes each `feat(...)` GREEN commit. Task 1 (schema) is non-TDD (a declarative artifact verified by `prisma validate` + grep gate). No refactor commits were needed._

## Report.create field shape (for Plan 06)

The underwrite path (Plan 06) writes a report via `ReportsRepository.create(input)`:

```
{ accountId, env, subjectRef, schemaVersion, decisionStatus, aprTier,
  aprBps?, creditLimit, ltv?, reasonCodes, inputsSummary?, computedAt }
```

`id` is the schema's `@default(uuid())` (not supplied). `inputsSummary` is the counts/masked SUMMARY only — **never** the raw portfolio.

## Decisions Made

- **Prisma camelCase field names in code.** The generated client exposes model fields in camelCase (`apiKeyId`, `accountId`, `subjectRef`); the `@map` snake_case is the physical DB column only. The audit RED spec was initially authored asserting snake_case `data` keys and corrected to camelCase during GREEN — a spec-authoring fix with no behavior change.
- **Audit decoupled from api_keys (no FK relation).** `queryByAccount` resolves the account's own key ids first, then filters audit rows by that set, rather than adding an `Audit → ApiKey` relation. This keeps the append-only log immutable and independent of key-row lifecycle (a revoked/deleted key must not orphan or cascade its audit trail).
- **Src-rooted specs inline tenant accountIds** (Plan-03 rootDir discipline); the `test/`-rooted `bola.spec.ts` imports the roster directly.

## Deviations from Plan

None — plan executed exactly as written. (No Rule 1–4 deviations: no bugs, missing critical functionality, blocking issues, or architectural changes. The one in-spec adjustment — snake_case → camelCase Prisma field names — is documented under Decisions Made and is a test-authoring correction, not a behavior change.)

## Threat Surface

All five threat-register mitigations applied:

- **T-09-15** (BOLA report retrieval) — ownership in the WHERE clause (`accountId + env`), opaque UUID ids, 403-for-both; cross-tenant CI test green.
- **T-09-16** (sandbox/live cross-env read) — `env` in the BOLA WHERE clause + `@@index`; env-isolation test green.
- **T-09-17** (raw input persistence) — no raw-input table/column in the schema; grep gate asserts absence; `Report.create` input has no holdings/portfolio field.
- **T-09-18** (unaudited/unmetered access) — append-only audit + `metering.increment`, one each per successful fetch; spec proves neither runs on the 403 path.
- **T-09-19** (secret/PII in audit) — `record()` arg type excludes secrets/raw portfolio; stores `apiKeyId` + opaque `subject_ref` only; spec asserts no key/hash/secret/portfolio field.

No new security surface beyond the threat register. No stubs.

## User Setup Required

None — the repository/audit services are unit-tested against a Prisma double. The Prisma migration to live Postgres is the Plan-08 BLOCKING human checkpoint (separate B2B `DATABASE_URL` per CISO §3.4).

## Next Phase Readiness

- **Plan 06 (underwrite):** calls `ReportsRepository.create(...)` with the field shape above and `auditService.record(...)` once per underwrite; meters with `isUnderwrite: true`.
- **Plan 08 (Prisma + wiring):** implements the concrete `ApiKeyRepo` against the `api_keys` model defined here, applies the migration (`prisma migrate dev --name init_b2b`), registers `ApiKeyGuard` as `APP_GUARD` (before the throttler), and wires the DB-backed BOLA/tenancy e2e (`bola.e2e`, `tenancy.e2e`) against the live schema.
- **Plan 13 (dashboard):** `ReportsRepository.listForAccount` (report browser) + `AuditService.queryByAccount` (audit view), both tenant-scoped.

## Test Results

- `pnpm --filter @23-street/b2b-api-backend test audit.service` → 4 passed.
- `pnpm --filter @23-street/b2b-api-backend test reports.repository` → 8 passed (BOLA WHERE-clause + cross-tenant 403 + env-isolation + fetch-meters-once + 403-no-meter).
- `pnpm --filter @23-street/b2b-api-backend test reports bola` → 12 passed (incl. Wave-0 anchors).
- Full b2b backend suite: **20 suites passed, 87 passed + 9 todo, 0 failed** (`app.module.spec.ts` now passes — the Plan-03 pre-existing failure is no longer reproducing; not touched here).
- `tsc --noEmit` clean on the b2b backend package.
- Gates: `prisma validate` ✅, no-raw-input grep ✅, BOLA WHERE-clause (no fetch-by-id-then-compare) ✅, report-fetch `.increment(` + `MeteringModule` import ✅, audit append-only (no `.update(`/`.delete(`) ✅.

## Self-Check: PASSED

All 8 created files + the modified schema + SUMMARY.md verified present on disk; all five task commits (`05dd791`, `f298c07`, `3a51a01`, `347ce03`, `8a9e494`) verified in git log.
