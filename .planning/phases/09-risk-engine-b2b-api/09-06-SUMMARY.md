---
phase: 09-risk-engine-b2b-api
plan: 06
subsystem: underwrite
tags: [mode-a, raw-holdings, eligibility-adapter, risk-input-adapter, decision-status, floor, metering-wiring, d-18, d-29, safe-errors, owasp-api3, owasp-api8]

# Dependency graph
requires:
  - phase: 09-02
    provides: "@23-street/risk-core pure engine — runRiskCompute + classifyHoldings + evaluateEligibility + REASON_CODES/SEVERITY_BY_CODE"
  - phase: 09-04
    provides: "FIELD_TIERS serialize(report, tier) — tier-minimized report shape; reason_codes full-tier-only (D-29)"
  - phase: 09-05
    provides: "ReportsRepository.create({accountId,env,subjectRef,schemaVersion,decisionStatus,aprTier,aprBps?,creditLimit,ltv?,reasonCodes,inputsSummary?,computedAt}) + AuditService.record(six-field)"
  - phase: 09-07
    provides: "MeteringService.increment(MeterEvent) + MeteringModule — the once-per-request shadow meter"
provides:
  - "UnderwriteService.underwriteModeA(dto, principal, sourceIP?) — Mode-A sync underwrite; SHARED persistAndMeter tail (Modes B/C Plan 09 + bulk Plan 10 MUST reuse it -> once-per-underwrite audit+meter invariant on every path)"
  - "EligibilityAdapter.toEligibility(dto) — stateless DTO -> Plaid-shape -> classifyHoldings + evaluateEligibility, fail-closed, NO D-07 grace (Pitfall 7)"
  - "RiskInputAdapter.toComputeInput(dto) — stateless DTO -> RiskComputeInput; self-reported vol or DEFAULT_VOL (0.30); cash-equivalent -> cashValue"
  - "ModeARequestDto + PositionDto + OptionContractDto + FixedIncomeDto — class-validator DTO mirroring the engine + 5.1a eligibility shape; positions cap + opaque subject_ref charset"
  - "AllExceptionsFilter — global @Catch() ExceptionFilter -> sanitized {error,code,message}; no stack/internal-id/original-message leak"
  - "POST /v1/underwrite (sync Mode A) controller; /v1/underwrite/bulk seam noted for Plan 10"
  - "tsconfig.build.json + tsconfig.spec.json — build excludes specs; typecheck covers src+test without the rootDir build-constraint"
affects: [09-08, 09-09, 09-10, 09-11]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Stateless B2B adapters build Plaid-shaped inputs DIRECTLY from the request DTO (no DB read) and reuse the SHARED @23-street/risk-core pure functions — eligibility + compute from one payload"
    - "Fail-closed eligibility: classify+gate in try/catch -> classifier_error (hard_reject) logging structural counts only, never raw holdings (T-09-24)"
    - "Shared persist+audit+meter tail: every underwrite path (approved/denied/classifier_error) routes through persistAndMeter so the once-per-underwrite audit (Req 9) + meter (Req 11) invariant holds for future modes"
    - "Stateless Mode-A deliberately OMITS the D-07 grace (Pitfall 7): a lone-leg/naked-short hard_reject denies directly; the grace 'pending' outcome must never surface on the B2B API"
    - "Global safe-error filter: HttpException -> status + stable machine code + safe message; non-HttpException -> 500 + correlationId, full error logged server-side only (never in body)"
    - "Cross-package type import via the package's built dist/*.d.ts (not src) so a consuming Nest package builds without dragging the dependency source under the wrong rootDir (mirrors apps/api)"

key-files:
  created:
    - "4. Code/b2b-api/backend/src/underwrite/dto/mode-a.dto.ts"
    - "4. Code/b2b-api/backend/src/underwrite/eligibility.adapter.ts"
    - "4. Code/b2b-api/backend/src/underwrite/risk-input.adapter.ts"
    - "4. Code/b2b-api/backend/src/underwrite/eligibility.adapter.spec.ts"
    - "4. Code/b2b-api/backend/src/underwrite/underwrite.service.ts"
    - "4. Code/b2b-api/backend/src/underwrite/underwrite.controller.ts"
    - "4. Code/b2b-api/backend/src/underwrite/underwrite.module.ts"
    - "4. Code/b2b-api/backend/src/underwrite/underwrite.service.spec.ts"
    - "4. Code/b2b-api/backend/src/common/all-exceptions.filter.ts"
    - "4. Code/b2b-api/backend/src/common/all-exceptions.filter.spec.ts"
    - "4. Code/b2b-api/backend/tsconfig.build.json"
    - "4. Code/b2b-api/backend/tsconfig.spec.json"
  modified:
    - "4. Code/b2b-api/backend/src/main.ts (global filter + ValidationPipe + body-size limit)"
    - "4. Code/b2b-api/backend/src/app.module.ts (deferral note — feature modules wired in Plan 08)"
    - "4. Code/b2b-api/backend/tsconfig.json (@23-street/risk-core path -> dist)"
    - "4. Code/b2b-api/backend/package.json (typecheck -> tsconfig.spec.json)"
    - "4. Code/b2b-api/backend/src/underwrite/underwrite.modes.spec.ts (Wave-0 anchor, Mode-A GREEN)"
    - "4. Code/b2b-api/backend/src/common/safe-errors.spec.ts (Wave-0 anchor, GREEN)"

key-decisions:
  - "Mode A -> apr_tier 'unconnected_30pct' / apr_bps 3000 (self-reported provenance, D-18); Modes B/C map to connected_12pct in Plan 09"
  - "decision_status='denied' when eligibility != 'eligible' (hard_reject/soft_demote/classifier_error/pending) OR computed creditLim < UNDERWRITE_CREDIT_FLOOR_USD (default 0); else 'approved'"
  - "ltv from compute.credit.adjustedLTV; creditLimit from compute.credit.creditLim (computeBlendedCredit, no re-implementation)"
  - "inputs_summary = {positionCount, totalValue} ONLY — dto.positions raw portfolio is NEVER persisted (Req 8)"
  - "UnderwriteModule does NOT import AuthModule and is NOT yet added to AppModule — Plan 08 owns the app-graph assembly + API_KEY_REPO binding + global APP_GUARD ordering"

patterns-established:
  - "persistAndMeter is the single tail every mode must reuse — the once-per-underwrite audit+meter contract is enforced structurally, not per-call-site"
  - "Self-reported Mode-A vol: a position may supply `vol`; otherwise DEFAULT_VOL (0.30). Live market-data sourcing is out of v1 Mode-A scope (Modes B/C source real vol)"

requirements-completed: ["Req 1", "Req 2", "Req 8", "Req 11", "Req 14", "D-17", "D-18", "D-29"]

# Metrics
duration: 16min
completed: 2026-06-03
---

# Phase 09 Plan 06: Mode-A Raw-Holdings Synchronous Underwrite + Safe-Error Filter Summary

**The core product surface: POST /v1/underwrite (Mode A, sync) — a class-validator DTO mirroring the engine + 5.1a eligibility shape feeds stateless adapters that reuse the shared @23-street/risk-core pure functions (eligibility classifier/gate + runRiskCompute), derive decision_status (hard_reject OR limit<floor -> denied, else approved), persist a report with NO raw input, audit once and meter once on every path, serialize to the caller's tier, and stamp the D-29 ECOA wrinkle on the denied path — all behind a global safe-error filter that never leaks a stack trace or internal id.**

## Performance

- **Duration:** ~16 min
- **Started:** 2026-06-03T16:01:57Z (Wed Jun 3, 12:01 PM EDT)
- **Completed:** 2026-06-03T16:17:31Z (Wed Jun 3, 12:17 PM EDT)
- **Tasks:** 3 (all TDD)
- **Files:** 12 created + 6 modified

## Accomplishments

- **Task 1 — DTO + stateless adapters:** `ModeARequestDto` (+ `PositionDto`/`OptionContractDto`/`FixedIncomeDto`) is a class-validator DTO mirroring the eligibility.service.ts:169-188 5.1a field set (subtype, option_contract, fixed_income, MIC, CFI, is_cash_equivalent) with `@ArrayMaxSize(UNDERWRITE_MAX_POSITIONS)` and an opaque charset-constrained `subject_ref` (never PII). `EligibilityAdapter.toEligibility` builds Plaid `Holding[]`/`Security[]`/`AccountBase[]` directly from the DTO and calls the SHARED `classifyHoldings` + `evaluateEligibility` from `@23-street/risk-core`, fail-closed to `classifier_error` (logging counts only). The D-07 grace is DELIBERATELY OMITTED (Pitfall 7) — the grep gate proves no `PrismaService`/`portfolioHolding`/`eligibilityEvaluation`/`pending_classification` surface. `RiskInputAdapter.toComputeInput` maps the DTO to `RiskComputeInput` (self-reported vol or `DEFAULT_VOL=0.30`; cash-equivalents -> cashValue). The naked-short-call fixture resolves to a direct `hard_reject` (`naked_short_call`).
- **Task 2 — underwrite service + controller + module:** `underwriteModeA` runs eligibility -> (if not eligible) denial / (else) `runRiskCompute` -> `creditLim`; `decision_status='denied'` on `creditLim < UNDERWRITE_CREDIT_FLOOR_USD` else `'approved'`; always `apr_tier='unconnected_30pct'`, `apr_bps=3000` (D-18). The SHARED `persistAndMeter` tail persists via `ReportsRepository.create` with `inputs_summary={positionCount,totalValue}` (NEVER the raw positions, Req 8), writes exactly one audit row (Req 9) and calls `metering.increment({...isUnderwrite:true})` exactly once on EVERY path (Req 11), then `serialize(report, principal.outputTier)`. The literal `D-29` ECOA wrinkle comment sits on the denied path. `POST /v1/underwrite` controller reads the guard-attached principal; the bulk path is a documented Plan-10 seam.
- **Task 3 — global safe-error filter:** `AllExceptionsFilter` (`@Catch()`) maps `HttpException` -> its status + a stable machine `code` (`forbidden`/`validation_failed`/`rate_limited`/`internal_error`/...) + a safe message; a non-`HttpException` -> `500 {error,code:'internal_error',message,correlationId}` with the full error logged server-side only — never the stack/original-message/internal-id in the body. Registered globally in `main.ts` alongside a `ValidationPipe` (422, whitelist, transform) and a JSON body-size cap (`UNDERWRITE_MAX_BODY_BYTES`, 256KB -> 413).

## Task Commits

1. **Task 1: Mode-A DTO + stateless eligibility/risk-input adapters** — `fe2546b` (feat)
2. **Task 2: Mode-A sync underwrite service + controller + module** — `016af23` (feat)
3. **Task 3: global safe-error filter + ValidationPipe + body limit; risk-core build-path fix** — `aeb001f` (feat)

_TDD: each task's spec + the turned-GREEN Wave-0 anchors were committed alongside the GREEN implementation (the RED stubs pre-existed from Plan 01 Task 3)._

## UnderwriteService.underwriteModeA signature (for Plans 09/10)

```ts
underwriteModeA(dto: ModeARequestDto, principal: ApiKeyPrincipal, sourceIP?: string): Promise<TieredReport>
```

Modes B/C (Plan 09, Plaid-verified provenance -> `connected_12pct`) and the bulk async variant (Plan 10) **MUST reuse the shared `persistAndMeter` tail** so the once-per-underwrite audit (Req 9) + metering (Req 11) invariant and the no-raw-input promise (Req 8) hold on every mode path. If a new mode path is added it MUST route through `persistAndMeter`.

## Decisions Made

- **`@23-street/risk-core` tsconfig path -> `dist/*.d.ts`** (was `src`). This plan is the FIRST to import `@23-street/risk-core` into the b2b backend's compiled `src`; the old `src` mapping dragged the dependency source under the b2b `rootDir`, breaking `nest build`. Pointing at the built `dist` `.d.ts` (exactly as `apps/api/tsconfig.json` does) fixes it. Jest's own `moduleNameMapper` still resolves to `src` so tests run against source.
- **`tsconfig.build.json` (build, excludes specs/test) + `tsconfig.spec.json` (typecheck, rootDir `.`, includes src+test).** The plan's test-map places `eligibility.adapter.spec.ts`/`underwrite.service.spec.ts` in `src/underwrite/`, and they import the shared `test/fixtures`. `nest build` (which compiles `src`) must not include specs; whole-program typecheck must not enforce the rootDir build-constraint on the cross-dir fixture import. Two small dedicated configs resolve both cleanly.
- **UnderwriteModule deferred from AppModule; AuthModule not imported.** The controller reads the guard-attached principal via `@Req()` (type-only principal import) and injects nothing from AuthModule. AuthModule's `ApiKeyRegistry` depends on the Plan-08 `API_KEY_REPO` provider, so assembling the feature modules into the AppModule graph before Plan 08 breaks the smoke compile. Plan 08 owns the app-graph assembly + APP_GUARD ordering.

## Deviations from Plan

**Auto-fixed (Rule 3 — blocking issues; no architectural change, no user permission needed):**

**1. [Rule 3 - Blocking] `@23-street/risk-core` build path broke `nest build`**
- **Found during:** Task 3 (first build after importing risk-core into src).
- **Issue:** `tsconfig.json` mapped `@23-street/risk-core` to `../../../packages/risk-core/src`, pulling the dependency source under the b2b `rootDir: src` -> `nest build` failed with TS6059.
- **Fix:** Re-pointed the path to `dist/*.d.ts` (matches `apps/api`). Also added `tsconfig.build.json` (excludes specs/test) and `tsconfig.spec.json` (typecheck src+test without rootDir constraint); `typecheck` script -> `tsconfig.spec.json`.
- **Files:** `tsconfig.json`, `tsconfig.build.json` (new), `tsconfig.spec.json` (new), `package.json`.
- **Commit:** `aeb001f`.

**2. [Rule 3 - Blocking] AppModule smoke compile broke when wiring UnderwriteModule**
- **Found during:** Task 2/3 (full suite run).
- **Issue:** Adding `UnderwriteModule` to `AppModule` cascaded `ReportsModule -> AuthModule -> ApiKeyRegistry -> API_KEY_REPO` (unbound until Plan 08), failing `app.module.spec`.
- **Fix:** Reverted the AppModule import (left a deferral note) and removed `AuthModule` from UnderwriteModule's imports (the controller reads the guard-attached principal, injects nothing from AuthModule). Plan 08 assembles the app graph + binds `API_KEY_REPO`.
- **Files:** `app.module.ts`, `underwrite/underwrite.module.ts`.
- **Commit:** `aeb001f`.

**3. [Rule 3 - Blocking] Stray compiled artifacts in `packages/risk-core/src` + `test/fixtures`**
- **Found during:** Task 3 (git status after the first build with the old path).
- **Issue:** The old `src`-pointed build emitted `.js`/`.d.ts`/`.js.map` into the risk-core source tree + fixtures (untracked).
- **Fix:** Removed the generated outputs (kept all `.ts`). With the path now -> `dist`, rebuilding no longer re-emits into `src` (verified). Used targeted `find ... -delete`, NOT `git clean`.
- **Commit:** N/A (untracked files; never entered git history).

_No Rule 4 (architectural) decisions. No Rule 1/2 bugs/missing-functionality beyond the blocking build fixes above._

## Threat Surface

All seven threat-register mitigations applied:

- **T-09-20** (portfolio input tampering) — class-validator DTO + `@ArrayMaxSize` positions cap -> 422.
- **T-09-21** (oversize sync DoS) — `UNDERWRITE_MAX_POSITIONS` (422) + JSON body-size cap `UNDERWRITE_MAX_BODY_BYTES` (413).
- **T-09-22** (stack/internal-id leak) — global `AllExceptionsFilter` -> sanitized `{error,code,message}`; spec asserts no stack/original-message/internal-id in body.
- **T-09-23** (raw input persistence) — `inputs_summary={positionCount,totalValue}` only; grep gate + spec assert no raw positions persisted.
- **T-09-24** (classifier crash leaking internals) — fail-closed to `classifier_error`, logs counts only, generic denial.
- **T-09-25** (unaudited/unmetered underwrite) — exactly one audit row + one `metering.increment` per underwrite (shared tail; spec asserts once-per-path).
- **T-09-34** (reason_codes exposure tier / ECOA) — reason_codes persisted but full-tier-only via the FIELD_TIERS serializer; literal `D-29` ECOA wrinkle comment on the denied path.

No new security surface beyond the threat register. No stubs.

## User Setup Required

None — the underwrite service is unit-tested against repository/audit/metering doubles. Env knobs (`UNDERWRITE_CREDIT_FLOOR_USD` default 0, `UNDERWRITE_MAX_POSITIONS` default 100, `UNDERWRITE_MAX_BODY_BYTES` default 256KB) have working defaults. Live wiring (global ApiKeyGuard + `API_KEY_REPO` + AppModule assembly + Prisma migration) is the Plan-08 work.

## Next Phase Readiness

- **Plan 08 (app wiring):** import `UnderwriteModule` (+ ReportsModule + AuthModule) into AppModule, bind `API_KEY_REPO`, register `ApiKeyGuard` then `ApiKeyThrottlerGuard` as ordered APP_GUARDs, apply the Prisma migration. The `app.module.ts` carries a note marking this deferral.
- **Plan 09 (Modes B/C):** add Plaid Hosted-Link (B) + delegated (C) endpoints that produce the same eligibility/compute inputs and call `underwriteModeA`'s shared `persistAndMeter` tail with `apr_tier='connected_12pct'`.
- **Plan 10 (bulk async):** the `POST /v1/underwrite/bulk` seam is documented in the controller; the async path must also route through `persistAndMeter`.
- **Plan 11 (OpenAPI):** decorate `POST /v1/underwrite` + inject `buildAllTierSchemas()`. Plan 11 also touches `main.ts` (swagger bootstrap) — coordinate with the filter/pipe/body-limit registration added here.

## Test Results

- `pnpm --filter @23-street/b2b-api-backend test eligibility.adapter` -> 6 passed.
- `pnpm --filter @23-street/b2b-api-backend test underwrite.service` -> 4 passed.
- `pnpm --filter @23-street/b2b-api-backend test all-exceptions.filter safe-errors` -> 6 passed.
- `pnpm --filter @23-street/b2b-api-backend test underwrite.modes` -> 2 passed + 1 todo (Modes B/C, Plan 09).
- **Full b2b backend suite: 23 suites passed, 105 passed + 5 todo, 0 failed.**
- `nest build` clean; `tsc --noEmit -p tsconfig.spec.json` clean.
- Gates: eligibility-adapter (reuse pure fns, no grace/DB) ✅; underwrite (unconnected_30pct, `.increment(`, `D-29`, no raw positions, MeteringModule) ✅; safe-error filter (`@Catch`/`ExceptionFilter`, registered globally) ✅.

## Self-Check: PASSED
