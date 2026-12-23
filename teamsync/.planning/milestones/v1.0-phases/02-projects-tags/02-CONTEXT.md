# Phase 2: Projects & Tags - Context

**Gathered:** 2026-03-14
**Status:** Ready for planning

<domain>
## Phase Boundary

Users can browse, search, filter, create, and manage all projects and their tags from the web interface. Includes a team status page where members can see who is working on what today and update their own focus. Thread viewing, heartbeat graphs, and notifications are separate phases.

</domain>

<decisions>
## Implementation Decisions

### Project list layout
- Three view modes available: **grid cards** (2–3 columns), **table rows** (dense, Linear-style), **single-column cards** (feed-style)
- A view selector panel on the page lets users switch between all 3 modes
- View preference persisted in **localStorage** (client-side only — no backend changes needed)
- Info shown per project in all 3 views: title, tags, tracking mode, activity indicator, description, active workers (who's working on it today)
- Activity indicator: **mini sparkline bar** (7-day, inline in the card/row) — full heartbeat graph is Phase 4

### Search and filter bar
- Search bar expands a **filter panel when clicked** — hidden by default, dismisses when user clicks outside the search area
- Filters shown in expanded panel:
  - Tag pills (multi-select)
  - Tracking mode toggle (auto / manual / hybrid)
  - Status filter (active / archived)
  - **"Contributed by" filter** — filter by Account who has contributed to a project (see schema note below)
  - Contributed-by results ordered by most recent activity
- Active filters remain visible as chips above the project list when the panel is collapsed

### Project create/edit flow
- Create and edit open a **modal** (stays in context of the project list)
- `/projects/[id]` is a separate **shareable detail page** (view only — not a modal)
- Tracking mode: **auto-detect from paths** (no paths → manual, paths present → auto), but user can also **override the toggle manually** if they want
- Archiving requires a **confirmation dialog**: "Archive this project? It will be hidden from the active list."
- Edit available from the detail page and from the project card/row

### Tag management UX
- Tags use a **combobox (search + create)** inside the project form
- Typing filters existing tags; no match shows a **"Create 'slug' tag"** option at the bottom of the dropdown
- Selected tags shown as **chips/pills** with ×  to remove
- Tag slug is normalized on creation; label is locked (same slug always → same label)

### Empty states
- No projects yet: **centered message + "New Project" button** ("No projects yet. Create your first one.")
- No search/filter results: **"No projects match your search" + clear filters button**

### Team status page
- Separate **`/team` page** — linked from app navigation
- Per member shows: **avatar + name + tag color + projects they're working on today**
- Other members' rows are **read-only**
- User marks their own today focus **both** from:
  1. The `/team` page (their own row — click project to toggle)
  2. A shortcut on each project in the project list (e.g., a "working on this today" toggle button)
- Identity determined by **Bearer token → req.user** — no user-selection UI needed

### Schema addition: contributors array
- Add `contributors: [{ type: Schema.Types.ObjectId, ref: 'Account' }]` to the Project schema
- Appended (via `$addToSet`) when a user creates a thread or reply (Phase 3 wires this up; Phase 2 adds the field and index)
- Enables "contributed by" filter in Phase 2 even though the data is populated from Phase 3 onward
- Add index: `ProjectSchema.index({ contributors: 1 })`

### Claude's Discretion
- Exact sparkline bar implementation (SVG vs canvas vs CSS)
- Modal open/close animation
- Form validation error message copy
- Exact Tailwind classes and spacing
- Navigation structure / app shell (top nav vs sidebar — this phase is first to need it)
- Avatar display (initials fallback if no image uploaded)
- Polling interval for project list (if any)

</decisions>

<code_context>
## Existing Code Insights

### Reusable Assets
- `src/lib/auth.ts` — `withAuth` HOF: wraps every route handler, injects `req.user` (AccountDocument). All new API routes in this phase use it.
- `src/models/Project.ts` — Full Project schema with embedded tags `{ slug, label }`, `active_workers`, `tracking_mode`, `paths`, `status`. Phase 2 adds `contributors` field.
- `src/models/Account.ts` — AccountDocument with `display_name`, `tag_color`, `avatar_url`, `working_on_today` array.
- `src/models/index.ts` — Barrel export for all models.
- `src/lib/db.ts` — MongoDB connection singleton. Call `await connectDB()` at top of every route handler.

### Established Patterns
- Tailwind v4 via `postcss.config.mjs` (no `tailwind.config.ts`) — Geist font loaded in `src/app/layout.tsx`
- No UI component library — this phase establishes the first reusable components (`ProjectCard`, `ProjectTable`, `ProjectForm`, `TagCombobox`, etc.)
- API routes use `withAuth` HOF: `export const GET = withAuth(async (req) => { ... })`
- `kebab-case` for lib/route files, `PascalCase.tsx` for components, `PascalCase.ts` for models
- `@/` path alias maps to `src/`

### Integration Points
- `src/app/page.tsx` — Currently the placeholder home page; Phase 2 replaces it with the project list or redirects to `/projects`
- `src/app/api/projects/route.ts` — New file: list + create projects
- `src/app/api/projects/[id]/route.ts` — New file: get, update, archive a project
- `src/app/api/accounts/[id]/today/route.ts` — New file: update working_on_today
- `src/components/` — Empty today; this phase creates the first components

</code_context>

<specifics>
## Specific Ideas

- View selector (grid/table/list) is a key usability feature — the team has varied preferences and customization will drive adoption
- Search bar expansion pattern: click to expand filters, click outside to collapse — keeps the default state clean
- "Contributing accounts" filter requires a schema addition (`contributors` array on Project) — Phase 2 adds the field; Phase 3 populates it when threads/replies are created
- `/projects/[id]` is a shareable page — links should work as standalone URLs (no modals for viewing)

</specifics>

<deferred>
## Deferred Ideas

None — discussion stayed within phase scope.

</deferred>

---

*Phase: 02-projects-tags*
*Context gathered: 2026-03-14*
