---
phase: 8
slug: mobile-app-live-integration
status: draft
nyquist_compliant: true
wave_0_complete: false
created: 2026-05-28
updated: 2026-05-28
---

# Phase 8 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.
> Derived from `08-RESEARCH.md` § Validation Architecture + the actual repo.
> Per-task map populated during planning (revision pass).

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework (backend)** | Jest `^29.7.0` + `ts-jest` + `supertest` `^7.0.0` (NestJS standard) [VERIFIED: apps/api/package.json] |
| **Framework (engine port-reference)** | Node `*.test.js` colocated in `4. Code/risk-engine/backend/src` (the parity-suite source) |
| **Framework (standalone frontends)** | `standard-card` + `risk-engine/frontend` use `pnpm build` (Vite) as the gate — no app-level unit runner configured this phase (Wave 0 gap noted, not adopted) |
| **Config file** | `apps/api` Jest config (NestJS default); engine parity harness = `apps/api/tools/parity-harness.mjs` |
| **Quick run command** | `pnpm --filter @23-street/api test -- <pattern>` (sub-30s, single module) |
| **Full suite command** | `pnpm --filter @23-street/api test` (+ `node apps/api/tools/parity-harness.mjs` for the parity gate) |
| **Standalone-app build gate** | `pnpm build` run INSIDE `4. Code/standard-app/standard-card` and `4. Code/risk-engine/frontend` (pnpm-only per CLAUDE.md; never npm/npx) |
| **Estimated runtime** | quick ~10–30s; full apps/api suite ~60–120s + parity harness ~5–15s; standalone `pnpm build` ~30–60s each |
| **Verify-command portability** | Verify commands must run under BOTH the Windows/PowerShell executor AND bash. File-existence/content gates use a cross-platform `node -e` check, NOT POSIX `test -f`/`[ -f ]`. (`grep -q` inside the Bash tool is acceptable; `test -f` is not — W4.) |

---

## Sampling Rate

- **After every task commit:** Run `pnpm --filter @23-street/api test -- <touched-module>` (≤30s); for standalone-frontend tasks run `pnpm build` in the app dir.
- **After every plan wave:** Run `pnpm --filter @23-street/api test` (full apps/api suite) + `node apps/api/tools/parity-harness.mjs`.
- **Before `/gsd-verify-work`:** Full suite green + parity gate (suite green + seed-output diff within tolerance + manual parity sign-off — 08-12) + both standalone `pnpm build`s clean.
- **Max feedback latency:** 30 seconds (quick per-task); 120 seconds (full wave-merge suite).

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Threat Ref | Secure Behavior | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|------------|-----------------|-----------|-------------------|-------------|--------|
| 8-01-01 | 01 | 0 | Req1 | T-08-01 | parity baseline committed for audit; listener-order spec asserts the order TRANSCRIBED from sim.js:204-222 (NOT a pre-stated risk→portfolio→analytics vs risk→analytics→portfolio constant — source is authority) | integration (scaffold) | `node apps/api/tools/parity-harness.mjs && pnpm --filter @23-street/api test -- listener-order` | ❌ W0 (creates) | ⬜ pending |
| 8-01-02 | 01 | 0 | Req5/6/11/13/14 | T-08-02 | RED scaffolds incl. ltv-present assert (W3) | integration/unit (scaffold) | `pnpm --filter @23-street/api test -- "risk-bus|bearer-guard|apr-flip|plaid-cancel|massive-adapter"` | ❌ W0 (creates) | ⬜ pending |
| 8-02-01 | 02 | 1 | Req4/Req5 | — | LTV surfaced through verdict | unit | `pnpm --filter @23-street/api test -- risk-engine.service` | ✅ extends `risk-compute.service.spec.ts` | ⬜ pending |
| 8-02-02 | 02 | 1 | Req4 | — | ltv column migration generated | migration | `grep -q 'ltv' apps/api/prisma/schema.prisma && ls apps/api/prisma/migrations/*add_ltv*` | ✅ schema/migration | ⬜ pending |
| 8-02-03 | 02 | 1 | Req4 | — | schema push to live DB (manual) | manual | MANUAL — apply Prisma push, confirm column live | n/a (DB) | ⬜ pending |
| 8-03-01 | 03 | 1 | Req11 | T-08-* (auth) | cardholder own-scope vs devops all-scope | integration (supertest) | `pnpm --filter @23-street/api test -- bearer-guard` | ❌→✅ via 8-01-02 | ⬜ pending |
| 8-03-02 | 03 | 1 | Req11 | T-08-* (auth/CORS) | global guard + CORS allowlist (V9) | integration | `pnpm --filter @23-street/api build && pnpm --filter @23-street/api test -- "bearer-guard|portfolio"` | ✅ | ⬜ pending |
| 8-04-01 | 04 | 1 | Req1 | — | sim core port (build clean) | build | `pnpm --filter @23-street/api build` | ✅ (ported src) | ⬜ pending |
| 8-04-02 | 04 | 1 | Req1 | — | listener attach order preserved EXACTLY as transcribed from sim.js:204-222 (do NOT assume the literal order — SPEC/CONTEXT/RESEARCH say risk→analytics→portfolio, PATTERNS claims a risk→portfolio→analytics reorder; source is authority, parity is the proof) + parity | integration | `pnpm --filter @23-street/api test -- listener-order && node apps/api/tools/parity-harness.mjs` | ✅ via 8-01-01 | ⬜ pending |
| 8-04-03 | 04 | 1 | Req1 | — | SimModule wired | build+unit | `pnpm --filter @23-street/api build && pnpm --filter @23-street/api test -- "listener-order|risk-compute"` | ✅ | ⬜ pending |
| 8-05-01 | 05 | 2 | Req1/9/10 | T-08-33 | REST control surface paths verbatim | build | `pnpm --filter @23-street/api build` | ✅ (ported controller) | ⬜ pending |
| 8-05-02 | 05 | 2 | Req9 | T-08-33 | SSE tick stream ported | build+unit | `pnpm --filter @23-street/api build && pnpm --filter @23-street/api test -- "listener-order|risk-compute"` | ✅ | ⬜ pending |
| 8-06-01 | 06 | 2 | Req6/Req7 | T-08-16/17/18 | NOTIFY emit, non-pooled LISTEN, bound params | integration | `pnpm --filter @23-street/api test -- risk-bus` | ❌→✅ via 8-01-02 | ⬜ pending |
| 8-06-02 | 06 | 2 | Req6/7/11 | T-08-15 | scoped SSE + own-scope read incl. ltv (W3) | integration | `pnpm --filter @23-street/api build && pnpm --filter @23-street/api test -- "risk-bus|bearer-guard"` | ✅ | ⬜ pending |
| 8-07-01 | 07 | 3a | Req14 | — | Massive capabilities MD (4 value dims) | doc-check (cross-platform node check — NO POSIX `test -f`, W4) | `node -e "...MASSIVE-CAPABILITIES.md exists, ≥40 lines, intraday/quotes+fundamentals+SLA+coverage+rate-limit+polygon+role present..."` | ❌ W (creates MD) | ⬜ pending |
| 8-07-02 | 07 | 3a | Req14 | — | risk-engine team role decision (gate) | manual decision | MANUAL — D-21 role gate | n/a | ⬜ pending |
| 8-08-02 | 08 | 4 (3b) | Req2/3/13 | T-08-21/25 | real Plaid Link, server-side exchange; context exposes itemId for D-06 manual refresh | build (standalone) | `pnpm build` in standard-card + grep `usePlaidLink`/`exchange-token` | ❌ (creates PlaidConnect) | ⬜ pending |
| 8-08-03 | 08 | 4 (3b) | Req4/5/7/12 + D-06 | T-08-22/23/24/26 | Authorization-header SSE (no query token, W4); generic denial; D-06 manual refresh affordance (POST /portfolio/refresh → invalidate verdict, 429-safe) | build (standalone) | `pnpm build` in standard-card + grep `fetchEventSource`/`Authorization` + `! grep token=` + grep `portfolio/refresh`/`invalidate` in VerdictRefresh.tsx | ❌ (creates useVerdict + VerdictRefresh) | ⬜ pending |
| 8-08-04 | 08 | 4 (3b) | Req2/3/4/5/7/12/13 + D-06 | T-08-21..26 | live ≤5s push + APR flip + D-06 manual refresh (+429) + header-auth + cancel/denial | manual | MANUAL — Task 4 walkthrough (incl. DevTools header check + manual-refresh + 429 step) | n/a | ⬜ pending |
| 8-09-01 | 09 | 4 | Req14 | — | Massive adapter → TickerPayload | unit | `pnpm --filter @23-street/api test -- massive-adapter` | ❌→✅ via 8-01-02 | ⬜ pending |
| 8-09-02 | 09 | 4 | Req14 | T-08-* (fallback) | graceful fallback + key-gated smoke | unit+smoke | `pnpm --filter @23-street/api build && pnpm --filter @23-street/api test -- "market-data|massive"` | ✅ | ⬜ pending |
| 8-10-01 | 10 | 3a | Req15/3/12 | T-08-29/30 | curated 4-state roster reuses real reject fixture | build | `grep ineligible/multi/accounts seed-roster.ts && pnpm --filter @23-street/api build` | ❌ (creates roster) | ⬜ pending |
| 8-10-02 | 10 | 3a | Req15 | T-08-28/31 | seed-roster + GET /dev/roster + reset, NODE_ENV-gated | build | `grep seed-roster/roster/reset dev.controller.ts && pnpm --filter @23-street/api build` | ❌ (extends controller) | ⬜ pending |
| 8-10-03 | 10 | 3a | Req3 | — | multi-account aggregation = sum across accounts (B1) | integration | `pnpm --filter @23-street/api test -- portfolio.integration` | ✅ extends `portfolio.integration.spec.ts` | ⬜ pending |
| 8-10-04 | 10 | 3a | Req15/3/12 | T-08-30 | 4 states resolve to expected verdict (manual) | manual | MANUAL — Task 4 verdict walkthrough | n/a | ⬜ pending |
| 8-11-01 | 11 | 5 | Req8/11 | T-08-31/33 | base-URL repoint only; whole monitor devops-gated | build (standalone) | `pnpm build` in risk-engine/frontend + grep `baseURL`/`devops` | ❌ (creates RoleGate) | ⬜ pending |
| 8-11-02 | 11 | 5 | Req8/9/10/14/D-19 | T-08-32/34 | overview via roster; per-account time-advance (D-19, W1); reason codes monitor-only | build (standalone) | `pnpm build` in risk-engine/frontend + grep `roster`/`speed`+`simulated`/`reason` | ❌ (creates components) | ⬜ pending |
| 8-11-03 | 11 | 5 | Req8/9/10/11/14 | T-08-31..34 | zero-regression + monitor functional + time-advance + role gate | manual | MANUAL — Task 3 regression + walkthrough | n/a | ⬜ pending |
| 8-12-01 | 12 | 6 | Req1 | — | full suite + parity report passed=true (cross-platform node JSON check, NO POSIX `test -f`, W4) | integration (gate) | `pnpm --filter @23-street/api test && node apps/api/tools/parity-harness.mjs && node -e "...assert parity-report.json passed===true..."` | ✅ (writes report) | ⬜ pending |
| 8-12-02 | 12 | 6 | Req1 | — | manual Express↔NestJS parity sign-off (attach order = whatever sim.js:204-222 shows; do not assume) | manual | MANUAL — parity gate sign-off | n/a | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

*Wave labels: 08-10 = 3a (seed) precedes 08-08 = 3b (live UI); 08-07/08-09 also Wave 3/4 on the Massive track (non-conflicting files). See B3 sequencing note in 08-08 / 08-10 objectives.*

---

## Wave 0 Requirements

(From 08-01 — the RED scaffolds every downstream task turns GREEN.)

- [ ] **Parity harness** (`apps/api/tools/parity-harness.mjs` + `parity-baseline.json`) — fixed seed portfolios through the engine, diff outputs within `1e-6` tolerance (the SPEC parity gate). Reuses `tools/beta6-portfolio-fixtures.mjs`. [8-01-01]
- [ ] **Listener-order regression** ported into the NestJS suite (`listener-order.spec.ts`). The assertion is DERIVED from the order transcribed from `4. Code/risk-engine/backend/src/routes/sim.js:204-222` — do NOT hard-code risk→portfolio→analytics vs risk→analytics→portfolio (SPEC/CONTEXT/RESEARCH and PATTERNS disagree on the literal order; the Express source is the only authority, parity is the proof). The invariant mirrors the Express anchor `risk/listeners.test.js` (risk's riskLog write before portfolio's portLog commit). [8-01-01]
- [ ] **risk-bus / NOTIFY integration spec** (`risk-bus.spec.ts`) — insert → assert NOTIFY payload + REST-read latest **incl. ltv presence** (W3: non-null number for connected, null for unconnected). [8-01-02]
- [ ] **Auth-guard spec** (`bearer-guard.spec.ts`) — cardholder own-scope vs devops all-scope. [8-01-02]
- [ ] **APR-flip spec** (`apr-flip.spec.ts`) — unconnected → link → re-assess → 12%; asserts `ltv`. [8-01-02]
- [ ] **Plaid cancel/error spec** (`plaid-cancel.spec.ts`) — no orphaned token / partial verdict row. [8-01-02]
- [ ] **Massive adapter spec** (`massive-adapter.spec.ts`) — TickerPayload shape; key-gated live smoke. [8-01-02]

*Not a Wave 0 creation (existing file, extended later):* Req3 multi-account aggregation lives in the existing `apps/api/src/portfolio/__tests__/portfolio.integration.spec.ts` and is extended by **8-10-03** (B1) — tracked here so it is not lost between Wave 0 and 08-10.

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Express→NestJS parity sign-off | Req1 / engine-lift | seed-output diff within tolerance needs human judgment on the tolerance band | Run `pnpm --filter @23-street/api test` + `node apps/api/tools/parity-harness.mjs`; confirm `parity-report.json` `passed:true` AND eyeball the per-field diff report is within the agreed `1e-6` band; confirm the attach order matches sim.js:204-222 EXACTLY (do not assume the literal order); sign off (08-12 Task 2). |
| Live ~5s verdict push (no reload) | Req7 | real-time UX timing | Start NestJS (`DEMO_BEARER_TOKENS`/`DEMO_CORS_ORIGINS`/Plaid Sandbox keys) + standard-card; sign in as a seeded UNCONNECTED user; complete the real Plaid Sandbox Link; observe the verdict {limit, LTV, APR} appear within ~5s with NO reload (08-08 Task 4 steps 2–4). |
| D-06 manual refresh (tap-to-refresh) | D-06 / Req7 | UX timing + server-throttle behavior | On a connected user's Card screen, tap the refresh control; confirm it calls `POST /portfolio/refresh` (Network tab) → re-assess → verdict re-reads (values update / SSE push) with no reload; tap again immediately → confirm the 1-per-4h throttle returns 429 and the app shows a non-crashing "try again shortly" state (08-08 Task 4 step 5). |
| SSE auth via Authorization header (W4) | Req7 / ASVS V3 | network-layer inspection | In DevTools → Network, confirm the `/risk/stream` request carries `Authorization: Bearer …` and the URL has NO `token=` query param (08-08 Task 4 step 6). |
| APR tier flip ~30% → ~12% | Req5 | visual/UX confirmation | On connect, confirm the displayed APR flips ~30%→~12% live (08-08 Task 4 step 4). |
| Per-account day-advance mode (D-19) | D-19 / Req9 | sim cadence is observed over time | In the monitor, for a selected account toggle simulated-time vs real-time and change speed; confirm the tick cadence reschedules and the setting is per-account (08-11 Task 3 step 5). |
| Monitor zero-regression pass | Req8 | every pre-existing simulator feature must be exercised | Exercise every pre-existing simulator card/feature (session lifecycle, params, orders, risklog, tick stream/charts) and confirm none broke after the base-URL repoint (08-11 Task 3 step 2). |
| 4-state seed verdict resolution | Req15/3/12 | Plaid custom-Sandbox compositions need live validation against the classifier | `POST /dev/seed-roster`; confirm each state (connected ~12% / unconnected ~30% / ineligible→generic denial / multi-account aggregated) resolves as intended; confirm `GET /dev/roster` enumerates; `POST /dev/reset` works (08-10 Task 4). |

---

## Validation Sign-Off

- [x] All tasks have `<automated>` verify or Wave 0 dependencies or a justified manual entry
- [x] Sampling continuity: no 3 consecutive tasks without automated/manual verify
- [x] Wave 0 covers all MISSING references (parity, bus, auth, apr-flip, plaid-cancel, massive)
- [x] No watch-mode flags in any command
- [x] Verify commands are cross-platform (no POSIX `test -f`; file/content gates use `node -e`) — W4
- [x] D-06 all three re-assess triggers covered: connect (08-08 Task 2), webhook (existing backend), manual refresh (08-08 Task 3 VerdictRefresh) — W2
- [x] Listener-order assertions defer to the transcribed sim.js:204-222 source order (no baked-in constant) — W3
- [x] Feedback latency < 30s (quick) / < 120s (full wave-merge)
- [x] `nyquist_compliant: true` set in frontmatter
- [ ] `wave_0_complete` — stays false until 08-01 executes and the scaffolds land

**Approval:** pending (map populated 2026-05-28 during revision; W2/W3/W4 warnings resolved this pass; wave_0_complete on 08-01 execution)
</content>
