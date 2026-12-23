---
phase: 08-mobile-app-live-integration
plan: 04
subsystem: risk-engine
tags: [engine-lift, sim, sessionstore, listeners, parity, beta6]
requires:
  - 08-01 (parity harness + listener-order RED scaffold)
provides:
  - "apps/api SimModule: continuous sim + SessionStore + listeners running inside the one NestJS service"
  - "single explicit listener attach site (risk → portfolio → analytics, sim.js:220-222 verbatim)"
  - "SimService surface for the control-surface plan (08-05) to consume"
affects:
  - 08-05 (control surface — adds sim.controller/sim.sse into SimModule, consumes SimService)
  - 08-06 (DB-as-bus — wires publish() on risk-engine.service.ts, untouched here)
tech-stack:
  added:
    - "immer ^10.x (apps/api) — the withSession immer-producer substrate"
  patterns:
    - "store-coupled orchestrators (computeVaR/updateCredit/updateConcentration/checkLmtOrders/lockPortLogDay) port alongside listeners, importing pure compute from compute/"
    - "single explicit attach site reproduces load-bearing EventEmitter FIFO order (NestJS DI doesn't guarantee it)"
key-files:
  created:
    - apps/api/src/risk-engine/sessionstore/contract.ts
    - apps/api/src/risk-engine/sessionstore/memory.ts
    - apps/api/src/risk-engine/sim/state.ts
    - apps/api/src/risk-engine/sim/prices.ts
    - apps/api/src/risk-engine/sim/seed.ts
    - apps/api/src/risk-engine/sim/backtest.ts
    - apps/api/src/risk-engine/sim/engine.ts
    - apps/api/src/risk-engine/sim/lifecycle.ts
    - apps/api/src/risk-engine/sim/driver-loop.service.ts
    - apps/api/src/risk-engine/sim/attach-listeners.ts
    - apps/api/src/risk-engine/sim/session-store.provider.ts
    - apps/api/src/risk-engine/sim/sim.service.ts
    - apps/api/src/risk-engine/risk/var.ts
    - apps/api/src/risk-engine/risk/credit.ts
    - apps/api/src/risk-engine/risk/alerts.ts
    - apps/api/src/risk-engine/risk/listeners.ts
    - apps/api/src/risk-engine/analytics/concentration.ts
    - apps/api/src/risk-engine/analytics/perfMetrics.ts
    - apps/api/src/risk-engine/analytics/listeners.ts
    - apps/api/src/risk-engine/portfolio/orders.ts
    - apps/api/src/risk-engine/portfolio/log.ts
    - apps/api/src/risk-engine/portfolio/listeners.ts
    - apps/api/src/risk-engine/engine-listeners.ts
    - apps/api/src/risk-engine/sim.module.ts
  modified:
    - apps/api/src/risk-engine/risk-engine.module.ts
decisions:
  - "Listener attach order = risk → portfolio → analytics, transcribed verbatim from routes/sim.js:220-222 (the D.3a reorder). Source is the sole authority; the RED spec's pre-stated ['risk','portfolio','analytics'] matched the source, so no spec change needed."
  - "Store-coupled orchestrators ported into risk/analytics/portfolio dirs (Rule 3): the lifted compute/ layer has only pure functions; listeners need the orchestrators, which have no pure analog."
  - "File-private Z-constants in compute/var.ts re-declared verbatim in risk/var.ts rather than touching compute/ (the math/compute guard)."
  - "immer added to apps/api (Rule 3 blocking dep) for the SessionStore withSession producer."
metrics:
  duration: ~50min
  tasks: 3
  files: 25
  completed: 2026-05-29
---

# Phase 8 Plan 4: Engine Lift Core (sim / SessionStore / listeners) Summary

1:1 port of the Express risk-engine internals (continuous sim, in-memory SessionStore, three domain listeners, order surface) into the ONE NestJS `apps/api` service, with the load-bearing listener-attach order reproduced at a single explicit site and Beta-6 math fidelity preserved. `math/` and `compute/` were left untouched; the parity gate stays GREEN.

## What shipped

- **SessionStore** (`sessionstore/{contract,memory}.ts`): in-memory `Map` + immer `produce` + `node:events` EventEmitter + 500-frame ring buffer; `SessionNotFoundError`, idle-TTL eviction sweep, `withSession` producer with deferred `recordEvent` drain. Cross-restart resume explicitly OUT of scope (08-RESEARCH Open-Q2) — no postgres store.
- **Sim core** (`sim/{state,prices,seed,backtest,engine,lifecycle}.ts`): verbatim port of the tick orchestrator (GBM + Merton jumps), day-boundary transition, lifecycle (start/pause/resume/stop/reset), backtest bridge, seed PRNG. Imports the already-lifted `compute`/`math` — no re-derivation. The Req-10 array-source seam (`buildInitialSessionState` empty `positions[]`, caller fills synthetic or real-Plaid array before start) preserved.
- **Driver loop** (`sim/driver-loop.service.ts`): per-session `setInterval` registry wrapped as `@Injectable()`; `SessionNotFoundError`-guarded tick self-heals the eviction race.
- **Store-coupled orchestrators** (`risk/{var,credit,alerts}.ts`, `analytics/{concentration,perfMetrics}.ts`, `portfolio/{orders,log}.ts`): `computeVaR`, `updateCredit`, `checkVaRAlerts`, `checkConcVolAlerts`, `snapshotCreditAck`, `markRiskLogEntryAddressed`, `updateConcentration`, `computePerfMetrics`, `placeOrder`, `checkLmtOrders`, `cancelLmtOrder`, `trimRiskyPosition`, `lockPortLogDay` — all importing pure compute from `../compute`.
- **Listeners + single attach site** (`{risk,analytics,portfolio}/listeners.ts`, `sim/attach-listeners.ts`, `engine-listeners.ts`): each `attachXxxListeners` registers `tick` + `day_boundary` via `store.on`, opens its own `withSession`, swallows `SessionNotFoundError`. The single attach site calls `attachRisk → attachPortfolio → attachAnalytics`.
- **Module wiring** (`sim.module.ts`, `risk-engine.module.ts`): `SimModule` provides SessionStore + `DriverLoopService` + `SimService`; `RiskEngineModule` imports + re-exports it. No bus/publish wiring (reserved 08-06); `risk-engine.service.ts` untouched.

## Attach-order resolution (the fidelity-critical decision)

The docs disagreed on the literal listener order. The plan mandated transcribing the real order from `4. Code/risk-engine/backend/src/routes/sim.js:220-222` BEFORE locking anything. That source attaches:

```
attachRiskListeners(store, id);       // risk      FIRST
attachPortfolioListeners(store, id);  // portfolio SECOND
attachAnalyticsListeners(store, id);  // analytics LAST  (D.3a reorder)
```

So the transcribed order is **risk → portfolio → analytics**. The 08-01 RED spec's pre-stated assertion (`['risk','portfolio','analytics']`) already matched the transcribed source — confirming the spec was authored against the real D.3a order, not the stale `risk → analytics → portfolio` text in SPEC/CONTEXT/RESEARCH and the v1 CLAUDE.md TL;DR. The single attach site (`sim/attach-listeners.ts`) reproduces this order verbatim; `getListenerAttachOrder()` (re-exported via `engine-listeners.ts`) sources its array from that one site. The parity harness — not the constant — is the real proof the order is correct, and it passed.

> Note: the v1 listener-file header comments (`risk/listeners.js`, `portfolio/listeners.js`) and the v1 CLAUDE.md TL;DR still carry the STALE pre-D.3a order text. The ported NestJS listener headers were corrected to state the real `risk → portfolio → analytics` order. This is a doc-drift in the reference tree, not a behavior change.

## Verification

- `pnpm --filter api build` — clean (exits 0).
- `pnpm --filter api test -- listener-order` — RED→GREEN, 2/2; assertion derived from the transcribed source order.
- `pnpm --filter api test -- "listener-order|risk-compute"` — 9/9 (existing risk-compute suite still green).
- `node apps/api/tools/parity-harness.mjs` — PASS, 4 seed presets within 1e-6 tolerance.
- `math/` and `compute/` — `git status` confirms zero changes.

## Deviations from Plan

### Auto-fixed / auto-added (Rule 3 — blocking dependencies)

**1. [Rule 3 - Blocking] Ported the store-coupled orchestrators, not just the listeners.**
- **Found during:** Task 2.
- **Issue:** The plan's `files_modified` lists only `{risk,analytics,portfolio}/listeners.ts`, but those listeners import store-coupled orchestrators (`computeVaR`, `updateCredit`, `checkVaRAlerts`, `checkConcVolAlerts`, `updateConcentration`, `computePerfMetrics`, `checkLmtOrders`, `lockPortLogDay`, plus the user-action helpers). The already-lifted `compute/` layer holds only the PURE functions (`parametricVaR`, `computeBlendedCredit`, `computeConcentration`, …) — the store-coupled orchestrators have no analog there. Listeners can't compile without them.
- **Fix:** Ported the orchestrators into `risk/{var,credit,alerts}.ts`, `analytics/{concentration,perfMetrics}.ts`, `portfolio/{orders,log}.ts`, each importing the pure compute from `../compute` (compute/ untouched). `analytics/perfMetrics.ts` is a pure-compute port (no compute/ analog existed at all).
- **Commit:** `7f4ac63`.

**2. [Rule 3 - Blocking] Added `immer` to apps/api.**
- **Found during:** Task 1.
- **Issue:** The SessionStore `withSession` producer pattern requires `immer` (`produce` + `current`); apps/api did not depend on it.
- **Fix:** `pnpm --filter api add immer` (^10.x, matching the reference tree). pnpm-only per CLAUDE.md.
- **Commit:** `4c684a5`.

**3. [Rule 3 - Blocking] Re-declared file-private VaR constants in risk/var.ts.**
- **Found during:** Task 2.
- **Issue:** `computeVaR` needs `Z90/Z95/Z995/Z999/TRADING_DAYS/HAIRCUT_CAP`, but `compute/var.ts` keeps these file-private (it explicitly documents them as "different life cycle — sim tick loop"). Touching `compute/` is forbidden.
- **Fix:** Re-declared them verbatim (16-digit) in `risk/var.ts`, mirroring the Beta-6 source which itself re-declares the constants in `alerts.js`.
- **Commit:** `7f4ac63`.

### Plan-string drift (noted, not a behavior change)

- The plan verify-strings say `pnpm --filter @23-street/api build`; the actual package `name` is `api`, so `--filter api` was used throughout (per the 08-01 decision in STATE.md). The parity harness path (`apps/api/tools/parity-harness.mjs`) and the listener-order spec (`apps/api/src/risk-engine/__tests__/listener-order.spec.ts`) matched their plan references exactly.
- The RED spec imports the attach-order accessor from `../engine-listeners` (i.e. `risk-engine/engine-listeners.ts`), not from `sim/attach-listeners.ts`. A thin re-export shim (`engine-listeners.ts`) bridges the spec's expected path to the real attach site.

## Known Stubs

None. The lifted engine is fully wired — the SimService surface is complete; the control surface (REST/SSE) is the next plan's scope (08-05), not a stub here. `math`/`compute` were intentionally untouched (already lifted).

## Self-Check: PASSED

- All created files present on disk (sessionstore/, sim/, risk/, analytics/, portfolio/, sim.module.ts, engine-listeners.ts) — verified via `ls` + build success.
- Commits `4c684a5`, `7f4ac63`, `026ae62` present in `git log`.
- Build green; listener-order GREEN (2/2); risk-compute GREEN; parity within 1e-6.
- `math/` + `compute/` confirmed unchanged.
