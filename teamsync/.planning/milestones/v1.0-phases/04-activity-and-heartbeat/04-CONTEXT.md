# Phase 4: Activity & Heartbeat - Context

**Gathered:** 2026-03-17
**Status:** Ready for planning

<domain>
## Phase Boundary

Every project shows an accurate heartbeat graph driven by a composite activity score that captures both code changes and manual contributions. Includes: `recalculateIntensity()` implementation, `GET /api/projects/:id/activity` route, `HeartbeatGraph` component on project detail page, sparkline on project cards, global window toggle, and activity-based project sorting with pinning.

CRON-driven auto-thread activity recording (ACTV-05) is deferred to Phase 6. This phase wires up manual activity (threads + replies) and the display layer.

</domain>

<decisions>
## Implementation Decisions

### Heartbeat graph — color & windows
- Color: app accent color (blue/indigo) at varying opacity for intensity 0–4; NOT GitHub green
- Three window sizes supported: 7 days, 90 days, 1 year
- Default window on page load: 7 days
- Window switcher: pill/tab buttons above the graph (`7d | 90d | 1y`)
- Mobile: show last 30 days on small screens (fewer columns, not horizontal scroll)
- Tooltip: none for v1; note that date + intensity label (A) or date + raw counts (B) are candidates for a later version

### Heartbeat graph — labels & axes
- Day-of-week labels: single letters (M/W/F) on the left side
- Date axis: single subtitle below the graph showing the date range (e.g. "Jan 15 – Mar 17"); no per-column month labels

### Heartbeat graph — empty & new states
- New project (created < 7 days ago, zero `activity_logs`): full gray grid + "No activity recorded yet" message below; small "New" banner on the graph header to visually distinguish from a dormant project
- Empty state message tone: neutral ("No activity recorded yet") is the default; note that an actionable version ("No activity yet — create a thread to get started") is an alternative to evaluate later
- Dormant project (has history but nothing in the selected window): "Last active X days ago" label shown below the graph; faded historical data outside the window is NOT shown

### Sparkline on project cards
- Style: line chart (connected points)
- Window: matches the global page-level window toggle — sparkline updates when user switches 7d/90d/1y
- Data granularity: start with daily data points regardless of window (C); if the 90d/1y views look too cluttered, fall back to variable density — 7d=daily, 90d=weekly, 1y=monthly (B)
- Color: single accent color at varying opacity (A is the starting point); note intensity-mapped color (B) and flat single color (C) as alternatives to compare visually
- Zero-activity state: gray dashed/muted placeholder line — visually distinct from a real flat-zero line
- Active vs dormant: both height AND color shift together (vivid = active, muted/gray = dormant)

### Global window toggle
- The 7d/90d/1y selector is a page-level control — it changes the window for ALL project cards' sparklines simultaneously
- Exact placement TBD (likely a selector at the top of the projects page); not attached to individual cards
- Sort order always uses last 7 days regardless of display window (sparkline/heartbeat window is display-only)

### Project list sorting
- Default sort: activity score over last 7 days (fixed window, does not change with display toggle)
- Tiebreaker: alphabetical by project name
- User can switch between: Activity (default) and Alphabetical
- Sort selector placement: inline with the existing search/filter controls (same row)
- Activity score: hidden by default; shown on hover over the sparkline or heartbeat graph

### Project pinning & floating
- Sort priority order: (1) "Working on today" projects float to top with a visual badge/highlight, (2) explicitly pinned projects (user's follow-without-working list), (3) activity-ranked projects, (4) zero-activity non-new projects at the bottom
- Explicit pins are per-user, stored in the Account document (new `pinned_projects` array field)
- Note: a labeled "Your projects today" section above the main list is a candidate for a later version (currently: inline badge only)

### Project state & sort position
- New project: created < 7 days ago AND zero `activity_logs` entries → shows "New" banner, sorts to top (above activity-ranked projects)
- Active project: has `activity_logs` entries → sorted by activity score descending
- Dormant project: has history but zero activity in the selected sort window → sorts to bottom; shows "Last active X days ago" on both the project card and the detail page
- "Last active X days ago" label appears on: project card AND project detail page
- Future: explicit grouping by state (New / Active / Dormant) is a candidate for a later version

### recalculateIntensity() — first activity edge case
- When a project has no prior history, the first `activity_logs` entry receives intensity 2 (middle of the 0–4 scale) — neutral, neither overstating nor understating

### reply_count wiring
- `recordManualActivity()` currently only increments `manual_updates_count`. Phase 4 must split this: thread creation increments `manual_updates_count`, reply creation increments `reply_count`. The intensity formula requires both fields separately: `total_changes×1 + manual_updates×3 + replies×1.5`
- `recalculateIntensity()` is called after every upsert (thread-create and reply-create routes) — this was explicitly deferred from Phase 3

### Claude's Discretion
- Exact Tailwind color tokens for the accent opacity scale (intensity 0–4)
- SVG vs Canvas vs CSS grid for the heartbeat heatmap cells
- SVG vs CSS for the sparkline line chart
- Skeleton/loading state design for sparkline and heartbeat
- Exact `pinned_projects` field location in Account model and API surface

</decisions>

<specifics>
## Specific Ideas

- "New" banner on a zero-activity project's heartbeat should make it visually distinct from a dormant project — same empty gray grid, different label/treatment
- The global window toggle (7d/90d/1y) is shared across project list sparklines and the detail page heartbeat — consistent window across the whole app
- Working-on-today projects get a visual badge/highlight inline in the list (not a separate section for now)
- Hover on sparkline or heartbeat reveals raw activity score (the number behind the sort)

</specifics>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Activity log schema & intensity calculation
- `TEAM-SYNC.md` §3.4 — `activity_logs` collection schema, `recalculateIntensity()` full implementation with percentile bucket algorithm
- `TEAM-SYNC.md` §3.3 — `recordManualActivity()` spec (thread + reply upsert patterns)

### Heartbeat graph display
- `TEAM-SYNC.md` §6 (search "Data source: activity_logs") — Heartbeat graph query, intensity scale, project sort by activity

### API contracts
- `TEAM-SYNC.md` §4 (search `/api/projects/:id/activity`) — `GET /api/projects/:id/activity` route spec (`?days=` param)

### Requirements
- `.planning/REQUIREMENTS.md` ACTV-01 through ACTV-05 — All Phase 4 requirements

### Existing implementation (read before writing new code)
- `code/src/lib/recordManualActivity.ts` — Current Phase 3 implementation; needs `reply_count` split in Phase 4
- `code/src/models/ActivityLog.ts` — Schema already has `reply_count` and `intensity` fields
- `code/src/app/api/projects/[id]/updates/route.ts` — Thread-create route that calls `recordManualActivity()`
- `code/src/app/api/updates/[threadId]/replies/route.ts` — Reply-create route that calls `recordManualActivity()`

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `recordManualActivity()` (`code/src/lib/recordManualActivity.ts`): already wired into thread-create and reply-create; needs `reply_count` increment split out and `recalculateIntensity()` call added
- `ActivityLog` model (`code/src/models/ActivityLog.ts`): fully defined with `reply_count`, `intensity`, `manual_updates_count`, `total_changes` — no schema changes needed
- `ProjectDetailClient` (`code/src/components/ProjectDetailClient.tsx`): heartbeat graph integrates here alongside the existing thread feed
- Project list page (`code/src/app/projects/page.tsx`): global window toggle and sort selector live here; sparklines integrate into existing project cards

### Established Patterns
- SSR data fetching: server components call internal API routes with `cache: 'no-store'` and `AUTH_HEADER` — follow same pattern for `/api/projects/:id/activity`
- Dynamic colors use inline `style={{ backgroundColor }}` not dynamic Tailwind class strings (Tailwind v4 purges dynamic strings at build time) — apply same rule to intensity color scale
- `connectDB()` called internally in lib functions — `recalculateIntensity()` follows same pattern
- `$setOnInsert` used in `recordManualActivity()` to initialize numeric fields on first upsert — preserve this when splitting thread vs reply increments

### Integration Points
- `recalculateIntensity()` must be called at end of both thread-create (`/api/projects/:id/updates` POST) and reply-create (`/api/updates/:threadId/replies` POST) routes
- Activity API route (`GET /api/projects/:id/activity?days=N`) is new — fetches `activity_logs` for heartbeat graph data
- Account model needs `pinned_projects: [ObjectId]` array field for per-user explicit pins
- Projects API (`GET /api/projects`) needs activity-based sort: aggregate last 7 days of `activity_logs`, compute weighted score, sort descending

</code_context>

<deferred>
## Deferred Ideas

- Auto-thread activity recording (ACTV-05) — Phase 6 (CRON job writes `activity_logs` with file change data)
- Tooltip on heartbeat cells (date + intensity label, or date + raw counts) — noted for a future polish pass
- Labeled "Your projects today" section above the main list — noted for a later version (currently inline badge only)
- Grouping projects by state (New / Active / Dormant) with visual dividers — candidate for a later version
- Mobile tooltip or tap-to-reveal for heartbeat cells — not in scope for v1
- Actionable empty state message ("No activity yet — create a thread to get started") — alternative to evaluate post-v1

</deferred>

---

*Phase: 04-activity-and-heartbeat*
*Context gathered: 2026-03-17*
