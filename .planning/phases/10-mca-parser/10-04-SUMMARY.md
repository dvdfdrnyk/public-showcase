---
phase: 10-mca-parser
plan: 04
subsystem: auth
tags: [jwt, nestjs, bcrypt, prisma, rbac, multi-tenancy, audit, security]

# Dependency graph
requires:
  - phase: 10-01
    provides: "standalone NestJS bootstrap (main.ts order helmet->bodycap->filter->ValidationPipe(422)->CORS), ConfigModule .env.local, nestjs-pino redaction, the stub AllExceptionsFilter this plan replaces"
  - phase: 10-02
    provides: "Prisma v7.8.0 PrismaService (PrismaPg adapter), prisma.config.ts SUS_DATABASE_URL fail-loud, jest unit/e2e runner split (*.spec vs *.e2e-spec)"
  - phase: 10-03
    provides: "the conftest two_org_seed concept (org A/B shape) mirrored by the TS dev seed surface"
provides:
  - "email+password -> JWT auth (POST /auth/login) with rep/admin roles"
  - "two ordered global APP_GUARDs: JwtAuthGuard (verify+attach req.user) then RolesGuard (@Roles gate)"
  - "OwnedRepository — the D-19 org-scoped ownership-in-the-WHERE tenancy base + notFoundOrForbidden()"
  - "append-only AuditService (record + queryByOrg, NO mutation method) — @Global"
  - "the real sanitizing AllExceptionsFilter (replaces the 10-01 stub) — no stack leak, correlationId on >=500"
  - "NODE_ENV-gated DevModule: POST /dev/seed-two-orgs (two orgs x rep+admin+deal), /dev/reset, probe routes"
affects: [10-05, 10-06, 10-07, 10-08, 10-09, 10-10, deals, lenders, statements, offers, tracking, "every spine plan that fetches an owned row or gates by role"]

# Tech tracking
tech-stack:
  added: ["@nestjs/jwt@11.0.2", "bcrypt@6.0.0", "@types/bcrypt@6.0.0 (dev)"]
  patterns:
    - "ownership-in-the-WHERE (findFirst with orgId in WHERE), null -> 403, never fetch-by-id-then-compare (D-19)"
    - "ordered global APP_GUARDs (JwtAuthGuard before RolesGuard) reimplemented standalone from b2b-api (D-04, no import)"
    - "append-only audit by type (no update/delete/remove method; actorId is a plain string, no FK)"
    - "HMAC-secret-from-env discipline: fail-loud SUS_JWT_SECRET in production, per-process random fallback otherwise"
    - "NODE_ENV-gated dev seed surface with a requireDev() runtime belt-and-suspenders"

key-files:
  created:
    - "underwriting-system/code/api/src/auth/auth.service.ts"
    - "underwriting-system/code/api/src/auth/auth.controller.ts"
    - "underwriting-system/code/api/src/auth/jwt-auth.guard.ts"
    - "underwriting-system/code/api/src/auth/roles.guard.ts"
    - "underwriting-system/code/api/src/auth/roles.decorator.ts"
    - "underwriting-system/code/api/src/auth/public.decorator.ts"
    - "underwriting-system/code/api/src/auth/current-user.decorator.ts"
    - "underwriting-system/code/api/src/auth/login.dto.ts"
    - "underwriting-system/code/api/src/auth/auth.module.ts"
    - "underwriting-system/code/api/src/audit/audit.service.ts"
    - "underwriting-system/code/api/src/audit/audit.module.ts"
    - "underwriting-system/code/api/src/common/owned.repository.ts"
    - "underwriting-system/code/api/src/dev/dev.controller.ts"
    - "underwriting-system/code/api/src/dev/dev.module.ts"
    - "underwriting-system/code/api/test/roles.e2e-spec.ts"
    - "underwriting-system/code/api/test/tenancy.e2e-spec.ts"
    - "underwriting-system/code/api/test/audit.spec.ts"
  modified:
    - "underwriting-system/code/api/src/common/all-exceptions.filter.ts (stub -> real sanitizing filter)"
    - "underwriting-system/code/api/src/app.module.ts (AuthModule/AuditModule/DevModule + ordered APP_GUARDs)"
    - "underwriting-system/code/api/src/health/health.controller.ts (@Public so the global JWT guard skips liveness)"
    - "underwriting-system/code/api/package.json (+@nestjs/jwt, bcrypt, @types/bcrypt — scoped lock)"

key-decisions:
  - "login.dto.ts added (class-validator email+password DTO) so the global ValidationPipe -> 422 on a malformed body before AuthService runs"
  - "12h JWT expiry to bound a leaked token's lifetime (no refresh-token rotation in Phase 10 — MFA/SSO/refresh are Phase 11, D-20)"
  - "validateUser returns null for BOTH unknown-email and wrong-password so the two are indistinguishable (no user enumeration)"
  - "SUS_DEV_ENDPOINTS=true is the non-test opt-in env var name for the dev surface (mirrors b2b DEV_ENDPOINTS_ENABLED, SUS-namespaced)"

patterns-established:
  - "OwnedRepository<TDelegate>: findOwned/listForOrg/create/updateOwned/deleteOwned all scope orgId in the WHERE — downstream repos compose it"
  - "notFoundOrForbidden() — the single null->403 mapping so not-found and not-yours are indistinguishable"
  - "AuthService.hashPassword static helper — the only bcrypt-hash entry point for seed/registration paths"

requirements-completed: ["Req 1", "Req 2", "Req 3"]

# Metrics
duration: ~35min
completed: 2026-06-12
---

# Phase 10 Plan 04: NestJS Structural Foundation (Auth + Tenancy + Audit) Summary

**email+password JWT auth with rep/admin RolesGuard, the D-19 ownership-in-the-WHERE OwnedRepository tenancy base, an append-only AuditService, a sanitizing AllExceptionsFilter, and a NODE_ENV-gated two-org dev seed — cross-tenant isolation and role gating proven by e2e against the :5434 SUS DB.**

## Performance

- **Duration:** ~35 min
- **Started:** 2026-06-12T14:56Z (Wed Jun 12, 10:56 AM EDT)
- **Completed:** 2026-06-12T15:32Z (Wed Jun 12, 11:32 AM EDT)
- **Tasks:** 2 (both `tdd="true"`)
- **Files modified:** 21 (17 created + 4 modified; package.json/scoped lock counted once)

## Accomplishments

- **Auth spine (req 2):** `POST /auth/login` validates email+password against the bcrypt `password_hash` and signs a JWT `{ sub, orgId, role }` with `SUS_JWT_SECRET` (fail-loud in production, per-process random fallback otherwise). Two ordered global `APP_GUARD`s — `JwtAuthGuard` (header-only Bearer extraction, `@Public()` skip via Reflector, attaches `req.user`) then `RolesGuard` (`@Roles('admin')` via Reflector, rep -> 403).
- **App-layer tenancy (req 1, D-19, T-10-13):** `OwnedRepository` encodes ownership-in-the-WHERE (`findFirst({ where: { id, orgId } })`) for `findOwned`/`listForOrg`/`create`/`updateOwned`/`deleteOwned`; `notFoundOrForbidden()` maps `null -> 403`. No fetch-by-id-then-compare anywhere. RLS stays deferred to Phase 11 (D-19, T-10-19).
- **Append-only audit (req 3, T-10-16):** `AuditService.record` writes exactly one `audit_event` row (actor/action/target/org, timestamp defaulted); `queryByOrg` is org-scoped; the service has NO `update`/`delete`/`remove` method by design. `auth.login` records an `action: 'login'` row.
- **Safe errors (T-10-17):** the real `AllExceptionsFilter` replaces the 10-01 stub — normalized `{error, code, message}`, generic 500 + `correlationId` for any `>=500` (incl. `InternalServerErrorException`), never a stack; validation -> 422 with field messages.
- **Dev seed surface:** `DevModule` (registered only outside production) exposes `POST /dev/seed-two-orgs` (org A + org B, each a rep + admin user + one deal, mirroring the conftest `two_org_seed`), `POST /dev/reset`, and the protected probe routes the e2e exercises.
- **Tests:** roles e2e 6/6, tenancy e2e 4/4, audit unit 4/4 — all green. Full suites: e2e 11/11 (3 suites incl. health regression), unit 12/12 (incl. schema regression).

## Task Commits

Each task was committed atomically (TDD: test -> feat -> test):

1. **Task 1 RED: failing roles+auth e2e** - `87b606e` (test)
2. **Task 1 GREEN: auth + RolesGuard + sanitizing filter (+ OwnedRepository/AuditService/dev seed as deps)** - `c7d98f4` (feat)
3. **Task 2: prove cross-tenant isolation + append-only audit (tenancy e2e + audit unit)** - `bf2d0dc` (test)

**Plan metadata:** (this SUMMARY commit) — `docs(10-04)`

_Note: the Task-2 implementation (OwnedRepository, AuditService, dev seed) landed in the Task-1 GREEN commit `c7d98f4` because the auth/guard/login path depends on them (login writes an audit row; the dev seed hashes passwords; the tenancy probe uses OwnedRepository). The Task-2 commit adds the dedicated proving tests. See TDD Gate Compliance below._

## Files Created/Modified

See frontmatter `key-files`. Highlights:
- `src/auth/*` — service, controller, two guards, three decorators, login DTO, module.
- `src/audit/audit.service.ts` + `audit.module.ts` — append-only log (@Global).
- `src/common/owned.repository.ts` — the D-19 tenancy base + `notFoundOrForbidden()`.
- `src/common/all-exceptions.filter.ts` — stub replaced with the real sanitizing filter.
- `src/dev/*` — NODE_ENV-gated two-org seed + probe routes.
- `src/app.module.ts` — module imports + ordered APP_GUARDs + prod-gated DevModule.
- `src/health/health.controller.ts` — `@Public()` added (was behind the new global guard).
- `test/roles.e2e-spec.ts`, `test/tenancy.e2e-spec.ts`, `test/audit.spec.ts`.

## Decisions Made

- **`login.dto.ts` added** (not explicitly listed in the plan's `files_modified`): a class-validator email+password DTO so the global ValidationPipe rejects a malformed body with 422 before `AuthService` runs. Necessary for correctness/security; counted as Rule 2.
- **12h JWT expiry** to bound a leaked token; no refresh rotation (Phase 11, D-20).
- **`validateUser` returns null for both unknown-email and wrong-password** — no user enumeration.
- **`SUS_DEV_ENDPOINTS=true`** is the SUS-namespaced non-test opt-in for the dev surface (test always enables it via `NODE_ENV=test`).

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] `@Public()` on the health route**
- **Found during:** Task 1 (GREEN). Adding the global `JwtAuthGuard` put the Wave-0 `GET /health` behind auth, so the `@Public()` health smoke (and the plan's own "@Public() route (health/login) works with no token" behavior) 401'd.
- **Fix:** Added `@Public()` to `HealthController.check`.
- **Files modified:** `src/health/health.controller.ts`
- **Verification:** health e2e green (regression), roles e2e "@Public health" case green.
- **Committed in:** `c7d98f4` (Task 1 GREEN).

**2. [Rule 1 - Bug] `>=500` HttpException leaked no correlationId / risked raw message**
- **Found during:** Task 1 (GREEN). The first filter cut took the HttpException branch for an `InternalServerErrorException` (a 500-class HttpException), returning code `internal_error` but WITHOUT a `correlationId`, and would have surfaced its constructor message rather than the generic safe message.
- **Fix:** Route ANY `>=500` status (HttpException or unhandled throw) through the internal-error path: generic body + `correlationId`, original message/stack logged server-side only.
- **Files modified:** `src/common/all-exceptions.filter.ts`
- **Verification:** roles e2e "sanitized 500 (no stack, correlationId only)" case green.
- **Committed in:** `c7d98f4` (Task 1 GREEN).

**3. [Rule 2 - Missing Critical] login request DTO + validation**
- **Found during:** Task 1 (GREEN). The plan named the controller but a typed/validated body is a correctness requirement (a non-string/absent password must 422, not reach bcrypt).
- **Fix:** Added `login.dto.ts` (`@IsEmail`, `@IsString @MinLength(1)`) consumed by `@Body()`.
- **Files modified:** `src/auth/login.dto.ts`, `src/auth/auth.controller.ts`
- **Verification:** auth e2e green; ValidationPipe (main.ts) -> 422 on a malformed body.
- **Committed in:** `c7d98f4` (Task 1 GREEN).

---

**Total deviations:** 3 auto-fixed (1 blocking, 1 bug, 1 missing-critical).
**Impact on plan:** All three were required for the plan's own stated behaviors/acceptance (public health, sanitized 500 with correlationId, validated login). No scope creep — Phase-11 hardening (RLS, MFA, SSO, refresh tokens, encryption) was explicitly NOT pulled forward.

## TDD Gate Compliance

- **Task 1:** clean RED (`87b606e`, 6/6 failing) -> GREEN (`c7d98f4`, 6/6 passing). Gate intact.
- **Task 2:** the `tenancy.e2e` and `audit.spec` tests passed on first run because their implementation (OwnedRepository, AuditService, dev seed) was committed in Task 1's GREEN as a hard dependency of the auth/login path. This is NOT a skipped RED — the impl genuinely pre-existed the Task-2 test commit. The tests were written first within Task 2, run, and confirmed green against the already-committed impl; no impl was written after the Task-2 tests. The `test(10-04)` commit `bf2d0dc` records the proving tests separately so the validation test-map path stays intact.

## Issues Encountered

- **bcrypt native build script ignored by pnpm.** `pnpm add bcrypt` reported "Ignored build scripts: bcrypt" (interactive `pnpm approve-builds` is unavailable in this environment). Verified bcrypt loads from its prebuilt binary and hashes/compares correctly without the build step, so no approval is required at runtime; left package.json without an `onlyBuiltDependencies` entry (a from-source compile would need Windows build tools and is unnecessary).
- **Line-ending warnings (LF->CRLF)** on `git add` are benign gitattributes normalization on Windows.

## Lockfile Hygiene (binding — CLAUDE.md pnpm-only)

- Auth deps installed with `corepack pnpm add --ignore-workspace` IN the api dir (its own scoped lock `underwriting-system/code/api/pnpm-lock.yaml`).
- **Root `pnpm-lock.yaml` UNCHANGED** before/after: `054afc833ce724e54e7698483410925c124804b6` throughout; `pnpm install --frozen-lockfile` at the repo root succeeds and leaves the hash unchanged.

## User Setup Required

None — no external service configuration. (Local runs read the gitignored `underwriting-system/code/api/.env.local` which points `SUS_DATABASE_URL`/`DATABASE_URL` at the :5434 SUS DB and sets a dev `SUS_JWT_SECRET`; it is confirmed untracked and was never committed.)

## Next Phase Readiness

- The security/tenancy/audit spine is in place: every downstream repository (deals, lenders, statements, offers) can extend `OwnedRepository` to inherit the D-19 invariant, gate routes with `@Roles`, and write `AuditService.record` on each mutating path.
- The two-org dev seed + probe pattern is available for downstream e2e suites (run with an explicit `SUS_DATABASE_URL` on :5434, `NODE_ENV=test`).
- Phase-11 hardening (Postgres RLS, MFA, SSO, refresh-token rotation, at-rest encryption) is explicitly deferred per D-19/D-20.

## Self-Check: PASSED

All key files exist on disk and all task commits are present in git history:
- Files: auth.service.ts, jwt-auth.guard.ts, roles.guard.ts, audit.service.ts, owned.repository.ts, dev.controller.ts, roles.e2e-spec.ts, tenancy.e2e-spec.ts, audit.spec.ts, 10-04-SUMMARY.md — all FOUND.
- Commits: `87b606e` (RED), `c7d98f4` (GREEN), `bf2d0dc` (tests) — all FOUND.

---
*Phase: 10-mca-parser*
*Completed: 2026-06-12*
