---
phase: 09-self-hosting-docker-compose-pwa
plan: "01"
subsystem: infra
tags: [docker, docker-compose, dockerfile, esbuild, next-standalone, mongodb-atlas, env]

# Dependency graph
requires:
  - phase: 07-cron-jobs-and-automation
    provides: server.ts custom server with scheduler that gets compiled for Docker entrypoint
  - phase: 06-auth-overhaul
    provides: JWT_SECRET, JWT_EXPIRY, HOST_EMAIL, SEED_PASSWORD env vars referenced in .env.example
provides:
  - Multi-stage Dockerfile producing minimal standalone Next.js image with compiled server.ts entrypoint
  - docker-compose.yml at project root for single-command local self-hosting
  - esbuild build:server script compiling server.ts to dist-server/server.js
  - .env.example with three-tiered sections (required / DB host first-run / optional)
affects: [09-02-bootstrap-endpoint, 09-03-pwa-serwist]

# Tech tracking
tech-stack:
  added: [esbuild@^0.27.4]
  patterns:
    - Multi-stage Docker build (deps → builder → runner) with standalone Next.js output
    - esbuild bundle for server.ts with --external:next to avoid Next.js runtime bundling issues
    - docker-compose env_file pointing to .env.local at project root (separate from code/ dir)

key-files:
  created:
    - code/Dockerfile
    - code/.dockerignore
    - code/tsconfig.server.json
    - docker-compose.yml
  modified:
    - code/next.config.ts
    - code/package.json
    - code/.env.example

key-decisions:
  - "esbuild (not tsc) for server.ts compilation: produces self-contained bundle with correct --external handling for Next.js internals, avoiding CommonJS/ESM interop issues"
  - "tsconfig.server.json retained as type-check reference (tsc --noEmit), not for actual compilation"
  - "docker-compose.yml at project root (not inside code/) so env_file can reference .env.local alongside it"
  - "No mongo service in docker-compose.yml — Atlas is the DB, only URI needed in .env.local"
  - "HOSTNAME=0.0.0.0 in Dockerfile runner stage so container listens on all interfaces"
  - "AUTH_TOKEN and SEED_ACCOUNTS removed from .env.example — deprecated by Phase 6 auth overhaul"

patterns-established:
  - "esbuild bundle pattern for custom Next.js server: --bundle --platform=node --external:next --external:sharp"
  - "Three-tier .env.example: REQUIRED / DB HOST first-run / OPTIONAL"

requirements-completed: [DOCKER-01, DOCKER-02, DOCKER-03, DOCKER-04, DOCKER-05]

# Metrics
duration: 5min
completed: 2026-03-24
---

# Phase 9 Plan 01: Docker Infrastructure Summary

**Multi-stage Dockerfile with esbuild-compiled server.ts entrypoint, docker-compose.yml for single-command Atlas-connected self-hosting, and three-tiered .env.example replacing deprecated AUTH_TOKEN/SEED_ACCOUNTS**

## Performance

- **Duration:** 5 min
- **Started:** 2026-03-24T17:03:23Z
- **Completed:** 2026-03-24T17:08:00Z
- **Tasks:** 2
- **Files modified:** 7

## Accomplishments

- Multi-stage Dockerfile (deps → builder → runner) builds minimal standalone Next.js image with non-root `nextjs` user and healthcheck
- docker-compose.yml at project root orchestrates single app service reading `.env.local` via `env_file` — no mongo service (Atlas URI only)
- esbuild `build:server` script bundles `server.ts` to `dist-server/server.js` with correct `--external:next` flags; `start` script updated to `node dist-server/server.js`
- `next.config.ts` updated with `output: "standalone"` so `next build` produces `.next/standalone/`
- `tsconfig.server.json` created for CommonJS type-check reference
- `.env.example` fully rewritten: AUTH_TOKEN and SEED_ACCOUNTS removed, three clearly-labelled tiers

## Task Commits

Each task was committed atomically:

1. **Task 1: Docker infrastructure** - `8f8288f` (feat)
2. **Task 2: Rewrite .env.example** - `d3f1740` (feat)

## Files Created/Modified

- `code/Dockerfile` - Three-stage build: deps (npm ci --omit=dev), builder (next build + build:server), runner (standalone copy, non-root user, healthcheck)
- `code/.dockerignore` - Excludes node_modules, .next, dist-server, .git, .planning, .claude, data/, .env*
- `code/tsconfig.server.json` - Extends tsconfig.json, module: commonjs, noEmit: false, outDir: dist-server
- `docker-compose.yml` - Single app service, build context ./code, ports 3000:3000, env_file .env.local, restart: unless-stopped
- `code/next.config.ts` - Added `output: "standalone"` — only change
- `code/package.json` - Added build:server (esbuild), updated start to node dist-server/server.js, added esbuild devDependency
- `code/.env.example` - Three-tiered sections: REQUIRED / DB HOST first-run / OPTIONAL; AUTH_TOKEN and SEED_ACCOUNTS removed

## Decisions Made

- **esbuild over tsc for server.ts compilation:** esbuild produces a single self-contained bundle with correct `--external` handling for Next.js internals, avoiding CommonJS/ESM interop failures that tsc encounters with the Next.js server runtime. tsconfig.server.json is retained for type-check reference via `tsc --noEmit`.
- **docker-compose.yml at project root:** The `env_file: .env.local` path resolves relative to docker-compose.yml location. Placing it at root alongside `.env.local` is the natural layout for end users.
- **No mongo service:** Atlas is the shared DB — only the connection URI is needed. A local mongo container would create divergence from the production Atlas instance.

## Deviations from Plan

None — plan executed exactly as written. The esbuild-over-tsc decision was already documented in the plan itself (not a runtime deviation).

## Issues Encountered

None.

## User Setup Required

None — no external service configuration required by this plan. Users follow the existing `.env.example` instructions to populate `.env.local` before running `docker-compose up --build`.

## Next Phase Readiness

- Docker build pipeline fully configured; `docker-compose up --build` will work once `.env.local` is populated
- Prerequisite for 09-02 (bootstrap endpoint) and 09-03 (PWA/serwist)
- Fallback documented in plan: if esbuild causes runtime issues, switch `build:server` to `tsc -p tsconfig.server.json` (tsconfig.server.json already created)

---
*Phase: 09-self-hosting-docker-compose-pwa*
*Completed: 2026-03-24*
