# Phase 1: Foundation - Context

**Gathered:** 2026-03-13
**Status:** Ready for planning

<domain>
## Phase Boundary

Scaffold the Next.js App Router project with TypeScript and Tailwind, establish the MongoDB Atlas connection singleton, define all 5 Mongoose models (Account, Project, Update, ActivityLog, Notification) with full production schemas and indexes, protect every API route with per-user token auth middleware, create a seed script for team accounts, and document all environment variables in `.env.example`.

Nothing user-visible is built in this phase. Every subsequent phase builds on this foundation.

</domain>

<decisions>
## Implementation Decisions

### Authentication
- Per-user tokens stored in the Account collection (token field on each account document)
- Token passed via `Authorization: Bearer <token>` header on every API request
- Auth middleware looks up the token in DB and attaches the full Account document to the request context as `req.user`
- Every route handler has access to the authenticated user via `req.user` — no re-lookup needed in later phases
- A one-time `npm run seed` script creates the initial team accounts and prints their tokens
- 401 returned for any request without a valid token

### Mongoose Schema Depth
- Full production schemas from TEAM-SYNC.md spec in Phase 1 — all fields, validators, and defaults for all 5 models
- Strict mode on (Mongoose default) — unknown fields silently stripped, schema acts as contract
- Each model file exports a TypeScript Document type (e.g. `AccountDocument`, `ProjectDocument`) for use across the codebase
- Models barrel-exported from `src/models/index.ts`

### Index Creation Strategy
- Indexes declared inline in each Mongoose schema via `schema.index()`
- Mongoose creates indexes automatically on first connection (autoIndex: true — the default)
- No separate setup script needed; indexes are version-controlled alongside schema definitions

### Test Runner
- Vitest — zero config for TypeScript + ESM, faster cold start, nearly identical API to Jest
- Test files collocated with source: `*.test.ts` / `*.test.tsx`

### Claude's Discretion
- Exact token generation algorithm (e.g. `crypto.randomBytes(32).toString('hex')`)
- Specific Mongoose validators and error messages
- ESLint / Prettier config details
- `next.config.js` options beyond defaults

</decisions>

<code_context>
## Existing Code Insights

### Reusable Assets
- None — greenfield project, no existing code

### Established Patterns
- Next.js App Router with TypeScript and Tailwind (stack locked)
- `src/` directory layout per STRUCTURE.md: `app/`, `models/`, `lib/`, `jobs/`, `components/`
- `@/` path alias mapping to `src/`
- kebab-case for lib/job files, PascalCase for models and components

### Integration Points
- `src/lib/db.ts` — MongoDB connection singleton (all models import from here before first use)
- `src/app/api/` — All API routes protected by auth middleware
- `src/models/index.ts` — Barrel export for all 5 models

</code_context>

<specifics>
## Specific Ideas

- TEAM-SYNC.md (`TEAM-SYNC.md`) is the authoritative schema reference — all model fields, index specs, and query patterns are defined there. Planner should read Section 3 (schemas) directly.
- Seed script should output each user's token clearly to stdout for distribution to team members.

</specifics>

<deferred>
## Deferred Ideas

None — discussion stayed within phase scope.

</deferred>

---

*Phase: 01-foundation*
*Context gathered: 2026-03-13*
