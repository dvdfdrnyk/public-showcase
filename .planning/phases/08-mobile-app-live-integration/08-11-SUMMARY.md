---
phase: 08-mobile-app-live-integration
plan: 11
subsystem: ui
tags: [vite, react, sse, bearer-auth, dev-ops-monitor, risk-engine, pnpm]

# Dependency graph
requires:
  - phase: 08-05
    provides: "/api/sim/* REST + SSE ported verbatim into NestJS (base-URL repoint only)"
  - phase: 08-06
    provides: "GET /risk/:userId verdict read + GET /risk/stream (devops all-scope)"
  - phase: 08-03
    provides: "BearerAuthGuard + @Roles('devops') + DEMO_BEARER_TOKENS"
  - phase: 08-10
    provides: "GET /dev/roster — 4-state demo roster enumeration source"
provides:
  - "EXISTING risk-engine/frontend simulator repurposed as the dev/ops monitor, repointed at NestJS by base-URL only"
  - "Whole-monitor devops role gate (RoleGate) probing GET /dev/roster"
  - "Cross-portfolio overview (verdict {credit limit/LTV/APR} + connection + last-updated) + in-dashboard portfolio switcher"
  - "Per-account simulated-vs-real-time day-advancement mode + speed (D-19) wired to the preserved /api/sim/:id/params endpoint"
  - "Pipeline-health diagnostics + Phase 5.1 reason-code surfacing (dev/ops-only) + live activity/error feed via /risk/stream"
affects: [08-12]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Env-driven API base (VITE_API_ORIGIN) — base-URL repoint preserving verbatim path contract"
    - "Header-authenticated SSE via fetch + ReadableStream (EventSource can't set Authorization; guard has no ?token= fallback)"
    - "Whole-app role gate that PROBES a devops-scoped endpoint to verify scope before rendering"

key-files:
  created:
    - "4. Code/risk-engine/frontend/src/components/RoleGate.jsx"
    - "4. Code/risk-engine/frontend/src/components/PortfolioOverview.jsx"
    - "4. Code/risk-engine/frontend/src/components/TimeAdvanceControl.jsx"
    - "4. Code/risk-engine/frontend/src/components/PipelineHealth.jsx"
    - "4. Code/risk-engine/frontend/src/components/MonitorPanel.jsx"
    - "4. Code/risk-engine/frontend/src/lib/api/risk-portfolios.js"
    - "4. Code/risk-engine/frontend/src/styles/monitor.css"
  modified:
    - "4. Code/risk-engine/frontend/src/lib/api/client.js"
    - "4. Code/risk-engine/frontend/src/App.jsx"
    - "4. Code/risk-engine/frontend/src/main.jsx"
    - "4. Code/risk-engine/frontend/.env.example"

key-decisions:
  - "Base-URL repoint ONLY: VITE_API_ORIGIN drives the base; /api/sim|risk|analytics paths + withRecovery UNCHANGED (08-05 verbatim contract)"
  - "Header-authenticated SSE reader instead of EventSource: the BearerAuthGuard reads the Authorization header only (no ?token= fallback, T-08-23), and EventSource can't set headers — hand-rolled fetch+ReadableStream parser, no new dependency"
  - "RoleGate probes GET /dev/roster to confirm devops scope before rendering the monitor; server-side @Roles is the real boundary"
  - "Standalone pnpm install via --ignore-workspace (engine frontend is NOT a workspace member); stray npm package-lock.json removed for pnpm-lock.yaml (repo pnpm-only)"

patterns-established:
  - "Additive monitor surfaces mounted ABOVE the reused sim dashboard — zero deletions of existing simulator elements (Req 8/D-10)"
  - "Push-then-read: /risk/stream {userId} event bumps a refresh tick → overview re-reads the changed verdict"

requirements-completed: [SPEC-Req8, SPEC-Req9, SPEC-Req10, SPEC-Req11, SPEC-Req14]

# Metrics
duration: ~25min
completed: 2026-05-29
---

# Phase 8 Plan 11: dev/ops Monitor (Risk Engine Simulator Repurpose) Summary

**The existing risk-engine/frontend simulator is repointed at NestJS by a base-URL change only, devops role-gated whole-app, and gains an additive cross-portfolio overview + portfolio switcher + per-account simulated-vs-real-time day-advancement control + pipeline-health + reason-code surfacing + live activity feed — with zero deletions of any pre-existing simulator element.**

## Performance

- **Duration:** ~25 min
- **Completed:** 2026-05-29
- **Tasks:** 2 of 3 executed (Task 3 manual walkthrough DEFERRED — not failed)
- **Files modified:** 11 (7 created, 4 modified)

## Accomplishments
- API client repointed at NestJS via `VITE_API_ORIGIN` (base-URL only); `/api/sim|risk|analytics` paths + `withRecovery` 410-recovery preserved verbatim; devops `Authorization: Bearer` header added to every request.
- `RoleGate` gates the ENTIRE monitor on a devops token, probing `GET /dev/roster` to confirm devops scope; non-devops/absent token sees a denial shell with no privileged content.
- Cross-portfolio overview (all seeded users + verdict {credit limit, LTV, APR} + connection status + last-updated) with a row-click in-dashboard switcher.
- Per-account `TimeAdvanceControl` (D-19): simulated-time (with speed selector) vs real-time mode, wired to the EXISTING `POST /api/sim/:id/params` `{params:{speed,mode}}` (driver-loop reschedules on speed change); per-account setting tracked by the switcher.
- `PipelineHealth`: per-portfolio diagnostics + Phase 5.1 reason codes (dev/ops-only, D-14) + NOTIFY/staleness + a live activity/error feed driven by `/risk/stream`.
- All new surfaces mounted ABOVE the reused sim dashboard — `App.jsx` diff is additive (+11/-0 across both tasks); zero deletions (Req 8/D-10).
- `risk-engine/frontend` `pnpm build` clean (159 modules).

## Task Commits

1. **Task 1: Repoint API client at NestJS + devops role-gate** - `8e54949` (feat)
2. **Task 2: Cross-portfolio overview + switcher + time-advance + pipeline-health** - `fbaf9f7` (feat)
3. **Task 3: [MANUAL] zero-regression pass + monitor walkthrough** — DEFERRED (see Deviations)

## Files Created/Modified
- `src/lib/api/client.js` (mod) — env-driven base (VITE_API_ORIGIN); apiGetRoot/apiPostRoot/rootUrl for root-mounted /dev + /risk; devops bearer header; setBearerToken/getBearerToken
- `src/components/RoleGate.jsx` (new) — whole-app devops gate, probes /dev/roster
- `src/components/PortfolioOverview.jsx` (new) — cross-portfolio rows + switcher
- `src/components/TimeAdvanceControl.jsx` (new) — per-account simulated/real-time + speed (D-19)
- `src/components/PipelineHealth.jsx` (new) — diagnostics + reason codes + activity feed
- `src/components/MonitorPanel.jsx` (new) — orchestrator + shared /risk/stream
- `src/lib/api/risk-portfolios.js` (new) — roster enumeration + verdict reads + header-auth SSE reader
- `src/styles/monitor.css` (new) — gate + overview + pipeline + time-advance styles
- `src/App.jsx` (mod) — RoleGate wrap + MonitorPanel mount (additive)
- `src/main.jsx` (mod) — load monitor.css
- `.env.example` (mod) — VITE_API_ORIGIN + VITE_DEVOPS_BEARER_TOKEN

## Decisions Made
- **Base-URL repoint only** — no path/shape rewrite. 08-05 preserved the `/api/sim/*` contract verbatim, so `client.js` only needed an env-driven origin. `withRecovery` and every path string in `sim.js` are unchanged.
- **Header-authenticated SSE** — see Deviations (Rule 3).
- **Probe-based role gate** — `GET /dev/roster` is dev-gated + devops-scoped; a successful array response proves devops, a 401/403 proves denial.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Header-authenticated SSE reader instead of EventSource**
- **Found during:** Task 2 (activity feed wiring to GET /risk/stream)
- **Issue:** The native browser `EventSource` cannot set request headers, but the API's `BearerAuthGuard` reads the `Authorization: Bearer` header ONLY — it has no `?token=` query-param fallback (and putting the token in the URL would contradict T-08-23). A raw `EventSource` against `/risk/stream` would therefore 401 and the activity feed would never connect.
- **Fix:** Implemented a minimal header-authenticated SSE reader in `risk-portfolios.js` (`openHeaderSse`) using `fetch` + a `ReadableStream` `data:`-line parser, putting the devops bearer in the Authorization HEADER. No new dependency (plan preferred none). On failure the feed shows "stream unavailable" without crashing the monitor.
- **Files modified:** `src/lib/api/risk-portfolios.js`
- **Verification:** `pnpm build` clean; the parser frames `{userId}` JSON events; AbortController-based close on unmount.
- **Committed in:** `fbaf9f7` (Task 2 commit)

**2. [Rule 3 - Blocking] Standalone pnpm install + npm lockfile removal**
- **Found during:** Task 1 (pnpm build)
- **Issue:** The engine frontend is NOT a pnpm workspace member (workspace globs are apps/*, packages/*, infra), so `pnpm install` inside it walked up to the root workspace and never materialized a local node_modules; `vite` was unresolved. A stray npm `package-lock.json` also violated repo pnpm-only policy.
- **Fix:** `pnpm install --ignore-workspace` (+ `pnpm rebuild esbuild`) to install the app standalone; removed `package-lock.json` in favor of the generated `pnpm-lock.yaml`.
- **Files modified:** removed `package-lock.json`, added `pnpm-lock.yaml`
- **Verification:** `pnpm build` exits 0 (159 modules).
- **Committed in:** `8e54949` (Task 1 commit)

**3. [Deferred — not a failure] Task 3 manual zero-regression pass + walkthrough**
- Per the user directive (2026-05-29), ALL Phase-8 human-verify checkpoints are deferred to one global manual sweep at end of buildout. Task 3 (blocking `checkpoint:human-verify`) was NOT performed interactively; automated evidence (clean build + greps confirming the base-URL repoint, role gate, new surfaces, and additive App.jsx diff) plus the exact manual steps were appended to `08-MANUAL-VERIFY-DEFERRED.md`.

---

**Total deviations:** 2 auto-fixed (both Rule 3 - blocking) + 1 deferred manual checkpoint
**Impact on plan:** Both auto-fixes were necessary to complete the planned work (SSE auth + standalone build); no scope creep. The deferral follows the standing Phase-8 directive.

## Issues Encountered
- LF/CRLF warnings on `git add` (Windows) — noise, ignored per the codebase CLAUDE.md.

## User Setup Required
None for the build. To RUN the monitor: set `VITE_API_ORIGIN` to the NestJS origin and `VITE_DEVOPS_BEARER_TOKEN` to a `DEMO_BEARER_TOKENS` token mapped to role `devops` (or paste it into the RoleGate prompt at runtime).

## Next Phase Readiness
- 08-11 complete; only **08-12 (parity gate, Wave 6)** remains in Phase 8.
- The Task 3 manual walkthrough is queued in the Phase-8 global manual-verify sweep (08-MANUAL-VERIFY-DEFERRED.md).

## Self-Check: PASSED

All 7 created files + the SUMMARY exist on disk; both task commits (`8e54949`, `fbaf9f7`) are present in git history.

---
*Phase: 08-mobile-app-live-integration*
*Completed: 2026-05-29*
