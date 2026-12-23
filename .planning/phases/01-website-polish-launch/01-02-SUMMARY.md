---
phase: 01-website-polish-launch
plan: 02
subsystem: infra
tags: [lambda, postgresql, aws-sam, serverless, waitlist, pg, esbuild, typescript]

# Dependency graph
requires:
  - phase: 01-website-polish-launch
    provides: WaitlistForm component (01-01) that posts to VITE_WAITLIST_ENDPOINT
provides:
  - Lambda handler for waitlist POST endpoint (waitlist.ts)
  - PostgreSQL schema with waitlist table, UUID, unique email, JSONB session_data
  - AWS SAM template for Lambda Function URL deployment
  - Pending: deployed endpoint URL and VITE_WAITLIST_ENDPOINT env var (Task 3 awaiting human)
affects:
  - 01-03-PLAN.md (closing section integrates WaitlistForm — depends on VITE_WAITLIST_ENDPOINT being set)
  - 01-04-PLAN.md (production build and deploy)

# Tech tracking
tech-stack:
  added:
    - pg ^8.13.0 (PostgreSQL client for Lambda)
    - esbuild ^0.24.0 (Lambda bundle builder)
    - typescript ^5.8.0 (Lambda dev dependency)
    - "@types/pg" and "@types/aws-lambda" (type definitions)
  patterns:
    - Single pg Client per Lambda invocation (no pooling — appropriate for low-volume waitlist)
    - esbuild bundle targeting Node 20 producing dist/waitlist.js
    - Lambda Function URL (no API Gateway) for single-endpoint serverless
    - ALLOWED_ORIGIN env var for configurable CORS (dev: localhost:5173, prod: example.com)

key-files:
  created:
    - marketing-website/code/lambda/waitlist.ts
    - marketing-website/code/lambda/schema.sql
    - marketing-website/code/lambda/package.json
    - marketing-website/code/lambda/package-lock.json
    - marketing-website/code/lambda/template.yaml
    - marketing-website/code/lambda/.gitignore
  modified: []

key-decisions:
  - "Lambda Function URL instead of API Gateway — single endpoint, no cost, built-in CORS (per research D-01)"
  - "pg client (raw SQL) instead of Prisma — one INSERT, Prisma is overkill for a single Lambda function"
  - "ALLOWED_ORIGIN env var for CORS so localhost:5173 works in dev without code changes"
  - "No connection pooling — per research, new pg connection per invocation is fine for low-volume waitlist"
  - "ON CONFLICT (email) DO UPDATE — upsert semantics so duplicate signups update rather than error"

patterns-established:
  - "Lambda source in marketing-website/code/lambda/ — separate from frontend src/"
  - "esbuild bundle pattern: waitlist.ts -> dist/waitlist.js, node_modules and dist excluded from git"

requirements-completed: [WEB-03]

# Metrics
duration: 2min
completed: 2026-04-01
---

# Phase 1 Plan 02: Lambda Waitlist Handler Summary

**AWS Lambda handler with PostgreSQL upsert, esbuild bundle, and SAM Function URL template — ready for `sam deploy --guided` once human provisions PostgreSQL**

## Performance

- **Duration:** ~2 min
- **Started:** 2026-04-01T18:50:22Z
- **Completed:** 2026-04-01T18:51:56Z
- **Tasks:** 2/3 complete (Task 3 pending human action)
- **Files created:** 6

## Accomplishments

- Lambda handler validates name/email, upserts into PostgreSQL with ON CONFLICT, returns 200 on success
- CORS configured with ALLOWED_ORIGIN env var (defaults to https://example.com, override to http://localhost:5173 for dev)
- PostgreSQL schema creates waitlist table with UUID PK, UNIQUE email, JSONB session_data, two indexes
- SAM template ready for `sam deploy --guided` — DatabaseUrl parameter uses NoEcho, Function URL requires no API Gateway
- esbuild bundles TypeScript to dist/waitlist.js in 213ms, build verified exit 0

## Task Commits

Each task was committed atomically:

1. **Task 1: Create Lambda waitlist handler and database schema** - `a2b042e` (feat)
2. **Task 2: Create SAM deployment template** - `18e9008` (feat)
3. **Task 3: Provision PostgreSQL and deploy Lambda** - PENDING human action

## Files Created/Modified

- `marketing-website/code/lambda/waitlist.ts` - Lambda handler: CORS, input validation, pg upsert
- `marketing-website/code/lambda/schema.sql` - CREATE TABLE waitlist with UUID, UNIQUE email, JSONB, indexes
- `marketing-website/code/lambda/package.json` - esbuild + pg + TypeScript dependencies
- `marketing-website/code/lambda/package-lock.json` - Locked dependency tree
- `marketing-website/code/lambda/template.yaml` - SAM template: Function URL, DatabaseUrl param, CORS
- `marketing-website/code/lambda/.gitignore` - Excludes node_modules/ and dist/

## Decisions Made

- Used pg (raw SQL) instead of Prisma — single INSERT in a Lambda function doesn't warrant Prisma's schema/migration overhead
- Lambda Function URL over API Gateway — single endpoint, no cost difference, built-in CORS support
- ALLOWED_ORIGIN as environment variable — allows local dev override without code changes
- No connection pooling per research recommendation for low-volume waitlist (PgBouncer is anti-pattern here)

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered

None.

## User Setup Required

**External services require manual configuration.** Task 3 is a human-action checkpoint that cannot be automated:

1. Provision PostgreSQL (Neon free tier at https://neon.tech or AWS RDS free tier)
2. Run schema: `psql "CONNECTION_STRING" -f "marketing-website/code/lambda/schema.sql"`
3. Deploy Lambda: `cd "marketing-website/code/lambda" && npm run build && sam deploy --guided`
   - Stack name: `standard-waitlist`
   - Region: `us-east-1`
   - DatabaseUrl parameter: Postgres connection string
   - AllowedOrigin: `https://example.com`
4. Copy WaitlistEndpoint from deploy output
5. Test: `curl -X POST FUNCTION_URL -H "Content-Type: application/json" -d '{"name":"Test","email":"test@example.com","cta_source":"hero","session_data":{}}'`
6. Create `marketing-website/code/.env` with `VITE_WAITLIST_ENDPOINT=YOUR_FUNCTION_URL`

## Next Phase Readiness

- Lambda source code and SAM template are complete and verified (build passes)
- Task 3 blocks 01-03 (WaitlistForm needs VITE_WAITLIST_ENDPOINT to submit to a real endpoint)
- Once deployed and .env created, 01-03 and 01-04 can proceed

---
*Phase: 01-website-polish-launch*
*Completed: 2026-04-01 (Tasks 1-2 complete; Task 3 awaiting human)*

## Self-Check: PASSED

- `marketing-website/code/lambda/waitlist.ts` — FOUND
- `marketing-website/code/lambda/schema.sql` — FOUND
- `marketing-website/code/lambda/package.json` — FOUND
- `marketing-website/code/lambda/template.yaml` — FOUND
- `.planning/phases/01-website-polish-launch/01-02-SUMMARY.md` — FOUND
- Commit `a2b042e` (Task 1) — FOUND
- Commit `18e9008` (Task 2) — FOUND
