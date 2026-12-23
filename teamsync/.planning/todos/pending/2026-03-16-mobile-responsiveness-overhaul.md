---
created: 2026-03-16T10:05:58.251Z
title: Mobile responsiveness overhaul
area: ui
files:
  - code/src/components/ProjectCard.tsx
  - code/src/components/ProjectRow.tsx
  - code/src/components/ProjectsPageClient.tsx
  - code/src/components/TeamPage.tsx
  - code/src/components/ProjectDetailClient.tsx
---

## Problem

The entire frontend was built desktop-first with no responsive breakpoints. Fixed-width table columns, flex layouts without wrapping, and component sizing all assume a wide viewport. On mobile or smaller screens the layout breaks entirely — columns overflow, buttons are inaccessible, and content is unreadable. This affects every page: /projects (grid, table, list views), /team, and /projects/[id].

## Solution

Sweeping responsive pass across all pages and components. Key areas:
- Table view: collapse to a card/list layout on mobile (table-layout is not viable at small widths)
- Grid view: adjust column counts per breakpoint (already partially done with sm/lg breakpoints)
- Navigation/header: ensure page headers and controls stack or collapse gracefully
- TeamPage: reflowing chip groups and avatar rows for narrow viewports
- ProjectDetailClient: stacked layout for the detail header, tags, and action buttons
- Modals: ensure max-w and mx-4 constraints hold on small screens (already partially in place)

Not required for v1. Implement as a dedicated post-v1 milestone.
