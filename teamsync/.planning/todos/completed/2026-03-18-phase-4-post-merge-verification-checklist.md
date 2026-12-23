---
created: 2026-03-18T01:16:27.856Z
title: Phase 4 post-merge verification checklist
area: ui
files:
  - code/src/components/ProjectCard.tsx
  - code/src/components/ProjectDetailClient.tsx:69
  - code/src/components/HeartbeatGraph.tsx
  - code/src/components/ProjectRow.tsx
  - code/src/components/ProjectsPageClient.tsx
---

## Problem

Phase 4 (Activity & Heartbeat) was executed and UI polish applied, but full manual verification was deferred to keep MVP momentum. Several interactive behaviors need a human eye before the phase is formally closed.

## Solution

Walk through each item manually in the running app (http://localhost:3000):

- [ ] **Pin button** — click pin on a project card; confirm it moves above activity-ranked projects in the list. Verify optimistic UI reverts if the API call fails (disconnect network, retry).
- [ ] **Working-on-today** — mark a project as "working on today"; confirm ivory left border (`#EFECE7`) appears on card and the project floats to top of sort order (tier 0).
- [ ] **Activity recording end-to-end** — on a project detail page, note current heartbeat graph state. Create a new thread → refresh → today's cell should gain a colored intensity. Add a reply to an existing thread → refresh → today's cell intensity should increase again.
- [ ] **Dormant label** — find or create a project with no activity for >7 days; confirm "Last active > 7 days ago" appears on the project card.
- [ ] **Sort toggle** — on /projects, switch between "Activity" and "A–Z" sort; confirm correct ordering in both modes and that the toggle persists within session.
- [ ] **1y window (known gap)** — the HeartbeatGraph 1y pill only has 90 days of SSR data. A client-side fetch for 365 days is needed (see TODO comment in `ProjectDetailClient.tsx:69`). For now, 1y shows the same 90-day window — this is a known limitation to fix in a follow-up.
- [ ] **ACTV-05** — auto-thread activity recording is intentionally deferred to Phase 6 per locked CONTEXT.md decision. No action needed here.
