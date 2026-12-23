---
created: 2026-07-06T14:40:00.000Z
title: Persist active project-detail tab in the URL (survive refresh)
area: ux
files:
  - code/src/components/ProjectDetailClient.tsx
---

## Problem

On `/projects/[id]` the active tab lives only in React state
(`ProjectDetailClient.tsx:118` → `const [activeTab, setActiveTab] = useState<ProjectTab>('tasks')`),
initialized to the F4 default `'tasks'`. It is never written to the URL, so a
browser refresh (or a shared link, or back/forward) always snaps back to TASKS —
you lose your place on REPO / other tabs.

Also hits the REPO tab's own **Refresh button**: `ProjectRepoView.onManualRefresh`
ends with `window.location.reload()`, so refreshing repo data bounces you off REPO
back to TASKS (confirmed 2026-07-06). Same root cause — the `?tab=` fix resolves it
(after reload, `activeTab` re-initializes from the param instead of the default).

Surfaced during the 2026-07-03 layout-reorg visual sweep (2026-07-06). Confirmed
**pre-existing behavior, not a reorg regression** (the reorg didn't touch tab
state), so it was deferred out of the v2.0.3 tag.

## Solution

Persist the active tab in a URL query param (`?tab=repo`) via
`useSearchParams` + `router.replace` (shallow, no scroll), initializing
`activeTab` from the param and writing it on tab change. Keep `'tasks'` as the
default when the param is absent/invalid.

Benefits beyond refresh-survival: shareable deep-links to a specific tab, and
correct back/forward behavior.

Verify: switch to REPO → refresh → still on REPO; a `?tab=repo` link opens
directly on REPO; invalid `?tab=` falls back to TASKS; `tsc` + suite.

## Related

Pairs with the project-slug-URL item (`2026-07-06-project-slug-urls.md`) — both
are `/projects/[id]` URL-cleanup work and could ship together in v2.0.4+.
