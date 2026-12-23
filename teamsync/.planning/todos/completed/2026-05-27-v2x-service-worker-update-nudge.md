---
target_milestone: v2.x
severity: medium
created: 2026-05-27
source: 2026-05-27 v2.1 deploy incident (stale-SW crash on project navigation)
depends_on: dev server working (see 2026-05-27-fix-dev-server-octokit-esm.md)
---

# Add a service-worker "new version — reload" nudge (prevent stale-SW deploy crashes)

## Problem (observed 2026-05-27)

On the v2.1 deploy, the operator's browser was running the **previous build's service
worker** (`public/sw.js` is regenerated per `next build` via `@serwist/next`). During the
transition window the stale SW + new assets mismatched: a project-detail navigation
triggered a `/login?return_to=%2Fprojects` redirect the stale SW couldn't serve
(`no-response`), cascading through the global `app/error.tsx` → "SOMETHING WENT WRONG".

Confirmed root cause: a **fresh incognito load worked perfectly** (clean SW). So this is a
transient stale-SW transition, not a code bug. It self-heals on the next reload
(`skipWaiting` + `clientsClaim` are set), but the FIRST post-deploy navigation can crash
for any user with an old SW — which is a bad experience on every deploy.

## Fix

Add a client-side SW update flow so existing sessions recover gracefully instead of
crashing on first navigation:
1. Register a SW update listener (the Serwist/Workbox `controllerchange` / `updatefound`
   pattern, or `@serwist/next`'s `Serwist.register({ ... })` with an `onInstalled`/waiting
   hook).
2. When a new SW is waiting, show a small non-blocking toast: "New version available —
   reload" with a reload action (and/or auto-`postMessage({type:'SKIP_WAITING'})` then
   reload on next idle).
3. Consider hardening the SW navigation fallback so a failed document/`/login` navigation
   falls back to `/offline.html` (or a network passthrough) rather than `no-response`.

## Constraints / how to ship
- **Per the localhost-first preference: build + verify this on the dev server, not in prod.**
  Blocked on the dev server working (`2026-05-27-fix-dev-server-octokit-esm.md`).
- LM1: no `"type":"module"`. LM4: serwist/@serwist/next already installed — no new packages.
- Verify in a browser: deploy a trivial change, confirm an already-open tab shows the
  reload nudge and recovers WITHOUT a crash.

## Interim mitigation (no deploy)
Affected users do one hard reload (Ctrl+Shift+R) to pick up the new SW.
