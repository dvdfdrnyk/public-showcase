---
phase: 06-auth-overhaul
plan: 02
subsystem: auth
tags: [jwt, jose, bcryptjs, mongoose, mongodb, cookie-auth, denylist, request-logging]

# Dependency graph
requires:
  - phase: 06-auth-overhaul-01
    provides: Wave 0 auth test stubs and JWT_SECRET env setup

provides:
  - Updated AccountDocument + AccountSchema with status/role/password_hash (token removed)
  - RevokedToken model with TTL index for JWT denylist
  - RequestLog model with TTL index (90-day request audit log)
  - withAuth HOF reading JWT from httpOnly cookie, verifying with jose, checking denylist + DB status
  - migrate-auth.ts one-time DB migration script (npm run migrate:auth)

affects: [06-03, 06-04, 06-05, 06-06, 06-07, all-downstream-auth]

# Tech tracking
tech-stack:
  added: [jose, bcryptjs, uuid, "@types/bcryptjs", "@types/uuid"]
  patterns: [cookie-based JWT auth, JWT denylist via RevokedToken TTL collection, fire-and-forget request logging, makeAuthCookie test helper pattern]

key-files:
  created:
    - code/src/models/RevokedToken.ts
    - code/src/models/RequestLog.ts
    - code/src/scripts/migrate-auth.ts
    - code/src/test-utils/auth.ts
  modified:
    - code/src/models/Account.ts
    - code/src/models/index.ts
    - code/src/lib/auth.ts
    - code/package.json

key-decisions:
  - "withAuth reads JWT from httpOnly cookie ('token') not Authorization header — aligns with Plan 06-03 login endpoint that sets cookie"
  - "RevokedToken TTL = expireAfterSeconds: 0 on expires_at — MongoDB auto-deletes when expires_at is reached"
  - "RequestLog TTL = 7776000s (90 days) on timestamp — matches Notification TTL for consistency"
  - "withAuth fire-and-forget logging: try/catch around RequestLog.create — logging never blocks the response"
  - "makeAuthCookie() test helper signs real JWTs against JWT_SECRET — tests exercise the full auth stack, not mocks"
  - "All 14 route tests updated from Bearer header auth to cookie-based JWT auth as direct consequence of withAuth change"

patterns-established:
  - "Pattern: withAuth HOF wraps all protected API routes — JWT cookie + denylist + live DB status check"
  - "Pattern: test files set process.env.JWT_SECRET in beforeAll, call makeAuthCookie(accountId) to get auth cookie"
  - "Pattern: Account.create() in tests uses status: 'active' — required field, no default"

requirements-completed: [AUTH-01, AUTH-02, AUTH-03, AUTH-04, AUTH-06]

# Metrics
duration: 20min
completed: 2026-03-18
---

# Phase 06 Plan 02: Auth Foundation — Models, withAuth, Migration Summary

**JWT cookie auth with jose library, RevokedToken denylist, RequestLog TTL, and one-time DB migration script replacing the old shared-token approach**

## Performance

- **Duration:** 20 min
- **Started:** 2026-03-18T03:17:00Z
- **Completed:** 2026-03-18T03:37:00Z
- **Tasks:** 2
- **Files modified:** 22 (4 new model/util files + auth.ts + migration script + 14 test files + package.json)

## Accomplishments

- Replaced shared Bearer token auth with cookie-based JWT auth (jose jwtVerify + denylist + live DB status)
- Created RevokedToken model (TTL index expireAfterSeconds:0) and RequestLog model (TTL 90 days)
- Updated Account model: removed `token` field, added `status`/`role`/`password_hash` fields
- Built `migrate-auth.ts` one-time script: sets host to active/host/hashed-pw, others to pending/member/null, drops token_1 index, creates revoked_tokens TTL
- Created `src/test-utils/auth.ts` with `makeAuthCookie()` helper — all 14 route tests updated to use JWT cookie auth

## Task Commits

1. **Task 1: Update Account model + create RevokedToken and RequestLog models** - `c774a48` (feat)
2. **Task 2: Replace withAuth HOF + create migration script + install deps** - `097ec52` (feat)

## Files Created/Modified

- `code/src/models/Account.ts` — Removed token field + index; added status/role/password_hash
- `code/src/models/RevokedToken.ts` — New: JWT denylist with TTL index (expireAfterSeconds: 0)
- `code/src/models/RequestLog.ts` — New: 90-day request audit log with TTL index
- `code/src/models/index.ts` — Added RevokedToken and RequestLog exports
- `code/src/lib/auth.ts` — Full replacement: cookie JWT + denylist + DB status + fire-and-forget logging
- `code/src/scripts/migrate-auth.ts` — New: one-time DB migration (npm run migrate:auth)
- `code/src/test-utils/auth.ts` — New: makeAuthCookie() helper for test JWT generation
- `code/package.json` — Added jose, bcryptjs, uuid deps + migrate:auth script
- `code/src/models/index.test.ts` — Updated: removed token index test, added RevokedToken/RequestLog tests
- 14x `*.test.ts` — Updated: status:'active' in Account.create, JWT_SECRET in beforeAll, cookie auth

## Decisions Made

- withAuth reads from `req.cookies.get('token')` (Next.js cookie API), not Authorization header — aligns with Plan 06-03 login route setting httpOnly cookie
- RevokedToken uses `expireAfterSeconds: 0` on `expires_at` field — MongoDB deletes exactly when token expires
- Fire-and-forget logging wraps `RequestLog.create()` in try/catch — logging failure never blocks the API response
- `makeAuthCookie()` generates real signed JWTs using the test's JWT_SECRET — tests exercise the full production auth stack

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Updated model test to remove token index assertion and add new model coverage**
- **Found during:** Task 1 (Account model update)
- **Issue:** `index.test.ts` asserted `tokenIdx?.[1]` to have `unique: true`, but token index was removed
- **Fix:** Updated test — removed token assertion, added RevokedToken TTL test, RequestLog TTL test, added 7-model import check
- **Files modified:** `code/src/models/index.test.ts`
- **Verification:** 8/8 model tests pass
- **Committed in:** c774a48 (Task 1 commit)

**2. [Rule 1 - Bug] Updated all 14 route test files for new JWT cookie auth + required status field**
- **Found during:** Task 2 (withAuth replacement)
- **Issue:** All route tests used `Authorization: Bearer token` header + `token` field in Account.create(). New withAuth reads cookie, not header. Account.create() fails without required `status` field.
- **Fix:** Added JWT_SECRET to beforeAll env, replaced Bearer header with Cookie header using makeAuthCookie(), replaced token: field with status: 'active', converted plain Request to NextRequest where needed
- **Files modified:** 14 test files in `code/src/app/api/`
- **Verification:** Full suite 92 passed, 87 todo, 0 failed
- **Committed in:** 097ec52 (Task 2 commit)

---

**Total deviations:** 2 auto-fixed (2x Rule 1 bug fixes)
**Impact on plan:** Both fixes essential for correctness — the model change breaks the test, and the auth mechanism change breaks all route tests. No scope creep.

## Issues Encountered

None beyond the expected cascade from replacing the auth mechanism.

## User Setup Required

Before running the app or tests, add to `.env.local`:
```
JWT_SECRET=<min-32-char-random-string>
JWT_EXPIRY=24h
HOST_EMAIL=<your-account-email>
SEED_PASSWORD=<one-time-bootstrap-password>
```

Run migration once against the live DB: `npm run migrate:auth`

## Next Phase Readiness

- Auth foundation complete: withAuth, RevokedToken, RequestLog, Account fields, migration script
- Plan 06-03 (login/logout API routes) can be implemented — withAuth is ready to protect routes
- Plan 06-04 (middleware) can be implemented — JWT_SECRET is in place
- All existing API routes remain functional — withAuth signature unchanged, test suite green

---
*Phase: 06-auth-overhaul*
*Completed: 2026-03-18*
