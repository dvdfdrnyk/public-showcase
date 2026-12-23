---
phase: 09-risk-engine-b2b-api
plan: 13
subsystem: dashboard
tags: [react, vite, dashboard, subscriber-auth, api-keys, drag-and-drop, metering, reports, bola, d-15, d-16]

# Dependency graph
requires:
  - phase: 09-03
    provides: "KeysService (generate/rotate/revoke/disable/reactivate) + AccountsService (setSubscriptionTier + cap 1/5/23 + downgrade-disable)"
  - phase: 09-05
    provides: "ReportsRepository.listForAccount (env-isolated, BOLA WHERE-clause scoped) + AccessGroup/Account/ApiKey Prisma models"
  - phase: 09-07
    provides: "MeteringService.query (simulated cost breakdown across the D-14 dimensions)"
  - phase: 09-08
    provides: "PrismaKeyRepo wiring + seed-roster (POST /dev/seed-roster, GET /dev/roster) — the pre-seeded subscriber accounts"
  - phase: 09-11
    provides: "OpenAPI /docs + GETTING-STARTED flow the dashboard automates"
provides:
  - "SubscriberAuthGuard — the SEPARATE dashboard human-subscriber session auth (pre-seeded accountId via X-Subscriber-Session header), distinct from the B2B ApiKeyGuard (D-15)"
  - "SubscriberController — subscriber-scoped routes: GET/POST/DELETE /subscriber/keys (+ :id/rotate|disable|reactivate), POST /subscriber/keys/active-set (drag-to-activate), GET/PUT /subscriber/tier, GET /subscriber/usage, GET /subscriber/reports, GET/POST /subscriber/access-groups — every op BOLA-scoped to req.subscriber.accountId"
  - "@23-street/b2b-api-frontend — React/Vite developer-dashboard SPA: demo subscriber sign-in, key lifecycle (show-once secret), tier mgmt + downgrade-confirm, ActiveKeyDnd (D-16 drag-to-activate), SIMULATED cost view, env-isolated report browser"
affects: []

# Tech tracking
tech-stack:
  added:
    - "react@^18.3.1 + react-dom (dashboard SPA)"
    - "vite@^5.4.11 + @vitejs/plugin-react (build/dev server)"
    - "vitest@^2.1.8 + @testing-library/react + jsdom (component tests)"
  patterns:
    - "Subscriber session = pre-seeded accountId in X-Subscriber-Session header, verified against the accounts table per request (demo posture; signed JWT is the production upgrade) — SEPARATE from the machine sk_* ApiKeyGuard"
    - "Native HTML5 drag-and-drop for the active-set (no dnd dependency added) — drag a grayed key onto the active dropzone -> POST /subscriber/keys/active-set"
    - "Dashboard read-views inject PrismaService directly (list ALL keys incl. disabled, access groups); mutations go through the existing domain services (Keys/Accounts/Metering/Reports) so the cap + downgrade-disable invariants stay single-sourced"
    - "BOLA discipline reused: every /subscriber/* op scoped to req.subscriber.accountId; key mutations gated by assertOwned (cross-tenant id -> 403, same shape as not-found)"

key-files:
  created:
    - "4. Code/b2b-api/backend/src/subscriber/subscriber-auth.guard.ts"
    - "4. Code/b2b-api/backend/src/subscriber/subscriber.controller.ts"
    - "4. Code/b2b-api/backend/src/subscriber/subscriber.module.ts"
    - "4. Code/b2b-api/frontend/package.json"
    - "4. Code/b2b-api/frontend/vite.config.ts"
    - "4. Code/b2b-api/frontend/tsconfig.json"
    - "4. Code/b2b-api/frontend/index.html"
    - "4. Code/b2b-api/frontend/src/main.tsx"
    - "4. Code/b2b-api/frontend/src/App.tsx"
    - "4. Code/b2b-api/frontend/src/api/client.ts"
    - "4. Code/b2b-api/frontend/src/api/types.ts"
    - "4. Code/b2b-api/frontend/src/ui/theme.ts"
    - "4. Code/b2b-api/frontend/src/ui/primitives.tsx"
    - "4. Code/b2b-api/frontend/src/auth/SubscriberAuth.tsx"
    - "4. Code/b2b-api/frontend/src/components/ActiveKeyDnd.tsx"
    - "4. Code/b2b-api/frontend/src/pages/KeysPage.tsx"
    - "4. Code/b2b-api/frontend/src/pages/CostPage.tsx"
    - "4. Code/b2b-api/frontend/src/pages/ReportsPage.tsx"
    - "4. Code/b2b-api/frontend/src/pages/KeysPage.test.tsx"
    - "4. Code/b2b-api/frontend/src/test/setup.ts"
  modified:
    - "4. Code/b2b-api/backend/src/app.module.ts (registered SubscriberModule)"
    - "pnpm-lock.yaml (added the frontend workspace member's deps; no importer clobber)"

decisions:
  - "Subscriber session is the pre-seeded accountId carried in X-Subscriber-Session, verified against the accounts table every request. For the --skip-ui demo (pre-seeded only, no self-registration) the seeded id IS the credential; a signed short-lived JWT minted at sign-in is the flagged production upgrade. This keeps the dashboard auth a SEPARATE mechanism from the B2B ApiKeyGuard (D-15, T-09-49)."
  - "Native HTML5 drag-and-drop (no @dnd-kit dependency) for ActiveKeyDnd — keeps the dependency surface minimal and the clobber risk lower; the drop handler POSTs /subscriber/keys/active-set, the backend promotes the grayed key and disables the oldest active (cap-respecting)."
  - "active-set endpoint promotes one key per drop and bumps the OLDEST active key when at cap (reusing KeysService.disable + reactivate), rather than accepting a full ordered set — matches the D-16 'promote grayed, bump oldest' UX and reuses the existing cap-gated reactivate."
  - "Dashboard read-views (list keys incl. disabled, access groups, BOLA ownership checks) query PrismaService directly because the Plan-03 ApiKeyRepo only exposes listActiveKeys; all mutations still route through the domain services so the cap/downgrade invariants are single-sourced."

# Metrics
duration: ~40min
completed: 2026-06-03
---

# Phase 09 Plan 13: Self-Service Developer Dashboard (D-15/16) Summary

**A React/Vite developer-dashboard SPA (`@23-street/b2b-api-frontend`) with pre-seeded subscriber sign-in, full key lifecycle (show-once secret, regenerate, revoke), self-serve tier change with a downgrade-confirm, a native drag-to-activate active-set (D-16: promote a grayed key, bump the oldest active out), a SIMULATED cost-breakdown view wired to the shadow meter, and an env-isolated report browser — backed by a SubscriberController + SubscriberAuthGuard that are a SEPARATE auth surface from the machine B2B API keys, every operation BOLA-scoped to the authenticated subscriber's accountId.**

## Performance

- **Duration:** ~40 min
- **Tasks:** 2 auto tasks complete (Task 3 is the deferred human-verify checkpoint)
- **Files:** 23 created + 2 modified

## Accomplishments

- **Task 1 — subscriber-auth backend surface (commit `8171c68`):**
  - `SubscriberAuthGuard` — resolves the demo subscriber session (the pre-seeded accountId in the `X-Subscriber-Session` header) against the accounts table and attaches `req.subscriber = {accountId}`. DISTINCT from the B2B `ApiKeyGuard` (D-15, T-09-49); pre-seeded accounts only, no self-registration.
  - `SubscriberController` — every route `@Public()` w.r.t. the global ApiKeyGuard and guarded by `SubscriberAuthGuard`, scoped to `req.subscriber.accountId`: `GET/POST/DELETE /subscriber/keys` (+ `:id/rotate|disable|reactivate`), `POST /subscriber/keys/active-set` (drag-to-activate — promote grayed, bump oldest within cap), `GET/PUT /subscriber/tier`, `GET /subscriber/usage` (simulated cost), `GET /subscriber/reports` (env-isolated via `ReportsRepository.listForAccount`), `GET/POST /subscriber/access-groups`. Key mutations are gated by `assertOwned` (cross-tenant id -> 403, T-09-50).
  - `SubscriberModule` wired into `app.module` (imports Keys/Accounts/Metering/Reports).
- **Task 2 — React/Vite dashboard SPA (commit `c3b31a8`):**
  - `@23-street/b2b-api-frontend` Vite+React+TS workspace member, installed from the repo root (lockfile not clobbered — all workspace importers preserved).
  - `SubscriberAuth` (pick-a-subscriber over `GET /dev/roster`), typed `api/client.ts` carrying the subscriber session.
  - `KeysPage` — generate shows the full secret ONCE (copyable reveal) then only the masked prefix; regenerate (rotate) replaces the displayed key; delete (revoke); tier control with a downgrade-confirm that grays the excess (newest N stay active).
  - `ActiveKeyDnd` (D-16) — native HTML5 drag a grayed key into the active dropzone -> promotes it + bumps the oldest active out via `POST /subscriber/keys/active-set`.
  - `CostPage` — the SIMULATED cost breakdown across all D-14 dimensions, clearly labeled (no real billing). `ReportsPage` — env-isolated report browser (only the subscriber's own reports).
  - `KeysPage.test.tsx` — 6 vitest + testing-library tests (mocked api client): show-once secret, copy, rotate-replaces-displayed-key, revoke, downgrade-prompts-confirm, drag-to-activate-calls-active-set-and-reflects-promotion. All green.
  - Reuses the Phase 7/8 dark developer-console design tokens (`ui/theme.ts`) — no new design system. UI copy uses "Standard" branding; never "23-street".

## Task Commits

1. **Task 1: subscriber-auth backend surface** — `8171c68` (feat)
2. **Task 2: React/Vite dashboard SPA** — `c3b31a8` (feat)

## Deviations from Plan

None — plan executed exactly as written. (No Rule 1–4 deviations.)

One minor in-task fix during the TDD GREEN of `KeysPage.test.tsx`: the drag test initially waited on `findByText('Active set')`, which is non-unique ("Active set" is both a card heading and the DnD column header); switched the wait to the unique `active-set-dropzone` testid. This is a test-authoring fix, not a behavior change.

## Threat surface

All four threats in the plan's threat register are mitigated:
- **T-09-49** (dashboard auth conflated with API keys) — `SubscriberAuthGuard` is a separate guard; subscriber routes are `@Public()` w.r.t. `ApiKeyGuard`.
- **T-09-50** (cross-tenant access) — every `/subscriber/*` op scoped to `req.subscriber.accountId`; `assertOwned` on key mutations; reports via the BOLA WHERE-clause `listForAccount`.
- **T-09-51** (key secret re-exposure) — `generate`/`rotate` surface the full secret once in the reveal box only; the list + persisted state hold only the masked prefix.
- **T-09-52** (accidental key deletion on downgrade) — downgrade DISABLES (grays) not deletes; reactivatable within cap; drag-to-activate.

No new security surface beyond the plan's threat model.

## DEFERRED — Manual Verify (Task 3, human-verify checkpoint)

**Status: DEFERRED to the phase's global manual-verify sweep (D-28 / the batched-manual-verify pattern).** The autonomous build is complete and committed; no human eyeball was required to finish the build. The visual + drag-to-activate UX confirmation is tracked here until the global sweep signs off.

**What needs a human eyeball (Req 12 acceptance — an end-to-end subscriber flow):**

1. **Start backend + db + frontend:**
   - DB up + B2B `DATABASE_URL` set (separate DB per CISO §3.4), migration applied (the Plan 08 deferred migrate item).
   - Backend: `DEV_ENDPOINTS_ENABLED=true pnpm --filter @23-street/b2b-api-backend start` (listens on :3000).
   - Seed: `curl -X POST http://localhost:3000/dev/seed-roster`.
   - Frontend: `pnpm --filter @23-street/b2b-api-frontend dev` -> open `http://localhost:5173`.
2. **Sign in** as a seeded subscriber (the account picker over `/dev/roster`).
3. **Generate a key** -> the full secret shows ONCE + Copy works -> reload -> only the masked prefix remains.
4. **Use the key** against `POST /v1/underwrite` (curl with `Authorization: Bearer sk_sandbox_...`) -> a report appears in the Reports tab (env-isolated).
5. **Regenerate (rotate)** the key -> the OLD value now returns 401 (probe it with curl).
6. **Change tier up then DOWN** below the active count -> confirm the downgrade prompt + the excess keys gray out (newest N active). **DRAG** a grayed key into the active set -> it promotes + the oldest active bumps out. Reactivate within cap works; over cap is blocked.
7. **Open the Usage & cost tab** -> the SIMULATED breakdown reflects the requests made (labeled SIMULATED, no charge).
8. **Confirm isolation** — no other tenant's keys/reports/usage are visible.

**Dashboard dev URL:** `http://localhost:5173` (Vite proxies `/subscriber`, `/dev`, `/v1` to the backend at `http://localhost:3000`).

## Test Results

- `pnpm --filter @23-street/b2b-api-backend build` -> exit 0 (clean).
- `pnpm --filter @23-street/b2b-api-frontend build` -> clean (tsc --noEmit + vite build, 38 modules).
- `pnpm --filter @23-street/b2b-api-frontend test` -> 6/6 passed.
- `pnpm install --frozen-lockfile` -> resolves cleanly (no lockfile clobber; all 8 workspace importers preserved incl. the new frontend).
- Task verify gates: subscriber backend route/guard grep OK; dashboard `drag`/`generate` grep OK.

## Self-Check: PASSED

All 23 created files + the 2 modified files verified on disk; both task commits (`8171c68`, `c3b31a8`) verified in git log.

---
*Phase: 09-risk-engine-b2b-api*
*Completed: 2026-06-03 (Task 3 human-verify DEFERRED to the global manual-verify sweep)*
