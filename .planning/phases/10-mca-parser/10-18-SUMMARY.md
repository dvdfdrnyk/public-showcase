---
phase: 10-mca-parser
plan: 18
subsystem: api
tags: [nestjs, prisma, analytics, rbac, multi-tenant, postgres, jwt]

# Dependency graph
requires:
  - phase: 10-mca-parser (10-04)
    provides: JWT auth + rep/admin @Roles guard + OwnedRepository org-scoping + append-only audit + dev two-org seed
  - phase: 10-mca-parser (10-10)
    provides: admin-gated org-scoped controller pattern (LendersController) to mirror
  - phase: 10-mca-parser (10-13/10-14)
    provides: SendRecord (sent events) + Offer (response/terms) rows the analytics aggregates read
provides:
  - Org-scoped analytics dashboard (GET /analytics/summary | /lenders | /operational)
  - Team/identity admin (POST /team/invite, GET /team, PATCH /team/:id/role, PATCH /team/:id/deactivate) — admin-only
  - Settings surface (GET /settings; PUT /settings/retention) — sending-identity + plan/usage display + retention-policy config store
  - User deactivation (login-reject) flag + OrgSetting (retentionDays) model
affects: [10-frontend-dashboard, 10-frontend-settings, phase-11-retention-enforcement, phase-11-billing]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Read-only analytics service: plain TS over org-scoped Prisma aggregates/groupBy (no new dep; orgId IN every WHERE)"
    - "Approval-rate counted by DISTINCT deal (bounded 0..1), not per-response-row"
    - "Deactivation as an auth-reject flag (deactivatedAt) — never a row delete, audit trail preserved"
    - "Display-only settings (sending-identity, plan/usage) derived/static; retention CONFIG stored, enforcement deferred"

key-files:
  created:
    - "underwriting-system/code/api/src/analytics/analytics.service.ts"
    - "underwriting-system/code/api/src/analytics/analytics.controller.ts"
    - "underwriting-system/code/api/src/analytics/analytics.module.ts"
    - "underwriting-system/code/api/src/team/team.service.ts"
    - "underwriting-system/code/api/src/team/team.controller.ts"
    - "underwriting-system/code/api/src/team/settings.controller.ts"
    - "underwriting-system/code/api/src/team/team.module.ts"
    - "underwriting-system/code/api/src/team/dto/team.dto.ts"
    - "underwriting-system/code/api/test/analytics.e2e-spec.ts"
    - "underwriting-system/code/api/test/team.e2e-spec.ts"
    - "underwriting-system/code/api/prisma/migrations/20260613023717_add_user_deactivation_and_org_setting/migration.sql"
  modified:
    - "underwriting-system/code/api/prisma/schema.prisma"
    - "underwriting-system/code/api/src/auth/auth.service.ts"
    - "underwriting-system/code/api/src/app.module.ts"

key-decisions:
  - "Fraud-flag rate sourced from Deal.status === 'Flagged' (the only deterministic fraud signal in the Prisma schema; fraud-signal rows live in the parse-worker domain)"
  - "Placement rate = Funded-among-sent / distinct-sent (a deal can only fund after a send), not raw Funded/total"
  - "Approval rate counted by DISTINCT approved deal over DISTINCT sent deal so an approved+offer pair on one send is one positive outcome (bounded 0..1)"
  - "Added User.deactivatedAt + OrgSetting(retentionDays) via a new migration — necessary schema for deactivation + retention CONFIG (Rule 2/3)"
  - "Deactivation is idempotent (only sets the timestamp when currently null), preserving the first deactivation time"

patterns-established:
  - "Analytics module: read-only, no audit writes, orgId-scoped aggregates — Cohort/CSV export stays P2"
  - "Team admin mirrors the 10-10 lender admin gate: @Roles('admin') mutations + open org-scoped reads"
  - "Cross-tenant mutation via updateMany(orgId IN WHERE) -> count 0 -> 403 (no existence leak), target untouched"

requirements-completed: ["Req 1", "Req 2", "Req 3"]

# Metrics
duration: 38min
completed: 2026-06-12
---

# Phase 10 Plan 18: Analytics Dashboard + Team/Identity Admin Summary

**Org-scoped analytics dashboard (summary / lender-performance / operational metrics) plus admin-only team management (invite / role / deactivate) and a settings surface (sending-identity + plan/usage display + a stored retention-policy config), all over the SUS NestJS API with new e2e proving cross-org isolation, the rep→403 admin gate, and deactivation-rejects-login.**

## Performance

- **Duration:** ~38 min
- **Started:** 2026-06-13T02:20:00Z (Thu Jun 12, 10:20 PM EDT)
- **Completed:** 2026-06-13T02:58:00Z (Thu Jun 12, 10:58 PM EDT)
- **Tasks:** 2
- **Files created/modified:** 13 (10 created, 3 modified)

## Accomplishments

- **Analytics dashboard (Task 1):** `AnalyticsService` computes the screen-1 headline (active deals, needs-review count, sent-this-week volume, **placementRate**, status breakdown, recent activity), per-lender performance (approval rate, avg response time, offer quality), and operational metrics (intake→first-send, parse failure rate, fraud flag rate). Every aggregate is `orgId`-scoped IN the WHERE/groupBy (D-19, T-10-74) — no cross-org read path. Read-only, no new dependency (plain TS over Prisma aggregates).
- **Team/identity admin (Task 2):** invite / role-assign / deactivate, all `@Roles('admin')` (T-10-73), org-scoped (T-10-74); deactivation sets `deactivatedAt` and `AuthService.validateUser` now rejects a deactivated user so **login fails after deactivation** (T-10-75); invites store a bcrypt-hashed credential and transmit nothing (T-10-77).
- **Settings (Task 2):** `GET /settings` returns sending-identity + plan/usage (display) + the configured retention policy; `PUT /settings/retention` (admin-only) **stores the config without running any deletion job** (enforcement is Phase 11, T-10-76).
- **Schema:** added `User.deactivatedAt` (nullable, no data loss) and a new `OrgSetting(retentionDays)` model via migration `20260613023717_add_user_deactivation_and_org_setting`.

## Task Commits

Each task was committed atomically (TDD: failing e2e written first, then implementation to green):

1. **Task 1: Analytics — dashboard + lender performance + operational** — `d7e0d5d` (feat)
2. **Task 2: Team/identity admin + settings display** — `77476cc` (feat)

_TDD note: each task's e2e was authored first and confirmed RED (404 routes / missing types) before the implementation took it GREEN; the test + implementation are co-committed per task (the repo's established e2e convention)._

## Files Created/Modified

- `src/analytics/analytics.service.ts` — org-scoped summary + lender-performance + operational aggregation (`placementRate`, approval rate, intake→send, parse-failure/fraud rates)
- `src/analytics/analytics.controller.ts` — `GET /analytics/summary | /lenders | /operational` (read-only, any org role)
- `src/analytics/analytics.module.ts` — wires the analytics surface
- `src/team/team.service.ts` — invite / list / assignRole / deactivate + getSettings / setRetention (org-scoped, audited)
- `src/team/team.controller.ts` — `GET /team`, `POST /team/invite`, `PATCH /team/:id/role|deactivate` (admin-only mutations)
- `src/team/settings.controller.ts` — `GET /settings`, `PUT /settings/retention` (admin-only)
- `src/team/team.module.ts` — wires team + settings (imports AuthModule for hashPassword)
- `src/team/dto/team.dto.ts` — InviteUserDto / AssignRoleDto / SetRetentionDto (422-validated)
- `src/auth/auth.service.ts` — `validateUser` now rejects a user with non-null `deactivatedAt` (T-10-75)
- `prisma/schema.prisma` — `User.deactivatedAt` + `OrgSetting` model
- `prisma/migrations/20260613023717_.../migration.sql` — nullable column add + org_setting table
- `src/app.module.ts` — registered `AnalyticsModule` + `TeamModule`
- `test/analytics.e2e-spec.ts` — 4 tests (org-A excludes org-B; placement rate; per-lender; org-B isolation)
- `test/team.e2e-spec.ts` — 9 tests (invite→login, role, deactivate→login-rejected, rep→403, cross-tenant→403 untouched, settings, retention-no-deletion, 422 validation)

## Verification (both tasks green on :5434 with SUS_JWT_SECRET)

- **Analytics e2e:** 4/4 pass — org-A aggregates exclude org B; `placementRate` = Funded-among-sent (0.5) correct; per-lender approval rate bounded at 1.0; org-B sees only its own numbers/lenders.
- **Team e2e:** 9/9 pass — admin invite → invited rep logs in; role reassign rep→admin; **deactivate → login 401** (T-10-75); **rep attempting any team mutation → 403** (T-10-73); **cross-org mutation → 403 with the target row untouched** (T-10-74); settings returns identity + plan + retention; **PUT /settings/retention stores config, the far-older probe deal is NOT deleted** (T-10-76); invalid payloads → 422.
- **Full regression:** `pnpm test:e2e --runInBand` = **16 suites / 94 tests green** (roles, tenancy, consent-gate, deals all pass — the `auth.service` deactivation change introduced no regression).
- **Build:** `pnpm build` clean (typecheck passes).
- **Zero row leak:** from a purged baseline, my two suites leave 0 of every suite-created row type (deals/sendRecord/offer/parseJob/lender/auditEvent/orgSetting), only the standard dev-seed baseline (2 orgs / 4 users) the shared dev-seed surface always leaves — identical to the existing tracking/lenders suites' convention.

## Decisions Made

- **Fraud-flag rate source:** the Prisma schema has no fraud-signal table (fraud signals live in the Python parse-worker domain), so `fraudFlagRate` uses `Deal.status === 'Flagged'` — the one deterministic fraud signal available in the API's schema.
- **Placement rate definition:** Funded-among-sent / distinct-sent (a deal can only fund after being sent), not raw Funded/total — the honest broker placement signal.
- **Approval rate by distinct deal:** counted as distinct approved deals / distinct sent deals so an `approved` + follow-up `offer` on one send is one positive outcome (keeps the rate bounded 0..1).
- **Display-only settings:** sending-identity + plan/usage are derived/static for this wave (no Stripe billing — P2); only the retention-policy config is stored.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Added schema columns the plan's behavior requires**
- **Found during:** Task 2 (deactivation + retention config)
- **Issue:** The plan's deactivation behavior ("set a `deactivatedAt`/active flag so login is rejected") and the retention-config store had no backing schema — the `User` model had no deactivation flag and there was no settings/retention table.
- **Fix:** Added `User.deactivatedAt DateTime?` and an `OrgSetting(retentionDays Int @default(365))` model, generated migration `20260613023717_add_user_deactivation_and_org_setting` (nullable column add → no data loss), and regenerated the Prisma client. The plan's own action text explicitly directed this ("extend the 10-04 auth check to reject deactivated users").
- **Files modified:** `prisma/schema.prisma`, the new migration, `src/auth/auth.service.ts`
- **Verification:** team e2e proves login is rejected post-deactivation and the retention config stores; full 94-test suite green (no auth regression)
- **Committed in:** `77476cc` (Task 2 commit)

---

**Total deviations:** 1 auto-fixed (1 blocking — schema additions the planned behavior required and the plan text directed).
**Impact on plan:** No scope creep — the schema additions are exactly what the plan's deactivation + retention behavior needs; everything else executed as written. No new runtime dependency (root `pnpm-lock.yaml` blob unchanged at `054afc833ce724e54e7698483410925c124804b6`).

## Issues Encountered

- The Prisma client TypeScript types were stale in the jest compile immediately after `migrate dev` (the team e2e first failed on `orgSetting`/`deactivatedAt` type errors); resolved by an explicit `prisma generate`. After regeneration the suite ran RED→GREEN as intended.
- The full-suite `--runInBand` run terminated with a Windows process-exit artifact (exit 3221226505, STATUS_STACK_BUFFER_OVERRUN from the pino-pretty worker) AFTER all 94 tests reported pass — a known Windows jest/pino-pretty teardown quirk, not a test failure (confirmed by the `16 passed / 94 passed` summary line).

## Known Stubs

- **Sending-identity + plan/usage are DISPLAY-only** (`team.service.ts` `getSettings`): `sendingIdentity` is derived from the org name with a static `submissions@sus.local` from-address; `plan.tier`/`dealLimit` are the static display plan (`standard` / 200), `dealsUsed` is the live deal count. This is intentional and in-scope per the plan (`<interfaces>`: "sending-identity config DISPLAY; plan/usage DISPLAY") — live billing (Stripe) is P2 and a configurable sending-identity store is later scope.
- **Retention policy is stored but NOT enforced** (`OrgSetting.retentionDays`): the configuration is persisted; no deletion/retention JOB reads it in Phase 10. Intentional and explicit — the enforcement job is Phase 11 (T-10-76), proven by the e2e that a far-older deal survives a 30-day retention setting.

## Threat Flags

None — no new security surface beyond the plan's `<threat_model>`. The mitigated threats (T-10-73 rep→403 admin gate, T-10-74 cross-org isolation, T-10-75 deactivation-rejects-login) are all implemented and asserted in the team e2e; the deferred ones (T-10-76 retention enforcement, T-10-77 invite transmission) remain Phase 11 and are NOT implemented here by design.

## Next Phase Readiness

- The refinement-wave foundation breadth (analytics + team/identity admin) is built after the spine. The dashboard backs FE screen 1; team/settings back FE screen 10.
- **Phase 11 carries forward:** retention/deletion enforcement JOB (reads `OrgSetting.retentionDays`), invitation email transmission, and Stripe billing for the plan/usage surface.

## Self-Check: PASSED

All 11 created source/test/migration files exist on disk; both task commits (`d7e0d5d`, `77476cc`) are present in git history; analytics e2e (4) + team e2e (9) green; full suite 16/94 green; root `pnpm-lock.yaml` blob unchanged (`054afc833ce724e54e7698483410925c124804b6`).

---
*Phase: 10-mca-parser*
*Completed: 2026-06-12*
