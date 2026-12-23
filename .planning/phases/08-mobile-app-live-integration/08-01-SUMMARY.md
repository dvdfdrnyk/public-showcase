---
phase: 08-mobile-app-live-integration
plan: 01
subsystem: testing
tags: [jest, ts-jest, supertest, pg-notify, parity-harness, red-tests, tdd, risk-engine]

# Dependency graph
requires:
  - phase: 06-risk-engine-credit-modeling
    provides: RiskEngineService.assess/findLatest, RiskComputeService, MarketDataService.TickerPayload, beta6-portfolio-fixtures.mjs
  - phase: 5.1-collateral-eligibility-filter
    provides: portfolio.controller exchange/refresh/summary endpoints, eligibility gate
provides:
  - "Parity harness (diffOutputs + runParity) + committed parity-baseline.json — the Express->NestJS engine-lift parity gate"
  - "6 RED test scaffolds (1 listener-order + 5 spec files) covering every net-new Phase 8 behavior lacking an existing test"
  - "Named fixture exports (PORTFOLIO_LIBRARY/LIB_COUNT/transforms) on beta6-portfolio-fixtures.mjs"
affects: [08-02, 08-03, 08-04, 08-06, 08-07, 08-10]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Parity-gate diff harness: diffOutputs(expected, actual, tolerance=1e-6) over flattened numeric records; baseline JSON committed for auditability (T-08-01)"
    - "RED scaffolds reference not-yet-existing modules via guarded require() so the file loads but assertions fail — Nyquist precondition for downstream waves"
    - "ESM main-module guard (import.meta.url === pathToFileURL(process.argv[1]).href) lets a CLI .mjs double as an importable fixture module"

key-files:
  created:
    - "apps/api/tools/parity-harness.mjs"
    - "apps/api/tools/parity-baseline.json"
    - "apps/api/src/risk-engine/__tests__/listener-order.spec.ts"
    - "apps/api/src/risk-engine/__tests__/risk-bus.spec.ts"
    - "apps/api/src/risk-engine/__tests__/apr-flip.spec.ts"
    - "apps/api/src/auth/__tests__/bearer-guard.spec.ts"
    - "apps/api/src/portfolio/__tests__/plaid-cancel.spec.ts"
    - "apps/api/src/market-data/__tests__/massive-adapter.spec.ts"
  modified:
    - "apps/api/tools/beta6-portfolio-fixtures.mjs"

key-decisions:
  - "Parity harness covers the price-deterministic engine-input slice (equity MV, weights, position count, total value); downstream plans widen engineSummary() + baseline to VaR/credit as the lift lands. diffOutputs/tolerance machinery is the stable contract."
  - "Fixtures CLI dispatch guarded behind an ESM main-module check so the harness can import its fixture exports without triggering the CLI usage/exit(2)."
  - "Used pnpm --filter api (real package name) not the plan's --filter @23-street/api (the api package.json name field is 'api')."

patterns-established:
  - "Parity diff harness with committed baseline reference (T-08-01 accept disposition)"
  - "Guarded-require RED scaffold pattern: try/catch require of a not-yet-existing module, assert toBeDefined() + the real-shape assertions"

requirements-completed: [SPEC-Req1, SPEC-Req5, SPEC-Req6, SPEC-Req11, SPEC-Req13, SPEC-Req14]

# Metrics
duration: 5min
completed: 2026-05-29
---

# Phase 8 Plan 01: Wave 0 RED Test Scaffolds Summary

**Parity harness (diffOutputs + runParity over committed baseline) plus 6 RED test scaffolds — listener-attach-order, risk-bus NOTIFY/REST-read with ltv presence, bearer role-scope, APR-flip ltv, Plaid-cancel transactional integrity, and the Massive adapter — every net-new Phase 8 behavior now has a failing test that downstream waves turn GREEN.**

## Performance

- **Duration:** ~5 min
- **Started:** 2026-05-29T04:43:09Z
- **Completed:** 2026-05-29T04:48:04Z
- **Tasks:** 2
- **Files modified:** 9 (8 created, 1 modified)

## Accomplishments

- **Parity gate source built:** `parity-harness.mjs` exposes `diffOutputs(expected, actual, tolerance=1e-6)` + `runParity()`, runs 4 fixed Beta-6 seed presets through a deterministic engine-input derivation, and diffs against a committed `parity-baseline.json`. `node apps/api/tools/parity-harness.mjs` exits 0.
- **6 RED scaffolds, all failing as designed:** running all six matched specs reports `6 failed suites / 17 failed tests / 2 passed` (the 2 passes are the apr-flip tier/bps assertions documenting the already-existing flip mechanic; their ltv assertions still fail RED).
- **Fixtures module made importable:** added named exports to `beta6-portfolio-fixtures.mjs` and guarded its CLI dispatch so the harness can `import` the fixtures without triggering the CLI.
- **Per-task `<verify>` now points at real commands:** every downstream Phase 8 task can reference a real `<automated>` command instead of "MISSING", removing the false-positive risk in phase verification.

## Task Commits

1. **Task 1: Parity harness + listener-order regression scaffold** - `ecba41e` (test)
2. **Task 2: Bus, auth, APR-flip, Plaid-cancel, Massive spec scaffolds (RED)** - `083463c` (test)

**Plan metadata:** (final docs commit — see below)

## Files Created/Modified

- `apps/api/tools/parity-harness.mjs` - Parity gate: `diffOutputs` + `runParity` + `engineSummary`; CLI with `--write`/`--json`; auto-seeds baseline on first run.
- `apps/api/tools/parity-baseline.json` - Express-parity reference for 4 seed presets (preset_1/24/25/26). Dev-only fixture (T-08-01).
- `apps/api/tools/beta6-portfolio-fixtures.mjs` - Added `export { PORTFOLIO_LIBRARY, LIB_COUNT, toSeedPortfolio, toPlaidCustomUser, portValue }`; guarded CLI dispatch behind an ESM main-module check; imported `pathToFileURL`.
- `apps/api/src/risk-engine/__tests__/listener-order.spec.ts` - RED: asserts `risk -> portfolio -> analytics` attach order against the not-yet-lifted `../engine-listeners` module (ported from v1 `listeners.test.js` + `sim.js:204-222`).
- `apps/api/src/risk-engine/__tests__/risk-bus.spec.ts` - RED: `LISTEN risk_updated` NOTIFY observable on a `pg.Client` + `GET /risk/:userId` REST-read; ltv `expect.any(Number)`/not-null for connected, `toBeNull` for unconnected.
- `apps/api/src/auth/__tests__/bearer-guard.spec.ts` - RED: `cardholder` own-scope (403 cross-user) vs `devops` all-scope against the not-yet-existing `../bearer-auth.guard`.
- `apps/api/src/risk-engine/__tests__/apr-flip.spec.ts` - RED: `unconnected_30pct`/3000 -> `connected_12pct`/1200 + verdict `ltv` field.
- `apps/api/src/portfolio/__tests__/plaid-cancel.spec.ts` - RED: cancelled/failed exchange leaves no `plaidItem` + no partial `riskAssessment` row.
- `apps/api/src/market-data/__tests__/massive-adapter.spec.ts` - RED: `MassiveMarketDataService.getTicker` produces a `TickerPayload` (`drift`/`vol`/`lastClose`/`logReturns`) from Polygon-shape `{results:[{c,t}]}` bars.

## Decisions Made

- **Parity scope:** the harness covers the price-deterministic engine-input slice (equity MV, per-position weights, position count, total value) — the inputs independent of the live Yahoo fetch that the lift must preserve byte-for-byte. The `diffOutputs`/tolerance machinery is the stable contract; downstream plans widen `engineSummary()` + the baseline to cover VaR/credit/haircut as the NestJS lift lands. This keeps Wave 0 deterministic (no network, no NestJS build) while delivering a real, runnable parity gate today.
- **Fixture import vs CLI:** `beta6-portfolio-fixtures.mjs` was a CLI-only script. Rather than duplicate the 26-entry library, added named exports and guarded the CLI dispatch behind `import.meta.url === pathToFileURL(process.argv[1]).href` so importing it for fixtures does not print usage / `process.exit(2)`. Honors the plan's `key_link` (`import fixtures` via `beta6-portfolio-fixtures` pattern).

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Corrected pnpm filter from `@23-street/api` to `api`**
- **Found during:** Task 1 (running the listener-order verify command)
- **Issue:** The plan's `<verify>`/`<verification>` use `pnpm --filter @23-street/api test`, but `apps/api/package.json` declares `"name": "api"` (not `@23-street/api`). The filter would match no package and skip the tests, silently masking RED status.
- **Fix:** Ran the test commands with `pnpm --filter api test -- <pattern>`. No code change required; the spec files and harness are unaffected.
- **Files modified:** none (command-level only)
- **Verification:** `pnpm --filter api test -- "listener-order|risk-bus|bearer-guard|apr-flip|plaid-cancel|massive-adapter"` reports `6 failed, 6 total` suites — all scaffolds RED as intended.
- **Committed in:** n/a (no file change; downstream plans should also use `--filter api`)

**2. [Rule 3 - Blocking] Added fixture exports + ESM main-module guard to beta6-portfolio-fixtures.mjs**
- **Found during:** Task 1 (parity harness `import { PORTFOLIO_LIBRARY, LIB_COUNT } from './beta6-portfolio-fixtures.mjs'`)
- **Issue:** The fixtures module exported nothing and ran its CLI dispatch at module top-level, so importing it would print usage and call `process.exit(2)`, breaking the harness.
- **Fix:** Added `export { PORTFOLIO_LIBRARY, LIB_COUNT, toSeedPortfolio, toPlaidCustomUser, portValue }` and wrapped the CLI switch in an `isMain` guard (`import.meta.url === pathToFileURL(process.argv[1]).href`). The CLI behavior when run directly is unchanged (verified `... list` still works).
- **Files modified:** `apps/api/tools/beta6-portfolio-fixtures.mjs`
- **Verification:** harness imports cleanly + exits 0; `node beta6-portfolio-fixtures.mjs list` still prints the library table.
- **Committed in:** `ecba41e` (Task 1 commit)

---

**Total deviations:** 2 auto-fixed (both Rule 3 blocking).
**Impact on plan:** Both necessary to make the scaffolds runnable + actually RED. No scope creep — the deviations are the plumbing the plan assumed already existed (correct package name, importable fixtures).

## Issues Encountered

- **Pre-existing uncommitted `.planning/STATE.md` change (42 insertions) on the working tree at execution start.** Out of scope for this plan; left untouched (not staged into any task commit). The state-update step below appends to it without clobbering that pending change.

## TDD Gate Compliance

This is a Wave-0 RED-only plan (plan `type: execute`, not `type: tdd`). The scaffolds are intentionally committed as RED (`test(...)` commits) with NO accompanying `feat(...)` — production code that turns them GREEN is explicitly downstream work (08-02/08-03/08-04/08-06/08-07/08-10). RED-without-GREEN is the correct and intended end state for this plan.

## Known Stubs

The following are intentional RED-scaffold placeholders, each resolved by a named downstream plan (this is the plan's stated purpose, not a defect):

| Stub | File | Resolved by |
|------|------|-------------|
| `readLatestSnapshotStub` (no ltv) | risk-bus.spec.ts | 08-04/08-06 (REST-read) + 08-02 (ltv) |
| `stubGuardedRiskRead` (returns 500) | bearer-guard.spec.ts | 08-03 (bearer guard) |
| `assessStub` (no ltv) | apr-flip.spec.ts | 08-02 (LTV surfacing) |
| `rowCountsAfterCancelledExchangeStub` (non-zero) | plaid-cancel.spec.ts | 08-07 (transactional exchange) |
| `engineSummary` (price-deterministic slice only) | parity-harness.mjs | downstream lift plans widen to VaR/credit |

## Coverage Note

Per the plan objective, the live multi-account aggregation assertion (SPEC Req 3) is NOT scaffolded here — its home is the existing `apps/api/src/portfolio/__tests__/portfolio.integration.spec.ts`, extended by plan 08-10 Task 3. Tracked, not lost.

## User Setup Required

None - no external service configuration required. (The risk-bus spec's `pg.Client LISTEN` step expects `DATABASE_URL` at the local/dev Postgres `23-street` db when 08-04/08-06 wire the real NOTIFY; today it is RED regardless.)

## Next Phase Readiness

- Every net-new Phase 8 behavior now has a runnable RED test. Downstream `<verify>` blocks can reference real `pnpm --filter api test -- <pattern>` commands.
- Parity gate is live: `node apps/api/tools/parity-harness.mjs` (exit 0 = parity holds). Re-baseline with `--write` after a deliberate engine change.
- Reminder for all Phase 8 executors: use `pnpm --filter api` (NOT `@23-street/api`).

## Self-Check: PASSED

---
*Phase: 08-mobile-app-live-integration*
*Completed: 2026-05-29*
