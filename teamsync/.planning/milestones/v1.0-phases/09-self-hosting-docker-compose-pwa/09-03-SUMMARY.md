---
phase: 09-self-hosting-docker-compose-pwa
plan: "03"
subsystem: infra
tags: [pwa, serwist, service-worker, offline, next.js, docker]

# Dependency graph
requires:
  - phase: 09-self-hosting-docker-compose-pwa
    provides: next.config.ts with output standalone, Docker Compose setup from 09-01

provides:
  - "@serwist/next installed and configured in next.config.ts"
  - "Web app manifest served at /manifest.webmanifest (App Router convention)"
  - "Service worker with offline fallback — serves /offline.html for failed document requests"
  - "Self-contained offline.html styled to match app design tokens"
  - "PWA icons (192x192, 512x512) enabling Chrome installability"

affects: [09-04, docker-build]

# Tech tracking
tech-stack:
  added: ["@serwist/next@9.5.7", "serwist@9.5.7 (devDep)"]
  patterns:
    - "withSerwist wraps nextConfig — service worker disabled in development via NODE_ENV check"
    - "Next.js App Router manifest.ts convention — auto-injects <link rel='manifest'> in <head>"
    - "sw.ts compiled to public/sw.js by next build — not hand-written"
    - "Offline fallback matches on request.destination === 'document' (navigation requests only)"

key-files:
  created:
    - "code/src/app/manifest.ts"
    - "code/src/app/sw.ts"
    - "code/public/offline.html"
    - "code/public/icon-192x192.png"
    - "code/public/icon-512x512.png"
    - "code/scripts/generate-icons.js"
  modified:
    - "code/next.config.ts"
    - "code/package.json"

key-decisions:
  - "disable: process.env.NODE_ENV === 'development' — service worker off in dev to avoid breaking HMR"
  - "Offline fallback scope is document requests only — API calls not intercepted"
  - "Icons are solid #232323 charcoal PNGs — minimal valid placeholder; swap files to update branding"
  - "generate-icons.js uses pure Node.js zlib + raw PNG binary — no canvas or sharp dependency needed"

patterns-established:
  - "manifest.ts: App Router file-based convention, no manual <link> in layout.tsx needed"
  - "sw.ts: serwist service worker source — compiled at build time, not directly served"

requirements-completed: [PWA-01, PWA-02, PWA-03]

# Metrics
duration: 8min
completed: 2026-03-24
---

# Phase 09 Plan 03: PWA Layer Summary

**@serwist/next service worker with offline fallback, App Router manifest, dark-themed offline.html, and valid 192/512px PNG icons enabling Chrome PWA installability**

## Performance

- **Duration:** 8 min
- **Started:** 2026-03-24T21:10:00Z
- **Completed:** 2026-03-24T21:12:09Z
- **Tasks:** 2
- **Files modified:** 8

## Accomplishments

- Installed @serwist/next and wrapped next.config.ts with withSerwist (service worker disabled in dev, standalone output preserved)
- Created manifest.ts (App Router convention — auto-served at /manifest.webmanifest), sw.ts with offline document fallback, and self-contained offline.html matching app design tokens
- Generated valid 192x192 and 512x512 PNG icons (solid #232323 charcoal) using pure Node.js — no external image library required

## Task Commits

Each task was committed atomically:

1. **Task 1: Install @serwist/next, create manifest.ts, sw.ts, offline.html, update next.config.ts** - `9303e31` (feat)
2. **Task 2: Generate PWA icons — icon-192x192.png and icon-512x512.png** - `8c8754e` (feat)

**Plan metadata:** (docs commit — this summary)

## Files Created/Modified

- `code/next.config.ts` - Wrapped with withSerwist; swSrc points to src/app/sw.ts, disabled in dev
- `code/src/app/manifest.ts` - PWA manifest: name team-sync, standalone display, icons, #121212 background
- `code/src/app/sw.ts` - Service worker source: defaultCache + offline.html fallback for document navigation
- `code/public/offline.html` - Self-contained dark-themed page; card layout with docker-compose up instruction
- `code/public/icon-192x192.png` - 192x192 solid charcoal PNG (valid PNG magic bytes verified)
- `code/public/icon-512x512.png` - 512x512 solid charcoal PNG (valid PNG magic bytes verified)
- `code/scripts/generate-icons.js` - Pure Node.js icon generator (no external deps — zlib + raw PNG binary)
- `code/package.json` - Added @serwist/next dep and serwist devDep

## Decisions Made

- Service worker disabled in development (`NODE_ENV === 'development'`) — avoids breaking Next.js hot module reload
- Offline fallback scoped to `request.destination === 'document'` only — API fetch calls not intercepted
- Icons generated with pure Node.js (zlib deflate + raw PNG binary) — no canvas or sharp needed as devDependency
- Icons are solid #232323 charcoal placeholder — branding can be updated by swapping the two PNG files in public/

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered

None.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- PWA layer complete. App is installable in Chrome/Edge after a production build.
- Service worker will register on `next build` output — Docker container must serve the built app for offline fallback to activate.
- Icons can be replaced with branded artwork by swapping code/public/icon-192x192.png and code/public/icon-512x512.png.

---
*Phase: 09-self-hosting-docker-compose-pwa*
*Completed: 2026-03-24*
