---
phase: 02-projects-tags
plan: "06"
subsystem: ui-pages
tags: [next.js, react, tailwind, client-components, team-page, avatar, profile-edit, project-modal, today-toggle, deep-link]

# Dependency graph
requires:
  - phase: 02-projects-tags
    plan: "04"
    provides: ProjectCard, ProjectRow, ProjectListClient, FilterPanel, ActiveFilters, /projects server component
  - phase: 02-projects-tags
    plan: "05"
    provides: ProjectModal, ProjectForm, TagCombobox, ConfirmDialog, TagChip

provides:
  - Avatar component — image or initials fallback on tag_color background, sm/md/lg sizes
  - TeamPage component — all team members, today toggles, profile edit form, 30s polling
  - /team page — server component passing accounts, projects, currentUserId
  - ProjectsPageClient component — client wrapper for /projects with modal + today toggle + polling
  - /projects page updated — thin server data-loader with searchParams.edit support

affects:
  - 02-07 (tag management page — can build on same AppShell + component patterns)

# Tech tracking
tech-stack:
  added: []
  patterns:
    - Avatar initials algorithm — first letter of first + last word, uppercase, on tag_color background
    - Optimistic today toggle — update local state immediately, revert on API failure
    - editProjectId deep-link — useEffect on mount reads initialProjects.find, opens edit modal
    - 30s polling in both TeamPage and ProjectsPageClient — setInterval fetches fresh data from API
    - Profile edit inline form — shows only on current user's row, calls PATCH /api/accounts/:id with name/tag_color/avatar_url

key-files:
  created:
    - code/src/components/Avatar.tsx
    - code/src/components/TeamPage.tsx
    - code/src/app/team/page.tsx
    - code/src/components/ProjectsPageClient.tsx
  modified:
    - code/src/app/projects/page.tsx

key-decisions:
  - "Avatar uses img tag with rounded-full when avatarUrl set; divs with initials + inline backgroundColor when not — Tailwind v4 purge-safe"
  - "team/page.tsx fetches GET /api/health to resolve currentUserId — health endpoint returns user.id from injected req.user"
  - "ProjectsPageClient is the sole owner of modal state (modalOpen, modalMode, editingProject) — ProjectListClient is now deprecated in favor of this"
  - "editProjectId useEffect has empty dep array — intentionally runs once on mount to auto-open edit modal from ?edit= URL"
  - "Today toggle sends full replacement array via PUT /api/accounts/:id/today — never partial updates"

# Metrics
duration: 4min
completed: 2026-03-14
---

# Phase 2 Plan 06: Team Page, Avatar, Profile Edit, and ProjectsPageClient Summary

**Avatar component, /team page with today toggles and inline profile edit form, and ProjectsPageClient extracted client wrapper with New Project button, edit button, today toggle, and ?edit= deep-link support**

## Performance

- **Duration:** 4 min
- **Started:** 2026-03-14T21:01:29Z
- **Completed:** 2026-03-14T21:05:15Z
- **Tasks:** 2
- **Files modified:** 5 (4 created, 1 modified)

## Accomplishments

- Created Avatar component: renders `<img>` when avatarUrl is set (with rounded-full + tagColor border); falls back to initials div (first+last word initials, uppercase) with inline `style={{ backgroundColor: tagColor ?? '#6b7280' }}`; three sizes sm/md/lg
- Created TeamPage: client component rendering all accounts (current user first, then alphabetical); current user row has interactive project toggle chips (active=filled blue, inactive=outlined + button); other rows read-only; 30s polling keeps working_on_today fresh
- Added inline profile edit form to current user row in TeamPage: name, tag_color (color picker + hex text), avatar_url inputs; Save calls PATCH /api/accounts/:id with name/tag_color/avatar_url; loading state disables Save during submission
- Created /team page server component: fetches accounts, projects (active), and currentUserId via GET /api/health; passes all to TeamPage
- Extracted ProjectsPageClient from ProjectListClient: owns modal state, today toggle, 30s polling, view mode selector; New Project button opens create modal; edit button on cards/rows opens edit modal with project pre-loaded; today toggle calls PUT /api/accounts/:id/today; ?edit= query param auto-opens edit modal on mount
- Updated projects/page.tsx: thin data-loader that reads searchParams.edit and passes editProjectId to ProjectsPageClient along with projects, tags, accounts, currentUserId

## Task Commits

Each task was committed atomically:

1. **Task 1: Avatar component, /team page, and TeamPage with profile edit form** - `5cdfc7a` (feat)
2. **Task 2: ProjectsPageClient and projects page with modal, today toggle, ?edit= deep-link** - `08d2808` (feat)

## Files Created/Modified

- `code/src/components/Avatar.tsx` — image or initials fallback; tagColor border on image, background on initials div
- `code/src/components/TeamPage.tsx` — full team status page; current user row interactive; profile edit form
- `code/src/app/team/page.tsx` — server component: fetches accounts + projects + currentUserId via /api/health
- `code/src/components/ProjectsPageClient.tsx` — client wrapper: modal, today toggle, polling, view mode, empty states
- `code/src/app/projects/page.tsx` — updated to pass currentUserId + editProjectId to ProjectsPageClient

## Decisions Made

- Avatar uses `img` with `rounded-full` for URLs; fallback div with inline `style={{ backgroundColor }}` for initials — consistent with Tailwind v4 dynamic-color pattern established in prior plans
- team/page.tsx gets currentUserId from GET /api/health (returns `user.id` from injected `req.user`) — no new endpoint needed; same pattern as projects page
- `editProjectId` useEffect has empty dep array (lint-safe since it reads from a stable prop on mount) — runs exactly once to auto-open edit modal when navigating from detail page Edit button
- PATCH profile form sends `name` (not `display_name`) — aligns with Account model field and Plan 03 PATCH endpoint implementation

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] TypeScript error on POLL_INTERVAL_MS constant comparison**
- **Found during:** Task 1 TypeScript check
- **Issue:** `if (POLL_INTERVAL_MS === 0)` caused TS2367 because TypeScript knows a literal `30_000` can never equal `0`
- **Fix:** Changed guard to `if (!POLL_INTERVAL_MS)` which is falsy-check and compiles cleanly
- **Files modified:** `code/src/components/TeamPage.tsx`

## Issues Encountered

None beyond the auto-fixed TypeScript literal comparison.

## User Setup Required

None — no external service configuration required.

## Next Phase Readiness

- All 5 phase success criteria from ROADMAP are now achievable: /projects list, /projects/[id] detail, create/edit/archive modal, tag management (Plan 07), and /team status page
- Plan 07 (tag management page) can build on the same AppShell + component patterns
- All builds pass (tsc --noEmit + npm run build — no errors)

## Self-Check: PASSED

All files confirmed on disk:
- `code/src/components/Avatar.tsx` — FOUND
- `code/src/components/TeamPage.tsx` — FOUND
- `code/src/app/team/page.tsx` — FOUND
- `code/src/components/ProjectsPageClient.tsx` — FOUND
- `code/src/app/projects/page.tsx` — FOUND (modified)

Task commits confirmed: 5cdfc7a, 08d2808

---
*Phase: 02-projects-tags*
*Completed: 2026-03-14*
