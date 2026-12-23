---
phase: 18-pc04-module-framework
plan: 05
subsystem: api
tags: [modules, github-app, inbox, octokit, share-publicly, canonical-repo, nextjs, zod, react]

# Dependency graph
requires:
  - phase: 17-pc03-inbox-foundation
    provides: createIssue / updateIssue inbox lib-gate (PC-03 cross-team-request primitive)
  - phase: 12-github-write
    provides: commitAndPush (App-identity content commit + RemoteDivergedError)
  - phase: 18-02
    provides: CANONICAL_MODULE_REPO + first-party manifests + parseManifest round-trip
provides:
  - shareContentPublicly / acceptShareRequest / denyShareRequest (share-publicly flow)
  - resolveHostAssignees (host-admin resolution, OD-4)
  - seedModulesRepo (empty-repo-safe canonical-repo seed, OD-6)
  - POST /api/modules/share (request) + /api/modules/share/[inboxNumber] (host-gated accept/deny) + /api/modules/seed (host-gated)
  - SharePubliclyButton.tsx (request UI)
affects: [18-06, future-module-content-rendering]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "share-publicly: member request → PC-03 inbox item (createIssue, host-assigned) → host accept (App-identity commitAndPush) / deny (close)"
    - "empty-repo seed: README-first PUT (no sha) to init default branch, then sub-folder scaffolding (Pitfall 5)"
    - "host gate: user.role !== 'host' → 403 admin_only on accept/deny/seed routes (T-18-16)"

key-files:
  created:
    - code/src/lib/modules/share.ts
    - code/src/lib/modules/share.test.ts
    - code/src/lib/modules/seed.ts
    - code/src/app/api/modules/share/route.ts
    - code/src/app/api/modules/share/[inboxNumber]/route.ts
    - code/src/app/api/modules/seed/route.ts
    - code/src/components/modules/SharePubliclyButton.tsx
  modified: []

key-decisions:
  - "Canonical commits (seed + accept) use App-identity getInstallationOctokit handed to commitAndPush (OD-5, bot-attributed)"
  - "resolveHostAssignees throws NoAdminConfiguredError on 0 hosts → routes map to 412 (Pitfall 8)"
  - "Accept path is confined to guides/|resources/ by validated enum + filename sanitization (T-18-17); never a client-supplied raw path"
  - "Seed is idempotent: 422 'sha wasn't supplied' on an existing file is treated as already-present and skipped"
  - "module_share_* audit emitted at the route layer (matches Phase 17 contract where the inbox lib-gate owns inbox_item_* rows)"

patterns-established:
  - "Cross-PC integration: PC-04 reuses the PC-03 inbox as the canonical cross-team-request channel (C-28 confirmed end-to-end)"
  - "Empty-repo first-commit ordering for the Contents API (README-first branch init)"

requirements-completed: [MODULE-10, MODULE-11]

# Metrics
duration: ~22min
completed: 2026-05-27
---

# Phase 18 Plan 05: PC-04 Share-Publicly + Canonical-Repo Seed Summary

**Admin-controlled content pipeline: member share requests flow through the PC-03 inbox as host-assigned items; host accept commits to the canonical `example-org/teamsync-modules` repo via App identity / deny closes with a reason — plus an empty-repo-safe seed routine that bootstraps the canonical repo's `guides/` + `resources/` scaffolding.**

## Performance

- **Duration:** ~22 min
- **Started:** 2026-05-27T00:14:00Z (Mon May 26, 8:14 PM EDT)
- **Completed:** 2026-05-27T00:23:00Z (Mon May 26, 8:23 PM EDT)
- **Tasks:** 2
- **Files created:** 7

## Accomplishments
- `share.ts` — `shareContentPublicly` (reuse Phase 17 `createIssue`, host-assigned), `acceptShareRequest` (App-identity `commitAndPush` to the canonical sub-folder + close the inbox item), `denyShareRequest` (close with reason, no commit), `resolveHostAssignees` (0/multiple host handling).
- `seed.ts` — `seedModulesRepo` README-first empty-repo init (Pitfall 5), idempotent re-runs, `module.yml` content round-trips `parseManifest` (OD-6).
- `share.test.ts` — 6 tests (request shape, host resolution multiple/none, accept commit+close, deny close-no-commit, seed README-first ordering) — all green.
- Routes: `POST /api/modules/share` (member-allowed request → 412 on no-admin), `POST /api/modules/share/[inboxNumber]` (host-gated accept/deny → 403 admin_only for members, 409 on RemoteDivergedError), `POST /api/modules/seed` (host-gated idempotent seed).
- `SharePubliclyButton.tsx` — modal collecting title/body/sub-folder → POSTs the share request → toast linking the created inbox item (S8 dark palette).

## Task Commits

Each task was committed atomically:

1. **Task 1: share.ts + seed.ts + share.test.ts (TDD)** — `943c263` (feat) — RED confirmed (module-not-found), then GREEN (6/6 pass).
2. **Task 2: share + seed routes (host-gated) + SharePubliclyButton** — `1f9bdfb` (feat)

_Note: TDD task committed as a single feat (test + implementation landed together in the worktree)._

## Files Created/Modified
- `code/src/lib/modules/share.ts` — share-publicly request/accept/deny + host-assignee resolution.
- `code/src/lib/modules/share.test.ts` — 6 unit tests (mocks createIssue/updateIssue/commitAndPush/getInstallationOctokit/Account).
- `code/src/lib/modules/seed.ts` — empty-repo-safe canonical-repo seed (README-first, idempotent, parseManifest round-trip).
- `code/src/app/api/modules/share/route.ts` — POST share-publicly request (member-allowed) → inbox item.
- `code/src/app/api/modules/share/[inboxNumber]/route.ts` — POST host-gated accept (canonical commit + close) / deny (close with reason).
- `code/src/app/api/modules/seed/route.ts` — POST host-gated idempotent canonical-repo seed.
- `code/src/components/modules/SharePubliclyButton.tsx` — request UI (button → modal → POST → toast).

## Decisions Made
- App-identity commit for both seed and accept (OD-5) — `getInstallationOctokit` passed straight to `commitAndPush`, keeping the canonical-repo commits bot-attributed and the routes free of any bare Octokit (LM8).
- Accept-path confinement (T-18-17): the committed path is built from the validated `target_subfolder` enum + a sanitized filename (separators / `..` stripped) so a denial-of-confinement payload can never escape `guides/`|`resources/`.
- Seed idempotency: re-running treats a 422 "sha wasn't supplied" (file already exists) as a skip rather than a hard error, so the one-time seed is safe to invoke repeatedly.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Removed a sloppy inline color expression in the toast link**
- **Found during:** Task 2 (SharePubliclyButton)
- **Issue:** The success-toast link color used a nonsensical `'#9DB;'.slice(0, 0) || '#8FB7E0'` expression (leftover scratch), which while functional was confusing and fragile.
- **Fix:** Replaced with the clean literal `'#8FB7E0'`.
- **Files modified:** code/src/components/modules/SharePubliclyButton.tsx
- **Verification:** tsc --noEmit exits 0; component renders the link with a stable color.
- **Committed in:** 1f9bdfb (Task 2 commit)

---

**Total deviations:** 1 auto-fixed (1 bug)
**Impact on plan:** Cosmetic clean-up only; no scope change. Plan otherwise executed exactly as written.

## Issues Encountered
- **Worktree path drift:** the Bash tool's cwd reset between calls caused the first Task-1 Write calls to land in the MAIN checkout's `code/` rather than the worktree (the worktree has its own real, git-tracked `code/`). Resolved by moving the three files into the worktree, removing them from the main checkout, and junctioning `code/node_modules` from the main checkout into the worktree (`New-Item -ItemType Junction`) so tsc + vitest run inside the worktree. All subsequent Task-2 writes targeted the worktree paths directly. No work was committed to `main`.

## Verification Results
- `node node_modules/typescript/bin/tsc --noEmit` → exit 0 (both tasks).
- `node node_modules/vitest/vitest.mjs run src/lib/modules/` → 6 files / 39 tests pass (includes share.test.ts 6/6).
- Grep audits: `createIssue` (share.ts ≥1), `commitAndPush` (share.ts ≥1), `getInstallationOctokit` (seed.ts ≥1), `teamsync-modules` (share.ts ≥1), `role` (both host-gated routes ≥1), bare-Octokit in routes = 0, `/api/modules/share` in button = 2, `"type": "module"` in package.json = 0.
- `git status code/package.json` → no diff (LM1/LM4 hold; zero new packages).

## Known Stubs
- The seeded `guides/index.md` + `resources/index.md` are intentional one-line placeholders per OD-6 (real content authoring is a 23 Street operational follow-up). The seeded `module.yml` files are full, valid manifests (round-trip `parseManifest`), not stubs. Not a blocker for the plan goal — the canonical repo is structurally complete and renders.

## Next Phase Readiness
- C-28 cross-PC integration is complete end-to-end at the API layer; C-29 / MODULE-10 canonical repo can be seeded on first host trigger.
- Ready for 18-06 (next plan in phase). No blockers.

## Self-Check: PASSED

All 7 created source files + the SUMMARY exist on disk; both task commits (943c263, 1f9bdfb) present in git history.

---
*Phase: 18-pc04-module-framework*
*Completed: 2026-05-27*
