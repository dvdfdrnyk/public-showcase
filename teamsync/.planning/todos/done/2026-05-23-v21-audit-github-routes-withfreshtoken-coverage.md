---
title: "Audit all GitHub-calling API routes for withFreshToken<T> coverage"
created: 2026-05-23
resolved: 2026-05-24
resolution_commit: 06ed107
target_milestone: v2.0 (pulled forward into hardening sprint)
priority: high
architectural_finding: |
  Of the 5 routes audited, only the calls authenticated as the USER
  (via `user.github_oauth_token_enc`) need withFreshToken. The GitHub-
  App-installation-authenticated calls (`checkAppInstalledOnRepo`,
  `getRepoFileContent`, `putRepoFileContents` — all via
  `getInstallationOctokit()`) use a server-minted JWT that doesn't
  expire on user-session timeout, and intentionally do not need
  wrapping. The fix in 06ed107 wrapped only the user-authenticated
  paths: `getOrFetchTree`, `getOrFetchBlob`, `checkRepoAccess`. This is
  the invariant for future GitHub-touching routes — wrap user-token
  calls, leave App-token calls as-is.
source: ".planning/UAT-BUG-LOG-2026-05-22.md #28 — session-expiry crash. The /structure route (fixed in #28 Step 8a) was one of ~5 routes that passed user.github_oauth_token_enc to cache.ts directly, bypassing withFreshToken."
related:
  - .planning/UAT-BUG-LOG-2026-05-22.md (canonical bug log; row #28)
  - code/src/lib/github-app.ts:343 (withFreshToken implementation)
  - code/src/app/api/projects/[id]/repo/structure/route.ts (fixed in #28 Step 8a — reference implementation)
---

# v2.1 — Audit all GitHub-calling API routes for withFreshToken<T> coverage

## Why this todo exists

Bug #28 surfaced a structural gap: routes that call GitHub via the cache layer (`@/lib/github/cache`) were passing `user.github_oauth_token_enc` directly, bypassing the OAuth-refresh wrapper `withFreshToken<T>(account, op)`. When the user's GitHub OAuth access token expired (~8h TTL), the route got a hard 401 from GitHub with no refresh attempt — surfacing as 500-class errors.

The `/structure` route was the most catastrophic (crashed the whole page via `page.tsx:208` `throw new Error(...)`). Fixed in #28 Step 8a (c914ef2-or-later — check commit log). Other routes likely have the same bug pattern but produce different user-visible failures.

## Routes to audit

Confirmed by grep for `github_oauth_token_enc[,:]` references in `code/src/app/api/`:

| Route | File | What it calls | Likely user-visible failure on expired token |
|-------|------|---------------|----------------------------------------------|
| `GET /api/projects/[id]/repo/structure` | `route.ts` | `getOrFetchTree` + `getOrFetchBlob` | **FIXED 2026-05-23** — full page crash → graceful session_expired redirect |
| `POST /api/projects/[id]/repo/refresh` | `route.ts` | `getOrFetchTree` (force_bypass) | Refresh button errors / no-op |
| `GET /api/projects/[id]/repo/file` | `route.ts` | `getOrFetchBlob` | OverviewSection / file viewer shows error fallback |
| `POST /api/projects/[id]/github/link` | `route.ts` | Migration wizard write-path; multiple GitHub calls (PUT contents) | Migration wizard fails partway through |
| `GET /api/projects/[id]/github/check-access` | `route.ts` | `checkRepoAccess` | D-18 access panel logic breaks |
| `GET /api/projects/[id]/github/preview` | `route.ts` | Migration step 3 preview content fetch | Step 3 diff preview shows error / no content |

Other routes (`/auth/me`, `/auth/logout`, `/auth/github/unlink`, `/auth/github/callback/confirm-claim`) reference `github_oauth_token_enc` but only **write** to it (logout clears it, callback sets it, unlink wipes it) — they don't make GitHub calls with it, so no withFreshToken needed.

## What to do

1. For each route in the table above (except the already-fixed /structure):
   - Identify every GitHub-calling site (anywhere `encryptedToken: user.github_oauth_token_enc` is passed to a cache.ts function, or anywhere `makeGitHubClient(user.github_oauth_token_enc)` is called directly).
   - Wrap in `withFreshToken<T>(user as AccountDocument, async (accessToken) => { ... encryptToken(accessToken) ... })`.
   - Add `if (e.message?.includes('GitHub OAuth refresh failed')) return 401 session_expired` to the outer try/catch.
2. Audit the client-side error handlers to ensure each surface either:
   - Recognizes `error: 'session_expired'` and triggers a re-auth flow (route-specific UI), OR
   - Falls through to the global error boundary added in #28 Step 8c.

## Cleaner v2.1 polish (deferred from #28's pragmatic fix)

The current fix re-encrypts the fresh access token inside the withFreshToken closure (one extra encrypt/decrypt round-trip per refresh). A cleaner refactor:

- Change `getOrFetchTree` / `getOrFetchBlob` (and any other cache.ts entry point) to accept `accessToken: string` (plaintext) instead of `encryptedToken: string`.
- Move the decryption out of `makeGitHubClient` (or add an overload).
- Each route can then call `withFreshToken(user, async (accessToken) => getOrFetchTree({ accessToken, ... }))` without re-encrypting.

Net effect: removes one encrypt/decrypt per GitHub call, makes the API surface cleaner, doesn't change behavior. ~10 file changes total.

## Even cleaner: typed SessionExpiredError

`withFreshToken` currently throws `new Error("GitHub OAuth refresh failed — user must reconnect GitHub (Phase 11/12 UX): ...")`. The route handlers match on `e.message?.includes('GitHub OAuth refresh failed')` which is brittle. v2.1 cleanup:

- Define `class SessionExpiredError extends Error` in `code/src/lib/github-app.ts`.
- `withFreshToken` throws `new SessionExpiredError(refreshErrMsg)` on refresh failure.
- Route handlers match on `err instanceof SessionExpiredError` (type-safe).

## Acceptance for closure

- All 5 routes in the audit table (excluding the already-fixed /structure) wrap GitHub calls in withFreshToken.
- Each route surfaces `session_expired` 401 on refresh failure (the global error boundary in #28 Step 8c catches anything missed).
- Optionally: cache.ts API refactored to accept plaintext access tokens.
- Optionally: SessionExpiredError class introduced.

## Tags

`v2.1` `phase-10` `phase-11` `phase-12` `auth` `oauth` `audit` `refactor`
