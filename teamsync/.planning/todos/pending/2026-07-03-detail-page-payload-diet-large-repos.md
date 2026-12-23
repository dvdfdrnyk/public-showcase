---
created: 2026-07-03T18:00:00.000Z
title: Detail-page payload diet for large repos (nav-latency P3)
area: perf
files:
  - code/src/lib/github/repo-structure.ts
  - code/src/components/repo/ProjectRepoView.tsx
  - code/src/components/repo/RepoWorkbench.tsx
---

## Trigger (staged-migration — do NOT pre-build)

Resurface this when EITHER holds:

- A `/projects/[id]` detail document ships **> ~200 KB** of HTML/RSC per cold load
  (23-street already measured **263 KB prod / 320–499 KB dev** vs. ~30 KB for
  `/projects`), OR
- Cold detail navs feel slow **on a real WAN / App Runner** (small vCPU + latency)
  even after the v2.1 nav-latency pass (P0 dev-watchdog, P1a cache TTL, P1b inbox
  seed drop, P1c Suspense-streamed structure, P2 outreach pool).

Until then this is NOT worth building — parse/transfer is 10s of ms locally and
was NOT the cause of the original ">5s nav" complaint (that was the wedged dev
server; see `.planning/NAV-LATENCY-INVESTIGATION.md` §1 + §6 P3).

## Problem

The serialized recursive tree (`sections` in `StructureResponse`) that feeds the
REPO-tab workbench file explorer dominates the detail-page payload and scales
with repo size. It is fully materialized server-side and streamed on every cold
detail load, so a large vault balloons the RSC/HTML transfer even though the user
may never open the REPO tab.

## Solution (measure first, then pick one)

- **Collapse to top-level dirs + lazy-load subdirs** via the existing
  `/api/projects/[id]/repo/structure` route — the explorer fetches a subtree only
  when a directory is expanded. (Preferred; biggest win, keeps the workbench UX.)
- **OR strip per-entry fields** in `StructureResponse.sections` to the minimum the
  explorer actually renders (path, type, name), dropping anything the tree view
  doesn't read.

Verify: cold-load payload for 23-street drops well under the trigger threshold; REPO
tab still renders the tree + opens files; `tsc` + suite; re-measure per
NAV-LATENCY-INVESTIGATION.md §2.

## Origin

Deferred from the 2026-07-03 nav-latency implementation session (P0–P2 shipped;
P3 staged here per the staged-migration rule). See
`.planning/NAV-LATENCY-INVESTIGATION.md` §6 P3 + §8 open item 1 (authorized
live-prod re-measurement after v2.0.3).
