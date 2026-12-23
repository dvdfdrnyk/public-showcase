---
phase: 08-mobile-app-live-integration
fixed_at: 2026-05-29T08:57:15Z
review_path: .planning/phases/08-mobile-app-live-integration/08-REVIEW.md
iteration: 1
findings_in_scope: 11
fixed: 11
skipped: 0
status: all_fixed
worktree_branch: reviewfix/08-sv-08-reviewfix-gmm4CZ
---

# Phase 8: Code Review Fix Report

**Fixed at:** 2026-05-29T08:57:15Z (Fri May 29, 4:57 AM EDT)
**Source review:** .planning/phases/08-mobile-app-live-integration/08-REVIEW.md
**Iteration:** 1

> **Isolation note:** all fix commits were made in a dedicated git worktree on
> branch `reviewfix/08-sv-08-reviewfix-gmm4CZ` (branched off `main` at b58539f),
> to avoid racing the foreground session on the shared `main` working tree. The
> orchestrator should fast-forward / merge that branch back into `main` and
> delete it. This report is the only artifact written to the main tree (and is
> NOT committed here — the orchestrator owns its commit).

**Summary:**
- Findings in scope (Critical + Warning): 11
- Fixed: 11
- Skipped: 0
- Verification: api `tsc --noEmit` clean; api jest suite **149 pass / 2 skip / 0 fail** (baseline match); risk-engine frontend `vite build` clean; cardholder app (`standard-card`) `vite build` clean.

> **Commit-bundling note:** two findings share a source file with another fix
> and therefore landed in that fix's commit rather than a standalone one (each
> finding's change is still complete and isolated within the diff):
> - **WR-07** (sim.sse.ts listener teardown) is in the **CR-01** commit (`8ac402a`) — both edit `sim.sse.ts`.
> - **WR-03** (D-10 invariant log-not-throw) is in the **CR-02** commit (`577f9f5`) — both edit `risk-engine.service.ts`.

## Fixed Issues

### CR-01: sim tick stream `@Roles('devops')`-gated but opened with native EventSource

**Files modified:** `4. Code/risk-engine/frontend/src/lib/sim/headerEventSource.js` (new), `4. Code/risk-engine/frontend/src/lib/sim/sessionBootstrap.js`, `4. Code/risk-engine/frontend/src/lib/sim/sessionBootstrap.test.js`, `apps/api/src/risk-engine/sim.sse.ts`
**Commit:** `8ac402a`
**Applied fix:** Added `HeaderEventSource` — an EventSource-compatible shim (`url`, `addEventListener`, `removeEventListener`, `close`, `onerror`, `readyState`, static `CONNECTING/OPEN/CLOSED`) backed by the same header-authenticated `fetch`+`ReadableStream` SSE reader pattern used for `/risk/stream` (`openHeaderSse`). It parses `event:`/`data:`/`id:` frames, dispatches per named event, resends `Last-Event-ID` on reconnect (drives the backend Pattern-B replay/resync), retries transient failures, and fires `onerror`+CLOSED on a structural reject (401/403/404/410). `sessionBootstrap.js` swaps `new EventSource(url)` → `new EventSourceImpl(url)` (injectable, defaults to `HeaderEventSource`) with no change to its registry / rotation / cross-tab / onerror-CLOSED recovery logic. The Slice-26/27 lifecycle specs were repointed to inject the existing `MockEventSource` through the new test seam (all assertions preserved). Server-side header comments in `sim.sse.ts` corrected to describe the header-auth reader. No `?token=` fallback (T-08-23 preserved); no new dependency. Verified: risk-engine frontend `vite build` clean (165 modules incl. the new file).

### CR-02: GET /portfolio/summary write-on-read + NOTIFY storm

**Files modified:** `apps/api/src/risk-engine/risk-engine.service.ts`
**Commit:** `577f9f5`
**Applied fix:** Implemented option (a) from the review *inside* `assess()` so the controller call shape is unchanged. Before `create()`+`publish()`, `assess()` now compares the freshly-computed verdict against `findLatest(userId)` via a new private `sameVerdict()` (compares aprTier, aprBps, creditLimit, ltv, ordered reasonCodes, and inputs; ignores timestamps). When identical, it returns the existing persisted row with **no insert and no NOTIFY** — breaking the read→write→NOTIFY→SSE→re-read loop and the unbounded row leak. A genuine change (or first-ever assessment) still persists and publishes, preserving the persist-then-publish contract (Req 6/7). Connected verdict math is untouched. Verified: api suite green.

### CR-03: cardholder `isDenied` signal unreachable (dead sentinel)

**Files modified:** `apps/api/src/risk-engine/risk-read.controller.ts`, `4. Code/standard-app/standard-card/src/lib/useVerdict.ts`
**Commit:** `f22d8c7`
**Applied fix:** Replaced the unreachable in-band sentinel with an explicit boolean. Server: `risk-read.controller.ts` derives `denied` from the persisted `reasonCodes` (`eligibility_hard_reject` / `eligibility_classifier_error`) **before** stripping them, and includes `denied` (not the codes) in the `CardholderRiskView` — Req 12 still honored (reasonCodes never reach the cardholder). Client: `useVerdict.ts` reads `raw.denied` directly and drops the `aprTier==='unconnected_30pct' && creditLimitRecommendation===0` heuristic that no writer ever produced. Verified: cardholder app `vite build` (tsc) clean; api suite green. **See residual under "Partial / Needs-Human Follow-up" below.**

### WR-01: CORS `credentials: true` + possibly-empty allowlist

**Files modified:** `apps/api/src/main.ts`
**Commit:** `a8c7f1e`
**Applied fix:** Parse + trim `DEMO_CORS_ORIGINS`; warn (and `throw` outside `NODE_ENV=production`) when the allowlist is empty (no more silent CORS-block); warn on any non-absolute origin (validated via `new URL()`); dropped `credentials: true` since auth is a Bearer **header**, not a cookie. Verified: the AppModule-booting risk-read HTTP integration spec (which sets `DEMO_CORS_ORIGINS`) passes.

### WR-02: `publish()` drops NOTIFY when LISTEN client is mid-reconnect

**Files modified:** `apps/api/src/risk-engine/risk-bus.service.ts`
**Commit:** `bab4813`
**Applied fix:** Injected `PrismaService` and routed `publish()` so it no longer shares fate with the dedicated LISTEN socket. It prefers the dedicated client (warm), but on null/down or a mid-publish error falls back to the Prisma pool via `$executeRaw\`SELECT pg_notify('risk_updated', ${userId})\`` (userId bound as a parameter — no injection). The NOTIFY now fires during the reconnect window; both paths failing logs at `error` (DB row is still committed → recoverable). Verified: `risk-bus.spec.ts` NOTIFY round-trip green.

### WR-03: D-10 dev-only invariant throws a 500 on the defensive path

**Files modified:** `apps/api/src/risk-engine/risk-engine.service.ts`
**Commit:** `577f9f5` (bundled with CR-02 — same file)
**Applied fix:** Changed the dev-only invariant from `throw new Error(...)` to `this.logger.error(...)`. The D-10b regression stays loud + metric-able, but the engine continues with a computed verdict instead of converting the documented should-be-unreachable defensive branch into a hard 500 on a real cardholder request. **Status: fixed — requires human verification** (changes verdict-path error-handling semantics; confirm the log-only guard is the intended degradation behavior for the defensive fallback).

### WR-04: destructive `/dev/*` routes unauthenticated + only NODE_ENV-gated

**Files modified:** `apps/api/src/dev/dev.controller.ts`
**Commit:** `1553a4a`
**Applied fix:** Tightened `requireDev()` to enable the routes only under automated tests (`NODE_ENV=test`) or an explicit `DEV_ENDPOINTS_ENABLED=true` opt-in. A plain non-production deploy (staging / Railway-PR, NODE_ENV=development or unset) no longer exposes the unauthenticated data-wipe primitive by default. Verified: api suite green (tests run under NODE_ENV=test). **See residual below.**

### WR-05: `PipelineHealth` reads nonexistent `verdict.inputs.holdings.length`

**Files modified:** `4. Code/risk-engine/frontend/src/components/PipelineHealth.jsx`
**Commit:** `09b6657`
**Applied fix:** Read `verdict?.inputs?.activeItemCount` (the field the snapshot `inputs` contract actually carries) instead of the never-present `inputs.holdings.length`, so "Holdings ingested" shows the real count. Verified: risk-engine frontend build clean.

### WR-06: monitor infers "denied" from `reasonCodes.length > 0`

**Files modified:** `4. Code/risk-engine/frontend/src/components/PortfolioOverview.jsx`, `4. Code/risk-engine/frontend/src/components/PipelineHealth.jsx`
**Commit:** `09b6657`
**Applied fix:** Both components now detect denial via `reasonCodes.includes('eligibility_hard_reject')` instead of mere presence of any reason code (the engine always attaches reason codes to a clean run, so the old check marked every eligible connected portfolio as "denied"). Verified: risk-engine frontend build clean.

### WR-07: SSE listener leak on non-`SessionNotFoundError` throw

**Files modified:** `apps/api/src/risk-engine/sim.sse.ts`
**Commit:** `8ac402a` (bundled with CR-01 — same file)
**Applied fix:** Moved the unsubscribe loop above the `instanceof SessionNotFoundError` check so EVERY accumulated listener is torn down on ANY throw during the live-listener attach (not just the eviction-race branch). An unexpected error type no longer leaks listeners on the session EventEmitter across reconnects. Verified: api suite green.

### WR-08: `removeItem` runs external side effects before ownership check

**Files modified:** `apps/api/src/portfolio/portfolio.service.ts`
**Commit:** `d526c1e`
**Applied fix:** Reordered `removeItem` to resolve the item and assert `item.userId === userId` FIRST; only then fetch/invalidate the secret and call Plaid `itemRemove`. An item that does not exist or belongs to another user now 404s up front with no external state touched, closing the cross-tenant invalidation/removal primitive on the attacker-controlled `itemId`. Verified: api suite green.

## Skipped Issues

None — all in-scope findings were fixed.

## Partial / Needs-Human Follow-up

These fixes are complete and committed but have a residual that requires a product/flow or test-harness decision the fixer could not safely make:

- **CR-03 residual — denial persistence.** The explicit `denied` flag is now correctly derived + plumbed end-to-end, BUT `denied: true` only surfaces once a denial row actually exists in `riskAssessment`. Today the hard-reject is synthesized only in `GET /portfolio/summary` and never persisted (and persisting from a GET would re-introduce the CR-02 write-on-read problem). Wiring eligibility hard-reject into the *persisted* assess output on the genuine re-assess triggers (refresh/webhook) — with an explicit `denied`/reason marker — is the remaining flow/product decision. The avenues considered (new persisted `denied` column + Prisma migration; or routing the cardholder hook off `/portfolio/summary`) each need a product call + DB/integration verification. The client + read-endpoint sides are ready to consume it.

- **WR-04 residual — bearer on dev routes.** The routes are now gated behind an explicit `DEV_ENDPOINTS_ENABLED` opt-in (closes the staging exposure), but remain `@Public()` so the existing CLI/e2e seed seam keeps working (e.g. `engine.e2e-spec.ts` POSTs `/dev/seed-portfolio` with no bearer). The review's full recommendation also requires `@Roles('devops')`; adding it needs the seed scripts (`tools/*.mjs`) and e2e fixtures to start sending a devops bearer — a coordinated test-harness change left for the developer.

- **WR-03 — human verification.** As noted above, the invariant now logs instead of throwing; confirm that log-only degradation is the intended behavior for the defensive fallback before the phase proceeds.

## Verification detail

- `pnpm --filter api exec tsc --noEmit` → clean (0 errors).
- `pnpm --filter api test` (with `DATABASE_URL`, `PLAID_CLIENT_ID`, `PLAID_SANDBOX_SECRET`, `PLAID_ENV`, `LOCAL_SECRET_ENCRYPTION_KEY` exported to match the baseline env) → **Test Suites: 21 passed, 1 skipped; Tests: 149 passed, 2 skipped, 0 failed.** Matches the pre-fix baseline.
- risk-engine frontend `pnpm run build` (`vite build`) → clean, 165 modules transformed (incl. new `headerEventSource.js` + edited `sessionBootstrap.js` / `PipelineHealth.jsx` / `PortfolioOverview.jsx`).
- cardholder app `standard-card` `pnpm run build` (`vite build`, runs `tsc`) → clean (incl. edited `useVerdict.ts`).
- Frontend unit specs (vitest) could NOT be executed in the isolated worktree due to a pre-existing toolchain version mismatch (`vitest@4.1.7` pulls `vite@5.4.x`, whose `exports` map lacks `./module-runner` that vitest 4 expects). This is an environment/dependency-pin issue independent of these fixes; the production build (which is the gate the critical guidance names for frontend changes) is clean, and the sessionBootstrap specs were repointed to keep their assertions intact for when the toolchain is run in the project's normal environment.

---

_Fixed: 2026-05-29T08:57:15Z_
_Fixer: Claude (gsd-code-fixer)_
_Iteration: 1_
