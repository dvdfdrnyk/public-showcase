---
phase: 11-repo-read-path-conventions
plan: 01
subsystem: database
tags: [mongoose, mongodb, ttl-index, audit-log, schema, github-cache]

# Dependency graph
requires:
  - phase: 10-github-auth-storage-hybrid-foundation
    provides: "AuditLog Mongoose model (code/src/models/AuditLog.ts) — Plan 11-01 extends this in place with 4 new action enum values + 5 optional Phase 11 fields"
provides:
  - "RepoCache Mongoose model (code/src/models/RepoCache.ts) with compound unique key {repo_owner, repo_name, path, ref}, TTL index on expires_at, and kind: 'tree' | 'blob' discriminator"
  - "AuditLog action enum widened from 10 → 14 values (Phase 11 additions: convention_deviation_observed, team_sync_yml_invalid, team_sync_yml_unknown_key, github_rate_limit_reached)"
  - "AuditLog 5 new optional fields (deviation_type, expected, actual, rate_limit_resets_at, yml_error_message) for Phase 11 telemetry"
  - "AuditAction type alias re-exported from AuditLog.ts for call-site type-safety surface (Plan 11-02 repoints code/src/lib/audit.ts at it)"
  - "RepoCache it.todo test scaffold (8 placeholders) ready for Plan 11-02 to fill in"
affects: [11-02 cache-lib, 11-03 api-routes, 11-04 components, 11-05 page-integration]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "TTL via dedicated `expires_at: Date` field + `expireAfterSeconds: 0` — MongoDB deletes exactly when the field's value passes (vs RequestLog's static N-day TTL on `timestamp`)"
    - "kind: 'tree' | 'blob' discriminator with optional content_b64 (blob rows) vs optional tree_entries[] (tree rows) — one collection, two row shapes, schema-enforced via enum"
    - "compressed: boolean flag colocated with content_b64 to encode gzip+base64 encoding of blobs >10 KB raw (RESEARCH Q4)"
    - "Append-only enum widening for shared AuditLog collection — existing 10 values untouched, 4 new values appended; backward-compatible with Phase 10 rows"

key-files:
  created:
    - "code/src/models/RepoCache.ts"
    - "code/src/models/RepoCache.test.ts"
    - ".planning/phases/11-repo-read-path-conventions/11-01-SUMMARY.md"
  modified:
    - "code/src/models/AuditLog.ts"

key-decisions:
  - "RepoCache TTL value (300s) intentionally NOT in the schema — stays in Plan 11-02's cache.ts as a configurable constant. Schema only enforces expires_at is a Date."
  - "Tree entries stored as embedded subdoc array (TreeEntrySchema with _id: false) rather than denormalized into separate rows — keeps one MongoDB round-trip per folder render."
  - "Three indexes on RepoCache, no more: compound-unique upsert key; TTL on expires_at; (owner,name,kind) bulk-purge query. Composite kind+path queries served via the compound unique index prefix."
  - "AuditLog `AuditAction` type re-exported as alias of `AuditLogAction` — code/src/lib/audit.ts's local AuditAction definition is left untouched in Plan 11-01 scope (per MED-4 assignment to Plan 11-02 T1); the re-export gives Plan 11-02 a single import point when it repoints the lib type."
  - "AuditLogDeviationType is the authoritative source of deviation_type enum values (6 incl. tree_truncated per RESEARCH Q6); the schema validator uses the same const array so the runtime enum matches the TS type."

patterns-established:
  - "Per-row TTL via `expires_at` field + `expireAfterSeconds: 0` — first model in the codebase to use per-row TTL (RequestLog/AuditLog use static N-day TTL on `timestamp`). Future phases needing time-bounded caches should mirror this."
  - "Discriminator-via-enum-field-with-optional-discriminant-payloads pattern (RepoCache.kind + optional content_b64 / tree_entries) — minimal alternative to Mongoose `discriminator()` machinery when only two shapes exist."
  - "Append-only enum extension across phases: a downstream phase widens an upstream phase's enum without renaming or removing values, leaving old rows valid. Both AuditLogAction and AuditLogDeviationType demonstrate this."

requirements-completed: [READ-04]

# Metrics
duration: ~3min
completed: 2026-05-21
---

# Phase 11 Plan 01: Schema layer — RepoCache + AuditLog enum extension Summary

**RepoCache Mongoose model (compound-unique key + per-row TTL + tree/blob discriminator) and AuditLog widening from 10 to 14 action values plus 5 optional Phase 11 telemetry fields — the schema substrate every downstream Phase 11 plan compiles against.**

## Performance

- **Duration:** ~3 min
- **Started:** 2026-05-21T21:36:00Z
- **Completed:** 2026-05-21T21:38:46Z
- **Tasks:** 3
- **Files created:** 2 (RepoCache.ts, RepoCache.test.ts) + 1 summary
- **Files modified:** 1 (AuditLog.ts)

## Accomplishments

- **RepoCache model** — `code/src/models/RepoCache.ts` ships with the exact D-02 schema: TypeScript `TreeEntry` + `RepoCacheDocument` interfaces, embedded `TreeEntrySchema` (`_id: false`), three indexes (compound unique upsert key, TTL on `expires_at` with `expireAfterSeconds: 0`, bulk-purge `{owner,name,kind}`), and idempotent registration via `mongoose.models.RepoCache ??`.
- **RESEARCH Q4 fold-in** — `compressed?: boolean` field added to the schema (CONTEXT D-02 omitted but RESEARCH Q4 derived). Cache write path (Plan 11-02) gzip-encodes blobs >10 KB raw and sets this flag; cache read path decompresses.
- **AuditLog extension** — `code/src/models/AuditLog.ts` enum widened from 10 → 14 values (append-only, Phase 10 values untouched). 5 new optional fields added (`deviation_type`, `expected`, `actual`, `rate_limit_resets_at`, `yml_error_message`). New `AuditLogDeviationType` union (6 values, includes `tree_truncated` per RESEARCH Q6). `AuditAction` re-exported as alias of `AuditLogAction` for the call-site type-safety surface.
- **RepoCache test scaffold** — `code/src/models/RepoCache.test.ts` with 8 `it.todo(...)` placeholders + MongoMemoryServer lifecycle mirroring `AuditLog.test.ts`. Plan 11-02 will replace placeholders with real assertions once the cache lib lands.

## Task Commits

1. **Task 1: Create RepoCache Mongoose model** — `b445f3f` (feat)
2. **Task 2: Extend AuditLog enum + add 5 optional fields** — `c5f39f3` (feat)
3. **Task 3: Create RepoCache it.todo test scaffold** — `769ac5d` (test)

_(No plan-metadata commit in this worktree — the orchestrator handles ROADMAP/STATE updates after the wave merges.)_

## Files Created/Modified

- `code/src/models/RepoCache.ts` *(created)* — Mongoose model + 3 indexes + idempotent registration; exports `RepoCacheDocument`, `TreeEntry`, default `RepoCache`.
- `code/src/models/RepoCache.test.ts` *(created)* — vitest scaffold with 8 `it.todo` placeholders + MongoMemoryServer lifecycle.
- `code/src/models/AuditLog.ts` *(modified)* — append-only widening of `AuditLogAction` enum + 5 new optional doc fields + `AuditLogDeviationType` union + `AuditAction` type alias re-export.

## Decisions Made

- **TTL constant location: Plan 11-02, not the schema.** Per plan text, the 5-minute TTL (300s) lives in `code/src/lib/github/cache.ts` so it remains configurable in one place. The schema only enforces `expires_at: Date`.
- **Tree entries as embedded subdoc array, not separate rows.** Keeps one round-trip per folder render; matches Phase 10's `Account.github_*_enc` embedded-field pattern over a join.
- **`AuditAction` re-exported as alias, not duplicated.** Both `AuditLogAction` and `AuditAction` point at the same union. Plan 11-02 T1 (per MED-4) repoints `code/src/lib/audit.ts`'s local `AuditAction` at this re-export so the audit lib's input type auto-widens with every future enum extension. Phase 11-01 leaves `code/src/lib/audit.ts` untouched — it's still narrow at 10 actions but doesn't break compilation because no Phase 11 caller exists yet.
- **`AuditLogDeviationType` extracted as named export, not inlined.** Downstream code (`code/src/lib/github/conventions.ts` in Plan 11-02) needs to construct deviation events with a typed union; exporting the type avoids string-literal duplication.

## Deviations from Plan

None — plan executed exactly as written.

The plan permitted (and the executor confirmed) that `code/src/lib/audit.ts`'s local `AuditAction` type still narrows to 10 values; widening that lib's input type is explicitly Plan 11-02 T1 (MED-4 assignment). The re-exported `AuditAction` alias from `AuditLog.ts` is in place so Plan 11-02 can repoint with a single-line import change.

## Issues Encountered

- **`node_modules` was empty at worktree spawn** — verification commands (`npx tsc`, `npx vitest`) require an installed dependency tree. Ran `npm install --no-audit --no-fund --prefer-offline` once at the start (~26s, 668 packages); subsequent verification runs were warm. The install is local to the worktree and does NOT modify `package.json` / `package-lock.json` (orchestrator manages those at the main repo).

## User Setup Required

None — schema changes only; no external service configuration.

## Verification Summary (acceptance criteria)

- `cd code && npx tsc --noEmit` → exit 0 (no TypeScript errors).
- `cd code && npx vitest run src/models/` → exit 0 (1 file passed AuditLog.test.ts + RepoCache.test.ts; 36 cases — 8 passing + 28 todo across the models directory).
- `grep -E "expires_at|tree_entries|content_b64|compressed" code/src/models/RepoCache.ts` → 19 matches (≥4 required).
- `grep -c "RepoCacheSchema.index" code/src/models/RepoCache.ts` → 3 (exactly 3 required).
- `grep -c "convention_deviation_observed" code/src/models/AuditLog.ts` → 5 (≥1 required).
- `grep -E "deviation_type:|expected:|actual:|rate_limit_resets_at:|yml_error_message:" code/src/models/AuditLog.ts` → 5 lines (≥5 required).
- Existing 8 Phase 10 enum values still present in AuditLog.ts (verified via grep).

## Next Phase Readiness

- **Plan 11-02 (cache lib + GitHub client) unblocked** — imports `RepoCache` from `@/models/RepoCache` and the widened `AuditAction` from `@/models/AuditLog`; can fill in the 8 `it.todo` placeholders with real cache hit / miss / TTL / dup-key / compression / etag assertions.
- **Plans 11-03 (API routes), 11-04 (components), 11-05 (page integration) compile-unblocked** — all reference RepoCache + Phase 11 audit actions; without 11-01 they would have failed at import time.
- **Plan 11-02 T1 MED-4 carry-over** — repoint `code/src/lib/audit.ts`'s local `AuditAction` definition at `@/models/AuditLog`'s re-exported alias so `recordAudit({ action: 'github_rate_limit_reached', rate_limit_resets_at, ... })` type-checks. The re-export is already in place; one-line lib edit remains.

## Self-Check: PASSED

- FOUND: code/src/models/RepoCache.ts (created in commit b445f3f)
- FOUND: code/src/models/RepoCache.test.ts (created in commit 769ac5d)
- FOUND: code/src/models/AuditLog.ts (modified in commit c5f39f3)
- FOUND: commit b445f3f (T1 RepoCache model)
- FOUND: commit c5f39f3 (T2 AuditLog extension)
- FOUND: commit 769ac5d (T3 RepoCache test scaffold)
- VERIFIED: `npx tsc --noEmit` exit 0
- VERIFIED: `npx vitest run src/models/` exit 0 (8 passed, 28 todo)
- VERIFIED: 3 RepoCacheSchema.index calls (exactly the required count)
- VERIFIED: All 4 new AuditLog action enum values present
- VERIFIED: All 5 new AuditLog optional schema fields present
- VERIFIED: tree_truncated present in AuditLogDeviationType enum
- VERIFIED: Original 10 Phase 10 enum values intact

---
*Phase: 11-repo-read-path-conventions*
*Completed: 2026-05-21*
