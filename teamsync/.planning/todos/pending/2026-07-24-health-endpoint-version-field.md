---
title: "Expose build version in /api/health (headless deploy verification)"
created: 2026-07-24
target_milestone: "v2.0.8 / next tag"
priority: low
status: IMPLEMENTED — committed 0b61ea3 on main, UNSHIPPED (goes live on the next tag)
source: "User request 2026-07-24: an endpoint that reports the TeamSync version so deploys can be verified headlessly, without an authenticated /settings load (no Playwright). Implemented by adding a version field to the existing /api/health."
files:
  - code/src/app/api/health/route.ts
  - code/src/app/api/health/route.test.ts
---

# Expose build version in /api/health

**Done — pending ship.** `/api/health` now returns `{ ok: true, version }` on the 200 path,
sourced from the existing `getAppVersion()` (`code/src/lib/version.ts` → `APP_VERSION` build-arg /
`NEXT_PUBLIC_APP_VERSION` / package.json fallback). Committed `0b61ea3`; tsc clean; health test green
(7/7, updated to mock `getAppVersion` for a deterministic assertion).

**Capability unlocked:** after this ships, deploy verification is a headless one-liner —
`curl.exe -s https://teamsync.example.com/api/health` returns the live version, so confirming a
tag rolled out no longer needs an authenticated `/settings` load or Playwright.

**This tracker exists only because the change is committed but not yet deployed.** It goes live on the
**next tag** (a natural first item for v2.0.8, or whenever the next release ships). Close this todo
once `curl https://teamsync.example.com/api/health` returns a `version` field.

**Decision recorded (minor infosec tradeoff):** `/api/health` is unauthenticated (App Runner LB
probes it), so the version string is world-readable. Accepted as low-risk version disclosure for an
org-internal, org-gated tool — it's the tradeoff that makes headless verification possible. If a
hardened posture is ever wanted, move version to an authenticated endpoint (but that would defeat the
headless-check goal) or gate it behind a header/allowlist.
