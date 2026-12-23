---
phase: 10-mca-parser
plan: 10
subsystem: api
tags: [nestjs, prisma, class-validator, versioning, multi-tenant, rbac, mca, lender-criteria]

# Dependency graph
requires:
  - phase: 10-04
    provides: "JwtAuthGuard + RolesGuard (@Roles('admin')), OwnedRepository (orgId-in-WHERE) + notFoundOrForbidden, AuditService.record, CurrentUser principal"
  - phase: 10-02
    provides: "Prisma Lender + LenderCriteriaVersion models (status active/paused; version/effectiveAt/criteria Json/weights Json?)"
  - phase: 10-06
    provides: "DealsModule pattern (controller + OwnedRepository repository + module) + create-deal.dto US_STATES list reused for restrictedStates"
provides:
  - "Lender CRUD (create/list/get/pause-reactivate), admin-only mutations, org-scoped"
  - "LenderCriteriaDto — the D-17 structured criteria questionnaire (12 closed-ended fields; no LLM, no PDF parse)"
  - "LenderCriteriaService — new-row-per-edit versioning (saveCriteria/getActiveCriteria/getCriteriaHistory); prior versions immutable + retained"
  - "Per-lender fit weights (D-13) persisted on each criteria version with sane defaults"
affects: [10-11 matching engine, 10-13 review/send, 10-17 AI-PDF-parse refinement]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Versioned-entity = new-row-per-edit (read max(version) -> create at max+1 with effectiveAt; active = latest by effectiveAt; prior rows never mutated)"
    - "Read-open / write-admin split on a single controller (@Roles('admin') on mutations only; reads open to any org principal)"
    - "Structured-questionnaire criteria intake (every field class-validator-constrained closed set; D-17 replaces AI-PDF-parse in the spine)"

key-files:
  created:
    - "underwriting-system/code/api/src/lenders/dto/create-lender.dto.ts"
    - "underwriting-system/code/api/src/lenders/dto/lender-criteria.dto.ts"
    - "underwriting-system/code/api/src/lenders/lenders.repository.ts"
    - "underwriting-system/code/api/src/lenders/lender-criteria.service.ts"
    - "underwriting-system/code/api/src/lenders/lenders.controller.ts"
    - "underwriting-system/code/api/src/lenders/lenders.module.ts"
    - "underwriting-system/code/api/test/lenders.e2e-spec.ts"
    - "underwriting-system/code/api/test/criteria-versioning.e2e-spec.ts"
  modified:
    - "underwriting-system/code/api/src/app.module.ts"

key-decisions:
  - "Criteria reads (active + history) are open to any authenticated org principal; only writes are @Roles('admin') — a rep must see lender criteria to work a deal but cannot change them"
  - "Per-lender fit weights persisted on each criteria version with sane integer defaults (revenue 30 / TIB 20 / FICO 15 / positions 20 / ADB 15); the fit-score FORMULA that consumes them is 10-11"
  - "restrictedStates validated against the same US_STATES closed set the deal intake uses (typo -> 422, never a silent never-match); restrictedIndustries validated as 2-6 digit NAICS codes"
  - "saveCriteria uses the deliberate simple max-then-create read+write at single-worker scale (A1); a unique (lenderId, version) index + retry is the Phase-11 concurrency hardening (not pulled forward, consistent with D-19)"

patterns-established:
  - "Versioned-entity new-row-per-edit (re-usable for any future change-history-with-effective-dates table)"
  - "Read-open / write-admin RBAC split on one controller"

requirements-completed: ["Req 9"]

# Metrics
duration: 6min
completed: 2026-06-12
---

# Phase 10 Plan 10: Lender Criteria Engine Summary

**Admin-only, org-scoped lender CRUD (active/paused) plus the D-17 structured criteria questionnaire (12 closed-ended fields, no LLM/no PDF parse) with new-row-per-edit versioning that retains every prior version retrievably for dispute reproducibility.**

## Performance

- **Duration:** ~6 min
- **Started:** 2026-06-12T17:03:21Z
- **Completed:** 2026-06-12T17:09:01Z
- **Tasks:** 2 (both TDD)
- **Files modified:** 9 (8 created, 1 modified)

## Accomplishments

- **Lender CRUD, admin-gated, org-scoped.** `POST /lenders` (defaults status active), `GET /lenders` + `GET /lenders/:id` (org-scoped reads), `PATCH /lenders/:id` (pause/reactivate). Mutations carry `@Roles('admin')` — a rep is 403; reads are open to any org principal. Every mutation writes one append-only audit row.
- **D-17 structured criteria questionnaire.** `LenderCriteriaDto` constrains all 12 fields the design-prompt screen 8 lists — `minMonthlyRevenue`, `minTimeInBusinessMonths`, `ficoFloor`, `restrictedIndustries` (NAICS list), `restrictedStates` (US-state closed set), `maxExistingPositions`, `positionAppetite` (1|2|3), `maxNegativeDays`, `nsfTolerance`, `advanceSizeMin`, `advanceSizeMax`, `minAverageDailyBalance`. No free-text box, no LLM, no PDF parse anywhere in the spine.
- **Criteria versioning (new-row-per-edit).** `PUT /lenders/:id/criteria` reads the current max version and writes a brand-new `LenderCriteriaVersion` at `version+1` with `effectiveAt=now()`. Prior rows are never mutated/deleted; `GET /lenders/:id/criteria` returns the active (latest-by-effectiveAt) version; `GET /lenders/:id/criteria/history` returns the full retained history org-scoped.
- **Per-lender fit weights (D-13)** persisted on each version with sane defaults; the matching engine (10-11) reads `criteria` + `weights` off the pinned version.

## Task Commits

Each task was committed atomically (TDD RED -> GREEN):

1. **Task 1 (RED): failing lender CRUD + criteria + admin-gating e2e** - `d043457` (test)
2. **Task 1 (GREEN): lender CRUD + structured criteria questionnaire + admin gating** - `09c0294` (feat)
3. **Task 2 (test): prove criteria versioning (new-row-per-edit, prior retained)** - `393fe3b` (test)

**Plan metadata:** committed separately (this SUMMARY only; STATE.md/ROADMAP.md are orchestrator-owned and intentionally untouched per the execution brief — sequential executor on `main`).

## Files Created/Modified

- `src/lenders/dto/create-lender.dto.ts` - CreateLenderDto (name + optional active/paused) + UpdateLenderStatusDto (required status)
- `src/lenders/dto/lender-criteria.dto.ts` - LenderCriteriaDto (the D-17 structured questionnaire) + CriteriaWeightsDto + SaveCriteriaDto
- `src/lenders/lenders.repository.ts` - OwnedRepository-based org-scoped findOwnedLender / listForOrgLenders / createLender / setStatus
- `src/lenders/lender-criteria.service.ts` - saveCriteria (new-row-per-edit), getActiveCriteria (latest by effectiveAt), getCriteriaHistory (org-scoped, oldest-first); DEFAULT_WEIGHTS
- `src/lenders/lenders.controller.ts` - the 7 routes; admin-gated mutations; null -> 403; audited
- `src/lenders/lenders.module.ts` - wires + exports repository/criteria service for 10-11
- `src/app.module.ts` - registered LendersModule
- `test/lenders.e2e-spec.ts` - 11 tests (CRUD, admin gating, criteria validation, cross-org)
- `test/criteria-versioning.e2e-spec.ts` - 5 tests (v1->v2 retention, active=latest, history, rep/cross-org 403)

## The 10-11 contract (criteria shape the matching engine consumes)

The matching engine reads these off the active `LenderCriteriaVersion.criteria` Json (knockout-then-fit):

| Field | Type | Matching role |
|-------|------|---------------|
| `minMonthlyRevenue` | int >= 0 | knockout (deal revenue below -> disqualify) + fit |
| `minTimeInBusinessMonths` | int 0..1200 | knockout + fit |
| `ficoFloor` | int 0..850 (0 = no requirement) | knockout + fit |
| `restrictedIndustries` | string[] of 2-6 digit NAICS | knockout (deal NAICS match -> disqualify) |
| `restrictedStates` | string[] of US state/territory codes | knockout (deal state match -> disqualify) |
| `maxExistingPositions` | int 0..100 | knockout (detected positions exceed -> disqualify) + fit |
| `positionAppetite` | 1 \| 2 \| 3 | which advance position the lender takes |
| `maxNegativeDays` | int 0..366 | knockout/fit |
| `nsfTolerance` | int 0..1000 | knockout/fit |
| `advanceSizeMin` / `advanceSizeMax` | int >= 0 | requested-amount range gate |
| `minAverageDailyBalance` | int >= 0 | knockout + fit |

Plus `weights` (per-lender fit knobs, D-13). `MatchResult.criteriaVersionId` (10-11) pins the exact version scored against (dispute reproducibility, req 10).

## Decisions Made

See `key-decisions` in frontmatter. In brief: read-open/write-admin split; default fit weights persisted per version; closed-set validation for states + NAICS; simple max-then-create versioning at A1 scale (concurrency hardening deferred to Ph11).

## Deviations from Plan

None - plan executed exactly as written. No bugs found, no missing critical functionality, no blocking issues. No new dependencies (reused the existing class-validator / class-transformer already in `@sus/api`), so the root `pnpm-lock.yaml` is byte-for-byte unchanged.

## TDD Gate Compliance

- **Task 1:** Full RED -> GREEN cycle. RED commit `d043457` (11/11 e2e failing with 404 — routes not wired). GREEN commit `09c0294` (11/11 pass).
- **Task 2:** The versioning SERVICE (`LenderCriteriaService.saveCriteria` + reads) was authored in Task 1's GREEN gate because Task 1's "persists version 1" test exercises the `PUT /lenders/:id/criteria` route, which depends on it. Consequently Task 2's versioning e2e (`393fe3b`) passed on first run rather than failing first. This is a legitimate "feature already exists from a shared prior task" case (per the fail-fast rule, investigated and confirmed the test genuinely exercises v1->v2 retention, active=latest, history ordering, and admin/org gating — it is not a mis-targeted test). Task 2's commit is therefore a `test(...)` commit that proves and locks the versioning behavior. A `test(...)` and `feat(...)` commit both exist for the plan's feature.

## Issues Encountered

- The Prisma client was not generated in `node_modules/.prisma/client` at executor start; ran `pnpm exec prisma generate` (no lockfile impact) before the e2e compile. Schema was already migrated on :5434 (`migrate status` clean) — the `lender` and `lender_criteria_version` tables existed empty.

## Verification

- **Lenders e2e:** 11/11 pass (admin create -> active, rep POST/PATCH -> 403, pause/reactivate, full criteria -> version 1, invalid positionAppetite/negative-revenue/bad-state -> 422, cross-org GET/PATCH -> 403).
- **Criteria-versioning e2e:** 5/5 pass (v1 -> v2 with v1 retained immutable, active = v2, history = [v1, v2], default weights present, rep PUT -> 403, cross-tenant write/read/history -> 403).
- **Full e2e suite:** 8 suites / 46 tests pass (no regression to prior waves). **Unit:** 2 suites / 12 tests pass.
- **Row-leak check:** zero `lender` and zero `lender_criteria_version` rows remain after every run (afterAll cleanup scoped to the two seed orgs). No addition to the 10-05 shared-DB pollution.
- **Root lockfile:** `pnpm-lock.yaml` blob `054afc833ce724e54e7698483410925c124804b6` unchanged baseline -> current.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- 10-11 matching engine can read the active criteria version + per-lender weights via the exported `LenderCriteriaService` / `LendersRepository` (or directly off `LenderCriteriaVersion`), and pin `criteriaVersionId` on each `MatchResult` for dispute reproducibility.
- The shareable broker->lender link stays deferred to Phase 11 (D-18) — not built here.
- The optional AI-PDF-parse criteria-sheet refinement (10-17) remains out of the spine and must stay within the no-external-LLM lock.

## Self-Check: PASSED

All 8 created source/test files + the SUMMARY exist on disk; all 3 task commits (`d043457`, `09c0294`, `393fe3b`) present in git log.

---
*Phase: 10-mca-parser*
*Completed: 2026-06-12*
