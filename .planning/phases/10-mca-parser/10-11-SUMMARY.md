---
phase: 10-mca-parser
plan: 11
subsystem: api
tags: [nestjs, prisma, matching-engine, fit-score, knockouts, dup-guard, mca, determinism, affinity, scoring-config]

# Dependency graph
requires:
  - phase: 10-10
    provides: "LenderCriteriaService (getActiveCriteria + versionId), LenderCriteriaDto / CriteriaWeightsDto, per-lender weights persisted on each criteria version, Lender CRUD + admin-gated mutations"
  - phase: 10-04
    provides: "JwtAuthGuard + RolesGuard (@Roles('admin')), OwnedRepository (orgId-in-WHERE) + notFoundOrForbidden, AuditService.record, CurrentUser principal"
  - phase: 10-02
    provides: "Prisma Lender / LenderCriteriaVersion / MatchRun / MatchResult / SendRecord / ScrubMetric / DetectedPosition models"
  - phase: 10-08
    provides: "worker-written ScrubMetric rows (true_revenue / average_daily_balance / negative_days / nsf_count) the matching engine scores from"
provides:
  - "Stage-1 binary knockouts with plain-English reasons (knockouts.ts)"
  - "Stage-2 deterministic 0-100 weighted-headroom fit score with per-criterion contributions (fit-score.ts)"
  - "Positive-only broker<->lender AFFINITY bonus (Lender.affinity none/preferred/strong -> +0/+5/+10, capped at 100, never lowers)"
  - "scoring.config.ts — the SINGLE SOURCE OF TRUTH for the weights + affinity/normalization knobs, read by BOTH the matching engine and the 10-10 questionnaire defaults"
  - "Matching orchestration (knockout->score, MatchRun + MatchResult pinning criteriaVersionId) + duplicate-submission guard (in-window lender locked with unlock date)"
  - "10-FIT-SCORE-FORMULA.md — the documented + USER-LOCKED formula (D-14)"
affects: [10-13 review/send (re-checks dup-guard; renders fit score + reasons), 10-14 multi-offer comparison, frontend match UI]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Knockout-then-score two-stage matching (RESEARCH Pattern 4): hard binary gates then a soft headroom score"
    - "Single-source-of-truth scoring config: one module exports every tunable; both the engine and the questionnaire defaults import it; a deep-equal test guards re-duplication"
    - "Positive-only additive bonus (vs a co-averaged term) so a signal can only ever HELP a score — round(min(100, base + bonus)) with a single rounding for determinism"
    - "Deterministic explainable scoring: pure ratio arithmetic, no randomness/time, one Math.round; per-criterion contributions + a distinct affinity row for req-13 explainability"

key-files:
  created:
    - "underwriting-system/code/api/src/matching/knockouts.ts"
    - "underwriting-system/code/api/src/matching/fit-score.ts"
    - "underwriting-system/code/api/src/matching/scoring.config.ts"
    - "underwriting-system/code/api/src/matching/matching.service.ts"
    - "underwriting-system/code/api/src/matching/dup-guard.service.ts"
    - "underwriting-system/code/api/src/matching/matching.controller.ts"
    - "underwriting-system/code/api/src/matching/matching.module.ts"
    - "underwriting-system/code/api/src/matching/types.ts"
    - "underwriting-system/code/api/test/knockouts.spec.ts"
    - "underwriting-system/code/api/test/fit-score.spec.ts"
    - "underwriting-system/code/api/test/scoring-config.spec.ts"
    - "underwriting-system/code/api/test/dup-guard.e2e-spec.ts"
    - ".planning/phases/10-mca-parser/10-FIT-SCORE-FORMULA.md"
    - "underwriting-system/code/api/prisma/migrations/20260612210600_add_lender_affinity/migration.sql"
  modified:
    - "underwriting-system/code/api/prisma/schema.prisma"
    - "underwriting-system/code/api/src/lenders/lender-criteria.service.ts"
    - "underwriting-system/code/api/src/lenders/dto/create-lender.dto.ts"
    - "underwriting-system/code/api/src/lenders/lenders.repository.ts"
    - "underwriting-system/code/api/src/lenders/lenders.controller.ts"
    - "underwriting-system/code/api/test/lenders.e2e-spec.ts"

key-decisions:
  - "D-14 user-approved (2026-06-12) with two changes then LOCK: (1) affinity folded in, (2) single source of truth for the weights"
  - "Affinity = a positive-only additive BONUS, NOT a co-averaged sixth term — averaging a 0.5 'preferred' relationship into a strong merchant's mean could LOWER its score (72->70); a relationship must only ever help, so bonus >=0 and capped at 100"
  - "Lender.affinity (String @default('none'); none|preferred|strong) is the affinity source (D-13: affinity is part of the lender profile); Prisma owns the DDL (D-08)"
  - "scoring.config.ts is the SoT: DEFAULT_WEIGHTS + AFFINITY_TIER_HEADROOM + AFFINITY_MAX_BONUS_POINTS(10) + HEADROOM_FLOOR_MULTIPLE(2) + FICO_MAX(850); fit-score.ts re-exports DEFAULT_FIT_WEIGHTS from it and lender-criteria.service.ts's resolveDefaultWeights() returns the same object; the local DEFAULT_WEIGHTS copy was deleted"
  - "The lender table is NOT worker-touched, so the SQLAlchemy mirror does not model it; the D-08 drift guard (__tablename__ <-> @@map, count==19) is unaffected by an additive column and stays green"

patterns-established:
  - "Single-source-of-truth scoring config with a deep-equal regression guard against re-duplication"
  - "Positive-only capped bonus pattern for an optional signal that must never lower a score"

requirements-completed: ["Req 10"]

# Metrics
duration: 23min
completed: 2026-06-12
---

# Phase 10 Plan 11: Matching Engine Summary

**Deterministic knockout-then-headroom 0-100 fit score with a positive-only broker<->lender affinity bonus, criteria-version-pinned match persistence, and a duplicate-submission guard — formula USER-LOCKED (D-14) with a single-source-of-truth scoring config.**

## Performance

- **Duration:** ~23 min (revision/continuation session; Tasks 1-3 in the prior session)
- **Started (revision):** 2026-06-12T21:05:44Z
- **Completed:** 2026-06-12T21:15:51Z
- **Tasks:** 4 (Tasks 1-3 prior; Task 4 = the D-14 checkpoint, applied + locked this session)
- **Files modified (whole plan):** 20 source/test/doc files + 1 migration

## Accomplishments

- **Stage-1 knockouts** (`knockouts.ts`): one binary check per hard criterion, each breach a plain-English reason matching the design-prompt ("Monthly revenue below $75k minimum", "Restricted industry: food service", "Max positions exceeded: N existing"); pure + deterministic. (Task 1, prior session)
- **Stage-2 fit score** (`fit-score.ts`): a deterministic 0-100 weighted-headroom score over five soft axes (revenue/TIB/FICO/positions/ADB) with per-criterion contributions; "2x the floor = full headroom" cap, FICO band, position allowance-countdown; a single `Math.round` for determinism. (Task 2, prior session)
- **Affinity bonus (D-14 revision, this session):** the broker<->lender relationship (`Lender.affinity`) added as a POSITIVE-ONLY additive bonus — `none/preferred/strong -> +0/+5/+10` via `AFFINITY_MAX_BONUS_POINTS=10`, applied as `round(min(100, base + bonus))`. It never lowers a score and is capped at 100; a distinct `{criterion:'affinity', tier, bonusPoints}` row makes it explainable (req 13).
- **Single source of truth (D-14 revision, this session):** `scoring.config.ts` now owns every knob; `fit-score.ts` re-exports `DEFAULT_FIT_WEIGHTS` from it and `lender-criteria.service.ts` reads `DEFAULT_WEIGHTS` from it (the local copy deleted). `test/scoring-config.spec.ts` asserts both call sites deep-equal the config — editing the weights is now a one-place change.
- **Matching orchestration + dup-guard** (`matching.service.ts` / `dup-guard.service.ts`): knockout->score per active lender, MatchRun + per-lender MatchResult pinning `criteriaVersionId` (dispute reproducibility, T-10-49); an in-window lender flagged locked with its unlock date (T-10-51); org-scoped (T-10-52). (Task 3, prior session; wired to read affinity this session)
- **Formula doc LOCKED:** `10-FIT-SCORE-FORMULA.md` updated with the affinity + SoT sections, a 72/77/82 worked example, and Status flipped PROPOSED -> **LOCKED (USER-APPROVED 2026-06-12 with affinity + SoT)**.

## Task Commits

1. **Task 1: Stage-1 knockouts** — `79715d5` (test RED) -> `30b2fbb` (feat GREEN) [prior session]
2. **Task 2: fit score + formula doc** — `63adfef` (test RED) -> `ac3da91` (feat GREEN) [prior session]
3. **Task 3: matching orchestration + dup-guard** — `1c1d85d` (test RED e2e) -> `397cbf3` (feat GREEN) [prior session]
4. **Task 4: D-14 user review -> apply + lock (this session):**
   - `29c3d00` (feat) — Lender.affinity column + migration `20260612210600_add_lender_affinity`
   - `a3d70b7` (test RED) — failing affinity-bonus + single-source-of-truth specs
   - `bd98fed` (feat GREEN) — affinity bonus + scoring.config SoT + lender-criteria refactor + e2e + doc LOCK

**Plan metadata:** committed separately with this SUMMARY.

## Files Created/Modified (this revision session)

- `src/matching/scoring.config.ts` (created) — the SoT: DEFAULT_WEIGHTS, AFFINITY_TIER_HEADROOM, AFFINITY_MAX_BONUS_POINTS, HEADROOM_FLOOR_MULTIPLE, FICO_MAX, AffinityTier/AFFINITY_TIERS.
- `src/matching/fit-score.ts` — affinity bonus + capped single-round final score; all knobs imported from scoring.config; DEFAULT_FIT_WEIGHTS re-exported.
- `src/matching/types.ts` — AffinityContribution row + union FitScoreResult.contributions.
- `src/matching/matching.service.ts` — reads + normalizes Lender.affinity, passes it to fitScore.
- `src/lenders/lender-criteria.service.ts` — DEFAULT_WEIGHTS now imported from scoring.config; resolveDefaultWeights() exported.
- `src/lenders/dto/create-lender.dto.ts` — optional affinity @IsIn(none|preferred|strong) on create + PATCH; status made optional on PATCH.
- `src/lenders/lenders.repository.ts` — createLender + updateLender carry affinity.
- `src/lenders/lenders.controller.ts` — affinity threaded through create + PATCH; audit records affinity-<tier> on an affinity-only change.
- `prisma/schema.prisma` + `prisma/migrations/20260612210600_add_lender_affinity/migration.sql` — Lender.affinity String @default('none').
- `test/fit-score.spec.ts` — affinity cases (strong 72->82, preferred 72->77, none 72, cap at 100, deterministic, distinct affinity row, omitted=none).
- `test/scoring-config.spec.ts` (created) — SoT linkage guard.
- `test/dup-guard.e2e-spec.ts` — strong outranks none on the same deal (+10, re-run identical, affinity row shown).
- `test/lenders.e2e-spec.ts` — affinity default/set-on-create/PATCH/422-on-bad-tier.

## Decisions Made

- **Affinity as a bonus, not an axis** (rationale above) — preserves the "never lowers a strong merchant" property the orchestrator/user required.
- **SoT config module** with a deep-equal regression test as the guard against the weight duplication silently returning.
- **No SQLAlchemy mirror change for Lender.affinity** — the `lender` table is not worker-touched (the worker reads scrub/positions/deals, never lenders), so the mirror correctly does not model it and the additive column does not drift the D-08 guard. Verified: `test_schema_drift.py` green (4/4).

## Deviations from Plan

The plan's Task 4 was a blocking checkpoint; the user approved CONTINGENT on two changes (affinity + SoT), which this session implemented exactly as the orchestrator specified. Within that:

### Auto-fixed Issues

**1. [Rule 3 - Blocking] SQLAlchemy mirror update was a no-op (and correctly so)**
- **Found during:** Task 4 (affinity column)
- **Issue:** The plan said to "update the hand-kept SQLAlchemy mirror to add the same column" and confirm the drift test passes. On inspection the mirror (`backend/app/db/models.py`) models ONLY worker-touched tables; `lender` is not among them (the worker never reads/writes lenders).
- **Fix:** Left the mirror unchanged (adding a `Lender` model would have been incorrect scope and is not worker-touched); confirmed the D-08 drift guard stays green because it asserts `__tablename__` <-> `@@map` name parity + a 19-table count, neither of which an additive column changes.
- **Files modified:** none (intentional)
- **Verification:** `uv run pytest tests/test_schema_drift.py` -> 4 passed.
- **Committed in:** documented in `29c3d00`'s message.

**2. [Rule 1 - Bug] e2e affinity-ranking criteria maxed the base at 100, hiding the bonus**
- **Found during:** Task 4 (the strong-outranks-none e2e)
- **Issue:** Using `roomyCriteria` for the affinity-ranking test made the seed deal's base 100, so the +10 bonus was capped and `strong > none` failed (both 100).
- **Fix:** Used a `tightButQualifying` criteria (revenue floor 100k / TIB 30mo / ADB 30k) so the base (~59) leaves room for the bonus to be visible while the deal still qualifies.
- **Files modified:** `test/dup-guard.e2e-spec.ts`
- **Verification:** e2e green; strong = none + 10.
- **Committed in:** `bd98fed`.

---

**Total deviations:** 2 (1 blocking-clarified no-op, 1 test-fixture bug). **Impact:** no scope creep; the affinity + SoT design was implemented exactly as the orchestrator specified.

## Issues Encountered

- None beyond the two deviations above.

## Test + Build Status

- **Unit:** 49 passed (was 37; +12 affinity/SoT cases) — `knockouts`, `fit-score`, `scoring-config`, `audit`, `schema`.
- **e2e (SUS DB :5434):** 55 passed (was 53; +2 affinity-ranking + lender-affinity) across 9 suites.
- **Python D-08 drift:** 4 passed.
- **Build:** `pnpm build` clean (nest build, no type errors).
- **Row leak:** ZERO for both seed orgs (`org_aaaa1111`, `org_bbbb2222`) across lender / criteria / matchRun / matchResult / sendRecord / scrubMetric after the e2e run. (Pre-existing ~32 worker-only parse_job rows are tracked debt, out of scope.)

## Known Stubs

None. The matching engine reads live ScrubMetric rows + the active criteria version + Lender.affinity; no hardcoded/placeholder data.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- Matching engine (req 10) is deterministic, explainable, dispute-reproducible, and the formula is LOCKED.
- 10-13 (review/send) can render the fit score + per-criterion contributions + affinity row, and MUST re-check the dup-guard on the send path (the guard re-evaluates "now" on `latest()`).
- Future weight/affinity tuning is a one-place edit in `src/matching/scoring.config.ts` (+ the formula doc).

## Self-Check: PASSED

- Created files verified on disk: scoring.config.ts, fit-score.ts, migration.sql, scoring-config.spec.ts, 10-FIT-SCORE-FORMULA.md, 10-11-SUMMARY.md.
- Revision commits verified in git: `29c3d00` (schema), `a3d70b7` (RED), `bd98fed` (GREEN + lock).

---
*Phase: 10-mca-parser*
*Completed: 2026-06-12*
