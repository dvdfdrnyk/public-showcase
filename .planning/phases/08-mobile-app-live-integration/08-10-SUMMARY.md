---
phase: 08-mobile-app-live-integration
plan: 10
subsystem: testing
tags: [nestjs, plaid, dev-seed, eligibility, risk-engine, integration-test]

# Dependency graph
requires:
  - phase: 08-02
    provides: LTV-in-verdict + apr-tier branch (connected_12pct / unconnected_30pct) the seeded states resolve against
  - phase: 08-03
    provides: bearer-token auth + cardholder/devops role tiers + NODE_ENV-gated DevModule the seed/roster/reset endpoints live under
  - phase: 08-06
    provides: GET /risk/:userId own-scope read the per-state verdict is confirmed through
  - phase: 5.1
    provides: strategy-classifier + evaluateEligibility gate (the source of truth the ineligible state must be rejected by, D-17)
provides:
  - Curated 4-state demo roster (seed-roster.ts) — 7 entries across eligible-connected (low/med/high/critical), unconnected, ineligible, multi-account
  - POST /dev/seed-roster + GET /dev/roster + POST /dev/reset (NODE_ENV-gated dev endpoints)
  - GET /dev/roster enumeration the 08-11 monitor PortfolioOverview consumes
  - Automated multi-account aggregation assertion (Req 3) in portfolio.integration.spec.ts
  - probe-roster-verdicts.mjs — drives all 7 roster entries through the real classifier + eligibility gate + apr-tier branch
affects: [08-08, 08-11, 08-12]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Seed roster as single source of truth (seed-roster.ts) consumed by the seed endpoint, the GET /dev/roster enumeration, and the aggregation spec"
    - "Ineligible state reuses the canonical F4 naked-short-call reject fixture rather than inventing a reject type (D-17 — the Phase 5.1 filter is the source of truth)"
    - "Per-account holdingsCount recorded on the multi-account entry so the aggregation spec computes expected = sum-across-accounts"

key-files:
  created:
    - apps/api/src/dev/seed-roster.ts
    - apps/api/tools/probe-roster-verdicts.mjs
  modified:
    - apps/api/src/dev/dev.controller.ts
    - apps/api/src/dev/dev.module.ts
    - apps/api/src/risk-engine/sessionstore/memory.ts
    - apps/api/src/portfolio/__tests__/portfolio.integration.spec.ts

key-decisions:
  - "Ineligible state = naked-short-call (lone short AAPL call, no covering long stock) — a bare short stock alone does NOT hard_reject, so the option leg is required to realize a true hard_reject / generic denial. Reuses the F4 reject fixture (D-17)."
  - "7 roster entries chosen: 4 eligible-connected buckets (low/med/high/critical via mvCeiling tier) preserve the Phase 7 debt-bucket narrative, + 1 unconnected + 1 ineligible + 1 multi-account."
  - "reset re-seeds users + clears Plaid connections + clears SessionStore (sessionstore/memory.ts _clearAll); default operation = accounts persist + verdicts evolve (D-18 — reset is explicit, not automatic)."
  - "bearerTokenRef on each entry is a descriptive token-registry key (resolved from DEMO_BEARER_TOKENS by TokenRegistry, 08-03); the seed path creates DB rows only, it does not mutate the token registry."

patterns-established:
  - "Demo-state roster pattern: every demo verdict outcome is a named, enumerable, automated-probe-backed roster entry"
  - "Reject states reuse production eligibility fixtures (filter is source of truth) — never hand-invented reject types"

requirements-completed: [SPEC-Req15, SPEC-Req3, SPEC-Req12]

# Metrics
duration: ~35min
completed: 2026-05-29
---

# Phase 8 Plan 10: 4-State Demo Seed Roster + GET /dev/roster Summary

**Curated 7-entry demo roster (eligible-connected x4 buckets / unconnected / ineligible naked-short-call / multi-account) materialized by NODE_ENV-gated POST /dev/seed-roster + POST /dev/reset, enumerated by GET /dev/roster for the monitor, with an automated multi-account aggregation assertion and a 7/7 real-classifier probe.**

## Performance

- **Duration:** ~35 min
- **Tasks:** 4 (3 auto + 1 blocking human-verify, deferred)
- **Files modified:** 6 (2 created, 4 modified)

## Accomplishments
- `seed-roster.ts` — the single source of truth for the demo's seeded users: 7 entries realizing all four SPEC Req 15 states. The 4 eligible-connected buckets walk the Phase 7 Low/Med/High/Critical narrative via portfolio market value (mvCeiling tier), each landing `connected_12pct` + a real engine limit/LTV; the unconnected entry has no plaidItem → `unconnected_30pct`; the ineligible entry reuses the canonical F4 naked-short-call reject composition; the multi-account entry carries ≥2 brokerages for one userId with per-account holdingsCount recorded.
- `POST /dev/seed-roster`, `GET /dev/roster`, `POST /dev/reset` added to `dev.controller.ts` (kept NODE_ENV-gated). `GET /dev/roster` returns each seeded user as `{ userId, role, connectionStatus }` (connectionStatus derived from whether the user has ≥1 plaidItem) — the enumeration source the 08-11 monitor PortfolioOverview consumes.
- `POST /dev/reset` re-seeds users, clears Plaid connections, and clears SessionStore via the new `_clearAll` on `sessionstore/memory.ts` (D-18; default operation = accounts persist and verdicts evolve, reset is explicit).
- Multi-account aggregation assertion added to `portfolio.integration.spec.ts` (Req 3): seeds the ≥2-account user, runs the ingest path, calls `risk-input.adapter.buildInput(userId)`, and asserts `input.holdings.length === expectedSum` where expectedSum = sum of per-account holdingsCount, plus asserts ONE aggregated portfolio (not one-per-item). GREEN 2/2 — 5 holdings = 2 + 3 aggregated into one portfolio.
- `probe-roster-verdicts.mjs` drives all 7 roster entries through the REAL Phase 5.1 `classifyHoldings` + `evaluateEligibility` gate + the 08-02 apr-tier branch — expected-vs-actual: **7/7 match**.

## Task Commits

1. **Task 1: Define the curated 4-state roster + reuse the reject fixture** - `a1d09b0` (feat)
2. **Task 2: Extend seed endpoints + dev-gated reset + GET /dev/roster** - `a632042` (feat)
3. **Task 3: Multi-account aggregation assertion (Req 3)** - `ccaad71` (test — GREEN 2/2)
4. **Task 4 support: roster verdict probe** - `46e0a58` (chore)

**Plan metadata:** (this commit) `docs(08-10): complete seed-roster + /dev/roster plan (manual verify deferred to global sweep)`

## Files Created/Modified
- `apps/api/src/dev/seed-roster.ts` (created) - Single source of truth for the 7-entry demo roster + types (RosterState, RosterEntry, per-account holdingsCount)
- `apps/api/tools/probe-roster-verdicts.mjs` (created) - Drives all 7 entries through the real classifier + eligibility gate + apr-tier branch (7/7 match)
- `apps/api/src/dev/dev.controller.ts` (modified) - Added POST /dev/seed-roster, GET /dev/roster, POST /dev/reset (NODE_ENV-gated)
- `apps/api/src/dev/dev.module.ts` (modified) - Wired the new seed/roster/reset providers
- `apps/api/src/risk-engine/sessionstore/memory.ts` (modified) - Added `_clearAll` so reset clears engine/session state
- `apps/api/src/portfolio/__tests__/portfolio.integration.spec.ts` (modified) - Multi-account aggregation assertion (Req 3, GREEN 2/2)

## Decisions Made
- **Ineligible = naked-short-call (D-17 faithful reuse):** A lone short AAPL call (quantity -100, no covering long stock) classifies as `naked_short_call` → severity `hard_reject` → generic denial. A bare short stock alone does NOT hard_reject, so the option leg is required to realize a true denial. This reuses the canonical F4 reject fixture (`makeF4NakedShortCall` / `q5-short-stock-spike.mjs` / `sandbox-short-stock-spike.spec.ts`) rather than inventing a reject type — the Phase 5.1 strategy-classifier remains the source of truth.
- **7 entries:** 4 eligible-connected buckets (low/med/high/critical, selected by portfolio market value → mvCeiling tier) preserve the Phase 7 debt-bucket narrative, plus unconnected + ineligible + multi-account.
- **Reset semantics (D-18):** explicit re-seed + clear-connections + clear-SessionStore; default operation leaves accounts persisted and verdicts evolving over simulated days.

## Deviations from Plan

None - plan executed exactly as written. (The Task 4 blocking human-verify checkpoint was DEFERRED per user directive, not deviated; see Manual Verification below.)

## Issues Encountered
None.

## Manual Verification (DEFERRED to Phase-8 global sweep)

The Task 4 `checkpoint:human-verify` (gate="blocking") — eyeball-confirm all 4 demo states resolve to their expected verdict — is **DEFERRED, not failed**, per the user directive (2026-05-29): every Phase 8 human-verify checkpoint is batched into one global manual-verification sweep performed after the buildout completes (post-08-12).

**Automated evidence already captured (the global sweep is a confirmation pass, not from-scratch):**
- All 7 roster entries were seeded and probed through the REAL Phase 5.1 `classifyHoldings` + `evaluateEligibility` gate + the 08-02 apr-tier branch via `probe-roster-verdicts.mjs` → **expected-vs-actual: 7/7 match**.
- Multi-account aggregation spec GREEN 2/2 (5 holdings = 2 + 3 aggregated into ONE portfolio, Req 3).

**Judgment call to confirm in the sweep:** the `ineligible` state's naked-short-call composition (the option leg is required for a true `hard_reject`).

This deferred item is tracked in `.planning/phases/08-mobile-app-live-integration/08-MANUAL-VERIFY-DEFERRED.md` (08-10 Task 4 item) — see that file as the canonical sweep checklist. **The plan is complete on automated evidence; only the human eyeball sign-off is deferred.**

## Next Phase Readiness
- `GET /dev/roster` is live and returns `{ userId, role, connectionStatus }` — 08-11's PortfolioOverview has a real endpoint to consume (no non-existent route left dangling).
- The 4 demo states + seed/reset endpoints are ready for 08-08's Wave 3b live UI walkthrough (which signs in as these seeded users) and for the 08-12 parity/manual sign-off gate.
- Blocker/concern: none beyond the deferred manual sign-off (tracked in the global sweep file).

## Self-Check: PASSED

- All 6 created/modified files present on disk.
- All 4 task commits present in git history (`a1d09b0`, `a632042`, `ccaad71`, `46e0a58`).

---
*Phase: 08-mobile-app-live-integration*
*Completed: 2026-05-29*
