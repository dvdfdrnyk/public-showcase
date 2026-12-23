---
phase: 08-mobile-app-live-integration
plan: 02
subsystem: api
tags: [prisma, postgres, risk-engine, ltv, nestjs, migration]

# Dependency graph
requires:
  - phase: 08-01
    provides: "apr-flip RED spec asserting the ltv field on connected/unconnected verdicts; parity harness"
  - phase: 06
    provides: "RiskComputeService + compute/credit.ts blended-credit pipeline (adjustedLTV already computed)"
provides:
  - "ltv surfaced into the consumer-facing RiskAssessment verdict object (connected → number, unconnected/fallback → null)"
  - "ltv Float? column on the risk_assessments table (DB-as-integration-bus snapshot store)"
  - "Additive Prisma migration applied to the live dev Postgres (no data loss)"
  - "findLatest() mapping that reads the persisted ltv back into the returned verdict"
affects: [08-03, 08-06, 08-07, 08-10, app-ltv-tile, dev-ops-monitor]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "LTV is read (not re-derived) from compute.credit.adjustedLTV — Beta-6-faithful math untouched"
    - "risk_assessments IS the durable verdict snapshot; ltv is additive on it, no separate risk_calcs table"

key-files:
  created:
    - apps/api/prisma/migrations/20260529054526_add_ltv_to_risk_assessment/migration.sql
  modified:
    - apps/api/src/risk-engine/risk-engine.service.ts
    - apps/api/src/risk-engine/risk-compute.service.ts
    - apps/api/prisma/schema.prisma

key-decisions:
  - "ltv sourced from compute.credit.adjustedLTV (the utilization-adjusted figure that bounds the credit limit) per 08-RESEARCH A5/Open-Q1 — NOT blendedLTV/effectiveLTV; no math change in compute/credit.ts"
  - "ltv column is nullable Float? — fallback + unconnected paths legitimately set it null; Float precision matches the JS number returned by adjustedLTV"
  - "Migration is additive ADD COLUMN only (no DROP, no --accept-data-loss); applied to live dev DB after human-verify checkpoint approval"

patterns-established:
  - "Pattern 1: Surface already-computed engine values through the verdict without re-deriving — read from the compute result, leave compute/* sovereign"
  - "Pattern 2: Verdict fields that only populate on the engine path default to null and are written null on placeholder-fallback + unconnected branches"

requirements-completed: [SPEC-Req4, SPEC-Req5]

# Metrics
duration: ~25min (incl. checkpoint resolution)
completed: 2026-05-29
---

# Phase 8 Plan 02: Surface LTV into the consumer verdict Summary

**Surfaced the already-computed `adjustedLTV` into the persisted RiskAssessment verdict and added an additive `ltv Float?` column to `risk_assessments`, applied live to dev Postgres with zero data loss — SPEC Req 4's `{credit limit, LTV, APR tier}` triple now has a live source.**

## Performance

- **Duration:** ~25 min (including the human-verify checkpoint resolution)
- **Completed:** 2026-05-29
- **Tasks:** 3 (Task 1 auto/TDD, Task 2 auto, Task 3 checkpoint:human-verify — resolved)
- **Files modified:** 3 modified + 1 migration created

## Accomplishments

- `ltv: number | null` added to the `RiskAssessment` interface and surfaced through `assess()`: connected engine path reads `compute.credit.adjustedLTV` (a number 0..~0.65); placeholder-fallback and unconnected branches write `null`.
- `ltv` written into the `prisma.riskAssessment.create({ data })` block, the returned `assessment` object, and read back in `findLatest()` (`row.ltv`).
- `ltv Float? @map("ltv")` added to the `RiskAssessment` Prisma model — additive on `risk_assessments`, the DB-as-integration-bus snapshot store (no separate `risk_calcs` table per 08-RESEARCH A2/Open-Q2).
- Migration `20260529054526_add_ltv_to_risk_assessment` generated and applied to the live dev Postgres (`23-street-db` docker, localhost:5432); `prisma migrate status` reports "Database schema is up to date!" (6 migrations).
- `apr-flip.spec.ts` is 4/4 GREEN — including the two formerly-RED `ltv` assertions (connected verdict carries an `ltv` field; unconnected verdict carries `ltv: null`).

## Task Commits

Each task was committed atomically:

1. **Task 1: Surface adjustedLTV through compute → verdict object** - `46214d9` (feat)
2. **Task 2: Add ltv column to RiskAssessment model** - `82dedac` (feat)
3. **Task 3: Apply additive ltv migration to risk_assessments (post-checkpoint)** - `4da5ffe` (feat)

**Plan metadata:** _(this SUMMARY + STATE/ROADMAP commit)_

_Note: Task 3 was a `checkpoint:human-verify` gate. The orchestrator brought up dev Postgres and ran `pnpm --filter api exec prisma migrate dev --name add_ltv_to_risk_assessment` after user approval; this fresh continuation agent committed the resulting migration folder._

## Files Created/Modified

- `apps/api/prisma/migrations/20260529054526_add_ltv_to_risk_assessment/migration.sql` - `ALTER TABLE "risk_assessments" ADD COLUMN "ltv" DOUBLE PRECISION;` (additive, no data loss)
- `apps/api/src/risk-engine/risk-engine.service.ts` - `ltv: number | null` on the interface; `ltv` declared, assigned from `adjustedLTV` on the engine branch, written to the create data block + assessment object + findLatest mapping
- `apps/api/src/risk-engine/risk-compute.service.ts` - exposes `adjustedLTV` through the compute result so the service can read it
- `apps/api/prisma/schema.prisma` - `ltv Float? @map("ltv")` on the `RiskAssessment` model

## Commands Run (pnpm only — no npm/npx)

- `pnpm --filter api exec prisma migrate dev --name add_ltv_to_risk_assessment` (orchestrator, during checkpoint — created + applied the migration)
- `pnpm --filter api test -- apr-flip` → 4/4 passing (the `ltv` assertions GREEN)
- `pnpm --filter api exec prisma migrate status` → "Database schema is up to date!" (6 migrations)
- `pnpm --filter api exec prisma db execute --stdin` → "Script executed successfully" (live DB reachable; `ltv` column confirmed live by orchestrator via `SELECT ltv FROM risk_assessments`)

The pnpm filter is `--filter api` (the `apps/api` package `name` is `api`, not `@23-street/api` as the plan's verify strings assumed) — per the locked [Phase 08-01] decision in STATE.md. Prisma's `npm i` update banner was ignored per CLAUDE.md.

## Decisions Made

- **LTV source = `adjustedLTV`** (not `blendedLTV`/`effectiveLTV`): the utilization-adjusted figure that bounds the credit limit, per 08-RESEARCH A5/Open-Q1. No math changed in `compute/credit.ts`.
- **`ltv` is nullable `Float?`**: fallback + unconnected paths legitimately produce no LTV; Float precision matches the JS `number` from `adjustedLTV`.
- **Additive migration only**: `ADD COLUMN` with no `DROP` and no `--accept-data-loss`; the column defaults to NULL for existing rows, so no existing `risk_assessments` rows were touched.

## Deviations from Plan

### Verification-string adjustment (not a code deviation)

- The plan's Task 1 `<verify>` referenced `pnpm --filter @23-street/api test -- risk-engine.service`. There is no test file named `risk-engine.service`; the actual `ltv`-asserting spec is `apr-flip.spec.ts` (the 08-01 RED scaffold). The package filter is also `api`, not `@23-street/api`. Verification was run as `pnpm --filter api test -- apr-flip` (4/4 GREEN), which is the spec that exercises the `ltv` field. No code change resulted; the plan's verify string was simply stale on the test name + package alias.

**Total deviations:** 0 code deviations. 1 verification-string correction (test name + package alias), no scope impact.

## Issues Encountered

- The new migration directory arrived alongside a line-ending-only (LF→CRLF) modification of `migration_lock.toml` with zero content diff (confirmed via `git diff --word-diff`). Per the handoff, the lock file was restored with `git checkout --` so only the new migration folder was committed — the lock file stays clean.
- The Bash tool runs bash (not PowerShell), so the first `$env:DATABASE_URL=...` attempt failed; re-run with `export DATABASE_URL=...` succeeded.

## Threat Model Compliance

- **T-08-03 (Tampering / data loss):** Mitigated. Migration SQL is a single `ADD COLUMN` — Task 2 verified no `DROP TABLE`; Task 3's human-verify checkpoint guarded against any `--accept-data-loss` prompt (none occurred). Existing rows preserved.
- **T-08-04 (Information Disclosure / ltv value):** Accepted by design — LTV is part of the cardholder-facing verdict (Req 4), scoped to the user's own verdict by the auth guard (plan 08-03).

No new threat surface introduced beyond the plan's threat model.

## User Setup Required

None - no external service configuration required. The dev Postgres (`23-street-db` docker, localhost:5432, `DATABASE_URL` in root `.env`) is the only dependency and is already running.

## Next Phase Readiness

- The verdict object, persisted row, and `findLatest()` all carry `ltv`; the live `risk_assessments` table has the `ltv` column. The app's LTV tile and Phase 7 D-20 collateral-coverage tile now have a live source.
- Ready for 08-03 (verdict auth guard + per-user read) and downstream consumers (08-06/07/10).

## Self-Check: PASSED

- FOUND: apps/api/prisma/migrations/20260529054526_add_ltv_to_risk_assessment/migration.sql
- FOUND: .planning/phases/08-mobile-app-live-integration/08-02-SUMMARY.md
- FOUND commit: 46214d9 (Task 1)
- FOUND commit: 82dedac (Task 2)
- FOUND commit: 4da5ffe (Task 3 migration)

---
*Phase: 08-mobile-app-live-integration*
*Completed: 2026-05-29*
