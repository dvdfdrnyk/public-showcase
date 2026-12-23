---
phase: 09-risk-engine-b2b-api
plan: 01
subsystem: infra
tags: [pnpm-workspace, nestjs, prisma, jest, parity-harness, risk-core, b2b-api, scaffolding, tdd]

# Dependency graph
requires:
  - phase: 08-mobile-app-live-integration
    provides: "apps/api NestJS app shell, parity-harness.mjs (runParity, 1e-6, 4 Beta-6 presets), seed-roster all-paths pattern, eligibility F4 naked-short-call hard-reject fixture"
provides:
  - "4. Code/b2b-api/* is a first-class pnpm workspace member (no lockfile clobber)"
  - "@23-street/risk-core empty package shell (zero runtime deps; plaid devDep only) consumed via workspace:*"
  - "@23-street/b2b-api-backend NestJS app shell (bootable: helmet, pino redact, rawBody:true, CORS allowlist, Prisma) consuming @23-street/risk-core via workspace:*"
  - "apps/api/tools/parity-baseline-precore.json — the immutable pre-extraction D-24 gate anchor (passed:true, tol 1e-6, 4 presets, diffs empty)"
  - "Wave-0 shared test fixtures: validModeAPortfolio + nakedShortCallPortfolio (hard_reject), two+ tenant roster (tiers base/standard/full, with/without keys, at-cap, sandbox+live)"
  - "12 Wave-0 RED stub spec files (it.todo anchors) at every 09-VALIDATION.md test-map path"
affects: [09-02 (engine extraction parity gate consumes the baseline), 09-03, 09-04, 09-05, 09-06, 09-07, 09-08, 09-09, 09-10, 09-11, 09-13]

# Tech tracking
tech-stack:
  added: ["@23-street/risk-core (new workspace package)", "@23-street/b2b-api-backend (new NestJS workspace app)", "jest+ts-jest+supertest in the b2b backend (mirror of apps/api)"]
  patterns: ["workspace-member install (never standalone --ignore-workspace) to avoid root-lockfile clobber", "parity baseline captured BEFORE extraction (Phase-8 parity discipline)", "Wave-0 RED stub anchors (it.todo) for Nyquist sampling continuity", "single-source-of-truth fixtures shared across downstream RED specs"]

key-files:
  created:
    - "packages/risk-core/{package.json,tsconfig.json,src/index.ts}"
    - "4. Code/b2b-api/backend/{package.json,tsconfig.json,nest-cli.json,jest.config.ts,prisma.config.ts}"
    - "4. Code/b2b-api/backend/prisma/schema.prisma (generator + datasource only)"
    - "4. Code/b2b-api/backend/src/{main.ts,app.module.ts,app.module.spec.ts,prisma/*}"
    - "4. Code/b2b-api/backend/test/fixtures/{portfolios.ts,roster.ts}"
    - "4. Code/b2b-api/backend/{src,test}/**/*.spec.ts (12 RED stubs)"
    - "apps/api/tools/parity-baseline-precore.json"
  modified:
    - "pnpm-workspace.yaml (added '4. Code/b2b-api/*' glob)"
    - "pnpm-lock.yaml (b2b-api/backend importer added)"

key-decisions:
  - "@23-street/* npm scope (not @standard/*) — internal build scope per the phase orchestrator naming directive"
  - "b2b-api uses its OWN Prisma client (prisma generate via postinstall) — separate generated client from apps/api"
  - "tolerance:1e-6 added explicitly to the baseline JSON (runParity does not return tolerance) — the value the harness uses as DEFAULT_TOLERANCE"
  - "B2B CORS env var named B2B_CORS_ORIGINS (apps/api uses DEMO_CORS_ORIGINS) to keep the two apps' configs independent"

patterns-established:
  - "Workspace-member install only: 4. Code/b2b-api/* globbed in pnpm-workspace.yaml; all installs from repo root; never standalone --ignore-workspace (T-09-01 lockfile-clobber mitigation)"
  - "Pre-extraction parity snapshot is the immutable Wave-1 gate anchor (D-24)"
  - "Wave-0 RED stub spec files (it.todo) anchor every downstream plan's TDD target from task one"

requirements-completed: ["Req 1", "Req 8", "Req 13", "Req 14", "D-23", "D-24", "D-28"]

# Metrics
duration: 6min
completed: 2026-06-03
---

# Phase 9 Plan 01: Wave-0 Scaffolding + Parity Baseline Summary

**Stood up `4. Code/b2b-api/*` as a first-class pnpm workspace member with the empty `@23-street/risk-core` package + bootable `@23-street/b2b-api-backend` NestJS shell (wired via `workspace:*`), captured the pre-extraction parity baseline (passed:true @ 1e-6, 4 presets), and laid down the shared Wave-0 fixtures + 12 RED stub specs — without touching any engine code.**

## Performance

- **Duration:** ~6 min
- **Started:** 2026-06-03T14:31:28Z (Wed Jun 3, 10:31 AM EDT)
- **Completed:** 2026-06-03T14:37:24Z (Wed Jun 3, 10:37 AM EDT)
- **Tasks:** 3
- **Files modified/created:** 25 (2 modified, 23 created)

## Accomplishments
- `4. Code/b2b-api/*` is a workspace member; `pnpm install --frozen-lockfile` is clean (no lockfile clobber — T-09-01 mitigated by membership, not standalone install).
- `@23-street/risk-core` shell has ZERO runtime deps (`plaid` is a devDependency only — T-09-02 tripwire respected); `@23-street/b2b-api-backend` depends on it via `workspace:*`.
- Pre-extraction parity baseline persisted to `apps/api/tools/parity-baseline-precore.json` from the harness's own `runParity()` — `passed:true`, `tolerance:1e-6`, `presets:4`, `diffs:[]`. This is the immutable anchor Plan 02's extraction must reproduce byte-identical from both `apps/api` AND `@23-street/risk-core`.
- Jest runs in the new backend: 13 suites pass (1 GREEN smoke + 12 RED-stub suites with 28 `it.todo` markers).
- Shared Wave-0 fixtures: `validModeAPortfolio` (diversified eligible, D-17 shape) + `nakedShortCallPortfolio` (lone short AAPL call → `lone_leg_no_cover` hard_reject), and a two+ tenant roster (tiers base/standard/full, at-cap, with/without keys, sandbox+live key prefixes, BOLA report ownerships).
- pino secret redaction (`req.headers.authorization`, cookie, set-cookie) wired at scaffold time (T-09-03).

## Task Commits

1. **Task 1: workspace glob + risk-core & b2b-api-backend shells** - `94359f3` (feat)
2. **Task 2: pre-extraction parity baseline** - `3feb9bc` (feat)
3. **Task 3: Jest config + Wave-0 fixtures + 12 RED stub specs** - `d6a4b02` (test)

_Note: Task 3 (tdd) produced one commit — the smoke spec was GREEN immediately (trivial module) and the 12 stubs are intentional `it.todo` RED anchors, so no separate RED→GREEN split applied._

## Files Created/Modified
- `pnpm-workspace.yaml` — added `- "4. Code/b2b-api/*"` glob (existing apps/*, packages/*, infra preserved).
- `packages/risk-core/{package.json,tsconfig.json,src/index.ts}` — empty `@23-street/risk-core` shell mirroring `@23-street/shared`; `src/index.ts` is `export {};`.
- `4. Code/b2b-api/backend/package.json` — `@23-street/b2b-api-backend`, NestJS deps mirroring apps/api, `@23-street/risk-core: workspace:*`, `postinstall: prisma generate`.
- `4. Code/b2b-api/backend/{tsconfig.json,nest-cli.json,jest.config.ts,prisma.config.ts}` — NestJS-standard config mirrors.
- `4. Code/b2b-api/backend/prisma/schema.prisma` — generator + datasource ONLY (no model blocks; models are Plan 05).
- `4. Code/b2b-api/backend/src/{main.ts,app.module.ts,prisma/prisma.service.ts,prisma/prisma.module.ts}` — minimal bootable Nest app.
- `4. Code/b2b-api/backend/src/app.module.spec.ts` — GREEN smoke (proves Jest harness runs).
- `4. Code/b2b-api/backend/test/fixtures/{portfolios.ts,roster.ts}` — shared Wave-0 fixtures.
- 12 RED stub specs at the VALIDATION-map paths (underwrite.modes/jobs, field-tiers.serializer/sot, keys.lifecycle, ratelimit, bola, audit, metering, tenancy, persistence.stateless, safe-errors).
- `apps/api/tools/parity-baseline-precore.json` — the D-24 gate anchor.

## Decisions Made
- **`@23-street/*` scope** (not `@standard/*`) per the orchestrator naming directive — internal build scope; "Standard"/"23 Street" are external/AWS-visible only.
- **Baseline `tolerance` written explicitly** — `runParity()` returns `{passed,diffs,presets,baselinePresent}` but NOT `tolerance`, so `tolerance:1e-6` (the harness's `DEFAULT_TOLERANCE`) was merged into the recorded object to satisfy the gate contract.
- **`B2B_CORS_ORIGINS`** env var name (apps/api uses `DEMO_CORS_ORIGINS`) keeps the two apps' CORS config independent.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Generated the b2b-api Prisma client + added a postinstall**
- **Found during:** Task 3 (smoke spec)
- **Issue:** The smoke spec failed to compile — `@prisma/client` had no `PrismaClient` export because the b2b-api package's own Prisma client had never been generated (Prisma v7 generates a per-package client keyed by its prisma config). `prisma.service.ts` import broke.
- **Fix:** Added `prisma.config.ts` (mirroring apps/api's v7 driver-adapter config) and ran `pnpm --filter @23-street/b2b-api-backend exec prisma generate`; added `"postinstall": "prisma generate"` to the b2b-api package.json so fresh installs regenerate it.
- **Files modified:** `4. Code/b2b-api/backend/prisma.config.ts` (created), `4. Code/b2b-api/backend/package.json` (postinstall)
- **Verification:** `pnpm --filter @23-street/b2b-api-backend test` → 13 suites pass (smoke GREEN + 28 todo).
- **Committed in:** `d6a4b02` (Task 3 commit)

**2. [Rule 1 - Bug] schema.prisma form corrected to match Prisma v7 (apps/api) shape**
- **Found during:** Task 3 (schema authoring)
- **Issue:** Initial draft put `previewFeatures = ["driverAdapters"]` in the generator and `url = env("DATABASE_URL")` in the datasource. In Prisma v7 driver adapters are GA (previewFeatures would warn/error) and apps/api supplies the datasource url via `prisma.config.ts`, not the schema.
- **Fix:** Removed `previewFeatures` and the schema-level `url`; datasource url is supplied by `prisma.config.ts` exactly like apps/api.
- **Files modified:** `4. Code/b2b-api/backend/prisma/schema.prisma`
- **Verification:** `prisma generate` succeeds; node gate confirms generator + datasource present, no model blocks.
- **Committed in:** `d6a4b02` (Task 3 commit)

---

**Total deviations:** 2 auto-fixed (1 blocking, 1 bug)
**Impact on plan:** Both were necessary to make the new package buildable/testable and to match the apps/api Prisma v7 shape. No scope creep — no engine code moved, no models added.

## Issues Encountered
- **Pre-existing staged `.planning/HANDOFF.json` deletion swept into the Task 1 commit.** The resume workflow had already consumed and staged-for-deletion `HANDOFF.json` before execution began (STATE.md records "HANDOFF.json consumed"). Because it was already in the index, it landed in `94359f3`. This is benign — the handoff was intentionally consumed; no recovery needed. Flagged here for the record per the post-commit deletion check.
- A pre-existing modified `.planning/STATE.md` and an untracked root `README.md` were left untouched (not part of this plan's scope).

## User Setup Required
None - no external service configuration required. (A B2B `DATABASE_URL` is only needed for DB-backed work in Plan 05/08; the Wave-0 smoke test does not require it.)

## Next Phase Readiness
- **Plan 02 (Wave 1) is unblocked:** the parity baseline anchor exists; the extraction must reproduce `passed:true` with diffs empty within 1e-6 from BOTH `apps/api` AND `@23-street/risk-core` directly, and Plan 02 must extend the harness to run against `@23-street/risk-core`.
- **All downstream plans (03-13) have their RED stub anchors** in place; each turns its own `it.todo` GREEN.
- No blockers.

## Self-Check: PASSED

- All 11 sampled created/modified files verified present on disk.
- All 3 task commits verified in git history (`94359f3`, `3feb9bc`, `d6a4b02`).

---
*Phase: 09-risk-engine-b2b-api*
*Completed: 2026-06-03*
