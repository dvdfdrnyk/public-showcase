---
status: closed — all blocking human-verify items signed off (08-08, 08-10, 08-11, 08-12) as of 2026-06-02; Phase 8 manual sweep COMPLETE
phase: 08-mobile-app-live-integration
purpose: Deferred manual/human-verify checkpoints, batched into one global sweep at end of buildout (user directive 2026-05-29)
created: 2026-05-29
---

# Phase 08 — Deferred Manual Verification Sweep

Per user directive (2026-05-29), every human-verify checkpoint in Phase 8 is
deferred from its in-wave pause to a single global sweep performed AFTER the
buildout completes (post-08-12). Plans still complete on their automated
evidence; only the human eyeball/sign-off is deferred and tracked here.

Each item notes the automated evidence already captured, so the global sweep is
a confirmation pass, not a from-scratch check.

## Items

### 08-10 Task 4 — 4 demo states resolve to expected verdicts (blocking human-verify) — ✅ SIGNED OFF 2026-06-02
- **✅ Human sign-off (2026-06-02):** live-stack eyeball of all 9 roster users via `GET /risk/:userId` (devops) + the monitor cross-portfolio overview. Connected tiers ($15,776 / $25k×3), unconnected ($1,500/30%), and multi-account ($25k/35%/12%, 5 holdings aggregated) all matched expected exactly. The `demo-ineligible` placeholder ($1,000, `denied=false` via `engine_fallback_placeholder`) was reviewed and **accepted as a known, separately-tracked future fix** (eligibility-gate↔assess wiring), explicitly non-blocking for the connected/unconnected/multi states. Roster also expanded this session: 3 unconnected accounts now (`Unconnected — Eligible (Primary)/(1)/(2)`) for repeatable connect-flow demos.
- **Automated evidence (already passing):** executor seeded all 7 roster entries and probed each through the REAL Phase 5.1 `classifyHoldings` + `evaluateEligibility` gate + 08-02 apr-tier branch. Expected-vs-actual: **7/7 match**. Multi-account aggregation spec GREEN (2/2, 5 holdings = 2+3 into one portfolio).
- **Judgment call to confirm:** `ineligible` state uses a naked-short-call composition (canonical F4 reject fixture) — a bare short stock alone does NOT hard_reject, so the option leg is required to realize a true denial (D-17 faithful reuse).
- **Manual sweep action:** eyeball the 4 states via `GET /dev/roster` + per-state `/portfolio/summary`, confirm verdicts + the reject-fixture choice.

### 08-09 — Massive live-path smoke (key-gated, MEDIUM-confidence confirmation)
- **Automated evidence (already passing):** `massive-adapter.spec.ts` GREEN 2/2 against the documented Polygon shape; Yahoo→Massive→cache fallback wired; Massive `@Optional()` + key-gated.
- **Why deferred:** no `MASSIVE_API_KEY` in env at build time, so the live path/schema/Bearer/rate behavior is unconfirmed (built to documented Polygon-compatibility, MEDIUM confidence per T-08-20). `massive-smoke.spec.ts` `describe.skip`s without a key.
- **Manual sweep action (optional / non-blocking):** if a real `MASSIVE_API_KEY` is available, run `pnpm --filter api test -- massive-smoke` to validate the live Polygon path. Non-critical-path (fallback-only), so this does NOT block the demo done-state.

### 08-08 Task 4 — live ~5s verdict push + APR flip + manual refresh + cancel/retry walkthrough (blocking human-verify)
- **Automated evidence (already captured):**
  - `react-plaid-link@4.1.1` + `@microsoft/fetch-event-source@2.0.1` installed into `standard-card` via pnpm (npm `package-lock.json` removed; pnpm-only honored).
  - `standard-card` `pnpm build` exits 0 (clean) after all three frontend tasks.
  - Greps confirm the wired surface: `PlaidConnect.tsx` contains `usePlaidLink` + `exchange-token` + `onExit` + the D-05 APR-drop copy; `useVerdict.ts` contains `fetchEventSource` + `risk/stream` + Authorization-header auth + `invalidateQueries` and has NO `?token=` query param on the stream URL (T-08-23); `VerdictRefresh.tsx` calls `POST /portfolio/refresh` + invalidates the verdict + handles HTTP 429; `usePortfolioData.ts` uses `useVerdict` as the authoritative credit/LTV/APR source (mock derivation demoted to no-API fallback); the denial path renders ONE generic message with no `reasonCodes` in rendered JSX.
  - Backend transactional guarantee for the cancel/retry path is PROVEN automatically (not deferred): `plaid-cancel.spec.ts` GREEN 2/2 against dev Postgres — a failed/cancelled exchange leaves 0 `plaidItem` + 0 `riskAssessment` rows (T-08-25, Req 13).
- **Why deferred:** the ≤5s push, the live APR ~30%→~12% flip, auto-nav to Card, the real Sandbox Link UI, and the visual cancel/retry/denial states are timing/visual and manual-only per 08-VALIDATION; batched into the Phase-8 global sweep per user directive (2026-05-29). Requires running the API (with `DEMO_BEARER_TOKENS` + `DEMO_CORS_ORIGINS` + Plaid Sandbox keys) and the `standard-card` app, plus the 08-10 seed roster loaded.
- **Manual sweep action (blocking for the demo done-state):**
  1. Confirm the 08-10 roster is seeded (`POST /dev/seed-roster`); start the API + the `standard-card` app; point `VITE_API_BASE` at the API and sign in as a seeded user via its `DEMO_BEARER_TOKENS` token (set `VITE_DEMO_BEARER_TOKEN` + `VITE_DEMO_USER_ID`).
  2. As the seeded **unconnected** user: confirm APR ~30% + the "Connect a brokerage to drop your APR from ~30% to ~12%" prompt; confirm the manual-refresh control is hidden (nothing linked).
  3. Click Connect → complete the real Plaid **Sandbox** Link → confirm auto-nav to the Card screen (D-03).
  4. Observe the verdict {credit limit, LTV, APR ~12%} appear within ~5s, NO reload (Req 7); confirm APR flipped ~30%→~12% live (Req 5).
  5. D-06 manual refresh: tap Refresh on Card → confirm `POST /portfolio/refresh` (Network tab) → verdict re-reads; tap again immediately → confirm the 1-per-4h 429 surfaces a non-crashing "try again shortly" state (no crash, no leaked internals).
  6. In DevTools Network, confirm `/risk/stream` carries an `Authorization: Bearer` header and the URL has NO `token=` query param (T-08-23 / ASVS L1 V3).
  7. Repeat connect but CANCEL mid-Link → confirm return to pre-connect with a retry affordance, no crash, no partial verdict (Req 13 — backend rollback already proven by `plaid-cancel.spec.ts`).
  8. Sign in as the seeded **ineligible** user → confirm ONE generic "access denied" message, no rule detail, no crash/blank (Req 12).

### CODE FOLLOW-UP — server-side reasonCodes strip for cardholder reads (Req 12 / D-14) — ✅ RESOLVED 2026-05-29
- **Was:** `GET /risk/:userId` returned `findLatest()` unmodified, leaking `reasonCodes` into the cardholder API contract (only stripped client-side by 08-08).
- **Fixed (commit `cf3cfdc`):** `risk-read.controller.ts` omits `reasonCodes` when `req.userRole === 'cardholder'` (ltv + verdict retained); devops keeps them for the monitor. New `risk-read-scope.spec.ts` asserts both (cardholder omits / devops includes) GREEN 2/2; suite 149 pass / 2 skip. Closes the one automated gap in 08-VERIFICATION.md → 15/15 automated.

### 08-11 Task 3 — zero-regression pass + monitor functional walkthrough (blocking human-verify)
- **Automated evidence (already captured):**
  - `4. Code/risk-engine/frontend` `pnpm build` exits 0 (clean, 159 modules) after BOTH tasks. Built with pnpm (stray npm `package-lock.json` removed, `pnpm-lock.yaml` generated standalone via `pnpm install --ignore-workspace` since the engine frontend is NOT a workspace member — repo pnpm-only honored, CLAUDE.md).
  - **Base-URL repoint ONLY (no path/shape rewrite):** `client.js` now derives its base from `VITE_API_ORIGIN` (`BASE = ${ORIGIN}/api`); greps confirm `withRecovery` + all `/sim/*` path strings in `sim.js` are UNCHANGED (36 matches intact), and the new `Authorization: Bearer` devops header is added to every request. The `/api/sim|risk|analytics` contract preserved by 08-05 means the repoint is a base-URL change, exactly as the zero-regression constraint requires (T-08-33).
  - **Role-gate on the WHOLE monitor:** `RoleGate.jsx` (grep `devops` ×18) wraps the entire `App` and probes `GET /dev/roster` to confirm the bearer resolves to devops; non-devops/absent token (401/403) gets a denial shell with NO monitor content rendered. Client gate is convenience; server-side `@Roles('devops')` is the real boundary (T-08-31/T-08-32).
  - **New surfaces ADDED alongside the existing simulator (zero deletions):** `App.jsx` diff is additive only (+11/-0 across both tasks — RoleGate wrap +6, MonitorPanel mount +6, minus an interim edit; no existing route/card/component removed). New files: `PortfolioOverview.jsx` (verdict {credit limit/LTV/APR} + connection + last-updated, grep `verdict|creditLimit|apr` ×30), `TimeAdvanceControl.jsx` (per-account simulated-vs-real-time + speed → `/api/sim/:id/params` via the EXISTING client, grep `speed|simulated|realtime` ×27 + `params` ×7 — D-19), `PipelineHealth.jsx` (reason codes + eligibility + NOTIFY + activity feed, grep `reason|eligibility|NOTIFY|health` ×32 — D-13/D-14), `MonitorPanel.jsx` (orchestrator + shared `/risk/stream`), `risk-portfolios.js` (grep `roster` ×8), `monitor.css`.
  - **SSE auth fix (DEVIATION Rule 3, documented in SUMMARY):** the API's `BearerAuthGuard` reads the `Authorization` header ONLY (no `?token=` query fallback — consistent with T-08-23), and the native `EventSource` cannot set headers. So `risk-portfolios.js` opens `/risk/stream` with a header-authenticated `fetch`+`ReadableStream` SSE reader (bearer in the HEADER) instead of `EventSource` — NO new dependency. On failure the activity feed shows "stream unavailable" without crashing the monitor.
- **Why deferred:** the zero-REGRESSION pass over every pre-existing simulator card/feature + the live functional walkthrough of the new surfaces (overview rows resolve, switcher drill-in, per-account speed/mode reschedules the driver, pipeline-health + reason codes render, role gate holds) are visual/interactive and manual-only per 08-VALIDATION; batched into the Phase-8 global sweep per user directive (2026-05-29). Requires running the NestJS API (seeded roster + `DEMO_BEARER_TOKENS` incl. a devops token + dev Postgres) and the monitor frontend pointed at it.
- **Manual sweep action (blocking for the demo done-state):**
  1. Start the NestJS API with the 08-10 roster seeded (`POST /dev/seed-roster`) + a devops token in `DEMO_BEARER_TOKENS`; start the monitor (`4. Code/risk-engine/frontend` `pnpm dev`) with `VITE_API_ORIGIN` pointed at the API.
  2. Sign in: the RoleGate prompts for the devops token → confirm an absent/cardholder token is DENIED (no monitor content) and a devops token unlocks the monitor (D-11).
  3. REGRESSION PASS: exercise EVERY pre-existing simulator card/feature (session create/start/pause/resume/stop/reset/step, params, orders, risklog, the live tick stream/charts, every dashboard + analytics element) → confirm each still works exactly as before the repoint (zero-deletion/zero-regression gate, Req 8/D-10).
  4. Overview: confirm it lists all seeded users (from `GET /dev/roster`) with verdict {credit limit, LTV, APR} + connection status + last-updated.
  5. Switcher: click a portfolio → confirm drill-in scopes the time-advance control + pipeline-health to it; select a connected real portfolio as the sim source → confirm the sim runs on its real holdings (Req 10).
  6. Time-advance (D-19): for the selected account, toggle simulated-time (change speed → confirm the tick cadence changes; the driver-loop reschedules) vs real-time, and confirm the setting is per-account (switching portfolios carries each one's own mode/speed).
  7. Pipeline-health: confirm per-portfolio diagnostics + the live activity/error feed (`/risk/stream`) + Phase 5.1 reason codes are visible for the ineligible account (Req 14/D-13/D-14) — and absent from the cardholder app.

### 08-12 Task 2 — [PARITY GATE] manual sign-off on Express↔NestJS parity (blocking human-verify) — ✅ SIGNED OFF 2026-06-02
- **✅ Human sign-off (2026-06-02):** parity artifact reviewed live — `apps/api/tools/parity-report.json` `{passed:true, tolerance:1e-6, presets:4, diffs:[]}` AND a fresh re-run of `node apps/api/tools/parity-harness.mjs` → PASS (all numeric fields within tolerance; `diffs` empty = exact match, 1e-6 never exercised as a fudge factor). Dev-frontend walkthrough (monitor §B6): QUICK LOAD "Tech Mega-Cap" → RUN → live ticks streamed off seed prices with VaR/concentration/credit updating as on the Express engine → Pause/Reset clean, console clean (the transient `/risk/:userId` 404s were un-warmed snapshots post-`/dev/reset`, cleared by the §0 warm step — not a regression). Listener-attach order GREEN (risk → portfolio → analytics). **Express↔NestJS parity ACCEPTED (SPEC Req 1 satisfied); the `2026-05-28-relocate-nestjs-monorepo-to-4-code.md` relocation todo's trigger condition is now MET** — relocation becomes an unblocked, separate, out-of-phase task.
- **Automated evidence (already passing):**
  - **Full apps/api jest suite GREEN:** `pnpm --filter api test` → **20 suites pass, 1 skipped, 147 tests pass + 2 skipped**. The single skipped suite is the key-gated `massive-smoke.spec.ts` (`describe.skip` without `MASSIVE_API_KEY` — a skip, NOT a failure, by design per Req 14 / 08-09). The two RED scaffolds the gate needed (`risk-bus`, `plaid-cancel`) are now GREEN (cleared in 08-06 / 08-08); `listener-order.spec` GREEN (attach order = risk → portfolio → analytics, transcribed verbatim from `sim.js:204-222`, 08-04).
  - **Seed-portfolio parity within tolerance:** `node apps/api/tools/parity-harness.mjs` → `passed: true` across **4 fixed Beta-6 seed presets** (idx 1 Tech Mega-Cap, 25 Ultra-Diversified, 24 Concentrated Single-Stock, 26 Balanced 60-40); **diffs array EMPTY** — every numeric field (positionCount / equityMV / totalValue / per-position weight + market value) matches the committed `parity-baseline.json` within **1e-6** (tolerance NOT loosened — T-08-34).
  - **Recorded evidence artifact:** `apps/api/tools/parity-report.json` = `{ passed: true, tolerance: 1e-6, presets: 4, baselinePresent: true, diffs: [], ranAt }` (commit `1640cd8`).
  - **Cross-platform GATE-PASS:** the plan's `node -e` JSON assertion (no POSIX `test -f`/`grep`; runs under Windows/PowerShell AND bash) confirms `parity-report.json.passed === true` AND `tolerance <= 1e-6` → prints `GATE-PASS`.
- **Why deferred:** the SPEC Req 1 acceptance requires a HUMAN sign-off on the parity (review the diffs + a dev-frontend walkthrough confirming the seed portfolio produces the expected VaR/concentration/credit trajectory and the live tick stream matches the Express engine). This is also the trigger condition for the separate `2026-05-28-relocate-nestjs-monorepo-to-4-code.md` relocation todo. The visual/judgment half is manual-only; batched into the Phase-8 global manual-verify sweep per user directive (2026-05-29). **The relocation todo itself is NOT touched by this plan.**
- **Manual sweep action (blocking for the parity-gate done-state; on approval also unblocks the relocation todo):**
  1. Review `apps/api/tools/parity-report.json` — confirm `passed: true`, `tolerance` ≤ 1e-6, and the `diffs` array is empty (or every entry within tolerance).
  2. Dev-frontend walkthrough (depends on the 08-11 monitor sweep): run the dev/ops monitor against the NestJS engine and confirm the seed portfolio produces the expected VaR/concentration/credit trajectory and the live tick stream matches what the Express engine produced.
  3. Confirm the listener-attach order matches the Express source EXACTLY (`listener-order.spec` GREEN; order = risk → portfolio → analytics per `4. Code/risk-engine/backend/src/routes/sim.js:204-222` — the source is the authority, parity is the proof). Spot-check the lifted files' Beta-6 constant line-ref comments verbatim.
  4. Tolerance judgment call: if 1e-6 proved too loose/tight to discriminate a real divergence, note it (the SPEC allows tightening toward byte-identical). The recorded diffs being EMPTY (exact match, not just within-tolerance) means 1e-6 was not actually exercised as a fudge factor here.
  5. **On "approved":** the Express↔NestJS parity is signed off (SPEC Req 1 acceptance satisfied) AND the `2026-05-28-relocate-nestjs-monorepo-to-4-code.md` relocation todo's trigger condition is met — the relocation becomes an unblocked, separate, out-of-phase task.

## Live-sweep findings (2026-05-29, during the global manual sweep)

### ✅ FIXED mid-sweep — seed roster userId/DB-id mismatch (was a 500 blocker for all connected users)
`upsertRosterUser` created users with a generated UUID id (looked up by email), but DEMO_BEARER_TOKENS + the whole auth path key off the logical `userId` → seeded holdings unreachable via the token and `assess()` FK-violated `risk_assessments_user_id_fkey` → 500 on `/portfolio/summary` for every connected demo user. Fixed (commit `bd56770`): seed now upserts by `id=entry.userId`. Verified live: all 6 states return 200 with correct verdicts (eligible-low $15,781/0.30, high+critical capped $25k, unconnected $1,500/null, multi-account $25k/0.35 with 5 holdings aggregated); `GET /risk/:userId` confirms reasonCodes stripped + `denied` flag present (Req 12 / CR-03 working).

### ⚠️ OPEN GAP (future fix) — `demo-ineligible` does not deny through the live pipeline
The naked-short-call option holding has NO market-data ticker, so the engine EXCLUDES it as unpriceable (`holding_excluded_no_ticker` → `coverage_below_80pct` → `engine_fallback_placeholder`) and returns `connected_12pct` / $1,000 / **`denied=false`** — instead of the Phase-5.1 eligibility gate hard-rejecting it (`naked_short_call` → hard_reject → generic denial, Req 12/D-14). Confirmed on BOTH the initial `assess()` read AND (attempted) refresh. The 08-10 probe missed it because it ran the classifier as a PURE FUNCTION, never through the token→DB→assess path. **Quick-check verdict (per user, 2026-05-29): refresh did NOT fire the hard-reject — nothing found → noting for a future fix.** Likely fix area: the eligibility-gate↔assess() wiring (does assess() run `classifyHoldings`/`evaluateEligibility` before the engine excludes unpriceable holdings?), OR swap the ineligible fixture for a priceable-but-ineligible composition. Does NOT block the connected/unconnected/multi-account demo states.

### ℹ️ MINOR — `POST /portfolio/refresh` 500s for synthetic seeded users (no Plaid access_token)
`PlaidSecretsService.getAccessToken` throws `no access_token for user=…` for seeded items (they have no real Plaid token) → unhandled → HTTP 500 (rather than a graceful 4xx "synthetic item not refreshable"). Expected for synthetic seeds; a REAL Plaid-Sandbox-connected user (via the browser Link flow) HAS a token and refresh works. ⇒ The 08-08 manual-refresh (D-06) sweep step must be run on a REAL-connected user (sign in as `demo-unconnected` → real Plaid Sandbox Link → then refresh), NOT on a seeded roster user. Optional future polish: make refresh return a clean 4xx for tokenless synthetic items.

## Live browser sweep — cardholder app (08-08) outcome (2026-05-29, driven via chrome-devtools)

**Stack run live:** API :3000 (seeded, fixed) + standard-card :8080 + monitor :5173 (monitor walkthrough NOT yet done).

**✅ Verified end-to-end (real Plaid Sandbox, live API — not mock):**
- Live wiring: `/portfolio/accounts`, `/risk/:userId`, `/risk/stream` (header-auth SSE, no `?token=`), `/portfolio/link-token` (201).
- Unconnected state renders correctly: Credit Line $1,500 + D-05 "drop your APR ~30%→~12%" prompt.
- Real Plaid Link UI: institution select → OAuth login (`user_good`/`pass_good`) → MFA (`1234`) → account select (IRA/401k) → consent → `authorization_code_good`.
- Backend exchange (`POST /portfolio/exchange-token`) → real Plaid `/item/public_token/exchange`, transactional ingest (201).
- **After connect → app renders CONNECTED verdict live: Credit Line $25,000, refresh affordance appears, connect prompt gone, utilization 100%→7%.**
- Req 12 reasonCodes strip + `denied` flag confirmed on `GET /risk/:userId`.

**✅ Fixed during the sweep (committed):**
- `4696594` — exchange now reassesses → connect fires the verdict SSE push (Req 7). Verified: connect alone flips unconnected→connected (no summary read). Also made engine.e2e hermetic (env-token bug).
- `3caa0e9` — redirect-mode Plaid OAuth re-entry (`receivedRedirectUri` + persisted token + env-gated `redirect_uri`). DORMANT until activated. **MANUAL ACTIVATION:** register a redirect URI (e.g. `http://localhost:8080`) in the Plaid dashboard → set `PLAID_REDIRECT_URI` in `.env`. Until then, popup-mode OAuth is used (works for a human; broke under MCP automation driving the popup as a separate page — the `postMessage` handoff couldn't reach the Link iframe).
- (earlier) `bd56770` — seed users keyed by `id=userId` (was a 500 FK blocker for all connected users).
- (earlier) `cf3cfdc` — Req 12 server-side reasonCodes strip.

**⚠️ STILL OPEN after the sweep:**
- **08-11 dev/ops monitor walkthrough — NOT done** (next sweep item; localhost:5173, devops-gated).
- **`demo-ineligible` does not deny through the live pipeline** (option excluded as unpriceable, `denied=false`) — future fix to the eligibility-gate↔assess wiring.
- **Sandbox holdings lack tickers** → `engine_fallback_placeholder` (connected at $25k placeholder, `ltv=null`). Expected for Plaid sandbox; real brokerage data carries tickers. The dashboard "Average LTV 60%" is a mock-derived display when engine `ltv` is null (cosmetic).
- **Redirect-mode OAuth needs the manual Plaid-dashboard activation step** (above) before a real human OAuth connect can be verified.
- `POST /portfolio/refresh` 500s for synthetic seeded users (no Plaid token) — do the D-06 refresh manual check on a REAL-connected user.

## 08-11 dev/ops MONITOR walkthrough — outcome (2026-05-29, driven via chrome-devtools)

**Stack:** API :3000 (reset + warmed: 7 roster users assessed via `/portfolio/summary` so `/risk/:userId` snapshots exist) + monitor :5173 (`VITE_API_ORIGIN=http://localhost:3000`, `VITE_DEVOPS_BEARER_TOKEN=demo-token-devops`). DB `23-street-db` was already up (15h).

### ✅ PASS — monitor's NEW dev/ops surfaces (the substance of 08-11)
- **RoleGate (D-11):** auto-unlocks with the env-seeded devops token (no manual prompt); header reads "7 portfolios · devops scope". (Negative case — absent/cardholder token denied — NOT re-driven this pass; server-side `@Roles('devops')` is the real boundary and is unit-covered.)
- **Cross-portfolio overview (D-12):** lists all 7 roster users with verdict {credit limit, LTV, APR}, connection status, last-updated — values match the backend `/risk/:userId` reads exactly (eligible-low $15,778/30%/12%; med/high/critical $25,000 capped/30%/12%; unconnected $1,500/—/30%; multi-account $25,000/35%/12% aggregated; ineligible $1,000/—/12%).
- **Switcher drill-in (D-12):** clicking a row scopes both the time-advance control and pipeline-health to that `userId`.
- **Time-advance (D-19):** per-account "Day advancement · {userId}" with Simulated-time/Real-time toggle + speed 1×–100×.
- **Pipeline health (D-13):** Plaid connection / holdings ingested / engine compute / eligibility / assessment staleness / NOTIFY-push diagnostics render per selected portfolio.
- **Reason codes (D-14):** surfaced dev/ops-only; for `demo-ineligible` shows `holding_excluded_no_ticker`, `coverage_below_80pct`, `engine_fallback_placeholder`, … — i.e. the monitor correctly *diagnoses* the known ineligible-gap (option leg has no ticker → excluded → engine fallback → not denied).
- **Activity feed:** `/risk/stream` header-auth SSE shows "risk stream connected" (open).
- **Core sim regression (the zero-regression heart):** QUICK-LOAD sample portfolio (frontend-static) → Run → live ticks stream via `/api/sim/:id/stream` (tick 13→162, prices evolving off seed) → Pause (running:false) → Reset (confirm dialog → tick 0, idle). The `/api/sim/*` control surface + SSE that 08-05 ported work end-to-end through the base-URL repoint. No JS exceptions/crashes in console.

### ✅ REGRESSION RESOLVED (2026-05-29) — the missing Express route families ported to NestJS
Per the user's "port the routes now (block)" decision, the unported families were lifted into NestJS and **live-verified in the monitor** (all previously-broken features work; console is now completely clean — zero 404s). What landed:

- **`/api/analytics/*` (all 7)** — new `AnalyticsController` (`@Controller('api/analytics')`, devops-gated) reusing existing NestJS compute (`computeConcentration`/`PerfMetrics`/`RollingMetrics`/`SensTableRows`) + lifted `computeCorrHeatmapData` (new `analytics/correlation.ts`) and un-scoped `computeSBLOCUtil` + `computeVarTermScaling` (`compute/sensitivity.ts`). Verbatim request/response shapes + 400 validation; pinned `@HttpCode(200)` to match Express.
- **`/api/portfolios` CRUD** — new file-backed `SavedPortfolioStore` + `PortfoliosController` (list 200 / create 201 / update 200·404 / delete 204·404), verbatim.
- **`/api/portfolio/generate-tickers` + `/generate-weights`** — new `compute/generation.ts` (lifted `generateTickers`/`generateWeights`) + `PortfolioGenController`. (Unconsumed reference GETs `/library`,`/sectors`,`/company-names`,`/sector` intentionally NOT ported — no caller.)
- **`/api/tickers/:symbol` + `/api/rfr`** — new `TickersController` aliasing onto the existing `MarketDataService` (Yahoo→Massive seam already shipped at `/market/*`). This was the documented 08-05 Rule-3 deviation; aliasing it makes Generate Portfolio fetch live prices end-to-end and clears the last 404.

All wired via a new `MonitorRestModule` (imported into `AppModule`), all controllers class-level `@Roles('devops')`. `pnpm --filter api build` clean; suite **158 pass / 2 skip** (was 149/2; +9 new `monitor-compute.spec.ts` parity specs). Auth gate verified: no-token → 401, cardholder → 403, devops → 200.

**Live monitor re-verification (chrome-devtools):** correlation heatmap (Setup), SBLOC-util + sensitivity table (Analytics), Saved Portfolios (lists empty, no "Could not reach the backend"), and **Generate Portfolio (completes to preview with live Yahoo prices — no longer hangs)** all work; console shows **no errors/warnings/404s**. The `onGenerate` no-try/catch hang is moot now that the routes resolve.

**Net:** the dev/ops monitor's reused-simulator surface is back to true zero-regression against NestJS. The 08-05/08-11 "/api/sim|risk|analytics preserved verbatim" wording was inaccurate (only `/api/sim/*` had been ported); this work makes it accurate for analytics/portfolios/generation/tickers/rfr. (`/api/risk/var`+`/credit` remain unported — they have NO frontend consumer, so they are intentionally out of scope.)

---

#### Original finding (for the record) — 08-05 ported ONLY `/api/sim/*`; the other 5 Express route families 404'd on NestJS
The Express engine (`backend/src/routes/index.js`) mounts **6** families under `/api`: `sim`, `tickers`, `rfr`, `portfolios` (saved CRUD), `portfolio` (generation/reference), `risk`, `analytics`. 08-05 ported the sim control surface only; 08-11 repointed base-URL only. Every other family returns **404** on the NestJS API (probed directly + observed live in the monitor). The 08-05/08-11 "/api/sim|**risk**|**analytics** preserved verbatim" + "zero-regression over every pre-existing simulator card/feature" claim is therefore **inaccurate** — those POST families were never ported. Impact on the reused simulator:

| Family | Routes | Frontend feature | Live impact |
|---|---|---|---|
| `/api/analytics/*` | sbloc-util, concentration, correlation, perf-metrics, rolling-metrics, sens-table, var-term-scaling (7 POST) | Analytics tab: correlation heatmap, sensitivity table; dashboard SBLOC-util card; rolling/term analytics | **Broken** — fires repeatedly (×106 console 404s during a run); `computeCorrHeatmapDataRemote failed`. *Live* concentration/VaR via SSE listeners still work; only the on-demand/paused-state recompute POSTs 404. |
| `/api/portfolios` | GET/POST/PUT/DELETE (4) | Save / Manage / Edit Saved Portfolios | **Broken — degrades gracefully** ("Could not reach the backend. Saved portfolios are unavailable."), no crash. |
| `/api/portfolio/*` | library, sectors, company-names, sector/:ticker, generate-tickers, generate-weights | "Generate Portfolio" randomizer + reference data | **Broken.** (QUICK-LOAD sample portfolios are frontend-static → still work.) Note: NestJS *does* mount `/portfolio` (no `/api`), but that's the **cardholder Plaid controller** — a different surface. |
| `/api/risk/var`, `/api/risk/credit` | 2 POST | On-demand stateless risk recompute | **Broken.** Live risk via SSE works. |
| `/api/tickers/:symbol`, `/api/rfr` | GET | Market-data + risk-free-rate | **Broken — but already DOCUMENTED** as an 08-05 Rule-3 deviation, non-fatal (engine defaults: equicorrelation + rfr 0.05). The sim ran fine on seed prices. |

### Refined severity (deeper per-consumer investigation, 2026-05-29)
Tracing every broken route to its actual frontend consumer + degradation behavior collapses the headline "5 families / 20 routes" into a much smaller real surface:

**A. ZERO user impact — no live consumer at all:**
- `/api/risk/var`, `/api/risk/credit` — **no frontend client calls these.** They were stateless Phase-A "partial survivor" port slices; live risk flows through the SSE listeners (which work). Absence is invisible.
- `/api/portfolio/library`, `/sectors`, `/company-names`, `/sector/:ticker` — the `fetchLibrary`/`fetchSectors`/`fetchCompanyNames`/`fetchSectorForTicker` helpers are **defined but never imported/called.** QUICK-LOAD presets + the Generate modal both read *static* data (`lib/portfolio/presets.js`, `GENERATION_POOL`). Confirmed live: QUICK-LOAD of "Tech Mega-Cap" worked despite `/portfolio/library` 404ing.

**B. Graceful degradation — `catch → null`, empty card, no crash:**
- `/api/analytics/correlation` → `CorrHeatmapCard` (Setup tab) — empty heatmap; **only this one is noisy** (fires on positions-change → the ×106 console 404s).
- `/api/analytics/sbloc-util` → `SBLOCUtilCard` (Analytics tab) — empty.
- `/api/analytics/sens-table` → `SensTableCard` (Analytics tab) — empty.
- `/api/portfolios` (saved CRUD) → Save/Manage/Edit Saved Portfolios — shows "Could not reach the backend. Saved portfolios are unavailable." (verified live).
- `/api/tickers/:symbol`, `/api/rfr` — already-documented 08-05 Rule-3 deviation; engine runs on defaults (equicorrelation + rfr 0.05); the Generate modal's `fetchTickerData` tolerates failures via `Promise.allSettled`.

**C. NON-graceful — the one genuinely broken interaction:**
- `/api/portfolio/generate-tickers` + `/generate-weights` → the **"Generate Portfolio" randomizer modal**. `GeneratePortfolioModal.onGenerate` has **no try/catch** around `await generateTickers(...)` (line 170), so a 404 leaves the modal **stuck on the "Fetching prices…" loading spinner** (unhandled rejection; whole-app does not crash). QUICK-LOAD + manual position entry are unaffected.

**Bottom line for the block/no-block call:** the real regression surface is **3 gracefully-empty analytics cards + a gracefully-unavailable saved-portfolios modal + one stuck "Generate Portfolio" modal**. The monitor's entire dev/ops purpose (overview / switcher / pipeline-health / reason-codes / activity-feed) and the core `/api/sim/*` lifecycle work with true zero-regression, and **nothing broken is on the investor-demo critical path** (cardholder credit-limit flow + monitor overview). The cheapest correctness stopgap (independent of the full port) is a try/catch in `onGenerate` so the randomizer fails to an error state instead of hanging. **Recommend: (1) add the `onGenerate` guard now (tiny), (2) file a follow-up todo to port `/api/analytics/{correlation,sbloc-util,sens-table}` + `/api/portfolios` + `/api/portfolio/generate-*` to NestJS (skip the dead `/api/risk/*` + reference fetchers, or delete those dead helpers), (3) correct the 08-05/08-11 "analytics preserved verbatim / zero-regression" SUMMARY wording.** Decision deferred to the user.

<!-- Subsequent waves append their deferred manual-verify items below as they complete. -->
