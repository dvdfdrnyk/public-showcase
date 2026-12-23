---
target_milestone: v2.x
severity: low
created: 2026-05-28
source: 2026-05-28 SW-update-nudge UAT — banner detection latency
depends_on: ServiceWorkerUpdater shipped (sw-update-nudge feature)
---

# Trigger SW `update()` on every client-side route change (faster banner detection)

## Observation (2026-05-28 UAT)

After deploying a new build, an open tab did **not** show the "new version available" banner
on tab focus alone — the operator had to navigate `/team → /projects` to trigger detection.
Once they did, `updatefound` fired, `#466` installed and entered "waiting", and the banner
appeared correctly.

Root cause: `ServiceWorkerUpdater` currently calls `registration.update()` on (a) component
mount, (b) `visibilitychange → 'visible'`, and (c) an hourly interval. The browser's own
automatic SW update check has a ~24-hour rate limit; ours is the only fast path. App Router
client-side navigations do **not** fire `visibilitychange`, so a user actively using the app
on a single tab can miss the banner for up to an hour after a deploy.

## Fix

In `code/src/components/ServiceWorkerUpdater.tsx`, add a `usePathname()` watcher (Next App
Router) inside the existing `useEffect`, and call `reg?.update()` whenever the pathname
changes. Zero new packages — `next/navigation` is already used elsewhere in the app.

Sketch:
```ts
import { usePathname } from 'next/navigation';
// ...
const pathname = usePathname();
useEffect(() => {
  if (!reg) return;
  reg.update().catch(() => {});
}, [pathname]);
```

(Keep the existing mount/visibilitychange/hourly triggers — they cover the idle-tab case
this fix doesn't.)

## Optional companion

Also consider shortening the hourly polling interval to 30–60 seconds for the case where a
user idles on a single page during a deploy. Network cost is minimal (a single conditional
GET of `/sw.js`); the browser short-circuits if no bytes changed.

## Why not server-push

SSE/WebSocket "new build available" push would give seconds-after-deploy detection, but for
~10 internal users it's overkill versus the route-change + polling combination above.

## Verification

After fix: on the live deploy, with a tab open on `/projects`, push a new build → ECR → App
Runner. Within ~1 second of clicking any in-app nav link, the banner should appear.
