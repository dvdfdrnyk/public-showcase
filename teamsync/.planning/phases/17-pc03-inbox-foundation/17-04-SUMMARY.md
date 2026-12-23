---
phase: 17-pc03-inbox-foundation
plan: 04
subsystem: api-routes
tags: [api-routes, inbox-search, notifications-poll, github-search, withfreshtoken, account-scoped]

# Dependency graph
requires:
  - phase: 17-pc03-inbox-foundation (Plan 17-02)
    provides: searchMyInbox + pollNotifications lib-gate (withFreshToken-wrapped, LM8) + RateLimitError/ForbiddenError
  - phase: 10-github-auth-storage-hybrid-foundation
    provides: withAuth + AccountDocument (github_oauth_token_enc presence contract)
provides:
  - "app/api/inbox/search/route.ts — GET account-scoped cross-project My Inbox HTTP surface"
  - "app/api/notifications/poll/route.ts — GET notification-poll HTTP surface"
affects: [17-05 sub-issue rollup UI hooks, 17-06 My Inbox UI + notification polling hook]

# Tech tracking
tech-stack:
  added: []  # LM4: zero new external packages
  patterns:
    - "Thin route proxy: lib-gate owns withFreshToken + Octokit + cache; route only does token-presence guard + error mapping + verbatim response pass-through"
    - "Account-scoped routes take no project context (no validateProjectAndRepo) — simpler than Plan 17-03 project-scoped routes"
    - "401 contract: no_github_token (missing user.github_oauth_token_enc) vs session_expired (lib-gate throws 'GitHub OAuth refresh failed')"
    - "vi.mock withAuth as pass-through closure injecting a configurable mockUser; lib-gate mocked at module boundary — no MongoMemoryServer needed"

key-files:
  created:
    - code/src/app/api/inbox/search/route.ts
    - code/src/app/api/inbox/search/route.test.ts
    - code/src/app/api/notifications/poll/route.ts
    - code/src/app/api/notifications/poll/route.test.ts
  modified: []

key-decisions:
  - "Routes call the lib-gate with `user` directly (searchMyInbox(user) / pollNotifications(user)) — they do NOT wrap in withFreshToken themselves. Plan 17-02 moved the withFreshToken wrap INSIDE the lib-gate (it accepts AccountDocument), so the PATTERNS.md skeleton (which still showed an outer withFreshToken + encryptToken) is superseded. Routes are thinner than the skeleton implied."
  - "Tests mock withAuth + the lib-gate at the module boundary (pass-through closure pattern from admin/cron-status). No MongoMemoryServer — token-presence + error-mapping are pure route logic with no DB dependency once the lib-gate is mocked."
  - "Error mapping (session_expired / rate_limit 429 / no_repo_access 403 / *_failed 500) mirrors Plan 17-03's project-scoped routes for cross-route consistency, even though the lib-gate currently only surfaces refresh-failed + RateLimitError in practice."

requirements-completed: [INBOX-02, INBOX-06]

# Metrics
duration: 8min
completed: 2026-05-26
---

# Phase 17 Plan 04: Account-Scoped Inbox API Routes Summary

**Two account-scoped GET routes land the cross-project HTTP surface for PC-03: `/api/inbox/search` (backs My Inbox, Plan 17-06) and `/api/notifications/poll` (backs the polling hook, Plan 17-05/06). Both are thin proxies over the Plan 17-02 lib-gate — token-presence guard, verbatim structured-response pass-through, and a 401 `session_expired` / `no_github_token` contract — with zero Octokit construction in the route layer (LM8) and zero new packages (LM1/LM4).**

## Performance

- **Duration:** ~8 min (1 TDD task, RED + GREEN, 2 commits)
- **Tasks:** 1 (`tdd="true"`)
- **Files created:** 4 (2 route source + 2 test files)
- **Files modified:** 0

## Accomplishments

- **`app/api/inbox/search/route.ts`** — `GET = withAuth(...)`. Guards `user.github_oauth_token_enc` (401 `no_github_token`), then `await searchMyInbox(user)` and returns `{ items, total_count, truncated, source, rate_limit }` at 200. `truncated: true` flows straight from the lib-gate when `total_count > 100` (D-PP-01/LM7) so the UI can render the "Showing newest 100 of X" overflow notice. No pagination, no Octokit, no project context.
- **`app/api/notifications/poll/route.ts`** — `GET = withAuth(...)`. Same token guard, then `await pollNotifications(user)` returning `{ items, source, poll_interval_seconds, last_modified }`. The 304 short-circuit lives entirely in the lib-gate; the route surfaces `source: 'cache_304'` unchanged. Stateless per D-PP-03 — cadence is the hook layer's job.
- **Error mapping (both routes):** `GitHub OAuth refresh failed` → 401 `session_expired`; `RateLimitError` → 429 `rate_limit`; `ForbiddenError` → 403 `no_repo_access`; else → 500 (`search_failed` / `poll_failed`). Consistent with Plan 17-03 project-scoped routes.

## Task Commits

TDD cycle — RED (failing test) + GREEN (implementation):

1. **Task 1 RED** — `6af0c6a` (test) failing search + poll route tests (route files absent → import error)
2. **Task 1 GREEN** — `3aeaec4` (feat) search/route.ts + poll/route.ts; 9/9 tests green

No REFACTOR commit — both routes were minimal-clean thin proxies on first GREEN pass.

## Files Created

- `code/src/app/api/inbox/search/route.ts` — GET cross-project My Inbox proxy
- `code/src/app/api/inbox/search/route.test.ts` — 5 tests
- `code/src/app/api/notifications/poll/route.ts` — GET notifications-poll proxy
- `code/src/app/api/notifications/poll/route.test.ts` — 4 tests

## Decisions Made

1. **Routes do NOT wrap in `withFreshToken`.** Plan 17-02's lib-gate (`searchMyInbox(account)` / `pollNotifications(account)`) takes the `AccountDocument` and performs the `withFreshToken` + `makeGitHubClient` + cache work internally. The PATTERNS.md skeleton (lines 458-487) still showed an outer `withFreshToken` + `encryptToken` + a `searchIssues({ encryptedToken, account_id, query })` signature — that interface was superseded by the actual 17-02 lib-gate. The plan's own `<action>` (`const result = await searchMyInbox(user);`) reflects the real signature, which is what shipped. Routes are thinner than the skeleton implied.
2. **Tests mock at the module boundary, no MongoMemoryServer.** Once `withAuth` (pass-through closure injecting a configurable `mockUser`) and the lib-gate are mocked, the route's only remaining logic is the token-presence guard and the try/catch error mapping — pure, DB-free. The admin/cron-status test was the template for the `withAuth` pass-through. This is faster and more focused than the MongoMemoryServer scaffold used by some repo routes.
3. **Full error-mapping parity with Plan 17-03 even where currently unreachable.** `ForbiddenError` 403 and the generic 500 paths are included for symmetry with the project-scoped routes; in current practice the lib-gate only surfaces refresh-failed + (potentially) RateLimitError, but keeping the mapping uniform avoids a divergence the next maintainer would have to reconcile.

## Deviations from Plan

**[Rule 3 - Blocking] Verification command substitution.** The plan's `<verify>` and `<acceptance_criteria>` reference `npm run typecheck`, but `code/package.json` has no `typecheck` script (scripts: dev/build/lint/test/test:run/seed/migrate:auth). Used `npx tsc --noEmit` instead — the same command Plan 17-02's SUMMARY used for its tsc gate. Exit code 0. No package.json mutation (LM4 holds). This is a doc-vs-tooling mismatch in the plan, not a behavior change. Logging as a forward note rather than a v2.1 todo since it's a planning-artifact phrasing issue local to this wave.

Otherwise the plan executed as written.

## Issues Encountered

1. **node_modules not pre-installed in worktree.** Standard cold-start (same as 17-02). Ran `npm install` — no `package.json` or `package-lock.json` mutation (LM4 holds; clean install of the existing lockfile).
2. **Worktree branched from outdated base.** Worktree HEAD was at `4271799`; `<worktree_branch_check>` specified `git reset --hard e685a91` on divergence. Followed exactly — post-reset all Phase 10–17-02 lib-gate files present and importable.

## Verification Results

| Check | Result |
|-------|--------|
| `npm run test:run -- src/app/api/inbox/search/route.test.ts src/app/api/notifications/poll/route.test.ts` | **9/9 pass** (search 5 + poll 4) |
| `npx tsc --noEmit` exit code | **0** |
| **LM8** `grep 'new Octokit(' code/src/app/api/inbox/` | **0 matches** |
| **LM8** `grep 'new Octokit(' code/src/app/api/notifications/poll/` | **0 matches** |
| **LM1** `grep '"type": "module"' code/package.json` | **0 matches** (unchanged) |
| **LM4** `git diff e685a91 HEAD -- code/package.json` | **unchanged** (0 lines) |
| search/route.ts exports `GET` + calls `searchMyInbox(user)` | both present |
| poll/route.ts exports `GET` + calls `pollNotifications(user)` | both present |
| `/api/inbox/search` returns `{ items, total_count, truncated, source }` | verified (Test 1/2) |
| `/api/inbox/search` `truncated: true` when total_count > 100 | verified (Test 2, total_count=150) |
| `/api/notifications/poll` returns `{ items, source, poll_interval_seconds, last_modified }` | verified (Test 1) |
| `/api/notifications/poll` 304 path → `source: 'cache_304'` | verified (Test 2) |
| Both routes 401 `session_expired` (refresh-failed) | verified (search Test 4, poll Test 4) |
| Both routes 401 `no_github_token` (missing token) | verified (search Test 3, poll Test 3) |

### LM8 grep audit output
```
$ grep -rE "new Octokit\(" code/src/app/api/inbox/ code/src/app/api/notifications/poll/
(no output — 0 matches)
```

## Threat Surface

No new threat surface beyond the plan's `<threat_model>`. T-17-14 (cross-project info disclosure) — the route never accepts a user-supplied `q`; the `assignee:@me` query is hard-coded in the 17-02 lib-gate and server-side enforced by GitHub. T-17-15 (polling DoS) — the route is a stateless proxy over the lib-gate's per-user 304 short-circuit; cadence enforcement is the hook layer's responsibility (Plan 17-05). T-17-SC (supply chain) — zero new packages. No new network endpoints outside the documented GitHub REST surface (all reached via the lib-gate).

## Threat Flags

None — no new security-relevant surface introduced beyond the documented threat register.

## Known Stubs

None. Both routes are fully wired to the live Plan 17-02 lib-gate. No placeholder/empty-value returns, no mock data sources. The `rate_limit` field on the search response flows through from the lib-gate's real header extraction.

## Next Phase Readiness

- **Plan 17-05** (sub-issue rollup UI hooks) can fetch `/api/notifications/poll` and honor `poll_interval_seconds` for cadence.
- **Plan 17-06** (My Inbox UI + notification polling hook) can fetch `/api/inbox/search` and render the `truncated` overflow notice, plus drive the polling hook off `/api/notifications/poll`.
- Both routes return the exact response shapes the UI plans expect; 401 `session_expired` enables the client redirect-to-login flow.
- **No blockers** for remaining Wave 3 plans.

## Self-Check: PASSED

All 4 created files exist on disk; both task commits exist in git history (6af0c6a RED, 3aeaec4 GREEN). No deletions in either commit. All success-criteria + acceptance-criteria verified literally via grep/test/tsc exit codes. No modifications to STATE.md, ROADMAP.md, or REQUIREMENTS.md (per parallel-execution constraint).

---
*Phase: 17-pc03-inbox-foundation*
*Plan: 04*
*Completed: 2026-05-26*
