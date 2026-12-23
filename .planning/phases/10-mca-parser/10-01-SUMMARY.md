---
phase: 10-mca-parser
plan: 01
subsystem: infra
tags: [vite, react, vitest, nestjs, jest, supertest, pino, python, pytest, uv, sqlalchemy, opendataloader, docker-compose, postgres]

# Dependency graph
requires: []
provides:
  - "SUS frontend (Vite/React) on the standard-card vite_react_shadcn_ts stack (minus lenis/three/gsap, Inter not DM Sans) with a green vitest smoke"
  - "Standalone NestJS @sus/api with the b2b-api bootstrap order, ConfigModule env precedence, pino redaction, GET /health, and a green jest e2e smoke"
  - "Python worker pyproject pinned to the verified RESEARCH stack (no prisma-client-py) with a green pytest smoke runnable via uv"
  - "docker-compose stack with a dedicated SUS Postgres on host :5434 (segregated from :5432/:5433), healthcheck, named volume; api/worker/fe build stubs for 10-19"
  - ".env.example documenting SUS_DATABASE_URL (:5434), PORT, SUS_CORS_ORIGINS, SUS_JWT_SECRET"
affects: [10-02-prisma-schema, 10-04-auth-tenancy, 10-05-parsing, 10-14-tracking, 10-19-deploy]

# Tech tracking
tech-stack:
  added:
    - "FE: vitest@2, @testing-library/react, @testing-library/jest-dom, jsdom, @tanstack/react-query, @microsoft/fetch-event-source, react-hook-form, zod, sonner, tailwindcss-animate, @fontsource/inter, Radix primitives"
    - "API: @nestjs/{core,common,platform-express,config}, nestjs-pino, helmet, class-validator/transformer, jest, ts-jest, supertest"
    - "Worker: opendataloader-pdf[hybrid], SQLAlchemy 2.0, psycopg[binary], pydantic, pdfplumber, rapidfuzz, reportlab, pytest"
    - "Infra: postgres:16 via docker-compose"
  patterns:
    - "Standalone scoped pnpm installs (--ignore-workspace) for non-root-workspace dirs; per-dir pnpm-lock.yaml; root lockfile re-verified with --frozen-lockfile"
    - "NestJS bootstrap order reimplemented standalone (D-04): helmet -> body cap -> AllExceptionsFilter -> ValidationPipe(422) -> CORS allowlist -> enableShutdownHooks -> listen"
    - "ConfigModule envFilePath ['.env.local', '.env'] precedence keeps the SUS DB URL from bleeding into other products"
    - "Dedicated per-product Postgres on a distinct host port (:5434) — D-21 segregation"

key-files:
  created:
    - "underwriting-system/code/frontend/vitest.config.ts"
    - "underwriting-system/code/frontend/src/test/setup.ts"
    - "underwriting-system/code/frontend/src/test/smoke.test.tsx"
    - "underwriting-system/code/api/src/main.ts"
    - "underwriting-system/code/api/src/app.module.ts"
    - "underwriting-system/code/api/src/health/health.controller.ts"
    - "underwriting-system/code/api/src/common/all-exceptions.filter.ts"
    - "underwriting-system/code/api/test/health.e2e-spec.ts"
    - "underwriting-system/code/api/jest.config.js"
    - "underwriting-system/code/api/test/jest-e2e.json"
    - "underwriting-system/code/backend/tests/test_smoke.py"
    - "underwriting-system/code/docker-compose.yml"
    - "underwriting-system/code/.env.example"
  modified:
    - "underwriting-system/code/frontend/package.json"
    - "underwriting-system/code/backend/pyproject.toml"

key-decisions:
  - "FE deps mirror standard-card minus lenis/three/gsap; @fontsource/inter not dm-sans (D-03)"
  - "API reimplemented standalone, no import from b2b-api (D-04); AllExceptionsFilter is a Wave 0 no-op-style stub fleshed out in 10-04"
  - "Worker uses SQLAlchemy 2.0 hand-kept models, NOT prisma-client-py (deprecated Apr 2025, RESEARCH Pitfall 5)"
  - "Dedicated SUS Postgres on host :5434, segregated from 23_street_dev :5432 and standard_b2b :5433 (D-21)"
  - "Scoped installs run with --ignore-workspace so each standalone dir gets its own lockfile and the root pnpm-lock.yaml is never clobbered"

patterns-established:
  - "Per-product test runners green on a trivial smoke before any business logic (Wave 0 foundation)"
  - "Root-lockfile integrity guard: md5 baseline + git-status + --frozen-lockfile after every scoped install"

requirements-completed: ["Wave 0", "Req 1"]

# Metrics
duration: 18min
completed: 2026-06-12
---

# Phase 10 Plan 01: Wave 0 Foundation Summary

**Three standalone project skeletons (Vite/React FE + vitest, standalone NestJS @sus/api + jest e2e on a health route, Python worker + pytest) plus a docker-compose stack with a dedicated SUS Postgres on host :5434 — all three test runners green on a smoke and the root pnpm lockfile left untouched.**

## Performance

- **Duration:** ~18 min
- **Started:** 2026-06-12 (local ~10:35 ET)
- **Completed:** 2026-06-12 (local ~10:53 ET)
- **Tasks:** 3
- **Files modified:** 15 (13 created, 2 modified)

## Accomplishments
- FE expanded to the standard-card `vite_react_shadcn_ts` stack (Radix/shadcn primitives, react-query, fetch-event-source, react-hook-form, zod, sonner, tailwindcss-animate, Inter), omitting lenis/three/gsap; vitest + jsdom + jest-dom wired; smoke green.
- Standalone NestJS `@sus/api` authored with the exact b2b-api bootstrap order, ConfigModule `.env.local`-over-`.env` precedence, pino redaction (authorization/password/ssn/secret), and a `GET /health -> { status: 'ok' }`; `nest build` clean and jest e2e green.
- Python worker `pyproject.toml` pinned to the verified RESEARCH stack with `pytest` dev group; `tests/test_smoke.py` green via `uv` (no heavy imports needed).
- `docker-compose.yml` with a dedicated `sus-db` (postgres:16) on host `:5434` + healthcheck + named volume, and api/worker/fe build stubs reserved for 10-19. The container was brought up and confirmed healthy (`pg_isready` accepting, host mapping `0.0.0.0:5434->5432/tcp`).
- Root `pnpm-lock.yaml` verified UNCHANGED (md5 `319a511...`) after both scoped FE and API installs; `pnpm install --frozen-lockfile` at the repo root exits 0.

## Task Commits

Each task was committed atomically:

1. **Task 1: Expand FE scaffold to standard-card stack + vitest** - `6a9bbe2` (feat)
2. **Task 2: Standalone NestJS API skeleton + jest e2e** - `88b7770` (feat)
3. **Task 3: Python worker pyproject + pytest + docker-compose dedicated SUS Postgres** - `7a2c444` (feat)

_Note: STATE.md and ROADMAP.md are intentionally NOT updated here — the orchestrator owns those writes centrally after the wave._

## Files Created/Modified
- `underwriting-system/code/frontend/package.json` - Expanded to standard-card stack (minus lenis/three/gsap, Inter), added test script + vitest/testing-library/jsdom devDeps.
- `underwriting-system/code/frontend/vitest.config.ts` - jsdom env, globals, setupFiles, `@` alias.
- `underwriting-system/code/frontend/src/test/setup.ts` - imports `@testing-library/jest-dom` matchers.
- `underwriting-system/code/frontend/src/test/smoke.test.tsx` - green vitest smoke.
- `underwriting-system/code/frontend/pnpm-lock.yaml` - standalone scoped lockfile (new).
- `underwriting-system/code/api/package.json` - `@sus/api` NestJS+jest dep set + scripts (build/start/test/test:e2e).
- `underwriting-system/code/api/tsconfig.json` + `tsconfig.build.json` - self-contained (no `@23-street/tsconfig` workspace dep).
- `underwriting-system/code/api/nest-cli.json` - nest schematics config.
- `underwriting-system/code/api/jest.config.js` - unit runner (`testRegex: '.*\.spec\.ts$'`).
- `underwriting-system/code/api/test/jest-e2e.json` - e2e runner config for `test:e2e`.
- `underwriting-system/code/api/src/main.ts` - bootstrap (helmet -> body cap -> filter -> ValidationPipe(422) -> CORS -> shutdown hooks -> listen 4010).
- `underwriting-system/code/api/src/app.module.ts` - ConfigModule env precedence + pino redaction + HealthController.
- `underwriting-system/code/api/src/health/health.controller.ts` - `GET /health`.
- `underwriting-system/code/api/src/common/all-exceptions.filter.ts` - Wave 0 global filter stub (10-04 fleshes the sanitizing version).
- `underwriting-system/code/api/test/health.e2e-spec.ts` - green supertest e2e.
- `underwriting-system/code/api/pnpm-lock.yaml` + `.gitignore` - standalone scoped lockfile (new).
- `underwriting-system/code/backend/pyproject.toml` - verified RESEARCH stack + pytest dev group + pytest config.
- `underwriting-system/code/backend/tests/test_smoke.py` - green pytest smoke.
- `underwriting-system/code/docker-compose.yml` - dedicated sus-db on :5434 + api/worker/fe build stubs.
- `underwriting-system/code/.env.example` - SUS env template.

## Decisions Made
- **AllExceptionsFilter as a Wave 0 stub** (not omitted): the plan offered either a no-op global filter or omit+TODO. I authored a minimal local filter so the bootstrap ORDER from b2b-api is preserved exactly, leaving 10-04 to swap only the sanitized body shape — not the wiring.
- **Self-contained API tsconfig:** b2b-api extends `@23-street/tsconfig/nestjs.json` (a root-workspace package). Since `@sus/api` is standalone (D-04), I inlined the equivalent compilerOptions (ES2022/commonjs/strict/decorators) rather than depend on a workspace package.
- **`errorHttpStatusCode: HttpStatus.UNPROCESSABLE_ENTITY`** is the named-constant form of `422` used verbatim by the b2b-api analog the plan's interfaces block mandates; functionally identical to the literal `422` in the acceptance criterion.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Fixed a TypeScript type error in the pino `genReqId` callback**
- **Found during:** Task 2 (API skeleton)
- **Issue:** My first `app.module.ts` typed `genReqId(req)` as `{ headers: Record<string, string | undefined> }`, which is not assignable to pino's `GenReqId<IncomingMessage, ...>` (a header value can be `string | string[]`). `nest build` failed with TS2322.
- **Fix:** Typed the param as `IncomingMessage` and normalized `x-correlation-id` (array-or-string) before falling back to `randomUUID()`.
- **Files modified:** `underwriting-system/code/api/src/app.module.ts`
- **Verification:** `pnpm build` (nest build) exits 0; jest e2e green.
- **Committed in:** `88b7770` (part of Task 2 commit)

**2. [Rule 3 - Blocking] Scoped installs run with `--ignore-workspace`**
- **Found during:** Task 1 (FE install) and Task 2 (API install)
- **Issue:** A plain `pnpm install` inside the FE/API dirs resolved to the ROOT workspace ("Scope: all 9 workspace projects") and did NOT install the standalone dir's own deps (no FE `node_modules` appeared), because the mca-parser FE/API are not root-workspace members. Running the smoke test would then fail.
- **Fix:** Re-ran each install with `pnpm install --ignore-workspace`, which writes a per-dir scoped `pnpm-lock.yaml` and installs the dir's own deps — exactly the guardrail in project memory (the pnpm ignore-workspace lockfile note).
- **Files modified:** created `underwriting-system/code/frontend/pnpm-lock.yaml`, `underwriting-system/code/api/pnpm-lock.yaml`
- **Verification:** Root `pnpm-lock.yaml` md5 unchanged (`319a511...`) and `pnpm install --frozen-lockfile` at the repo root exits 0; FE vitest + API jest e2e green against the scoped node_modules.
- **Committed in:** `6a9bbe2` / `88b7770` (the scoped lockfiles are committed with their tasks)

---

**Total deviations:** 2 auto-fixed (1 bug, 1 blocking).
**Impact on plan:** Both essential for the tasks to complete; no scope creep. The `--ignore-workspace` path is the documented project-memory mitigation, and it kept the root lockfile intact (T-10-02 mitigation satisfied).

## Issues Encountered
- The plan's FE verify form `pnpm test -- --run src/test/smoke.test.tsx` was ambiguous about whether vitest entered watch mode under the harness. Confirmed run-once green three ways: `pnpm exec vitest run …`, `pnpm test --run …` (exit 0), so the smoke is genuinely passing, not hanging.
- pino-pretty's transport leaves an open worker handle; jest reports "Force exiting Jest" — this is expected and matches the b2b-api analog's `forceExit: true`. Not an error.

## Threat Surface
- T-10-01 (test->wrong DB): docker-compose pins the dedicated `:5434`; `.env.example` documents `SUS_DATABASE_URL` on `:5434`. The explicit-ephemeral-URL test discipline begins with the first DB-backed e2e in 10-04 (none in Wave 0).
- T-10-02 (supply-chain): pnpm-only honored; scoped installs + root `--frozen-lockfile` re-verify confirmed the root lockfile was not clobbered.
- No NEW security surface introduced beyond the threat model.

## Known Stubs
- `underwriting-system/code/api/src/common/all-exceptions.filter.ts` — intentional Wave 0 stub; the sanitizing AllExceptionsFilter (no stack/internal-id leak, normalized body) is authored in Plan 10-04 (TODO noted in-file). Bootstrap wiring is already correct.
- docker-compose `api`/`worker`/`fe` build sections reference Dockerfiles authored in Plan 10-19 (commented). Wave 0 brings up only `sus-db`.

## Next Phase Readiness
- All three runners green; dedicated SUS Postgres reachable on `:5434`. 10-02 can now author the Prisma schema and run `prisma migrate dev` against `:5434`.
- The `sus-db` container was left running and healthy for the next plans in the wave.
- No blockers.

## Self-Check: PASSED

- FOUND: `underwriting-system/code/frontend/vitest.config.ts`
- FOUND: `underwriting-system/code/api/src/main.ts`
- FOUND: `underwriting-system/code/api/test/health.e2e-spec.ts`
- FOUND: `underwriting-system/code/backend/tests/test_smoke.py`
- FOUND: `underwriting-system/code/docker-compose.yml`
- FOUND commit: `6a9bbe2` (Task 1)
- FOUND commit: `88b7770` (Task 2)
- FOUND commit: `7a2c444` (Task 3)
- Root `pnpm-lock.yaml` md5 `319a511918b6136bcb6e39ca4c008beb` — UNCHANGED from baseline.

---
*Phase: 10-mca-parser*
*Completed: 2026-06-12*
