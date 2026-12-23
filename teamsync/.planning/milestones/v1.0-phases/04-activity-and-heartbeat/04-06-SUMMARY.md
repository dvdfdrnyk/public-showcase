---
phase: "04"
plan: "06"
subsystem: activity-and-heartbeat
tags: [ui, activity, sparkline, heartbeat, pinning, sorting]
dependency_graph:
  requires: ["04-04", "04-05"]
  provides: ["ACTV-01", "ACTV-02"]
  affects: ["ProjectCard", "ProjectsPageClient", "ProjectDetailClient"]
tech_stack:
  added: []
  patterns:
    - "Optimistic UI for pin toggle with revert on API error"
    - "Client-side tier sort via applyClientSort (useMemo)"
    - "SSR activity pre-fetch passed as initialActivity prop"
    - "projectState derived from sort_tier field (server-computed)"
key_files:
  created: []
  modified:
    - code/src/components/ProjectCard.tsx
    - code/src/components/ProjectsPageClient.tsx
    - code/src/components/ProjectDetailClient.tsx
    - code/src/app/projects/[id]/page.tsx
decisions:
  - "Sparkline shows 7d data for all window values — per-card window-specific fetching deferred to future"
  - "activityLoading state kept as useState(false) stub — loading state is wired but SSR means data arrives immediately"
  - "projectState derived from sort_tier instead of re-running classifyProject() client-side — server is authoritative"
metrics:
  duration: "4min"
  completed: "2026-03-17"
  tasks: 2
  files: 4
---

# Phase 04 Plan 06: Activity UI Wiring Summary

**One-liner:** Wired real activity data into ProjectCard (sparkline, banners, pin, today highlight), ProjectsPageClient (window toggle, sort selector, tier sort), and ProjectDetailClient (HeartbeatGraph with 90-day SSR activity fetch).

---

## Tasks Completed

| Task | Name | Commit | Files |
|------|------|--------|-------|
| 1 | Update ProjectCard and ProjectsPageClient with activity UI | 9c66fc6 | ProjectCard.tsx, ProjectsPageClient.tsx |
| 2 | Add HeartbeatGraph to ProjectDetailClient | 9f8fa1a | ProjectDetailClient.tsx, projects/[id]/page.tsx |

---

## What Was Built

### Task 1: ProjectCard + ProjectsPageClient activity UI

**ProjectCard.tsx** — extended with all Phase 4 activity props:
- `activityData`, `activityWindow`, `isPinned`, `isWorkingOnToday`, `authToken`, `onPinToggle` props added
- Real sparkline rendered via `<Sparkline data={activityData ?? []} empty={...} activityScore={...} />`
- "New" banner (`text-xs uppercase tracking-widest font-semibold bg-[#2E2E2E]`) rendered when `projectState === 'new'`
- "Last active > 7 days ago" label rendered below sparkline when `projectState === 'dormant'`
- 3px ivory left border (`border-l-[3px] border-l-[#EFECE7]`) applied when `isWorkingOnToday === true`
- 32x32px pin button with inline SVG (outline when unpinned, filled when pinned), `aria-label` toggles
- Optimistic UI: `useState<boolean>(isPinned ?? false)` toggles immediately; reverts on API error
- Pin API: `POST /api/accounts/:id/pins/:projectId` (pin) / `DELETE` (unpin)

**ProjectsPageClient.tsx** — new state and UI:
- `activityWindow` state (`'7d' | '90d' | '1y'`, default `'7d'`) propagated to all cards
- `sortMode` state (`'activity' | 'alphabetical'`, default `'activity'`)
- `pinnedProjects` state initialized from `account.pinned_projects` on mount
- `applyClientSort()` function: tier 0=working_on_today, 1=pinned, 2=active (by score), 3=dormant
- `sortedProjects` via `useMemo` — all three view modes (grid/list/table) use `sortedProjects.map()`
- Sort selector: "Sort: Activity | A–Z" inline text toggles above project list
- Window toggle pills: 7d / 90d / 1y, same pill style as HeartbeatGraph

### Task 2: HeartbeatGraph in ProjectDetailClient

**ProjectDetailClient.tsx**:
- `import HeartbeatGraph from './HeartbeatGraph'` added
- `initialActivity` prop (`{ date: string; intensity: number }[]`) added
- `activityData` state initialized from `initialActivity ?? []`
- `lastActiveLabelFromData()` utility computes dormant label from full activity data
- `projectState` derived from `project.sort_tier`
- HeartbeatGraph rendered in `<div className="bg-[#232323] border border-[#2E2E2E] p-4 mb-6">` block between metadata and ThreadList
- `animate-pulse` skeleton shown while `activityLoading` (stub — SSR data arrives immediately)

**projects/[id]/page.tsx**:
- `getActivity(projectId)` SSR helper: `fetch(/api/projects/:id/activity?days=90)`
- Added to `Promise.all([...existing..., getActivity(id)])` for parallel fetch
- `initialActivity` passed to `<ProjectDetailClient initialActivity={initialActivity} />`

---

## Deviations from Plan

None — plan executed exactly as written.

---

## Known Limitations / Future TODOs

1. **Sparkline window-specific data** — When `activityWindow` changes to `'90d'` or `'1y'`, the sparkline still shows the 7-day `sparkline_data` from initial fetch. Per-card window refetch is a future improvement (noted with TODO comment in ProjectsPageClient).

2. **HeartbeatGraph 1y window** — `initialActivity` is 90 days; `1y` window in HeartbeatGraph will slice from what's available. Full 1y fetch deferred (noted with TODO comment in ProjectDetailClient).

---

## Self-Check

Files exist:
- code/src/components/ProjectCard.tsx: FOUND
- code/src/components/ProjectsPageClient.tsx: FOUND
- code/src/components/ProjectDetailClient.tsx: FOUND
- code/src/app/projects/[id]/page.tsx: FOUND

Commits exist:
- 9c66fc6: feat(04-06) Task 1
- 9f8fa1a: feat(04-06) Task 2

Test suite: 91 passed / 2 pre-existing failures (API route tests unrelated to UI components) / 0 new failures.

## Self-Check: PASSED
