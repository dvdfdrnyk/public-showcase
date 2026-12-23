---
resolution_commit: 0ee9282
title: "Prefetch new project's data after creation so first click has zero delay"
created: 2026-05-22
target_milestone: v2.1
priority: low
source: "Phase 10 UAT bug #13 in .planning/UAT-BUG-LOG-2026-05-22.md (POLISH — perceptible round-trip on first click into a freshly-created project)"
related:
  - code/src/components/ProjectForm.tsx (NEW PROJECT modal)
  - code/src/app/projects/[id]/page.tsx (project detail RSC)
  - code/src/app/projects/page.tsx (projects list)
---

# Prefetch new project's data after creation

## Context

Today the NEW PROJECT flow:

1. User submits the form.
2. `POST /api/projects` creates the doc.
3. UI navigates to `/projects/{id}`.
4. RSC fetches project + tags + threads + accounts + activity in parallel before first paint.

For a freshly-created project the threads/activity/contributors are all empty, but the round-trip still happens — there's a perceptible blank moment between submit and the populated detail page.

## v2.1 work

Two pieces:

### Piece 1 — Cache the form inputs into the next page's initial state

When the create response includes the new project doc, hydrate `ProjectDetailClient` from that response directly (via router state, Next.js `router.push` + a shared in-memory store, or a server action that returns the rendered HTML). Avoids the full RSC re-fetch for fields the client already has.

### Piece 2 — Prefetch the supplementary data in the background

Before navigating, kick off prefetches for the other endpoints the detail page needs (`/api/tags`, `/api/accounts`, `/api/projects/{id}/activity?days=90`, `/api/projects/{id}/updates`). For an empty-state project these all return cheap empty payloads but still take a network round-trip each. Prefetching them on form-submit makes the detail render instant when the user arrives.

Alternative: skip Piece 2 entirely and rely on Next.js's `<Link prefetch>` everywhere a project might be linked — but the create flow specifically is a programmatic navigation, not a hover-prefetched link, so it doesn't benefit.

## Acceptance for closure

- Create + navigate transition feels instant — no perceptible blank moment in the dev environment.
- Verified by lighthouse / manual stopwatch in browser.
- This todo is moved to `.planning/todos/done/`.

## Tags

`v2.1` `new-project` `perf` `prefetch` `polish`
