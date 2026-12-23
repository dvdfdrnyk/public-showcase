# Phase 2: Projects & Tags - Research

**Researched:** 2026-03-14
**Domain:** Next.js App Router UI, MongoDB aggregation, React state management, Tailwind v4 component patterns
**Confidence:** HIGH

---

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions

**Project list layout**
- Three view modes: grid cards (2-3 columns), table rows (dense, Linear-style), single-column cards (feed-style)
- View selector panel on the page lets users switch between all 3 modes
- View preference persisted in localStorage (client-side only — no backend changes needed)
- Info shown per project in all 3 views: title, tags, tracking mode, activity indicator, description, active workers (who's working on it today)
- Activity indicator: mini sparkline bar (7-day, inline in the card/row) — full heartbeat graph is Phase 4

**Search and filter bar**
- Search bar expands a filter panel when clicked — hidden by default, dismisses when user clicks outside the search area
- Filters shown in expanded panel: tag pills (multi-select), tracking mode toggle (auto / manual / hybrid), status filter (active / archived), "Contributed by" filter (filter by Account who has contributed to a project)
- Contributed-by results ordered by most recent activity
- Active filters remain visible as chips above the project list when panel is collapsed

**Project create/edit flow**
- Create and edit open a modal (stays in context of the project list)
- `/projects/[id]` is a separate shareable detail page (view only — not a modal)
- Tracking mode: auto-detect from paths (no paths → manual, paths present → auto), but user can override the toggle manually
- Archiving requires a confirmation dialog: "Archive this project? It will be hidden from the active list."
- Edit available from the detail page and from the project card/row

**Tag management UX**
- Tags use a combobox (search + create) inside the project form
- Typing filters existing tags; no match shows a "Create 'slug' tag" option at the bottom of the dropdown
- Selected tags shown as chips/pills with × to remove
- Tag slug is normalized on creation; label is locked (same slug always → same label)

**Empty states**
- No projects yet: centered message + "New Project" button ("No projects yet. Create your first one.")
- No search/filter results: "No projects match your search" + clear filters button

**Team status page**
- Separate `/team` page — linked from app navigation
- Per member shows: avatar + name + tag color + projects they're working on today
- Other members' rows are read-only
- User marks their own today focus both from: (1) the /team page, (2) a shortcut on each project card in the project list
- Identity determined by Bearer token → req.user — no user-selection UI needed

**Schema addition: contributors array**
- Add `contributors: [{ type: Schema.Types.ObjectId, ref: 'Account' }]` to the Project schema
- Appended (via `$addToSet`) when a user creates a thread or reply (Phase 3 wires this up; Phase 2 adds the field and index)
- Add index: `ProjectSchema.index({ contributors: 1 })`

### Claude's Discretion
- Exact sparkline bar implementation (SVG vs canvas vs CSS)
- Modal open/close animation
- Form validation error message copy
- Exact Tailwind classes and spacing
- Navigation structure / app shell (top nav vs sidebar — this phase is first to need it)
- Avatar display (initials fallback if no image uploaded)
- Polling interval for project list (if any)

### Deferred Ideas (OUT OF SCOPE)
None — discussion stayed within phase scope.
</user_constraints>

---

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|-----------------|
| PROJ-01 | User can view a list of all active projects (title, tags, tracking mode, activity indicator) | `GET /api/projects` returns populated list; React component renders 3 view modes |
| PROJ-02 | User can filter projects by tag (slug-based, multi-select) | `?tags=slug1,slug2` query param; MongoDB `$in` on `tags.slug` |
| PROJ-03 | User can search projects by title | `?search=term` query param; MongoDB `$regex` case-insensitive |
| PROJ-04 | User can create a new project (title, description, tracking mode, optional paths, tags) | `POST /api/projects` with validation; tracking_mode auto-derived from paths |
| PROJ-05 | User can edit a project's metadata (title, description, tags, paths, status) | `PATCH /api/projects/[id]`; modal reuses ProjectForm |
| PROJ-06 | User can archive a project (soft delete → `status: "archived"`) | `DELETE /api/projects/[id]` sets status to "archived"; confirmation dialog |
| PROJ-07 | Projects are sorted by recent activity score (last 7 days, weighted) | Aggregation pipeline joining activity_logs; weighted score sort |
| PROJ-08 | Project tracking mode defaults to "manual" when no paths provided, "auto" when paths provided | Client-side derivation in form; API also enforces on POST |
| TAGS-01 | User can add an existing tag to a project (selected from dropdown of all tags in use) | `GET /api/tags` aggregation; TagCombobox component shows existing options first |
| TAGS-02 | User can create a new tag — slug normalized, label locked after first creation | `POST /api/projects/[id]/tags` calls `addTagToProject()`; `normalizeTagSlug()` function |
| TAGS-03 | Tag label consistency enforced across projects (slug always maps to same label) | `addTagToProject()` queries existing slug across all projects before inserting |
| TAGS-04 | User can remove a tag from a project | `DELETE /api/projects/[id]/tags/[slug]`; `$pull` from tags array |
| TAGS-05 | `addTagToProject()` logic used for all tag additions (normalizeSlug + $addToSet + label reuse) | Centralized lib function; never direct $push |
| ACCT-01 | User can view all team members with name, tag color, and "working on today" status | `GET /api/accounts`; /team page renders all members |
| ACCT-02 | User can mark one or more projects as their focus for today (`working_on_today`) | `PUT /api/accounts/[id]/today`; toggle from /team page and project list shortcut |
| ACCT-03 | User can update their display name, tag color, and avatar | `PATCH /api/accounts/[id]`; simple form on profile/team page |
</phase_requirements>

---

## Summary

Phase 2 is the first phase to produce visible UI. It creates the full application shell (navigation, layout, routing) plus the project list, project create/edit flow, tag management, and team status page. The backend layer is relatively thin — MongoDB queries against already-defined schemas — while the frontend layer introduces all first-time components and the overall visual language of the app.

The two highest-complexity pieces are (1) the **activity-sorted project list** (requires an aggregation pipeline joining `activity_logs` to derive a sort score per project) and (2) the **TagCombobox** (combobox UX with create-if-not-exists and label-lock enforcement). Both have well-defined specs in TEAM-SYNC.md and clear patterns to follow.

The `contributors` field addition to `Project.ts` is a schema-only change in this phase — the field exists but is populated by Phase 3. The index must still be created here so Phase 3 can use it without a migration.

**Primary recommendation:** Build in layers — data models and API routes first, then layout/shell, then page components. This keeps each plan reviewable and testable in isolation.

---

## Standard Stack

### Core
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| Next.js App Router | 16.1.6 (installed) | Pages, API routes, routing | Already installed; SSR + file-based routing |
| React | 19.2.3 (installed) | UI components | Core dependency |
| Tailwind CSS v4 | ^4 (installed) | Styling | Already installed; no config file, postcss-only |
| Mongoose | ^9.3.0 (installed) | DB queries | Already installed; all models defined |
| TypeScript | ^5 (installed) | Type safety | strict mode configured |

### Supporting
| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| mongodb-memory-server | ^11.0.1 (installed) | In-memory MongoDB for tests | All API route tests |
| Vitest | ^4.1.0 (installed) | Test runner | All unit + integration tests |
| @vitejs/plugin-react | ^6.0.1 (installed) | React support in Vitest | Component tests |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| Raw SVG sparkline | Chart.js / Recharts | Not worth the install for a 7-bar sparkline; inline SVG is zero-dep |
| Custom modal | Headless UI Dialog | Headless UI is a clean option but adds a dependency; plain focus-trap + Escape key is fine for one modal |
| Tailwind for combobox | Radix Combobox | Radix would be correct long-term but adds a dep; custom combobox is manageable at this scale |

**Installation (nothing new needed for core):**
```bash
# From code/ directory — no new production deps required for Phase 2 core
# Optional if combobox complexity warrants it:
# npm install @headlessui/react
```

---

## Architecture Patterns

### Recommended Project Structure

This phase creates all `src/components/` and several `src/lib/` files. API routes go under `src/app/api/`. Pages go under `src/app/`.

```
src/
├── app/
│   ├── layout.tsx             # Update: add nav shell (top bar with /projects and /team links)
│   ├── page.tsx               # Update: redirect to /projects
│   ├── projects/
│   │   ├── page.tsx           # Project list page (all 3 view modes)
│   │   └── [id]/
│   │       └── page.tsx       # Project detail page (shareable, view-only)
│   ├── team/
│   │   └── page.tsx           # Team status page
│   └── api/
│       ├── projects/
│       │   ├── route.ts       # GET (list + filter + search) + POST (create)
│       │   └── [id]/
│       │       ├── route.ts   # GET (single) + PATCH (update) + DELETE (archive)
│       │       └── tags/
│       │           ├── route.ts       # POST (add tag)
│       │           └── [slug]/
│       │               └── route.ts   # DELETE (remove tag)
│       ├── tags/
│       │   └── route.ts       # GET (all tags in use — aggregation)
│       └── accounts/
│           ├── route.ts       # GET (list all) + PATCH (self-update)
│           └── [id]/
│               ├── route.ts   # GET (single) + PATCH (update)
│               └── today/
│                   └── route.ts  # PUT (set working_on_today)
├── components/
│   ├── AppShell.tsx           # Top navigation bar with links
│   ├── ProjectCard.tsx        # Grid/feed card view
│   ├── ProjectRow.tsx         # Table row view
│   ├── ProjectForm.tsx        # Create + edit form (used in modal)
│   ├── ProjectModal.tsx       # Modal wrapper around ProjectForm
│   ├── ProjectDetail.tsx      # Detail page content
│   ├── TagCombobox.tsx        # Tag search + create combobox
│   ├── TagChip.tsx            # Tag pill (used in lists and combobox)
│   ├── FilterPanel.tsx        # Expandable filter panel
│   ├── ActiveFilters.tsx      # Filter chips shown above list
│   ├── Sparkline.tsx          # 7-bar inline SVG activity indicator
│   ├── TeamPage.tsx           # /team page content
│   ├── ConfirmDialog.tsx      # Reusable confirm dialog (archive)
│   └── Avatar.tsx             # Avatar with initials fallback
└── lib/
    ├── tags.ts                # normalizeTagSlug(), addTagToProject(), getTagsAggregation()
    └── projects.ts            # getActivitySortedProjects() aggregation helper
```

### Pattern 1: API Routes with withAuth HOF

All new API route handlers follow the established pattern. The HOF signature requires all three parameters even for routes that don't use the dynamic segment.

```typescript
// src/app/api/projects/route.ts
import { withAuth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import { Project } from '@/models';
import { NextRequest, NextResponse } from 'next/server';

export const GET = withAuth(async (req, _context, _user) => {
  await connectDB();
  const { searchParams } = new URL(req.url);
  const search = searchParams.get('search');
  const tags = searchParams.getAll('tags'); // ?tags=react&tags=backend

  const query: Record<string, unknown> = { status: 'active' };
  if (search) query.title = { $regex: search, $options: 'i' };
  if (tags.length) query['tags.slug'] = { $in: tags };

  const projects = await Project.find(query).lean();
  return NextResponse.json({ projects });
});

export const POST = withAuth(async (req, _context, user) => {
  await connectDB();
  const body = await req.json();

  // PROJ-08: auto-derive tracking_mode from paths
  const trackingMode = body.tracking_mode ??
    (body.paths?.length ? 'auto' : 'manual');

  const project = await Project.create({
    ...body,
    tracking_mode: trackingMode,
    created_by: user._id,
  });
  return NextResponse.json({ project }, { status: 201 });
});
```

### Pattern 2: Dynamic Route Segments — await params

Next.js 15/16: `params` is a Promise. Always `await context.params` before accessing dynamic segments.

```typescript
// src/app/api/projects/[id]/route.ts
export const PATCH = withAuth(async (req, context, _user) => {
  const { id } = await context.params; // MUST await
  await connectDB();
  const body = await req.json();

  const project = await Project.findByIdAndUpdate(
    id,
    { $set: body },
    { new: true }
  ).lean();

  if (!project) {
    return NextResponse.json({ error: 'Project not found' }, { status: 404 });
  }
  return NextResponse.json({ project });
});

export const DELETE = withAuth(async (_req, context, _user) => {
  const { id } = await context.params;
  await connectDB();

  const project = await Project.findByIdAndUpdate(
    id,
    { $set: { status: 'archived' } },
    { new: true }
  ).lean();

  if (!project) {
    return NextResponse.json({ error: 'Project not found' }, { status: 404 });
  }
  return NextResponse.json({ project });
});
```

### Pattern 3: Tag Management — normalizeTagSlug + addTagToProject

Always route tag additions through these lib functions. Never call `$push` directly on tags.

```typescript
// src/lib/tags.ts
export function normalizeTagSlug(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9-]/g, '');
}

export async function addTagToProject(projectId: string, userInput: string) {
  const slug = normalizeTagSlug(userInput);

  // Check if slug exists on ANY project — label is locked to first use
  const existing = await Project.findOne(
    { 'tags.slug': slug },
    { 'tags.$': 1 }
  ).lean();

  const label = existing ? (existing as any).tags[0].label : userInput.trim();

  await Project.updateOne(
    { _id: projectId },
    { $addToSet: { tags: { slug, label } } }
  );

  return { slug, label };
}

// Aggregation to power the tag dropdown
export async function getAllTags() {
  return Project.aggregate([
    { $unwind: '$tags' },
    { $group: { _id: '$tags.slug', label: { $first: '$tags.label' } } },
    { $sort: { _id: 1 } },
  ]);
}
```

### Pattern 4: Activity-Sorted Project List (PROJ-07)

The sort is a join between `projects` and `activity_logs` (last 7 days). This is the most complex query in Phase 2.

```typescript
// src/lib/projects.ts
import { ActivityLog, Project } from '@/models';

export async function getActivitySortedProjects(filter: Record<string, unknown>) {
  const sevenDaysAgo = new Date();
  sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
  const sevenDaysAgoStr = sevenDaysAgo.toISOString().split('T')[0];

  return Project.aggregate([
    { $match: filter },
    {
      $lookup: {
        from: 'activity_logs',
        let: { projectId: '$_id' },
        pipeline: [
          {
            $match: {
              $expr: { $eq: ['$project_id', '$$projectId'] },
              date: { $gte: sevenDaysAgoStr },
            },
          },
        ],
        as: 'recent_activity',
      },
    },
    {
      $addFields: {
        activity_score: {
          $sum: {
            $map: {
              input: '$recent_activity',
              as: 'log',
              in: {
                $add: [
                  { $multiply: ['$$log.total_changes', 1] },
                  { $multiply: [{ $ifNull: ['$$log.manual_updates_count', 0] }, 3] },
                  { $multiply: [{ $ifNull: ['$$log.reply_count', 0] }, 1.5] },
                ],
              },
            },
          },
        },
      },
    },
    { $sort: { activity_score: -1, created_at: -1 } },
    { $project: { recent_activity: 0 } }, // drop the lookup array from response
  ]);
}
```

### Pattern 5: Schema Update — Add contributors to Project

Phase 2 adds the `contributors` field and index to `Project.ts`. The field is populated by Phase 3; the index needs to exist now.

```typescript
// In Project.ts — add to ProjectDocument interface:
contributors: mongoose.Types.ObjectId[];

// In ProjectSchema — add field:
contributors: [{ type: Schema.Types.ObjectId, ref: 'Account' }],

// Add index:
ProjectSchema.index({ contributors: 1 });
```

### Pattern 6: today Toggle — PUT /api/accounts/[id]/today

The `/team` page and project list shortcut both hit this endpoint. The body is the full array of project IDs the user wants to set as today's focus (replace, not append).

```typescript
// src/app/api/accounts/[id]/today/route.ts
export const PUT = withAuth(async (req, context, user) => {
  const { id } = await context.params;

  // Users can only update their own today status
  if (id !== String(user._id)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  await connectDB();
  const { project_ids } = await req.json(); // array of project ObjectId strings

  const account = await Account.findByIdAndUpdate(
    id,
    { $set: { working_on_today: project_ids } },
    { new: true }
  ).lean();

  return NextResponse.json({ account });
});
```

### Pattern 7: Client Components — Search + Filter Panel

The search bar and filter panel are client components (`'use client'`). The project list page itself can be a server component that fetches initial data, with the search/filter behavior delegating to a client wrapper.

```typescript
// Recommended page structure:
// src/app/projects/page.tsx — Server Component (initial data fetch)
// src/components/ProjectListClient.tsx — 'use client' (search, filter, view toggle)
```

localStorage for view preference:
```typescript
// In ProjectListClient.tsx
const [viewMode, setViewMode] = useState<'grid' | 'table' | 'list'>(() => {
  if (typeof window === 'undefined') return 'grid';
  return (localStorage.getItem('project-view-mode') as any) ?? 'grid';
});

const handleViewChange = (mode: 'grid' | 'table' | 'list') => {
  setViewMode(mode);
  localStorage.setItem('project-view-mode', mode);
};
```

### Pattern 8: Inline SVG Sparkline (7-bar)

Claude's discretion — use inline SVG (zero dep). Fetch 7 days of activity_logs per project and render as proportional bars.

```typescript
// src/components/Sparkline.tsx
interface SparklineProps {
  data: number[]; // intensity values 0-4 for last 7 days, oldest first
}

export function Sparkline({ data }: SparklineProps) {
  const max = Math.max(...data, 1);
  const BAR_WIDTH = 4;
  const BAR_GAP = 2;
  const HEIGHT = 20;

  return (
    <svg width={(BAR_WIDTH + BAR_GAP) * 7 - BAR_GAP} height={HEIGHT} aria-hidden>
      {data.map((val, i) => {
        const barHeight = Math.max(2, (val / max) * HEIGHT);
        return (
          <rect
            key={i}
            x={i * (BAR_WIDTH + BAR_GAP)}
            y={HEIGHT - barHeight}
            width={BAR_WIDTH}
            height={barHeight}
            rx={1}
            className={val === 0 ? 'fill-gray-200' : 'fill-blue-500'}
          />
        );
      })}
    </svg>
  );
}
```

### Anti-Patterns to Avoid

- **Direct `$push` on tags:** Always use `addTagToProject()`. Direct push bypasses slug normalization and label-lock enforcement.
- **Not awaiting `context.params`:** Next.js 15/16 requires `await context.params`. Missing this causes a runtime error.
- **Mutating `working_on_today` for other users:** The `PUT /api/accounts/[id]/today` route must check `id === String(user._id)`.
- **Filtering by status without it in the query:** The default GET `/api/projects` should always include `status: 'active'` unless `?status=archived` is explicitly passed.
- **Client-only localStorage access during SSR:** Always guard `localStorage` calls with `typeof window !== 'undefined'` or initialize inside `useEffect`.
- **Running npm commands from project root:** All `npm run` commands must run from `code/` directory.

---

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Tag slug normalization | Custom one-off string transform | `normalizeTagSlug()` in `src/lib/tags.ts` | Must be identical across all code paths — one function, no drift |
| Tag label consistency | Inline check before each insert | `addTagToProject()` in `src/lib/tags.ts` | Subtle cross-project consistency bug; centralized function prevents it |
| Activity sort | Per-request aggregation rewritten in each handler | `getActivitySortedProjects()` in `src/lib/projects.ts` | Aggregation pipeline is reused across list page and detail page |
| Dynamic segment extraction | `req.url` parsing | `await context.params` | Framework-native; avoids URL parsing bugs |
| Modal backdrop click detection | Custom event listeners | `onClick` on backdrop div + `stopPropagation` on dialog | Simpler, no memory leaks |
| Tag aggregation query | Inline in route handler | `getAllTags()` in `src/lib/tags.ts` | Used by both `GET /api/tags` and potentially project form prefetching |

**Key insight:** The tag system looks simple but has two independent consistency requirements (slug normalization + label lock). Both must be enforced in one place or they will diverge as the codebase grows.

---

## Common Pitfalls

### Pitfall 1: params Not Awaited in Dynamic Routes
**What goes wrong:** `const { id } = context.params` throws a runtime warning or error in Next.js 15/16 because `params` is a Promise.
**Why it happens:** Next.js 15 changed `params` to be async.
**How to avoid:** Always `const { id } = await context.params` in every dynamic route handler.
**Warning signs:** TypeScript shows `Property 'id' does not exist on type 'Promise<...>'`.

### Pitfall 2: Tag Label Drift
**What goes wrong:** `{ slug: "ml", label: "ML" }` on project A and `{ slug: "ml", label: "Machine Learning" }` on project B — same slug, different labels. Tag filter works but display is inconsistent.
**Why it happens:** Calling `$addToSet` directly with the user's input instead of checking for existing slug first.
**How to avoid:** All tag additions go through `addTagToProject()` which queries existing slugs first.
**Warning signs:** `GET /api/tags` aggregation returns duplicate slugs with different labels.

### Pitfall 3: Activity Sort Returns Wrong Order for New Projects
**What goes wrong:** Newly created projects with no `activity_logs` sort to the bottom even though they should appear near the top (they're new).
**Why it happens:** The `$lookup` returns an empty array, `activity_score` sums to 0.
**How to avoid:** Add a secondary sort on `created_at: -1` as a tiebreaker so new projects with no activity appear before old inactive ones.
**Warning signs:** A newly created project is invisible on the first page.

### Pitfall 4: Tracking Mode Not Auto-Derived on Edit
**What goes wrong:** User adds paths to an existing manual project but `tracking_mode` stays `manual`.
**Why it happens:** PATCH route only sets fields explicitly sent in the request body.
**How to avoid:** PATCH handler should re-derive `tracking_mode` if `paths` is included in the update body and `tracking_mode` is not explicitly overridden. Or: document that the form must always send `tracking_mode` explicitly when saving.
**Decision:** The form should always send `tracking_mode` explicitly (the toggle is visible to the user), so the API can trust the body value.

### Pitfall 5: contributors Field Missing on Old Documents
**What goes wrong:** After adding `contributors` to the schema, existing project documents that were seeded don't have the field. Queries using `contributors` field return unexpected results.
**Why it happens:** Mongoose schema additions don't backfill existing documents.
**How to avoid:** The seed script should include `contributors: []` on all seeded projects. For real data, Mongoose will return `undefined` for the field on old docs — handle with `?? []` defensively.

### Pitfall 6: working_on_today Toggle Race Condition
**What goes wrong:** Two quick toggles from different tabs clobber each other because both read current state, modify it, and write back.
**Why it happens:** Read-modify-write in the frontend, or two concurrent `$set` calls.
**How to avoid:** Use `$addToSet` / `$pull` for individual project toggles rather than `$set` on the full array. Or: debounce the toggle in the UI (300ms) so rapid clicks collapse into one request.

### Pitfall 7: Tailwind v4 Class Purging in Dynamic Classes
**What goes wrong:** Dynamically assembled Tailwind class strings (e.g., `'fill-' + colorVar`) are purged in production build.
**Why it happens:** Tailwind v4 scans for literal class strings; dynamic assembly is invisible.
**How to avoid:** Use complete literal class names. For tag colors, use inline styles (`style={{ backgroundColor: tag_color }}`) rather than dynamic Tailwind classes.

---

## Code Examples

Verified patterns from project spec and established codebase:

### GET /api/projects with filter + search
```typescript
// Source: TEAM-SYNC.md §5.2 + §7
const query: Record<string, unknown> = { status: 'active' };
if (search) query.title = { $regex: search, $options: 'i' };
if (tags.length) query['tags.slug'] = { $in: tags };
if (trackingMode) query.tracking_mode = trackingMode;
if (contributedBy) query.contributors = new mongoose.Types.ObjectId(contributedBy);
```

### GET /api/tags (all tags in use)
```typescript
// Source: TEAM-SYNC.md §3.5
await Project.aggregate([
  { $unwind: '$tags' },
  { $group: { _id: '$tags.slug', label: { $first: '$tags.label' } } },
  { $sort: { _id: 1 } },
]);
```

### PUT /api/accounts/[id]/today
```typescript
// Source: TEAM-SYNC.md §5.3
await Account.findByIdAndUpdate(
  id,
  { $set: { working_on_today: project_ids } },
  { new: true }
);
```

### withAuth HOF pattern (established in Phase 1)
```typescript
// Source: src/lib/auth.ts (Phase 1 output)
export const GET = withAuth(async (req, context, user) => {
  const { id } = await context.params; // params is a Promise in Next.js 15/16
  // user is AccountDocument injected by withAuth
});
```

### Confirmation dialog pattern
```typescript
// src/components/ConfirmDialog.tsx
// Accepts: isOpen, title, message, onConfirm, onCancel
// Used for archive action: "Archive this project? It will be hidden from the active list."
```

---

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| `params` sync access | `await context.params` | Next.js 15 | Every dynamic route handler must await params |
| `tailwind.config.ts` | `postcss.config.mjs` only | Tailwind v4 | No config file to create; CSS `@import 'tailwindcss'` |
| `mongoose.model()` always | `mongoose.models.X ?? mongoose.model()` | Next.js HMR | Prevents "Cannot overwrite model" error in dev |
| `find().exec()` | `find().lean()` or `find()` directly | Mongoose 6+ | `.lean()` for read-only queries (plain JS objects) |

**Deprecated/outdated:**
- `tailwind.config.ts` with `content` array: Not used in v4 — Tailwind scans source files automatically via postcss plugin
- `mongoose.model('X', schema)` without cache check: Causes HMR errors — always use `mongoose.models.X ?? mongoose.model('X', schema)`

---

## Open Questions

1. **App shell: top nav vs sidebar**
   - What we know: This phase is the first to need persistent navigation (/projects and /team links)
   - What's unclear: Preference not locked — left to Claude's discretion
   - Recommendation: Use a simple fixed top nav bar (simpler to build, works well at this scale). Sidebar can be added in a later phase if complexity warrants it. Top nav has precedent in tools like Linear and GitHub.

2. **Polling interval for project list**
   - What we know: No real-time WebSockets in v1; polling is acceptable per STATE.md
   - What's unclear: Whether Phase 2 should poll at all (working_on_today updates from teammates)
   - Recommendation: Add optional 30-second polling via `setInterval` on the project list and /team page. Keep it opt-in via a constant so it's easy to disable.

3. **Avatar display fallback**
   - What we know: `avatar_url` is nullable on AccountDocument; Claude's discretion for fallback
   - What's unclear: Specific fallback design
   - Recommendation: Initials from `name` (first letter of first word + first letter of last word) with a background derived from `tag_color`. Simple, zero-dep.

4. **contributors filter with no data**
   - What we know: `contributors` is added to Project schema in Phase 2 but populated by Phase 3
   - What's unclear: Whether the "Contributed by" filter UI should be visible or hidden before Phase 3
   - Recommendation: Show the filter UI but expect empty results until Phase 3 ships. The filter is still functional — it just returns the full unfiltered list until contributors are populated.

---

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Framework | Vitest ^4.1.0 |
| Config file | `code/vitest.config.ts` (exists) |
| Quick run command | `npm run test:run` (from `code/`) |
| Full suite command | `npm run test:run` (from `code/`) |

### Phase Requirements → Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| PROJ-01 | GET /api/projects returns active projects | integration | `npm run test:run -- src/app/api/projects/route.test.ts` | Wave 0 |
| PROJ-02 | GET /api/projects?tags= filters by slug | integration | `npm run test:run -- src/app/api/projects/route.test.ts` | Wave 0 |
| PROJ-03 | GET /api/projects?search= does case-insensitive match | integration | `npm run test:run -- src/app/api/projects/route.test.ts` | Wave 0 |
| PROJ-04 | POST /api/projects creates project with auto tracking_mode | integration | `npm run test:run -- src/app/api/projects/route.test.ts` | Wave 0 |
| PROJ-05 | PATCH /api/projects/[id] updates metadata | integration | `npm run test:run -- src/app/api/projects/[id]/route.test.ts` | Wave 0 |
| PROJ-06 | DELETE /api/projects/[id] sets status: "archived" | integration | `npm run test:run -- src/app/api/projects/[id]/route.test.ts` | Wave 0 |
| PROJ-07 | GET /api/projects returns projects sorted by activity | integration | `npm run test:run -- src/app/api/projects/route.test.ts` | Wave 0 |
| PROJ-08 | tracking_mode defaults correctly based on paths presence | unit | `npm run test:run -- src/lib/projects.test.ts` | Wave 0 |
| TAGS-01 | GET /api/tags returns all distinct tags across projects | integration | `npm run test:run -- src/app/api/tags/route.test.ts` | Wave 0 |
| TAGS-02 | POST /api/projects/[id]/tags normalizes slug | unit | `npm run test:run -- src/lib/tags.test.ts` | Wave 0 |
| TAGS-03 | addTagToProject reuses label from existing slug | unit | `npm run test:run -- src/lib/tags.test.ts` | Wave 0 |
| TAGS-04 | DELETE /api/projects/[id]/tags/[slug] removes tag | integration | `npm run test:run -- src/app/api/projects/[id]/tags/[slug]/route.test.ts` | Wave 0 |
| TAGS-05 | normalizeTagSlug produces correct output | unit | `npm run test:run -- src/lib/tags.test.ts` | Wave 0 |
| ACCT-01 | GET /api/accounts returns all team members | integration | `npm run test:run -- src/app/api/accounts/route.test.ts` | Wave 0 |
| ACCT-02 | PUT /api/accounts/[id]/today sets working_on_today | integration | `npm run test:run -- src/app/api/accounts/[id]/today/route.test.ts` | Wave 0 |
| ACCT-03 | PATCH /api/accounts/[id] updates name/color/avatar | integration | `npm run test:run -- src/app/api/accounts/[id]/route.test.ts` | Wave 0 |

### Sampling Rate
- **Per task commit:** `npm run test:run -- src/lib/tags.test.ts src/lib/projects.test.ts` (from `code/`)
- **Per wave merge:** `npm run test:run` (full suite, from `code/`)
- **Phase gate:** Full suite green before `/gsd:verify-work`

### Wave 0 Gaps
- [ ] `src/lib/tags.test.ts` — covers TAGS-02, TAGS-03, TAGS-05 (normalizeTagSlug, addTagToProject, label reuse)
- [ ] `src/lib/projects.test.ts` — covers PROJ-07, PROJ-08 (activity sort, tracking_mode derivation)
- [ ] `src/app/api/projects/route.test.ts` — covers PROJ-01, PROJ-02, PROJ-03, PROJ-04, PROJ-07
- [ ] `src/app/api/projects/[id]/route.test.ts` — covers PROJ-05, PROJ-06
- [ ] `src/app/api/projects/[id]/tags/route.test.ts` — covers TAGS-01 (add tag)
- [ ] `src/app/api/projects/[id]/tags/[slug]/route.test.ts` — covers TAGS-04 (remove tag)
- [ ] `src/app/api/tags/route.test.ts` — covers TAGS-01 (GET all tags)
- [ ] `src/app/api/accounts/route.test.ts` — covers ACCT-01
- [ ] `src/app/api/accounts/[id]/route.test.ts` — covers ACCT-03
- [ ] `src/app/api/accounts/[id]/today/route.test.ts` — covers ACCT-02
- Framework already installed — no install step needed

---

## Sources

### Primary (HIGH confidence)
- `TEAM-SYNC.md` — schemas (§3.2 projects, §3.1 accounts, §3.5 tags), API contracts (§7), query patterns (§5.2, §5.3), tag duplicate prevention logic (§3.5)
- `code/src/models/Project.ts` — actual current schema (Phase 1 output)
- `code/src/models/Account.ts` — actual current schema (Phase 1 output)
- `code/src/lib/auth.ts` — withAuth HOF signature (Phase 1 output)
- `code/vitest.config.ts` — test framework config (Phase 1 output)
- `code/package.json` — exact installed versions

### Secondary (MEDIUM confidence)
- `.planning/phases/02-projects-tags/02-CONTEXT.md` — locked user decisions
- `.planning/codebase/CONVENTIONS.md` — naming and code style rules
- `.planning/codebase/STRUCTURE.md` — directory layout conventions

### Tertiary (LOW confidence)
- Sparkline SVG approach — pattern based on common React SVG patterns; not externally verified (but zero-dep makes it the right call for this phase)

---

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH — all packages already installed and version-pinned
- Architecture: HIGH — patterns derived directly from Phase 1 code and TEAM-SYNC.md spec
- Pitfalls: HIGH — sourced from actual schema decisions (tag label drift, contributors backfill) and Next.js 15 behavior (async params)
- Sparkline implementation: MEDIUM — left to Claude's discretion; SVG approach is standard but unverified against a specific library

**Research date:** 2026-03-14
**Valid until:** 2026-04-14 (stable stack; Next.js minor versions can shift quickly)
