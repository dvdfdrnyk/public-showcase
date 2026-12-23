# Phase 1: Foundation - Research

**Researched:** 2026-03-13
**Domain:** Next.js App Router + Mongoose + MongoDB Atlas + Per-user token auth
**Confidence:** HIGH

---

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions

- Per-user tokens stored in the Account collection (token field on each account document)
- Token passed via `Authorization: Bearer <token>` header on every API request
- Auth middleware looks up the token in DB and attaches the full Account document to the request context as `req.user`
- Every route handler has access to the authenticated user via `req.user` — no re-lookup needed in later phases
- A one-time `npm run seed` script creates the initial team accounts and prints their tokens
- 401 returned for any request without a valid token
- Full production schemas from TEAM-SYNC.md spec in Phase 1 — all fields, validators, and defaults for all 5 models
- Strict mode on (Mongoose default) — unknown fields silently stripped, schema acts as contract
- Each model file exports a TypeScript Document type (e.g. `AccountDocument`, `ProjectDocument`) for use across the codebase
- Models barrel-exported from `src/models/index.ts`
- Indexes declared inline in each Mongoose schema via `schema.index()`
- Mongoose creates indexes automatically on first connection (autoIndex: true — the default)
- Vitest for testing
- Full production schemas from TEAM-SYNC.md — all fields, validators, and defaults for all 5 models

### Claude's Discretion

- Exact token generation algorithm (e.g. `crypto.randomBytes(32).toString('hex')`)
- Specific Mongoose validators and error messages
- ESLint / Prettier config details
- `next.config.js` options beyond defaults

### Deferred Ideas (OUT OF SCOPE)

None — discussion stayed within phase scope.
</user_constraints>

---

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|-----------------|
| FOUND-01 | Project scaffolded with Next.js App Router, TypeScript, Tailwind CSS | `create-next-app` command documented in Standard Stack + Architecture Patterns |
| FOUND-02 | MongoDB Atlas connection established via Mongoose with connection singleton | Connection singleton pattern in Code Examples; Mongoose global caching for Next.js hot reload |
| FOUND-03 | All 5 Mongoose models created (Account, Project, Update, ActivityLog, Notification) | Full schema definitions from TEAM-SYNC.md §3 in Code Examples; TypeScript Document types pattern |
| FOUND-04 | All MongoDB indexes created (projects, updates, activity_logs, accounts, notifications) | All 12 index declarations from TEAM-SYNC.md §4 captured; inline schema.index() pattern documented |
| FOUND-05 | Simple shared-token authentication middleware protects all API routes | Auth middleware pattern for Next.js App Router route handlers; withAuth wrapper pattern |
| FOUND-06 | Environment variable configuration documented in `.env.example` | All required env vars listed; `.env.example` pattern documented |
</phase_requirements>

---

## Summary

Phase 1 is a fully greenfield build — no `package.json`, no `src/` directory, nothing exists yet. The entire Next.js project must be scaffolded from scratch using `create-next-app`, then Mongoose models, the DB connection singleton, auth middleware, seed script, and `.env.example` must be built on top. All schemas are fully specified in `TEAM-SYNC.md §3` — the planner should reference those schemas directly rather than re-deriving them.

The primary technical challenge in this phase is the Next.js App Router auth pattern. App Router does not use Express middleware — instead, authentication wraps each route handler with a higher-order function (`withAuth`). The `req` object in App Router is `NextRequest`, not `express.Request`, so `req.user` is not natively supported; the pattern is to pass the user as a parameter from the wrapper or attach it via a closure. The recommended approach for this codebase is a `withAuth` wrapper that returns the handler function with the account attached as an argument.

The Mongoose connection singleton for Next.js requires special handling because Next.js hot-reloads modules in development, causing new connections on each reload without a global cache. The standard pattern is to store the Mongoose promise in `global` so it survives module re-evaluation. This is critical to get right in `src/lib/db.ts` or connections will exhaust the MongoDB Atlas free tier connection pool.

**Primary recommendation:** Scaffold with `create-next-app`, build `src/lib/db.ts` singleton first, define all 5 Mongoose models from TEAM-SYNC.md schemas, create `withAuth` wrapper, then seed script. Everything else in later phases depends on these foundations being correct.

---

## Standard Stack

### Core

| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| next | 15.x | Full-stack React framework, App Router, API routes | Project locked decision |
| react | 19.x (via Next.js) | UI library | Comes with Next.js 15 |
| typescript | 5.x | Type safety | Project locked decision |
| tailwindcss | 4.x | Utility CSS | Project locked decision (create-next-app bundles v4 with Next.js 15) |
| mongoose | 8.x | MongoDB ODM — schema validation, middleware, query building | Project locked decision |
| mongodb | 6.x (peer dep) | Native driver (installed automatically as mongoose peer dep) | Required by mongoose |

### Supporting

| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| vitest | 2.x | Test runner | Locked: all test files *.test.ts/*.test.tsx |
| @vitest/coverage-v8 | 2.x | Coverage reporting | With vitest |
| dotenv | 16.x | .env loading for scripts outside Next.js | Seed script, standalone jobs |

### Alternatives Considered

| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| Vitest | Jest | Jest requires more config for ESM/TypeScript; Vitest zero-config. Locked to Vitest. |
| Mongoose | Native mongodb driver | Mongoose adds schema validation and TypeScript type inference. Locked. |
| withAuth wrapper | Next.js middleware.ts | middleware.ts runs in Edge Runtime, can't use Mongoose. App Router handlers need a wrapper. |

### Installation

```bash
# 1. Scaffold Next.js project
npx create-next-app@latest . --typescript --tailwind --app --src-dir --no-git

# 2. Install MongoDB/Mongoose
npm install mongoose

# 3. Install test runner
npm install --save-dev vitest @vitest/coverage-v8

# 4. Install dotenv for seed script
npm install dotenv
```

---

## Architecture Patterns

### Recommended Project Structure

```
src/
├── app/
│   ├── api/                    # REST API route handlers
│   │   ├── projects/
│   │   │   └── route.ts
│   │   └── accounts/
│   │       └── route.ts
│   ├── page.tsx                # Root page (placeholder for Phase 1)
│   └── layout.tsx
├── models/
│   ├── Account.ts              # PascalCase — Mongoose model file
│   ├── Project.ts
│   ├── Update.ts
│   ├── ActivityLog.ts
│   ├── Notification.ts
│   └── index.ts                # Barrel export
├── lib/
│   ├── db.ts                   # Mongoose connection singleton
│   └── auth.ts                 # withAuth wrapper
├── scripts/
│   └── seed.ts                 # npm run seed — creates accounts + prints tokens
└── jobs/                       # Placeholder for Phase 6
```

### Pattern 1: Mongoose Connection Singleton for Next.js

**What:** Cache the Mongoose connection promise on the `global` object to survive hot-reloads in development.
**When to use:** Always — every API route calls `connectDB()` before touching any model.

```typescript
// src/lib/db.ts
import mongoose from 'mongoose';

const MONGODB_URI = process.env.MONGODB_URI!;

if (!MONGODB_URI) {
  throw new Error('MONGODB_URI environment variable is not set');
}

// Extend the global type to cache the connection
declare global {
  // eslint-disable-next-line no-var
  var mongoose: { conn: typeof import('mongoose') | null; promise: Promise<typeof import('mongoose')> | null };
}

const cached = global.mongoose ?? { conn: null, promise: null };
global.mongoose = cached;

export async function connectDB() {
  if (cached.conn) return cached.conn;

  if (!cached.promise) {
    cached.promise = mongoose.connect(MONGODB_URI, {
      bufferCommands: false,
    });
  }

  cached.conn = await cached.promise;
  return cached.conn;
}
```

### Pattern 2: Mongoose Model with TypeScript Document Type

**What:** Define a schema, create the model, and export a typed Document interface.
**When to use:** Every model file in `src/models/`.

```typescript
// src/models/Account.ts
import mongoose, { Schema, Document, Model } from 'mongoose';

// TypeScript interface for the document shape
export interface AccountDocument extends Document {
  name: string;
  email: string;
  token: string;
  tag_color: string;
  avatar_url: string | null;
  active_projects: mongoose.Types.ObjectId[];
  working_on_today: mongoose.Types.ObjectId[];
  unread_count: number;
  created_at: Date;
  updated_at: Date;
  // notification_preferences — see full schema
}

const accountSchema = new Schema<AccountDocument>(
  {
    name: { type: String, required: true },
    email: { type: String, required: true },
    token: { type: String, required: true },
    tag_color: { type: String, required: true, default: '#3B82F6' },
    avatar_url: { type: String, default: null },
    active_projects: [{ type: Schema.Types.ObjectId, ref: 'Project' }],
    working_on_today: [{ type: Schema.Types.ObjectId, ref: 'Project' }],
    unread_count: { type: Number, default: 0 },
    notification_preferences: {
      daily_digest: { type: Boolean, default: true },
      digest_time: { type: String, default: '09:00' },
      channels: { type: [String], default: ['in_app'] },
      in_app_enabled: { type: Boolean, default: true },
      muted_projects: [{ type: Schema.Types.ObjectId, ref: 'Project' }],
      notify_on: {
        thread_reply: { type: Boolean, default: true },
        thread_mention: { type: Boolean, default: true },
        auto_thread_created: { type: Boolean, default: true },
        project_added: { type: Boolean, default: true },
        project_removed: { type: Boolean, default: true },
        digest: { type: Boolean, default: true },
      },
    },
  },
  { timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' } },
);

// Inline index declarations — auto-created by Mongoose on connect (autoIndex: true)
accountSchema.index({ email: 1 }, { unique: true });
accountSchema.index({ token: 1 }, { unique: true });

// Prevent model re-registration on hot reload
const Account: Model<AccountDocument> =
  mongoose.models.Account ?? mongoose.model<AccountDocument>('Account', accountSchema);

export default Account;
```

### Pattern 3: withAuth Wrapper for App Router

**What:** Higher-order function that reads the Bearer token, looks up the account, and passes it into the route handler.
**When to use:** Every API route handler in `src/app/api/`.

```typescript
// src/lib/auth.ts
import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import Account, { AccountDocument } from '@/models/Account';

export type AuthedHandler = (
  req: NextRequest,
  context: { params: Record<string, string> },
  user: AccountDocument,
) => Promise<NextResponse>;

export function withAuth(handler: AuthedHandler) {
  return async (
    req: NextRequest,
    context: { params: Record<string, string> },
  ): Promise<NextResponse> => {
    const authHeader = req.headers.get('authorization');
    const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : null;

    if (!token) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    await connectDB();
    const user = await Account.findOne({ token }).lean<AccountDocument>();

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    return handler(req, context, user);
  };
}
```

Usage in a route handler:

```typescript
// src/app/api/projects/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth';

export const GET = withAuth(async (req, _context, user) => {
  // user is the full AccountDocument
  return NextResponse.json({ userId: user._id });
});
```

### Pattern 4: Models Barrel Export

```typescript
// src/models/index.ts
export { default as Account } from './Account';
export type { AccountDocument } from './Account';
export { default as Project } from './Project';
export type { ProjectDocument } from './Project';
export { default as Update } from './Update';
export type { UpdateDocument } from './Update';
export { default as ActivityLog } from './ActivityLog';
export type { ActivityLogDocument } from './ActivityLog';
export { default as Notification } from './Notification';
export type { NotificationDocument } from './Notification';
```

### Pattern 5: Seed Script

```typescript
// src/scripts/seed.ts
import 'dotenv/config';
import mongoose from 'mongoose';
import crypto from 'crypto';
import { connectDB } from '../lib/db';
import Account from '../models/Account';

const TEAM_MEMBERS = [
  { name: 'Alice', email: 'alice@team.local', tag_color: '#3B82F6' },
  { name: 'Bob',   email: 'bob@team.local',   tag_color: '#10B981' },
];

async function seed() {
  await connectDB();

  for (const member of TEAM_MEMBERS) {
    const token = crypto.randomBytes(32).toString('hex');
    await Account.findOneAndUpdate(
      { email: member.email },
      { ...member, token },
      { upsert: true, new: true },
    );
    console.log(`${member.name}: Bearer ${token}`);
  }

  await mongoose.disconnect();
}

seed().catch((err) => {
  console.error(err);
  process.exit(1);
});
```

### Anti-Patterns to Avoid

- **Creating new Mongoose connections per request:** Every API route must call the singleton `connectDB()`. Never call `mongoose.connect()` directly in a route handler.
- **Calling `mongoose.model()` without checking `mongoose.models` first:** In Next.js development, modules re-evaluate on hot reload. Always use `mongoose.models.ModelName ?? mongoose.model(...)` to prevent "Cannot overwrite model" errors.
- **Using Next.js `middleware.ts` for token auth:** The Edge Runtime used by `middleware.ts` cannot run Mongoose. The `withAuth` wrapper must live in the Node.js runtime, not the Edge Runtime.
- **Omitting `bufferCommands: false`:** Without this, Mongoose will queue up operations if the DB connection is not yet established. In serverless environments this can cause requests to hang rather than fail fast.
- **Using `req.user` via request mutation:** App Router's `NextRequest` is immutable. Pass the user as a function argument from `withAuth`, not via object mutation.

---

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Schema validation | Custom validator functions | Mongoose `required`, `enum`, `min/max` schema options | Mongoose handles type coercion, nested validation, and error messages |
| Unique index enforcement | Application-level uniqueness checks | Mongoose `{ unique: true }` index + catch duplicate key error (code 11000) | Race condition safe; enforced at DB layer |
| ObjectId generation for replies | `uuid()` or custom IDs | `new mongoose.Types.ObjectId()` at insert time | Consistent with MongoDB BSON, sortable by insertion time |
| Token generation | Math.random() | `crypto.randomBytes(32).toString('hex')` | Node.js built-in; cryptographically secure, no dep needed |
| Environment validation | Custom env check functions | Throw early in `db.ts` if `MONGODB_URI` is missing | Simple, fast-fail, no extra library |

**Key insight:** Mongoose handles the hard parts of schema contract enforcement. Don't replicate its validation logic in route handlers — define constraints once in the schema and let Mongoose enforce them.

---

## Common Pitfalls

### Pitfall 1: Mongoose "OverwriteModelError" on Hot Reload

**What goes wrong:** `Error: Cannot overwrite Account model once compiled` during Next.js development when saving any file.
**Why it happens:** `next dev` re-evaluates modules on every change. Each re-evaluation calls `mongoose.model('Account', schema)` again, and Mongoose throws if the model already exists in its internal registry.
**How to avoid:** Always guard model creation:
```typescript
const Account = mongoose.models.Account ?? mongoose.model('Account', accountSchema);
```
**Warning signs:** Error only appears in development, not production. Appears after first file save.

### Pitfall 2: MongoDB Atlas Connection Exhaustion

**What goes wrong:** Connection errors after a few requests in development, or slowdowns in serverless deployment.
**Why it happens:** Next.js creates a new module context for each API route in some configurations. Without the `global` cache, each invocation opens a new connection. M0 free tier has a connection limit (~500 for M0 shared but can be lower for shared clusters).
**How to avoid:** The `global.mongoose` cache in `src/lib/db.ts` prevents this. Do not use `mongoose.connect()` anywhere except inside the singleton check.
**Warning signs:** `MongoServerError: too many connections` in logs.

### Pitfall 3: Missing `token` Field in Account Schema

**What goes wrong:** `withAuth` middleware works but returns the lean AccountDocument without the `token` field (or vice versa).
**Why it happens:** `lean()` returns a plain JS object matching the schema. If `token` is not declared in the schema, Mongoose (strict mode on) silently strips it on write. It will never exist on any account document.
**How to avoid:** Confirm `token: { type: String, required: true }` is in the Account schema before building `withAuth`. Run seed script and verify token is stored.
**Warning signs:** `Account.findOne({ token })` returns null even when passing the correct token.

### Pitfall 4: Index Creation Timing

**What goes wrong:** `autoIndex: true` creates indexes on first connection but this can time out or fail silently in production if the DB user lacks the `createIndex` permission.
**Why it happens:** Mongoose's default `autoIndex: true` creates indexes on model registration. For MongoDB Atlas M0, the default database user does have index creation rights, but Atlas sometimes delays this on cold starts.
**How to avoid:** For Phase 1 this is fine — verify indexes are created in Atlas UI after first `npm run dev`. In later phases, consider `autoIndex: false` in production and run a setup script.
**Warning signs:** Queries that should use an index are doing collection scans (Atlas Performance Advisor will flag this).

### Pitfall 5: Next.js App Router `params` is a Promise in Next.js 15

**What goes wrong:** `params.id` is `undefined` in dynamic route handlers (`[id]/route.ts`).
**Why it happens:** Next.js 15 changed dynamic route `params` to be a Promise. You must `await params` before accessing fields.
**How to avoid:** In route handlers, use `const { id } = await context.params` (not `context.params.id` directly). The `withAuth` wrapper should accept `Promise<{ params: ... }>` or await params before forwarding.
**Warning signs:** `params.id` is undefined; TypeScript type error on `context.params` if types are kept up to date.

---

## Code Examples

Verified patterns from TEAM-SYNC.md (authoritative spec):

### Account Schema (from TEAM-SYNC.md §3.1)

Full field set — all fields must be present in `src/models/Account.ts`:

```typescript
// Fields: name, email, tag_color, avatar_url, active_projects[], working_on_today[],
// notification_preferences (nested), unread_count, created_at, updated_at
// NOTE: Add token field — per-user auth token (not in original spec schema,
// added by Phase 1 decision in CONTEXT.md)
```

### Project Schema (from TEAM-SYNC.md §3.2)

```typescript
// Fields: title, description, tags[{slug, label}], tracking_mode (enum: auto|manual|hybrid),
// paths[{path, type (local|git), branch}], repo_url, active_workers[], status (enum: active|paused|archived),
// created_by, created_at, updated_at
```

### Update (Thread) Schema (from TEAM-SYNC.md §3.3)

```typescript
// Fields: project_id, date (YYYY-MM-DD string), source (auto|manual),
// author_id (null for auto), authorship{origin, modified_by, modified_at, edit_count},
// synopsis, synopsis_format (plaintext|markdown), synopsis_history[],
// file_changes[{path, action, lines_changed, contributor_id}],
// contributors[], replies[{_id, author_id, body, attachments[], created_at, edited_at, edit_count}],
// is_pinned, created_at, updated_at
```

### ActivityLog Schema (from TEAM-SYNC.md §3.4)

```typescript
// Fields: project_id, date (YYYY-MM-DD string), total_changes, lines_added, lines_removed,
// contributors[], manual_updates_count, auto_updates_count, reply_count, intensity (0-4)
```

### Notification Schema (from TEAM-SYNC.md §3.6)

```typescript
// Fields: recipient_id, type (string enum), read (bool, default false),
// dismissed (bool, default false), project_id, thread_id, reply_id, actor_id,
// title, body, action_url, created_at
```

### All Required Indexes (from TEAM-SYNC.md §4)

```typescript
// Projects
projectSchema.index({ 'tags.slug': 1 });
projectSchema.index({ active_workers: 1 });
projectSchema.index({ status: 1, tracking_mode: 1 });

// Updates (threads)
updateSchema.index({ project_id: 1, date: -1 });
updateSchema.index({ date: -1 });
updateSchema.index({ project_id: 1, updated_at: -1 });
updateSchema.index({ contributors: 1 });

// ActivityLogs
activityLogSchema.index({ project_id: 1, date: -1 });
activityLogSchema.index({ date: -1, total_changes: -1 });

// Accounts
accountSchema.index({ email: 1 }, { unique: true });
accountSchema.index({ token: 1 }, { unique: true });  // Phase 1 addition for auth

// Notifications
notificationSchema.index({ recipient_id: 1, created_at: -1 });
notificationSchema.index({ recipient_id: 1, read: 1 });
notificationSchema.index({ recipient_id: 1, type: 1 });
notificationSchema.index({ thread_id: 1 });
notificationSchema.index({ created_at: 1 }, { expireAfterSeconds: 7776000 }); // TTL: 90 days
```

### package.json scripts

```json
{
  "scripts": {
    "dev": "next dev",
    "build": "next build",
    "start": "next start",
    "lint": "next lint",
    "test": "vitest",
    "test:run": "vitest run",
    "seed": "tsx src/scripts/seed.ts"
  }
}
```

Note: `seed` script requires `tsx` (`npm install --save-dev tsx`) to run TypeScript files directly.

### tsconfig.json path alias (required for `@/` imports)

```json
{
  "compilerOptions": {
    "strict": true,
    "paths": {
      "@/*": ["./src/*"]
    }
  }
}
```

`create-next-app` with `--src-dir` sets this up automatically.

---

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| `pages/api/` directory | `app/api/` App Router with `route.ts` | Next.js 13+ | Different function signatures; `req` is `NextRequest` not `IncomingMessage` |
| `mongoose.connect()` per request | Global cached singleton | Next.js 12+ | Required for serverless/Edge environments |
| Jest for TypeScript | Vitest | ~2022 | Zero config for ESM/TypeScript; locked to Vitest here |
| NextAuth for all auth | Simple per-user token for small teams | Always an option | Right choice for internal tool v1; NextAuth added in v2 if needed |
| `context.params.id` direct access | `await context.params` in Next.js 15 | Next.js 15 (Oct 2024) | Breaking change — params is now a Promise |

**Deprecated/outdated:**

- `pages/api/` pattern: Still works but deprecated for new projects using App Router. Do not mix.
- `process.env.MONGODB_URI` in client components: Never pass DB connection strings to the browser. Server components and route handlers only.

---

## Open Questions

1. **`tsx` vs `ts-node` for seed script**
   - What we know: `tsx` is the modern zero-config TypeScript runner; `ts-node` requires esm configuration
   - What's unclear: Whether user has preference
   - Recommendation: Use `tsx` as dev dependency (`npm install --save-dev tsx`). Faster, simpler.

2. **`next.config.js` vs `next.config.ts`**
   - What we know: Next.js 15 supports `next.config.ts`; `create-next-app` generates `.js` by default
   - What's unclear: `create-next-app` version will determine which is scaffolded
   - Recommendation: Accept whatever `create-next-app` generates; no custom config needed for Phase 1.

3. **Vitest config for Next.js**
   - What we know: Vitest needs `@vitejs/plugin-react` and path alias config to work with `@/` imports in Next.js
   - What's unclear: Whether `vitest.config.ts` needs explicit setup or if Next.js plugin handles it
   - Recommendation: Create `vitest.config.ts` with `@vitejs/plugin-react` and `resolve.alias` for `@/` → `src/`. Install `@vitejs/plugin-react` as dev dep.

---

## Validation Architecture

### Test Framework

| Property | Value |
|----------|-------|
| Framework | Vitest (locked decision) |
| Config file | `vitest.config.ts` — Wave 0 creates this |
| Quick run command | `npx vitest run --reporter=verbose` |
| Full suite command | `npx vitest run` |

### Phase Requirements → Test Map

| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| FOUND-01 | Next.js project scaffolded (package.json exists, next in deps) | smoke | `node -e "require('./package.json')" && npx next --version` | ❌ Wave 0 |
| FOUND-02 | `connectDB()` returns a Mongoose connection without error | unit | `npx vitest run src/lib/db.test.ts` | ❌ Wave 0 |
| FOUND-03 | All 5 models exist and can be imported without errors | unit | `npx vitest run src/models/index.test.ts` | ❌ Wave 0 |
| FOUND-04 | Indexes are registered in each schema (check `schema.indexes()`) | unit | `npx vitest run src/models/index.test.ts` | ❌ Wave 0 |
| FOUND-05 | `withAuth` returns 401 with no token; returns 200 with valid token | unit | `npx vitest run src/lib/auth.test.ts` | ❌ Wave 0 |
| FOUND-06 | `.env.example` file exists and lists all required variables | smoke | `node -e "const fs=require('fs'); const vars=['MONGODB_URI','SEED_ACCOUNTS']; const content=fs.readFileSync('.env.example','utf8'); vars.forEach(v=>{ if(!content.includes(v)) throw new Error('Missing: '+v); });"` | ❌ Wave 0 |

### Sampling Rate

- **Per task commit:** `npx vitest run --reporter=verbose`
- **Per wave merge:** `npx vitest run`
- **Phase gate:** Full suite green before `/gsd:verify-work`

### Wave 0 Gaps

- [ ] `vitest.config.ts` — Vitest configuration with React plugin and `@/` alias
- [ ] `src/lib/db.test.ts` — Tests `connectDB()` singleton behavior (requires mock or in-memory MongoDB)
- [ ] `src/models/index.test.ts` — Tests all 5 models import correctly and schema indexes are declared
- [ ] `src/lib/auth.test.ts` — Tests `withAuth` returns 401 without token, 401 with invalid token, passes user on valid token
- [ ] `@vitejs/plugin-react` dev dependency for Vitest
- [ ] `mongodb-memory-server` dev dependency (for DB tests without real Atlas connection)

---

## Sources

### Primary (HIGH confidence)

- `TEAM-SYNC.md` — Authoritative schema spec (§3 schemas, §4 indexes, §12 setup guide)
- `.planning/phases/01-foundation/01-CONTEXT.md` — All locked decisions
- `.planning/codebase/STACK.md` — Technology choices
- `.planning/codebase/STRUCTURE.md` — Directory layout
- `.planning/codebase/CONVENTIONS.md` — Naming and code style rules

### Secondary (MEDIUM confidence)

- Next.js 15 App Router docs (params as Promise breaking change — known from training, Next.js 15 released Oct 2024)
- Mongoose connection singleton pattern — well-established pattern, multiple official examples confirm `global` caching approach for Next.js

### Tertiary (LOW confidence)

- Vitest + Next.js configuration details (vitest.config.ts specifics, `@vitejs/plugin-react` requirement) — based on training knowledge, verify against current vitest docs when implementing

---

## Metadata

**Confidence breakdown:**

- Standard stack: HIGH — all choices locked in CONTEXT.md and STACK.md
- Architecture: HIGH — DB singleton and withAuth patterns are well-established; schemas fully specified in TEAM-SYNC.md
- Pitfalls: HIGH — OverwriteModelError, connection exhaustion, Next.js 15 params change are documented known issues
- Test architecture: MEDIUM — Vitest config specifics for Next.js need verification at implementation time

**Research date:** 2026-03-13
**Valid until:** 2026-06-13 (stable stack; Next.js minor versions won't break patterns)
