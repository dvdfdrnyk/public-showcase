---
phase: 08-mobile-app-live-integration
plan: 09
subsystem: market-data
tags: [massive, market-data, fallback, adapter, polygon, req14]
requires:
  - 08-07 (Massive role decision = supplement-fallback)
  - market-data.service.ts TickerPayload + computeReturns (existing)
provides:
  - MassiveMarketDataService (Polygon-shape adapter → existing TickerPayload)
  - Yahoo → Massive → last-known-cache graceful fallback in MarketDataService.getTicker
  - key-gated live Massive smoke test
affects:
  - apps/api/src/market-data/market-data.service.ts (fallback chain)
  - apps/api/src/market-data/market-data.module.ts (provider wiring)
tech-stack:
  added: []
  patterns:
    - "Polygon-compatible aggregates adapter producing an EXISTING payload (no new outputs)"
    - "graceful multi-tier fallback that never throws out of the verdict path (D-23/D-09)"
    - "key-gated describe.skip live smoke (demo must not depend on supplemental feed)"
key-files:
  created:
    - apps/api/src/market-data/massive-market-data.service.ts
    - apps/api/src/market-data/__tests__/massive-smoke.spec.ts
  modified:
    - apps/api/src/market-data/market-data.service.ts
    - apps/api/src/market-data/market-data.module.ts
    - apps/api/src/market-data/market-data.cache.tokens.ts
decisions:
  - "Massive parses into the EXISTING TickerPayload via the EXISTING computeReturns — no new outputs (Req 14)"
  - "Yahoo stays PRIMARY; Massive is fallback-only; demo done-state does NOT depend on Massive"
  - "last-known-good in-memory Map = the final fallback tier (TTL cache drops on expiry, this does not)"
metrics:
  duration: ~15min
  tasks: 2
  files: 5
  completed: 2026-05-29
---

# Phase 8 Plan 09: Massive Market-Data Adapter (Supplement-Fallback) Summary

Wired Massive as a Polygon-compatible market-data adapter that produces the EXISTING `TickerPayload` (drift, vol, lastClose, logReturns) by feeding the EXISTING `computeReturns(closes)` — no new outputs (Req 14). Plugged it behind Yahoo as the middle tier of a graceful **Yahoo → Massive → last-known-cache** fallback that never throws out of the verdict path (D-23/D-09). Honors the 08-07 `supplement-fallback` role decision: Yahoo stays PRIMARY, Massive is exercised only on Yahoo failure, and the demo done-state does NOT depend on Massive (a key-gated live smoke is its proof).

## What Was Built

**Task 1 — `MassiveMarketDataService` (`379f838`):**
- `fetchDailyCloses(symbol, from, to)` hits the Polygon-compatible `GET https://api.massive.com/v2/aggs/ticker/{symbol}/range/1/day/{from}/{to}`, parses `results[].c` into a `closes: number[]`.
- `getTicker(symbol, range)` derives the from/to window from the `TickerRange` (1y/2y/5y), fetches closes, feeds the EXISTING `computeReturns(closes)` (no local stats re-implementation), and returns a `TickerPayload` byte-shape-identical to the Yahoo path.
- Bearer auth from `MASSIVE_API_KEY`, read server-side only and NEVER logged (T-08-25). Upstream/timeout/non-OK responses (incl. 429 — the 5 req/min free-tier limit) map to the EXISTING `HttpException {code, message}` shape so the caller's fallback can catch them (T-08-27).
- Constructor takes `{ fetch, apiKey }` options so the adapter runs key-free under a mocked fetch in tests (the RED spec's `new MassiveMarketDataService({ fetch: fetchMock })` contract), while DI uses a ConfigService factory.
- Turned `massive-adapter.spec.ts` RED → GREEN (2/2).

**Task 2 — fallback wiring + module + smoke (`2b2c80d`):**
- `MarketDataService.getTicker` refactored: Yahoo path extracted to `getTickerFromYahoo`, called inside a `try`; on failure → try Massive (only `if (this.massive?.hasKey())`) → on failure return the `lastKnown` payload → only if no fallback exists (cold start) does it rethrow the original Yahoo error.
- Yahoo is ALWAYS attempted first (Pitfall 5: Massive's 5 req/min would throttle a multi-position assessment within the ~5s budget).
- Added an in-service `lastKnown` Map as the final fallback tier — the TTL cache drops entries on expiry, so it cannot serve a stale-but-survivable payload; the Map can. Recorded on every successful Yahoo and Massive fetch.
- Registered `MassiveMarketDataService` in `market-data.module.ts` via a `ConfigService` factory under the `MASSIVE_MARKET_DATA` token; injected `@Optional()` into `MarketDataService` so the service still constructs if the provider is absent.
- `massive-smoke.spec.ts`: a live smoke that `describe.skip`s when `MASSIVE_API_KEY` is unset (skips, never fails) and hits the live endpoint + asserts a `TickerPayload` when a key is present.

## Verification

- `pnpm --filter api test -- massive` → 3 passed, 1 skipped (adapter 2/2 GREEN; smoke skips cleanly without a key).
- `pnpm --filter api build` → exits 0 (clean).
- `pnpm --filter api test -- "market-data|risk-input|apr-flip|risk-compute"` → 26 passed, 1 skipped, no regression (the constructor change to `MarketDataService` resolves under DI).
- All commands pnpm (`--filter api`), never npm/npx.

## Acceptance Criteria

- [x] `massive-adapter.spec.ts` GREEN — TickerPayload from Polygon-shape bars (RED→GREEN).
- [x] Massive contains `computeReturns` (imported, reused), `Bearer`, `MASSIVE_API_KEY`, `/v2/aggs/ticker`; no local returns/vol stats fn.
- [x] No new output field — returned type IS `TickerPayload`, unchanged.
- [x] `getTicker` implements Yahoo→Massive→cache fallback; Yahoo attempted FIRST.
- [x] Smoke SKIPS (does not fail) when `MASSIVE_API_KEY` is unset.
- [x] `market-data.module.ts` registers `MassiveMarketDataService`.

## Threat Model Compliance

- **T-08-25 (Info Disclosure — key exposure):** mitigated — key read via `@nestjs/config` / `process.env` server-side only, never logged, never returned to a client.
- **T-08-26 (DoS — Massive 429 blows ~5s budget):** mitigated — Yahoo PRIMARY; Massive only on Yahoo failure, never primary for multi-position assessment.
- **T-08-27 (Tampering — malformed response crashes verdict):** mitigated — parse failures / non-OK responses map to a catchable HttpException; the fallback returns last-known cache; the verdict path never throws when a fallback exists.

## Deviations from Plan

**1. [Rule 3 - Blocking] Added a `lastKnown` in-service Map for the final fallback tier**
- **Found during:** Task 2.
- **Issue:** The plan's D-23 chain ends in "last-known cached `TickerPayload`", but the existing TTL cache (`InMemoryMarketDataCache.get`) deletes + returns `null` on expiry, so it cannot serve a stale-but-survivable payload when both live feeds fail.
- **Fix:** Added a small `private readonly lastKnown = new Map<string, TickerPayload>()` recorded on every successful Yahoo/Massive fetch; the fallback reads it last. This is the minimal change that honors "never throws out of the verdict path" without an architectural change to the cache interface (so NOT a Rule 4 escalation).
- **Files modified:** `market-data.service.ts`.
- **Commit:** `2b2c80d`.

**2. [Rule 3 - Blocking] Injected Massive `@Optional()`**
- **Found during:** Task 2.
- **Issue:** Several existing specs and DI contexts construct `MarketDataService` without the Massive provider.
- **Fix:** `@Optional() @Inject(MASSIVE_MARKET_DATA)` so the service constructs without the provider; the fallback simply skips the Massive tier (`this.massive?.hasKey()`).
- **Files modified:** `market-data.service.ts`.
- **Commit:** `2b2c80d`.

## Confidence Note (T-08-20)

Findings remain MEDIUM confidence — no `MASSIVE_API_KEY` was present in env at adapter-build time, so no live probe was run. The adapter was built to the documented Polygon-compatible shape (`/v2/aggs/ticker/.../range/1/day/...` → `{results:[{c,t,...}]}`, Bearer auth) and smoke-tested against the spec mock. The key-gated live smoke (`massive-smoke.spec.ts`) is the deferred confirmation: run it with a real key to verify the live path/schema, Bearer auth, and free-tier rate/delay behavior, folding any divergence back into the adapter.

## Known Stubs

None — the adapter is fully wired to the documented endpoint; the only key-gated path (live smoke) is intentional per Req 14 (demo must not depend on Massive).

## Self-Check: PASSED

- FOUND: apps/api/src/market-data/massive-market-data.service.ts
- FOUND: apps/api/src/market-data/__tests__/massive-smoke.spec.ts
- FOUND: .planning/phases/08-mobile-app-live-integration/08-09-SUMMARY.md
- FOUND commit: 379f838 (Task 1)
- FOUND commit: 2b2c80d (Task 2)
