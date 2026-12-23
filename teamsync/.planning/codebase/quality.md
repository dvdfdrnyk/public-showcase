# Coding Conventions & Quality

**Analysis Date:** 2026-03-18

---

## Testing

### Framework

- **Runner**: Vitest v4
- **DB**: `mongodb-memory-server` v11 — in-memory MongoDB for integration tests
- **React testing**: `@vitejs/plugin-react`
- **Coverage**: `@vitest/coverage-v8`
- **Config**: `code/vitest.config.ts`

### Run Commands

```bash
npm run test         # watch mode
npm run test:run     # run once (CI)
```
All commands run from `code/` directory.

### Test File Organization

Tests are **co-located** with source files:
- `src/lib/tags.ts` → `src/lib/tags.test.ts`
- `src/jobs/auto-detect.ts` → `src/jobs/auto-detect.test.ts`
- `src/app/api/projects/route.ts` → `src/app/api/projects/route.test.ts`

### Test Structure Pattern

```typescript
import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';

let mongod: MongoMemoryServer;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();
  await connectDB();
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
});

afterEach(async () => {
  // Clean collections between tests
  await SomeModel.deleteMany({});
});

describe('feature name', () => {
  it('does X', async () => {
    // arrange
    // act
    // assert with expect()
  });
});
```

Key: `MONGODB_URI` is set in `beforeAll` — `connectDB()` reads it at call time, not module load time. This is why `connectDB()` reads `process.env.MONGODB_URI` inside the function body.

### Wave 0 Test Stubs

Early phases used `test.todo()` (not empty `it()`) as placeholders. Vitest skips todos instead of vacuously passing them:

```typescript
it.todo('should handle edge case X')
```

### Test Utils

`src/test-utils/auth.ts` — helpers for creating JWT tokens and mock `AccountDocument` objects. Route tests use these to inject `user` into `withAuth`-wrapped handlers.

### Coverage

No enforced coverage threshold. Run with:
```bash
npx vitest run --coverage
```

---

## Naming Conventions

### Files

- **Components**: PascalCase — `ProjectCard.tsx`, `NotificationDrawer.tsx`
- **Hooks**: camelCase with `use` prefix — `useNotifications.ts`, `useToast.ts`
- **Lib utilities**: camelCase — `recordManualActivity.ts`, `recalculateIntensity.ts`
- **Models**: PascalCase — `Account.ts`, `ActivityLog.ts`
- **Types**: camelCase — `project.ts`
- **Jobs**: kebab-case — `auto-detect.ts`, `reset-today-status.ts`
- **API routes**: always named `route.ts` (Next.js App Router convention)
- **Test files**: `[filename].test.ts` co-located

### Functions and Variables

- **Exported functions**: camelCase — `connectDB()`, `withAuth()`, `createNotification()`
- **React components**: PascalCase
- **React hooks**: camelCase with `use` prefix
- **Constants**: SCREAMING_SNAKE_CASE for shared constants — `MAX_IMAGE_SIZE_BYTES`, `MAX_IMAGES_PER_REPLY`, `POLL_INTERVAL_MS`, `REPLIES_PER_PAGE`
- **Local constants**: camelCase — `mongod`, `autoDetectCron`

### TypeScript Types / Interfaces

- **Mongoose Document interfaces**: PascalCase + `Document` suffix — `AccountDocument`, `ProjectDocument`, `NotificationDocument`
- **API input types**: PascalCase + `Input` suffix — `CreateNotificationInput`
- **Props interfaces**: PascalCase + `Props` suffix — `HeartbeatGraphProps`, `ThreadCardProps`
- **Plain data interfaces**: PascalCase — `FileChange`, `SnapshotFile`, `ParsedFields`, `ToastItem`
- **Type aliases**: PascalCase — `NotificationType`, `AuthedHandler`, `ViewMode`, `ProjectState`

---

## Code Style

### TypeScript

- Strict mode implied (no `any` except documented escape hatches).
- `lean()` used consistently on Mongoose queries that return read-only data: `Account.findById(id).lean()`. Avoids Mongoose document overhead.
- `returnDocument: 'after'` preferred over deprecated `{ new: true }` in `findByIdAndUpdate`.
- No `as const` pattern heavily used — enums preferred as string union types.

### React Components

- `'use client'` directive at top of all client components.
- Server components (pages that fetch data) have no directive.
- `Readonly<Props>` used on some component prop types for immutability clarity.
- Fragments (`<>...</>`) preferred over unnecessary `<div>` wrappers.
- `useEffect` with empty `[]` dependency for mount-once effects clearly commented: `// run once on mount`.

### Inline Styles vs. Tailwind

**Critical pattern**: Dynamic colors always use `style={{ backgroundColor }}`, never dynamic Tailwind class strings:

```tsx
// Correct — Tailwind v4 purge-safe
<div style={{ backgroundColor: account.tag_color }} />

// Wrong — Tailwind v4 purges dynamic class names at build time
<div className={`bg-[${account.tag_color}]`} />
```

Static layout/spacing/typography uses Tailwind classes. Dynamic colors (user tag_color, intensity colors) always use inline styles.

### Color Palette

Hardcoded hex values used throughout (not CSS variables):
- Background primary: `#121212`
- Background secondary: `#232323`
- Background tertiary: `#2E2E2E`
- Border: `#2E2E2E`, `#383838`
- Text primary: `#EFECE7`
- Text muted: `#A39C8F`
- Intensity colors: `#1e1e2e`, `#3730a3`, `#4f46e5`, `#6366f1`, `#818cf8` (0–4)

### Import Organization

1. React/Next.js framework imports (`react`, `next/server`, `next/navigation`)
2. External packages (`mongoose`, `bcryptjs`, `jose`, etc.)
3. Internal lib utilities (`@/lib/auth`, `@/lib/db`)
4. Internal models (`@/models/Account`)
5. Internal components (`@/components/ProjectCard`)
6. Types (`@/types/project`)

Path alias `@/` maps to `code/src/` (configured in `tsconfig.json`).

---

## Architectural Patterns

### Never Bypass These Lib Functions

These enforce invariants that must not be violated:

| Operation | Use This | Never Do This |
|---|---|---|
| Create notification | `createNotification()` from `lib/notifications.ts` | `Notification.create()` directly |
| Record manual activity | `recordManualActivity()` from `lib/recordManualActivity.ts` | Direct `ActivityLog.updateOne()` without recalculate |
| Add tag to project | `addTagToProject()` from `lib/tags.ts` | Direct `Project.updateOne({ $push: { tags } })` |
| Normalize tag slug | `normalizeSlug()` from `lib/slugify.ts` | Inline toLowerCase/trim logic |

### withAuth Pattern

All protected API routes:
```typescript
export const GET = withAuth(async (req, context, user) => {
  const { id } = await context.params;  // params is a Promise in Next.js 15+
  await connectDB();
  // ... handler logic using user._id, user.role, user.status
  return NextResponse.json({ ... });
});
```

### Optimistic UI Updates

Today toggle and other fast operations:
1. Immediately update local React state.
2. Fire the API call.
3. On failure: revert local state to previous value.

```typescript
// Optimistic update
setAccounts(prev => prev.map(a => a._id === currentUserId ? { ...a, working_on_today: newIds } : a));
// If API fails:
setAccounts(prev => prev.map(a => a._id === currentUserId ? { ...a, working_on_today: me.working_on_today } : a));
```

### Two-Phase SSR Hydration (View Mode)

To avoid React hydration mismatch with localStorage/cookie values:

```typescript
// Phase 1: useState with safe default (same on server and client)
const [viewMode, setViewMode] = useState<ViewMode>('grid');

// Phase 2: useEffect reads actual value after mount (client-only)
useEffect(() => {
  const saved = getCookie('project-view-mode');
  if (saved === 'table' || saved === 'list') setViewMode(saved);
}, []);
```

### Fire-and-Forget Non-Fatal Operations

Notification creation in route handlers is wrapped in try/catch and never blocks the primary response:

```typescript
// Fire-and-forget — notification failure must never fail the request
try {
  await createNotification({ ... });
} catch (notifErr) {
  console.error('Notification error (non-fatal):', notifErr);
}
```

Similarly, `RequestLog` creation in `withAuth` is fire-and-forget.

### Dot-Notation Partial Updates

Preferences PATCH uses dot-notation `$set` so only provided keys update. Non-provided fields remain unchanged:

```typescript
// Partial update — other prefs fields unaffected
$set['notification_preferences.notify_on.thread_reply'] = body.notify_on.thread_reply;
```

### `$setOnInsert` for New Documents

When creating an `ActivityLog` for the first time on an upsert, `$setOnInsert` initializes numeric fields to prevent `null` values:

```typescript
await ActivityLog.updateOne(
  { project_id, date },
  {
    $inc: { manual_updates_count: 1 },
    $setOnInsert: {
      total_changes: 0,
      lines_added: 0,
      lines_removed: 0,
      auto_updates_count: 0,
    },
  },
  { upsert: true },
);
```

---

## Known Pre-Existing TypeScript Issues

1. **`(existing as any).tags[0].label`** in `lib/tags.ts` — Mongoose lean type loses generic array indexing. The `any` cast is intentional and documented.

2. **`handleReplyUpdated` type cast** in `ThreadCard.tsx`:
   ```typescript
   const t = updatedThread as unknown as ThreadData;
   ```
   The `onThreadUpdated` callback takes `Record<string, unknown>` but callers pass `ThreadData`. The mismatch is a historical interface decision.

3. **`(follower._id as mongoose.Types.ObjectId)`** pattern used in loop bodies where `.lean()` types the `_id` as `unknown` — explicit cast is required.

4. **`onSuccess(updated as { project: ProjectListItem }).project ?? data`** in `ProjectModal.tsx` — defensive runtime check because some callers return `{ project: ... }` and others return the project directly.

---

## Linting & Formatting

- **ESLint**: `eslint-config-next` (Next.js defaults). Config at `code/eslint.config.mjs`.
- **Prettier**: Not explicitly configured — Next.js default formatting assumed.
- **No biome.json**: Biome not used.

---

## Component State Ownership

Clear hierarchy to avoid prop-drilling vs. lifting ambiguity:

- `ProjectsPageClient` owns: projects list, accounts list, filter state, modal state, pins state, followed IDs.
- `ProjectCard`/`ProjectRow` are purely presentational — all mutations go via callbacks.
- `ThreadCard` owns its own local `thread` state (updated optimistically after PATCH calls).
- `NotificationList` uses `useNotifications` hook — self-contained.
- `AppShell` owns: drawer open state, unread count (polled independently), auth check.

---

## Tag Slug Normalization

Single source of truth: `normalizeSlug()` in `src/lib/slugify.ts`:

```typescript
input.toLowerCase().trim().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '')
```

Imported by:
- `lib/tags.ts` (server-side tag creation)
- `components/TagCombobox.tsx` (client-side preview)
- `lib/parseMarkdown.ts` (markdown import tag parsing)

The slug's **label** is locked to the first project that creates it. Subsequent projects with the same slug inherit the canonical label. This is enforced by `addTagToProject()`:

```typescript
const existing = await Project.findOne({ 'tags.slug': slug }, { 'tags.$': 1 }).lean();
const label = existing ? existing.tags[0].label : userInput.trim();
```

---

## Sorted/Immutable Collections

- **Tags on projects**: always sorted by `slug` alphabetically after any change (`$push: { $each: [], $sort: { slug: 1 } }`).
- **Pins**: use `$addToSet`/`$pull` (idempotent toggle of a single item).
- **working_on_today**: use `$set` with full array replacement (not $addToSet/$pull).
- **Synopsis history**: prepended as push, reversed for display.
- **Replies**: embedded and sorted client-side most-recent-first.

---

## SSE Connection Registry

`lib/sse.ts` uses a module-level `Map` for in-process SSE connections. This works for single-process deployments (dev + single-instance prod). If the app is ever deployed across multiple processes or servers, this must be replaced with Redis pub/sub.

---

*Convention analysis: 2026-03-18*
