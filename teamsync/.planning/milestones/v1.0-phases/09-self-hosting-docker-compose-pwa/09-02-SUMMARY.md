---
phase: 09-self-hosting-docker-compose-pwa
plan: "02"
subsystem: bootstrap
tags: [bootstrap, server-startup, migrate-auth, mongodb, system_config]
dependency_graph:
  requires: []
  provides: [runBootstrapIfNeeded, first-boot-host-account-creation]
  affects: [code/server.ts, code/src/lib/bootstrap.ts]
tech_stack:
  added: []
  patterns: [system_config-flag-check, graceful-skip-on-missing-env, try-catch-throw-not-exit]
key_files:
  created:
    - code/src/lib/bootstrap.ts
    - code/src/lib/bootstrap.test.ts
  modified:
    - code/server.ts
decisions:
  - runBootstrapIfNeeded throws on error instead of calling process.exit — server.ts catch handler owns exit
  - system_config collection stores bootstrapped flag to make subsequent boots instant O(1) check
  - HOST_EMAIL/SEED_PASSWORD absent treated as graceful skip not error — supports team member environments
metrics:
  duration: 2min
  completed_date: "2026-03-24"
  tasks: 3
  files: 3
---

# Phase 9 Plan 02: Bootstrap First-Boot Logic Summary

**One-liner:** First-boot host account creation via `runBootstrapIfNeeded()` using system_config flag guard — replicates migrate-auth.ts without process.exit, wired into server.ts startup chain.

---

## What Was Built

Extracted the `migrate-auth.ts` bootstrap logic into a reusable async lib function (`runBootstrapIfNeeded`) and wired it into `server.ts` to execute automatically before `app.prepare()` on every startup.

The function:
1. Calls `connectDB()` to open the DB connection
2. Checks `system_config` collection for a `{ key: 'bootstrapped' }` document — if found, returns immediately (O(1) skip on all subsequent boots)
3. If `HOST_EMAIL`/`SEED_PASSWORD` are absent, skips silently (team member environments)
4. Otherwise runs the full migrate-auth sequence: drops token_1 index, hashes seed password, updates host account to active/host role, sets other accounts to pending, creates revoked_tokens TTL index
5. Writes `{ key: 'bootstrapped', value: true }` to system_config
6. Throws on error (no `process.exit`) — server.ts `catch` handler owns the exit

---

## Tasks Completed

| Task | Name | Commit | Files |
| ---- | ---- | ------ | ----- |
| 0 | Create bootstrap.test.ts (RED stubs) | 8212bd6 | code/src/lib/bootstrap.test.ts |
| 1 | Implement bootstrap.ts (GREEN) | 010530a | code/src/lib/bootstrap.ts, code/src/lib/bootstrap.test.ts |
| 2 | Wire runBootstrapIfNeeded into server.ts | db71e2d | code/server.ts |

---

## Verification Results

- `grep -c "process.exit" code/src/lib/bootstrap.ts` (executable code) → 0 matches (comment-only reference)
- `grep "runBootstrapIfNeeded" code/server.ts` → import + call both present
- `grep "system_config" code/src/lib/bootstrap.ts` → collection access present
- `grep "bootstrapped" code/src/lib/bootstrap.ts` → flag check and flag write both present
- `npm run test:run -- src/lib/bootstrap.test.ts` → 3/3 tests pass GREEN
- `npx tsc --noEmit` → only pre-existing errors (ProjectDetailClient.tsx, parseMarkdown.ts, parseTodoMarkdown.ts) — no new errors from this plan

---

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Fixed incomplete mock in bootstrap.test.ts**
- **Found during:** Task 1 — first test run
- **Issue:** Test 1 mock returned `{ findOne }` without `insertOne`, so `systemConfigCollection?.insertOne` was `undefined` and `.toHaveBeenCalled?.()` threw "undefined is not a spy". Test 3 mock lacked `createCollection` on the db object.
- **Fix:** Added `insertOne: mockInsertOne` to the skip-path collection mock; replaced optional-chained assertion with direct `expect(mockInsertOne).not.toHaveBeenCalled()`; added `mockCreateCollection` to db mock in test 3.
- **Files modified:** `code/src/lib/bootstrap.test.ts`
- **Commit:** 010530a

---

## Self-Check: PASSED
