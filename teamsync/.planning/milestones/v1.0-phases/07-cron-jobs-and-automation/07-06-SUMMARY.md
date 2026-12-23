---
phase: 07-cron-jobs-and-automation
plan: "06"
subsystem: server-bootstrap
tags: [server, cron, scheduler, environment]
dependency_graph:
  requires: [07-04, 07-05]
  provides: [custom-server-entry-point, env-documentation]
  affects: [npm-scripts, dev-workflow]
tech_stack:
  added: []
  patterns: [custom-next-server, tsx-server-entry]
key_files:
  created:
    - code/server.ts
  modified:
    - code/package.json
    - code/.env.example
decisions:
  - "server.ts calls startScheduler() inside .listen() callback — after prepare() resolves, guaranteeing cron registers exactly once and only when server is ready"
  - "PORT and HOSTNAME read from env vars with localhost:3000 defaults for flexibility"
  - ".env.example force-tracked with git add -f — .env* gitignore pattern in Next.js scaffold accidentally excludes .env.example which is a template (not sensitive)"
metrics:
  duration: 2min
  completed_date: "2026-03-18"
  tasks_completed: 2
  files_changed: 3
---

# Phase 7 Plan 06: Custom Server Entry Point and Env Documentation Summary

**One-liner:** Custom Next.js server.ts that registers cron jobs at startup via tsx server.ts replacing next dev/start, with all 7 CRON+SMTP env vars documented in .env.example.

---

## What Was Built

### Task 1: Create server.ts and update package.json scripts

Created `code/server.ts` — a custom HTTP server that wraps Next.js and calls `startScheduler()` after `app.prepare()` resolves. The scheduler fires exactly once per process start (no hot-reload duplication risk).

Updated `package.json` to route both `dev` and `start` scripts through `tsx server.ts`. All other scripts (`build`, `lint`, `test`, `test:run`, `seed`, `migrate:auth`) are unchanged.

**Key files:**
- `code/server.ts` — custom server entry point
- `code/package.json` — scripts.dev and scripts.start updated

### Task 2: Add CRON and SMTP env vars to .env.example

Appended 7 new environment variables to `.env.example` with detailed comments explaining each:
- `CRON_AUTO_DETECT_TIME=23:00`
- `CRON_DIGEST_TIME=09:00`
- `EMAIL_FROM=digest@yourteam.local`
- `SMTP_HOST=`
- `SMTP_PORT=587`
- `SMTP_USER=`
- `SMTP_PASS=`

All existing vars (`MONGODB_URI`, `AUTH_TOKEN`, `SEED_ACCOUNTS`, `ANTHROPIC_API_KEY`, `NEXT_PUBLIC_APP_URL`, `JWT_SECRET`, `JWT_EXPIRY`, `HOST_EMAIL`, `SEED_PASSWORD`) are preserved.

---

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing] Force-tracked .env.example with git add -f**
- **Found during:** Task 2 commit
- **Issue:** Next.js scaffold `.gitignore` contains `.env*` which accidentally excludes `.env.example` (a template file with no secrets). The file was untracked despite being committed in prior phases only because it didn't exist yet.
- **Fix:** Used `git add -f code/.env.example` to force-track the file. Added explanation in commit message.
- **Files modified:** none (git tracking only)
- **Commit:** 691f57a

---

## Verification Results

```
grep "tsx server.ts" package.json     -> lines 6 and 8 (dev and start)
grep -c "startScheduler" server.ts    -> 2 (import + call)
grep -n "app.prepare" server.ts       -> line 13
npx tsc --noEmit | grep server.ts     -> (no output — no errors)
all 7 new env vars present as key=value in .env.example
```

---

## Self-Check

Files exist:
- code/server.ts — FOUND
- code/package.json — FOUND (modified)
- code/.env.example — FOUND (modified)

Commits:
- f689650 — Task 1 (server.ts + package.json)
- 691f57a — Task 2 (.env.example)

## Self-Check: PASSED
