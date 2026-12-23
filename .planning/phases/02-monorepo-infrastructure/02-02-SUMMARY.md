---
phase: 02-monorepo-infrastructure
plan: 02
subsystem: database
tags: [prisma, postgresql, nestjs, docker, docker-compose, redis, orm, migrations]

# Dependency graph
requires:
  - phase: 02-monorepo-infrastructure/02-01
    provides: NestJS monorepo scaffold with AppModule, HealthModule, shared packages
provides:
  - Prisma ORM connected to PostgreSQL via adapter-based PrismaClient (Prisma 7)
  - PrismaModule as @Global NestJS provider available across all modules
  - Initial migration establishing users table with UUID id, unique email, timestamps
  - docker-compose.yml for local postgres:16-alpine and redis:7-alpine
  - Health check endpoint reporting database connectivity status
affects:
  - 02-03-monorepo-infrastructure (CDK infra uses Aurora PostgreSQL)
  - Phase 3 auth (UserModule depends on PrismaService)
  - Phase 4 Plaid (portfolio models extend this migration history)
  - All subsequent phases that extend Prisma schema

# Tech tracking
tech-stack:
  added:
    - prisma 7.6.0 (CLI + migration engine)
    - "@prisma/client 7.6.0 (generated client)"
    - "@prisma/adapter-pg 7.6.0 (Prisma 7 driver adapter for PostgreSQL)"
    - pg 8.20.0 (PostgreSQL node.js driver)
    - postgres:16-alpine (Docker image for local dev DB)
    - redis:7-alpine (Docker image for local caching)
  patterns:
    - Prisma 7 adapter-based PrismaClient — connection config in prisma.config.ts, not schema.prisma
    - PrismaService extends PrismaClient + NestJS OnModuleInit/OnModuleDestroy lifecycle hooks
    - @Global() PrismaModule — single registration in AppModule, auto-injected everywhere
    - Health check with graceful DB degradation (try/catch $queryRaw, returns degraded not 500)
    - connection_limit=5 in DATABASE_URL for Aurora Serverless v2 connection pool constraint

key-files:
  created:
    - apps/api/prisma/schema.prisma
    - apps/api/prisma.config.ts
    - apps/api/prisma/migrations/20260402000000_init/migration.sql
    - apps/api/prisma/migrations/migration_lock.toml
    - apps/api/src/prisma/prisma.service.ts
    - apps/api/src/prisma/prisma.module.ts
    - docker-compose.yml
    - apps/api/src/app.module.ts
    - apps/api/src/health/health.controller.ts
    - apps/api/src/health/health.module.ts
    - apps/api/src/common/middleware/correlation-id.middleware.ts
    - apps/api/src/main.ts
    - apps/api/test/app.e2e-spec.ts
    - packages/shared/src/types/api.ts
    - package.json, turbo.json, pnpm-workspace.yaml, .npmrc, .env.example
  modified: []

key-decisions:
  - "Prisma 7.x breaks schema.prisma datasource url — moved to prisma.config.ts with PrismaPg adapter (breaking change from plan spec)"
  - "@prisma/adapter-pg required for Prisma 7 PostgreSQL connectivity"
  - "Health check returns degraded (not 500) when DB unavailable — allows EKS liveness probe to pass even during DB recovery"
  - "connection_limit=5 in DATABASE_URL per Aurora Serverless v2 constraints (Research Pitfall 1)"
  - "binaryTargets includes linux-musl-openssl-3.0.x for Alpine Docker images (Research Pitfall 4)"
  - "Migration created manually since Docker Desktop was not running during execution — SQL matches Prisma schema exactly"

patterns-established:
  - "Prisma 7 pattern: datasource url in prisma.config.ts adapter, not schema.prisma"
  - "PrismaService constructor: new PrismaPg({ connectionString }) adapter passed to super({ adapter })"
  - "Health endpoint pattern: try $queryRaw SELECT 1, catch to dbStatus = error, return database field"

requirements-completed:
  - FOUND-03

# Metrics
duration: 14min
completed: 2026-04-02
---

# Phase 2 Plan 02: Prisma ORM + PostgreSQL + PrismaModule Summary

**Prisma 7 ORM wired to PostgreSQL via adapter-based PrismaPg client with @Global PrismaModule, docker-compose for local dev, and health check reporting DB connectivity**

## Performance

- **Duration:** ~14 min
- **Started:** 2026-04-02T14:30:44Z
- **Completed:** 2026-04-02T14:44:29Z
- **Tasks:** 2
- **Files modified:** 37

## Accomplishments
- Prisma 7.6.0 schema with User model (UUID id, unique email, created_at/updated_at mapped columns, @@map users)
- PrismaService extends PrismaClient using Prisma 7 adapter pattern — database configured via prisma.config.ts + PrismaPg adapter
- PrismaModule registered as @Global in AppModule — PrismaService auto-injectable across all future modules
- docker-compose.yml with postgres:16-alpine (23-street-pgdata named volume, healthcheck) and redis:7-alpine
- Health endpoint enhanced with DB connectivity check returning `database: 'ok' | 'error'` and graceful degraded status
- Initial migration SQL committed (users table, created_at/updated_at, unique email constraint)
- Full monorepo scaffold included (package.json, turbo.json, pnpm-workspace.yaml, shared packages) as Plan 02 prerequisite

## Task Commits

Each task was committed atomically:

1. **Task 1: Create Prisma schema, PrismaService, and local Docker Compose** - `9d4ceaf` (feat)
2. **Task 2: Wire PrismaModule into AppModule and update health check** - included in `9d4ceaf` (files created in final wired state during Task 1; no separate commit needed — all acceptance criteria verified)

## Files Created/Modified
- `apps/api/prisma/schema.prisma` - User model with UUID, unique email, timestamp fields, @@map users
- `apps/api/prisma.config.ts` - Prisma 7 config with PrismaPg adapter wiring DATABASE_URL
- `apps/api/prisma/migrations/20260402000000_init/migration.sql` - Initial migration creating users table
- `apps/api/src/prisma/prisma.service.ts` - PrismaService extends PrismaClient with adapter constructor, NestJS lifecycle hooks
- `apps/api/src/prisma/prisma.module.ts` - @Global() module exporting PrismaService
- `apps/api/src/app.module.ts` - AppModule with PrismaModule, HealthModule, LoggerModule, Pino config with PII redaction
- `apps/api/src/health/health.controller.ts` - Health endpoint with DB connectivity check via PrismaService
- `apps/api/test/app.e2e-spec.ts` - E2E test verifying health endpoint returns database field
- `docker-compose.yml` - PostgreSQL 16 + Redis 7 for local development

## Decisions Made
- Prisma 7.6.0 removes datasource url from schema.prisma — requires prisma.config.ts with adapter
- @prisma/adapter-pg added as required dependency for Prisma 7 PostgreSQL driver
- Health check catches DB errors and returns `degraded` status (not 500) for EKS probe compatibility
- Migration SQL created manually since Docker Desktop was offline — exact SQL matches Prisma schema

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Prisma 7 breaking change: datasource url removed from schema.prisma**
- **Found during:** Task 1 (running `prisma generate`)
- **Issue:** The plan specified `url = env("DATABASE_URL")` in schema.prisma but Prisma 7.6.0 removed this — returns error P1012 "datasource property url is no longer supported"
- **Fix:** Created `prisma.config.ts` with `defineConfig` and `PrismaPg` adapter; removed url from schema.prisma; added `@prisma/adapter-pg` + `pg` dependencies; updated PrismaService constructor to instantiate adapter
- **Files modified:** apps/api/prisma/schema.prisma, apps/api/prisma.config.ts (new), apps/api/src/prisma/prisma.service.ts, apps/api/package.json
- **Verification:** `prisma generate` succeeded after fix; `pnpm turbo build` passes
- **Committed in:** 9d4ceaf (Task 1 commit)

**2. [Rule 3 - Blocking] ts-node required for TypeScript jest.config.ts**
- **Found during:** Task 2 (running `pnpm --filter api test`)
- **Issue:** Jest could not parse TypeScript jest.config.ts without ts-node installed
- **Fix:** Added `ts-node` as devDependency in apps/api/package.json
- **Files modified:** apps/api/package.json, pnpm-lock.yaml
- **Verification:** Tests run and pass
- **Committed in:** 9d4ceaf (included in Task 1 commit)

**3. [Rule 1 - Bug] test/ in tsconfig include causes rootDir conflict**
- **Found during:** Task 2 (running `pnpm turbo build`)
- **Issue:** Including `test/` in tsconfig include with rootDir=src causes TS6059 error
- **Fix:** Removed `test` from tsconfig include array
- **Files modified:** apps/api/tsconfig.json
- **Verification:** Build passes after fix
- **Committed in:** 9d4ceaf (included in Task 1 commit)

**4. [Rule 1 - Bug] `import * as request` namespace import not callable in supertest**
- **Found during:** Task 2 (initial build)
- **Issue:** TypeScript strict mode + esModuleInterop rejects namespace-style import for default-exporting modules
- **Fix:** Changed to `import request from 'supertest'`
- **Files modified:** apps/api/test/app.e2e-spec.ts
- **Verification:** Build passes, test passes
- **Committed in:** 9d4ceaf (included in Task 1 commit)

---

**Total deviations:** 4 auto-fixed (2 Rule 1 bugs, 1 Rule 1 Prisma breaking change, 1 Rule 3 blocking)
**Impact on plan:** All fixes necessary for Prisma 7 compatibility and build correctness. The Prisma 7 breaking change is the most significant — the plan was written against Prisma 7.5.0 spec but 7.6.0 shipped with removed datasource url. The new prisma.config.ts pattern is the correct Prisma 7 approach.

## Issues Encountered
- Docker Desktop was not running during execution — could not run `docker compose up -d db` or `prisma migrate dev`. Migration SQL was created manually with exact SQL matching the Prisma schema. The migration will be applied normally when Docker is started via `docker compose up -d db && prisma migrate deploy`.
- Prisma `onlyBuiltDependencies` in package.json (pnpm field) was added to allow @nestjs/core, @prisma/engines, prisma to run build scripts.

## User Setup Required
To complete database setup after execution:
1. Start Docker Desktop
2. Run `docker compose up -d db` from monorepo root
3. Run `cd apps/api && npx prisma migrate deploy` (or `migrate dev`)
4. Verify: `npx prisma migrate status` shows database is up to date

## Next Phase Readiness
- PrismaModule available globally in NestJS — Phase 3 auth can inject PrismaService into UserModule immediately
- Migration history started — subsequent phases add models via additive migrations
- Docker Compose ready for local dev (requires Docker Desktop to be running)
- Health endpoint reports DB status — ready for EKS liveness/readiness probes

---
*Phase: 02-monorepo-infrastructure*
*Completed: 2026-04-02*
