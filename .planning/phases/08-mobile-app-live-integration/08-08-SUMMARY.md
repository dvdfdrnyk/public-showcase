---
phase: 08-mobile-app-live-integration
plan: 08
subsystem: ui
tags: [react-plaid-link, fetch-event-source, sse, react-query, plaid, prisma, transaction, vite]

# Dependency graph
requires:
  - phase: 08-03
    provides: bearer auth (Authorization header, DEMO_BEARER_TOKENS), CORS allowlist
  - phase: 08-06
    provides: DB-as-bus — GET /risk/:userId (own-scope read) + scoped @Sse /risk/stream push
  - phase: 08-10
    provides: seeded 4-state demo roster (unconnected/connected/ineligible/multi-account)
provides:
  - Real react-plaid-link Sandbox connect flow (server-side token exchange; mock connect path gone)
  - Authorization-header SSE useVerdict hook (push-then-read; token never in URL — T-08-23)
  - D-06 manual refresh affordance (third re-assess trigger; POST /portfolio/refresh + 429 handling)
  - Live verdict (credit limit / LTV / APR tier) routed into Card + Dashboard; generic denial (Req 12)
  - Transactional Plaid exchange-token backend (Req 13 / T-08-25 all-or-nothing)
  - plaid-cancel.spec.ts GREEN (real DB-backed transactional integration test)
affects: [08-11, 08-12]

# Tech tracking
tech-stack:
  added: [react-plaid-link@4.1.1, "@microsoft/fetch-event-source@2.0.1"]
  patterns:
    - "Authorization-header SSE (fetch-event-source) — native EventSource can't set headers; no ?token= query param"
    - "Push-then-read: SSE risk_updated event → React Query invalidate → REST read GET /risk/:userId"
    - "Live verdict authoritative; mock derivation demoted to no-API/unconnected fallback (D-04/D-07/D-09)"
    - "Transactional Plaid exchange: item-create + holdings-ingest in one prisma.$transaction (all-or-nothing)"

key-files:
  created:
    - "4. Code/standard-app/standard-card/src/components/PlaidConnect.tsx"
    - "4. Code/standard-app/standard-card/src/components/VerdictRefresh.tsx"
    - "4. Code/standard-app/standard-card/src/lib/useVerdict.ts"
    - "4. Code/standard-app/standard-card/src/lib/apiConfig.ts"
  modified:
    - "4. Code/standard-app/standard-card/src/lib/LinkedAccountsContext.tsx"
    - "4. Code/standard-app/standard-card/src/lib/usePortfolioData.ts"
    - "4. Code/standard-app/standard-card/src/pages/Card.tsx"
    - "4. Code/standard-app/standard-card/src/pages/Dashboard.tsx"
    - "4. Code/standard-app/standard-card/src/pages/Invest.tsx"
    - "apps/api/src/portfolio/portfolio.service.ts"
    - "apps/api/src/portfolio/__tests__/plaid-cancel.spec.ts"

key-decisions:
  - "Task 1 install: pnpm-standalone (pre-locked). pnpm auto-managed standard-card via the ROOT workspace lockfile rather than emitting an app-local pnpm-lock.yaml — honors pnpm-only intent (npm package-lock.json removed)."
  - "Established a net-new live-API seam (apiConfig.ts: API_BASE + runtime-swappable bearer) — the app was pure-mock with no API/auth wiring before this plan."
  - "Live verdict is authoritative for creditLimit/LTV/APR; the legacy mock derivation survives only as the no-API/unconnected fallback so a pure-mock demo session still renders."
  - "Made the backend Plaid exchange-token transactional (Req 13) — the gap was a real orphan-row bug, not just a test stub."

patterns-established:
  - "Authorization-header SSE via @microsoft/fetch-event-source (no query-param token; reconnect via onerror no-throw)"
  - "D-06 three re-assess triggers all re-enter assess(): connect / webhook / manual refresh"
  - "Generic denial: reasonCodes stripped client-side in useVerdict; UI renders one isDenied message"

requirements-completed: [SPEC-Req2, SPEC-Req3, SPEC-Req4, SPEC-Req5, SPEC-Req7, SPEC-Req12, SPEC-Req13]

# Metrics
duration: 12min
completed: 2026-05-29
---

# Phase 08 Plan 08: Real Plaid Link + Live Verdict Wiring Summary

**Real react-plaid-link Sandbox flow + Authorization-header SSE useVerdict (push-then-read) routes the live engine verdict into the cardholder app, with a D-06 manual-refresh affordance, generic denial, and a transactional backend exchange that closes the Req 13 orphan-row gap (plaid-cancel GREEN).**

## Performance

- **Duration:** ~12 min
- **Started:** 2026-05-29T07:27:49Z
- **Completed:** 2026-05-29T07:39:24Z
- **Tasks:** 4 (Task 1 decision pre-locked; Task 4 manual walkthrough DEFERRED) + orchestrator-added Req 13 backend scope
- **Files modified:** 11 (4 created, 7 modified)

## Accomplishments
- Real `usePlaidLink` (react-plaid-link 4.1.1) Sandbox connect widget — `POST /portfolio/link-token` → Link → `POST /portfolio/exchange-token` (server-side ingest+reassess); the mock PlaidModal connect path is gone (Invest now opens real PlaidConnect in a Dialog).
- `useVerdict` SSE hook: Authorization-header `fetchEventSource` on `/risk/stream` → on `risk_updated` invalidate the React Query `GET /risk/:userId` read (push-then-read, Req 7). Token rides the header only — no `?token=` query param (T-08-23). reasonCodes stripped client-side (Req 12).
- D-06 manual refresh (`VerdictRefresh`) — the third re-assess trigger; `POST /portfolio/refresh {itemId}` + verdict invalidate, with non-crashing 1-per-4h 429 cooldown handling (T-08-26); hidden when unconnected.
- Live verdict (credit limit / LTV / APR tier) routed into Card + Dashboard; D-05 connect prompt for unconnected; ONE generic "access denied" for ineligible (Req 12, no rule detail).
- **Req 13 backend (orchestrator scope):** `exchangePublicToken` made transactional (item-create + holdings-ingest in one `prisma.$transaction`) — a failed/cancelled exchange now leaves 0 rows. `plaid-cancel.spec.ts` rewritten from a hardcoded RED stub into a real DB-backed transactional integration test, GREEN 2/2; stale 08-07 refs corrected to 08-08.

## Task Commits

1. **Task 1: install react-plaid-link + fetch-event-source (pnpm)** - `926e6e2` (chore)
2. **Task 2: real PlaidConnect widget + live LinkedAccountsContext** - `279d0bb` (feat)
3. **Task 3: useVerdict SSE + D-06 refresh + live values + generic denial** - `7f8455a` (feat)
4. **Req 13 backend: transactional exchange-token** - `6587458` (fix)
5. **Req 13 test: plaid-cancel real integration test (+ 08-07→08-08 refs)** - `edf1093` (test)
6. **Task 4: defer live walkthrough to Phase-8 global sweep** - `183c006` (docs)

**Plan metadata:** _(final docs commit below)_

## Files Created/Modified
- `.../standard-card/src/components/PlaidConnect.tsx` (created) - Real usePlaidLink Sandbox widget; onSuccess→exchange-token→onLinked (D-03); onExit cancel/error retry (Req 13).
- `.../standard-card/src/components/VerdictRefresh.tsx` (created) - D-06 manual refresh (POST /portfolio/refresh + invalidate; 429 cooldown).
- `.../standard-card/src/lib/useVerdict.ts` (created) - Authorization-header SSE push-then-read verdict hook; strips reasonCodes; isDenied.
- `.../standard-card/src/lib/apiConfig.ts` (created) - API_BASE + runtime-swappable bearer (Authorization header only).
- `.../standard-card/src/lib/LinkedAccountsContext.tsx` (modified) - Real Plaid flow (GET /portfolio/accounts → linkedItemIds/primaryItemId/isConnected); preserved isLinked/linkedIds.
- `.../standard-card/src/lib/usePortfolioData.ts` (modified) - Live verdict authoritative for creditLimit/LTV/APR; mock derivation demoted to fallback.
- `.../standard-card/src/pages/Card.tsx` + `Dashboard.tsx` (modified) - Mount VerdictRefresh + connect prompt + generic-denial banner; live values rendered.
- `.../standard-card/src/pages/Invest.tsx` (modified) - Mock PlaidModal connect replaced with real PlaidConnect in a Dialog.
- `apps/api/src/portfolio/portfolio.service.ts` (modified) - Transactional exchangePublicToken (Req 13/T-08-25).
- `apps/api/src/portfolio/__tests__/plaid-cancel.spec.ts` (modified) - Real DB-backed transactional integration test (GREEN 2/2).

## Decisions Made
- **Task 1 (pre-locked):** installed `react-plaid-link` + `@microsoft/fetch-event-source` via pnpm; removed the npm `package-lock.json`. pnpm chose to manage the standalone app through the ROOT `pnpm-lock.yaml` (it added a `4. Code/standard-app/standard-card:` project key) rather than emitting an app-local lockfile. This honors the pnpm-only mandate and the pnpm-standalone intent; see Deviation 1.
- **New live-API seam:** the app had zero API/auth wiring (pure mock). Added `apiConfig.ts` as the single seam (base URL + runtime bearer) — required to wire any of the live hooks (Rule 3).
- **Live-over-mock fallback:** the engine verdict is authoritative; the mock credit/LTV derivation is retained only as the no-API/unconnected fallback so the demo never blanks out when the API isn't running (D-09 graceful degradation).

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] pnpm managed standard-card via the root workspace lockfile (no app-local pnpm-lock.yaml)**
- **Found during:** Task 1 (install)
- **Issue:** The plan's pnpm-standalone AC expected an app-local `pnpm-lock.yaml` in the standard-card dir. pnpm instead auto-discovered the nested app and recorded its deps under a new project key in the ROOT `pnpm-lock.yaml`; no app-local lockfile was emitted.
- **Fix:** Accepted pnpm's root-managed resolution (deps correctly recorded; npm `package-lock.json` removed). Functionally honors pnpm-only + the pnpm-standalone intent (one pnpm-managed lockfile, no divergent npm lock).
- **Files modified:** root `pnpm-lock.yaml`, `.../standard-card/package.json`, removed `.../standard-card/package-lock.json`
- **Verification:** `pnpm build` (app dir) exits 0; both deps resolve in node_modules.
- **Committed in:** `926e6e2`

**2. [Rule 2 - Missing Critical / Rule 1 - Bug] Backend Plaid exchange-token was NOT transactional (Req 13 orphan-row bug)**
- **Found during:** Orchestrator-added Req 13 scope
- **Issue:** `exchangePublicToken` committed the `plaidItem.upsert` on its own line, then called `refreshHoldings` separately. A failure after the item create (holdings fetch/persist) left an ORPHAN `plaidItem` row — violating the all-or-nothing guarantee T-08-25 asserts. The plaid-cancel spec was a hardcoded `{1,1}` RED stub that never exercised the real path.
- **Fix:** Wrapped item-create + initial holdings ingest in ONE `prisma.$transaction`; moved all Plaid round-trips before the tx (a Plaid failure persists nothing); invalidate the stored access token on rollback; rethrow (no silent partial). Rewrote the stub into a real DB-backed integration test proving both pre-persist failure and in-tx rollback yield 0 plaidItem + 0 riskAssessment rows.
- **Files modified:** `apps/api/src/portfolio/portfolio.service.ts`, `apps/api/src/portfolio/__tests__/plaid-cancel.spec.ts`
- **Verification:** `plaid-cancel` GREEN 2/2; full portfolio suite 14/14 GREEN; `pnpm --filter api build` clean.
- **Committed in:** `6587458` (fix), `edf1093` (test)

---

**Total deviations:** 2 (1 blocking PM resolution, 1 backend correctness/Req-13 bug fix)
**Impact on plan:** Deviation 1 is a lockfile-location nuance, intent preserved. Deviation 2 was the explicit orchestrator-added scope — a genuine backend bug, now fixed and proven. No scope creep beyond the assigned work.

## Threat Flags

| Flag | File | Description |
|------|------|-------------|
| threat_flag: information-disclosure | `apps/api/src/risk-engine/risk-read.controller.ts` | The cardholder-facing `GET /risk/:userId` returns `findLatest()` UNMODIFIED, which INCLUDES `reasonCodes` (T-08-22 / Req 12 leak). This plan mitigated it CLIENT-SIDE (`useVerdict` strips reasonCodes; UI never renders them), per the plan's "strip client-side AND flag the backend leak" instruction. Recommend a follow-up to omit `reasonCodes` from the cardholder REST payload server-side (keep them monitor/devops-only). |

## Issues Encountered
- The app had no pre-existing live-API/auth infrastructure (pure mock). Resolved by adding a minimal `apiConfig.ts` seam (Rule 3) rather than a broader rewrite — keeps blast radius inside this plan.

## User Setup Required
**Live demo requires app env vars (none git-tracked).** For the deferred Task 4 walkthrough the `standard-card` app needs:
- `VITE_API_BASE` — the API base URL (defaults to `http://localhost:3000`).
- `VITE_DEMO_BEARER_TOKEN` + `VITE_DEMO_USER_ID` — a seeded cardholder token + userId from the API's `DEMO_BEARER_TOKENS` (08-03) to sign in as a roster user (08-10).
The API side already documents `DEMO_BEARER_TOKENS` / `DEMO_CORS_ORIGINS` / Plaid Sandbox keys (08-03/04).

## Next Phase Readiness
- The cardholder app now consumes the live verdict end-to-end; 08-11 (dev/ops monitor) + 08-12 (parity gate) can proceed.
- `plaid-cancel` is now GREEN — one of the two remaining RED suites resolved; the 08-12 parity gate requirement (green suites) is advanced.
- **Deferred:** Task 4 live browser walkthrough → Phase-8 global manual-verify sweep (tracked in 08-MANUAL-VERIFY-DEFERRED.md). Not failed.
- **Follow-up flagged:** strip `reasonCodes` from the cardholder `GET /risk/:userId` payload server-side (currently mitigated client-side only).

## Self-Check: PASSED

All 6 created/modified key files present on disk; all 6 task commits (`926e6e2`, `279d0bb`, `7f8455a`, `6587458`, `edf1093`, `183c006`) verified in git history. `standard-card` `pnpm build` clean; `apps/api` build clean; `plaid-cancel` GREEN 2/2; portfolio suite 14/14 GREEN.

---
*Phase: 08-mobile-app-live-integration*
*Completed: 2026-05-29*
