---
phase: 02-projects-tags
plan: "04"
subsystem: ui
tags: [next.js, react, tailwind, typescript, app-shell, project-list, filter-panel, sparkline, localStorage]

# Dependency graph
requires:
  - phase: 02-projects-tags
    provides: GET /api/projects, GET /api/tags, GET /api/accounts REST endpoints
  - phase: 01-foundation
    provides: Next.js app setup, Tailwind v4, Geist fonts, connectDB, withAuth

provides:
  - AppShell: fixed top nav with /projects and /team links, active link styling via usePathname
  - Sparkline: 7-bar inline SVG activity indicator (gray-200 for 0, blue-500 for >0)
  - ProjectCard: grid/feed card with title, description, tags, mode badge, sparkline, active workers
  - ProjectRow: dense table row with same data, hover-reveal actions
  - ProjectListClient: view mode state (grid/table/list) with localStorage persistence, search, filter panel toggle, client-side filtering, empty states
  - FilterPanel: expandable filter panel with tag pills, tracking mode, status, contributed-by
  - ActiveFilters: active filter chips strip with per-chip remove and clear-all
  - /projects server component: fetches all initial data server-side, passes to ProjectListClient
  - /projects/[id] server component: shareable detail page with Edit button linking to /projects?edit=[id]
  - / root page now redirects to /projects

affects:
  - 02-05 (team page UI — will follow same AppShell/component patterns)
  - 02-06 (project modal — ProjectsPageClient reads ?edit=[id] query param from detail page Edit button)
  - 02-07 (tag management UI builds on FilterPanel and ProjectCard tag chips)

# Tech tracking
tech-stack:
  added: []
  patterns:
    - AppShell 'use client' with usePathname for active nav link styling
    - Server components fetch data server-side, pass to 'use client' child components
    - localStorage view mode persistence with typeof window guard for SSR safety
    - Click-outside detection via useRef + mousedown event listener
    - Client-side filtering on already-fetched props array (no re-fetch on filter change)
    - Sparkline receives data prop of 7 numbers — does not fetch, renders whatever it receives
    - Dynamic account avatar colors via inline style={{ backgroundColor }} not dynamic class strings (Tailwind v4)

key-files:
  created:
    - code/src/types/project.ts
    - code/src/components/AppShell.tsx
    - code/src/components/Sparkline.tsx
    - code/src/components/ProjectCard.tsx
    - code/src/components/ProjectRow.tsx
    - code/src/components/ProjectListClient.tsx
    - code/src/components/FilterPanel.tsx
    - code/src/components/ActiveFilters.tsx
    - code/src/app/projects/page.tsx
    - code/src/app/projects/[id]/page.tsx
  modified:
    - code/src/app/layout.tsx
    - code/src/app/page.tsx

key-decisions:
  - "ProjectListClient filter panel collapses on click-outside via useRef mousedown listener — no backdrop needed"
  - "Sparkline uses placeholder zeros for all projects in Phase 2 — activity_logs sparsely populated until Phase 4"
  - "Detail page Edit button is a Next.js Link to /projects?edit=[id] — modal logic deferred to Plan 06 ProjectsPageClient"
  - "allTags from /api/tags uses _id as slug key — ProjectListClient maps _id to slug for filter comparisons"

patterns-established:
  - "Server component pattern: fetch data server-side, render 'use client' child with data as props"
  - "View mode persistence: localStorage.getItem in useEffect after mount (SSR guard), localStorage.setItem on change"
  - "Dynamic colors: always use inline style={{ backgroundColor }} for tag/avatar colors — Tailwind v4 purges dynamic class strings"
  - "Next.js 15 async params: always `const { id } = await params` in page components"

requirements-completed: [PROJ-01, PROJ-02, PROJ-03]

# Metrics
duration: 6min
completed: 2026-03-14
---

# Phase 2 Plan 04: App Shell and Project List UI Summary

**AppShell nav, project list with 3 view modes + filter panel, sparkline, and shareable project detail page using Next.js server components and Tailwind v4**

## Performance

- **Duration:** 6 min
- **Started:** 2026-03-14T20:50:49Z
- **Completed:** 2026-03-14T20:56:00Z
- **Tasks:** 2
- **Files modified:** 12 (10 created, 2 modified)

## Accomplishments

- Built AppShell with fixed top nav, active link highlighting via usePathname, links to /projects and /team
- Implemented full project list page: 3 view modes (grid cards, table rows, single-column feed) with localStorage persistence; search input that expands filter panel; client-side filter by tags, mode, status, contributed-by; active filter chips with remove; empty states for no projects and no results
- Created Sparkline (7-bar inline SVG), ProjectCard, ProjectRow, FilterPanel, and ActiveFilters components
- Built shareable /projects/[id] detail page showing metadata with Edit button linking to /projects?edit=[id]

## Task Commits

Each task was committed atomically:

1. **Task 1: App shell, layout, routing, and core display components** - `c1c08b9` (feat)
2. **Task 2: Project list page with search/filter panel and project detail page** - `f4dd457` (feat)

## Files Created/Modified

- `code/src/types/project.ts` — ProjectListItem and AccountListItem types shared across components
- `code/src/components/AppShell.tsx` — Fixed top nav with active link state, wraps all pages via layout.tsx
- `code/src/components/Sparkline.tsx` — 7-bar inline SVG, aria-hidden, gray/blue fill based on value
- `code/src/components/ProjectCard.tsx` — Grid and feed card with title, description, tags, mode badge, sparkline, active worker avatars
- `code/src/components/ProjectRow.tsx` — Dense table row, hover-reveal edit/today actions, same data as card
- `code/src/components/ProjectListClient.tsx` — Client component: view mode + localStorage, search, filter panel toggle, click-outside, client-side filtering, empty states, renders Card or Row based on mode
- `code/src/components/FilterPanel.tsx` — Tag pill multi-select, tracking mode buttons, status toggle, contributed-by dropdown
- `code/src/components/ActiveFilters.tsx` — Chips for active tag/mode/status filters with remove buttons and clear-all
- `code/src/app/projects/page.tsx` — Server component: fetches /api/projects, /api/tags, /api/accounts; renders ProjectListClient
- `code/src/app/projects/[id]/page.tsx` — Server component: fetches single project, displays metadata; Edit button links to /projects?edit=[id]
- `code/src/app/layout.tsx` — Updated to import and wrap children in AppShell; title updated to "team-sync"
- `code/src/app/page.tsx` — Now redirects to /projects via next/navigation redirect()

## Decisions Made

- Used `inline style={{ backgroundColor }}` for tag color and avatar color rendering — Tailwind v4 purges dynamic class strings at build time; inline styles are the correct approach for dynamic colors
- Sparkline placeholder zeros: all projects pass `[0,0,0,0,0,0,0]` in Phase 2 since activity_logs are sparsely populated; Sparkline renders whatever numbers it receives when Phase 4 wires real data
- Detail page Edit button is a Link to `/projects?edit=[id]` rather than opening a modal directly — modal logic will be implemented by ProjectsPageClient in Plan 06, which reads the `edit` query param on mount
- `allTags._id` used as tag slug key when comparing filter selections — the /api/tags response uses `_id` as the unique identifier per the plan interfaces

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered

None.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- AppShell navigation is live — all subsequent pages will get top nav automatically via layout.tsx
- /projects renders from live API data (GET /api/projects, /api/tags, /api/accounts)
- /projects/[id] is shareable; Edit button ready to wire to Plan 06 modal
- Full build passes (npx tsc --noEmit + npm run build — no errors)
- Plans 02-05 (team page), 02-06 (project modal), 02-07 (tag management) can build on this foundation

---
*Phase: 02-projects-tags*
*Completed: 2026-03-14*

## Self-Check: PASSED

All files confirmed on disk:
- `code/src/types/project.ts` — FOUND
- `code/src/components/AppShell.tsx` — FOUND
- `code/src/components/Sparkline.tsx` — FOUND
- `code/src/components/ProjectCard.tsx` — FOUND
- `code/src/components/ProjectRow.tsx` — FOUND
- `code/src/components/ProjectListClient.tsx` — FOUND
- `code/src/components/FilterPanel.tsx` — FOUND
- `code/src/components/ActiveFilters.tsx` — FOUND
- `code/src/app/projects/page.tsx` — FOUND
- `code/src/app/projects/[id]/page.tsx` — FOUND
- `code/src/app/layout.tsx` — FOUND
- `code/src/app/page.tsx` — FOUND

Task commits confirmed: c1c08b9, f4dd457
