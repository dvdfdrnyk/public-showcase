/// <reference lib="webworker" />
import { defaultCache } from "@serwist/next/worker";
import type { PrecacheEntry, RuntimeCaching, SerwistGlobalConfig } from "serwist";
import { NetworkOnly, Serwist } from "serwist";
import { sameOriginOnly } from "../lib/sw-routes";

declare global {
  interface WorkerGlobalScope extends SerwistGlobalConfig {
    __SW_MANIFEST: (PrecacheEntry | string)[] | undefined;
  }
}

declare const self: ServiceWorkerGlobalScope;

// Runtime-caching rules match IN ORDER, so this /api/* rule shadows the two
// defaultCache entries behind it (`/api/auth/*` NetworkOnly + a NetworkFirst
// "apis" cache for every other same-origin /api GET). The NetworkFirst entry
// was pure overhead here: every authenticated JSON response was written to a
// 16-entry cache that the app's own 30s pollers churned constantly, the bodies
// (member roster, notifications) persisted up to 24h in Cache Storage, and the
// only behavior it bought was silently serving up-to-24h-stale API data when
// the network fails — worse than the UIs' own error handling. API traffic goes
// straight to the network; offline resilience stays with the document fallback
// (offline.html) + static-asset caches below.
//
// Every defaultCache route is narrowed to same-origin requests (lib/sw-routes.ts):
// the worker runs under connect-src 'self', so a cross-origin fetch from inside
// it fails, and GitHub avatars and https markdown images broke. Cross-origin
// requests now match no route, and the browser loads them itself.
const runtimeCaching: RuntimeCaching[] = [
  {
    matcher: ({ sameOrigin, url: { pathname } }) =>
      sameOrigin && pathname.startsWith("/api/"),
    handler: new NetworkOnly(),
  },
  ...defaultCache.map(sameOriginOnly),
];

const serwist = new Serwist({
  precacheEntries: self.__SW_MANIFEST,
  // skipWaiting:false — a freshly-installed SW must WAIT, not auto-activate under
  // a live page. Auto-activation swapped the precache out from under running tabs
  // and crashed the next navigation (stale-SW deploy incident, 2026-05-27). The
  // client (ServiceWorkerUpdater) detects the waiting SW, prompts the user, and
  // sends SKIP_WAITING (below) only on an explicit reload. clientsClaim stays on:
  // it only affects the first-ever install (no prior controller), which has no
  // stale-asset risk.
  skipWaiting: false,
  clientsClaim: true,
  navigationPreload: true,
  runtimeCaching,
  fallbacks: {
    entries: [
      {
        url: "/offline.html",
        matcher({ request }) {
          return request.destination === "document";
        },
      },
    ],
  },
});

// Activate the waiting SW on demand. ServiceWorkerUpdater posts this when the
// user accepts the "new version" reload prompt; skipWaiting() then fires
// `controllerchange` in the page, which triggers the one-shot reload.
self.addEventListener("message", (event) => {
  if (event.data?.type === "SKIP_WAITING") self.skipWaiting();
});

serwist.addEventListeners();
