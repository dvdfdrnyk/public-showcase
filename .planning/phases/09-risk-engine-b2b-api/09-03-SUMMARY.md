---
phase: 09-risk-engine-b2b-api
plan: 03
subsystem: auth
tags: [api-keys, sha256, timingSafeEqual, nestjs-guard, opaque-tokens, hash-at-rest, multi-tenant]

# Dependency graph
requires:
  - phase: 09-02
    provides: "@23-street/risk-core shared engine + the @23-street/b2b-api-backend workspace member (Wave-0 jest harness + roster fixture)"
provides:
  - "ApiKeyGuard — resolves Authorization: Bearer sk_<env>_* to a typed principal {accountId, env, outputTier, rateTier, apiKeyId}, 401s unknown/revoked/disabled, honors @Public()"
  - "ApiKeyRegistry — mintKey (sk_sandbox_/sk_live_, base64url-32B body, sha256 hash, shown-once) + resolveKey (prefix lookup + timingSafeEqual, never logs the secret)"
  - "key-repo.interface.ts — KeyRecord/AccountRecord/ApiKeyRepo + API_KEY_REPO DI token (the persistence boundary the Prisma impl implements in Plan 08)"
  - "KeysService — generate/rotate/revoke/disable/reactivate lifecycle with the active-key cap invariant"
  - "AccountsService — subscription tier + CAP_BY_TIER (1/5/23) + downgrade-disables-not-deletes (D-16) + per-key-tier<=account-tier (T-09-09)"
  - "api-key.decorator.ts — PUBLIC_KEY/@Public(), ApiKeyPrincipal/AuthedRequest types, @CurrentPrincipal() param decorator"
affects: [09-05, 09-06, 09-08, 09-10, 09-13]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Hash-at-rest opaque API keys (sha256 + indexed display-prefix + timingSafeEqual), generalizing apps/api TokenRegistry"
    - "Persistence-behind-an-interface: services code against ApiKeyRepo; in-memory fake for specs, Prisma impl deferred to Plan 08 (avoids schema.prisma file-overlap with parallel plans)"
    - "guard-attaches-principal: req.account/{apiKeyId,outputTier,rateTier} set once, read downstream"

key-files:
  created:
    - "4. Code/b2b-api/backend/src/auth/api-key.decorator.ts"
    - "4. Code/b2b-api/backend/src/auth/key-repo.interface.ts"
    - "4. Code/b2b-api/backend/src/auth/api-key.registry.ts"
    - "4. Code/b2b-api/backend/src/auth/api-key.guard.ts"
    - "4. Code/b2b-api/backend/src/auth/auth.module.ts"
    - "4. Code/b2b-api/backend/src/auth/api-key.registry.spec.ts"
    - "4. Code/b2b-api/backend/src/keys/keys.service.ts"
    - "4. Code/b2b-api/backend/src/keys/keys.controller.ts"
    - "4. Code/b2b-api/backend/src/keys/keys.module.ts"
    - "4. Code/b2b-api/backend/src/keys/keys.service.spec.ts"
    - "4. Code/b2b-api/backend/src/accounts/accounts.service.ts"
    - "4. Code/b2b-api/backend/src/accounts/accounts.module.ts"
  modified:
    - "4. Code/b2b-api/backend/src/auth/keys.lifecycle.spec.ts (Wave-0 RED stub turned GREEN)"

key-decisions:
  - "Repository write methods made required (not optional) on ApiKeyRepo so the Plan 08 Prisma impl is contract-bound; the registry depends only on findByPrefix"
  - "Spec fakes inline the two tenant accountId constants (aligned with test/fixtures/roster.ts) rather than importing the roster, to keep the src-rooted specs from dragging test/ into the tsc rootDir program"
  - "KeysController is @Public() with a TODO — subscriber-auth (separate from B2B keys, D-15) wires in Plan 13; key generation is never exposed to sk_* callers"

patterns-established:
  - "Hash-at-rest key resolution: parse env from prefix -> sha256(full) -> findByPrefix(slice(0,14)) -> timingSafeEqual + status==='active' + env-match -> principal | null"
  - "Downgrade-disable: listActiveKeys newest-first, keep first CAP_BY_TIER[tier], disable the rest, clamp survivors' outputTier"

requirements-completed: ["Req 5", "D-03", "D-04", "D-05", "D-06", "D-16"]

# Metrics
duration: 30min
completed: 2026-06-03
---

# Phase 09 Plan 03: API-Key Auth Subsystem Summary

**Opaque `sk_sandbox_*`/`sk_live_*` API keys minted with a base64url-32B body, stored sha256-hash-only + display-prefix, resolved per-request by an ApiKeyGuard to a typed principal; plus the account subscription-tier model with the 1/5/23 active-key cap and the full mint/rotate/revoke/disable/reactivate lifecycle (downgrade disables, never deletes).**

## Performance

- **Duration:** ~30 min
- **Started:** 2026-06-03T14:42:00Z (Wed Jun 3, 10:42 AM EDT)
- **Completed:** 2026-06-03T15:12:43Z (Wed Jun 3, 11:12 AM EDT)
- **Tasks:** 2
- **Files modified:** 13 (12 created + 1 Wave-0 stub turned GREEN)

## Accomplishments

- **Task 1 — hash-at-rest registry + guard + decorators:** `ApiKeyRegistry.mintKey` returns the full secret ONCE (`sk_<env>_<base64url-32B>`, 14-char display prefix, 64-hex sha256 hash); `resolveKey` does prefix-indexed lookup + `timingSafeEqual` hash comparison + `status==='active'` + env match, returning the principal or null. `ApiKeyGuard` 401s on null, attaches `req.account/{apiKeyId,outputTier,rateTier}`, honors `@Public()`. A log-spy test proves no raw secret body reaches any logger call (T-09-08).
- **Task 2 — lifecycle + tier + cap invariant:** `KeysService.generate` (cap-gated, default per-key tier = account tier), `rotate` (mints a replacement + a configurable grace window `KEY_ROTATION_GRACE_MS` default 24h, old key stays active until grace), `revoke` (immediate, non-reactivatable), `disable`/`reactivate` (reactivatable within cap). `AccountsService` enforces `CAP_BY_TIER = {base:1, standard:5, full:23}` (the 23 Street nod) and the D-16 downgrade-disables-the-oldest-excess rule with per-key outputTier clamping (T-09-09).
- Turned the Wave-0 RED stub `keys.lifecycle.spec.ts` GREEN end-to-end.

## Task Commits

1. **Task 1: Key registry (hash-at-rest) + ApiKeyGuard + decorators** — `7704777` (feat)
2. **Task 2: Key lifecycle service + accounts tier + cap (1/5/23) invariant** — `59b2ea1` (feat)

_TDD: spec + implementation were committed together per task (the Wave-0 stub anchored the RED state; the new named specs were authored alongside the GREEN implementation)._

## Files Created/Modified

- `src/auth/api-key.decorator.ts` — PUBLIC_KEY/@Public(), ApiKeyPrincipal + AuthedRequest types, @CurrentPrincipal() param decorator, Tier/KeyEnv types.
- `src/auth/key-repo.interface.ts` — KeyRecord (hash + displayPrefix + status + createdAt + graceUntil), AccountRecord, ApiKeyRepo (read + write surface), API_KEY_REPO DI token.
- `src/auth/api-key.registry.ts` — mintKey + resolveKey; sha256 + timingSafeEqual; never logs the secret.
- `src/auth/api-key.guard.ts` — global guard control flow (copied from apps/api auth.guard.ts), swapped principal shape, 401 + attach + @Public().
- `src/auth/auth.module.ts` — exports ApiKeyRegistry + ApiKeyGuard (APP_GUARD registration deferred to Plan 08).
- `src/auth/api-key.registry.spec.ts` — 15 tests (mint shape, resolve valid/unknown/revoked/disabled/hash-mismatch/malformed, log-spy hygiene, guard 401/attach/@Public).
- `src/keys/keys.service.ts` — generate/rotate/revoke/disable/reactivate.
- `src/keys/keys.controller.ts` — /v1/keys routes, @Public() pending dashboard auth (Plan 13).
- `src/keys/keys.module.ts` — imports AuthModule + AccountsModule.
- `src/keys/keys.service.spec.ts` — 10 tests (cap constants, generate under/at cap, tier-invariant 409, rotate grace, revoke immediate + non-reactivatable, disable/reactivate within cap, downgrade-disable).
- `src/accounts/accounts.service.ts` — CAP_BY_TIER, tierWithin, getSubscriptionTier, setSubscriptionTier (downgrade-disable).
- `src/accounts/accounts.module.ts` — exports AccountsService.
- `src/auth/keys.lifecycle.spec.ts` — Wave-0 RED stub turned GREEN (4 integration tests across registry+keys+accounts).

## Decisions Made

- **Repo write methods required, not optional.** Made `insertKey/setKeyStatus/setKeyGrace/setKeyOutputTier/listActiveKeys/countActive/getKey/getAccount/setAccountTier` non-optional on `ApiKeyRepo` so the Plan 08 Prisma impl is contract-bound. The registry only consumes `findByPrefix`, so its spec fake narrows via a cast.
- **Specs inline tenant accountIds** (aligned with `test/fixtures/roster.ts`) instead of importing the roster module, because the package tsconfig has `rootDir: src` / `include: ["src"]` and `nest build` uses it directly — importing `test/fixtures/*` into a `src` spec would drag `test/` into the build program (TS6059). This keeps `tsc --noEmit` clean without modifying the shared tsconfig.
- **KeysController is @Public() for now** with an explicit TODO: subscriber auth (separate mechanism from B2B keys, D-15) lands with the dashboard in Plan 13; accountId currently comes from the request body and must move to the authenticated subscriber session then.

## Deviations from Plan

None — plan executed exactly as written. (No Rule 1-4 deviations: no bugs, missing critical functionality, blocking issues, or architectural changes were needed. The one pre-existing test failure encountered is documented under Issues Encountered and was correctly left out of scope.)

## Issues Encountered

- **Pre-existing `app.module.spec.ts` failure (out of scope).** The full-suite sampling run showed `src/app.module.spec.ts` failing with "DATABASE_URL environment variable is required". Reproduced on the unmodified base files (commit 19c94c3) — it is NOT caused by Plan 03. Root cause: Prisma v7's `PrismaService` throws in its constructor when `DATABASE_URL` is unset, and the Wave-0 smoke spec assumed construction was DB-free. Per the SCOPE BOUNDARY rule it was logged to `deferred-items.md` and left for Plan 08 (which owns app.module + Prisma wiring), not fixed here. All 3 Plan-03 suites and the other 11 Wave-0 stub suites pass.

## User Setup Required

None — no external service configuration required. (Persistence is an in-memory fake here; the Prisma-backed `API_KEY_REPO` and APP_GUARD registration land in Plan 08.)

## Next Phase Readiness

- **Plan 08 (Prisma + wiring):** must implement `ApiKeyRepo` against Prisma — `api_keys` table stores `display_prefix` (indexed) + `hash` + `status` + `created_at` + `grace_until`, NEVER the secret; `accounts` table stores `subscription_tier`. Then register `ApiKeyGuard` as `APP_GUARD` ordered BEFORE the throttler, bind the `API_KEY_REPO` token to the Prisma impl, and `@Public()`/mock-out the app.module smoke spec's DB dependency.
- **Plans 05/06/10:** read the guard-attached principal (`req.account.{id,env}` + tiers) for BOLA scoping, output-tier serialization, and job ownership.
- **Plan 13:** wire dashboard subscriber-auth onto `/v1/keys` (replace the @Public() placeholder) and source `accountId` from the session.

## Test Results

- `pnpm --filter @23-street/b2b-api-backend test api-key.registry` → 15 passed.
- `pnpm --filter @23-street/b2b-api-backend test keys.service` → 10 passed.
- `pnpm --filter @23-street/b2b-api-backend test keys.lifecycle` → 4 passed (Wave-0 stub GREEN).
- `tsc --noEmit` clean.
- Hash-at-rest gate: `api-key.registry.ts` uses `createHash('sha256')` + `timingSafeEqual`; cap gate: `accounts.service.ts` has `full: 23`.

## Self-Check: PASSED

All 12 created files + the Wave-0 stub + SUMMARY.md verified present on disk; both task commits (`7704777`, `59b2ea1`) verified in git log.

---
*Phase: 09-risk-engine-b2b-api*
*Completed: 2026-06-03*
