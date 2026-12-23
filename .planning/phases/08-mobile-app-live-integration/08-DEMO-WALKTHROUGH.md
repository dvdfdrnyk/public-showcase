---
title: Phase 8 — Demo Walkthrough (showcase guide)
phase: 08-mobile-app-live-integration
created: 2026-05-29
audience: presenter (investor demo / internal showcase)
---

# Phase 8 Demo Walkthrough

**What Phase 8 delivers:** it ties the previously-separate pieces into one cohesive,
live system. A cardholder connects a real brokerage via **Plaid Link (Sandbox)** →
the **Risk Engine (NestJS API)** ingests holdings, computes a verdict (credit
limit / LTV / APR tier), persists it, and **pushes it live over SSE** (DB-as-bus:
`NOTIFY` on write → scoped stream). Two consumers surface that verdict:

1. **Cardholder app** (`standard-card`) — the per-user product experience.
2. **Dev/ops monitor** (the repurposed risk-engine simulator) — cross-portfolio
   oversight, role-gated to devops.

Everything is authenticated (bearer + role: cardholder vs devops) and runs against
a curated **9-user demo roster** (4 logical states). The cardholder app fronts that roster with a
**demo account picker** (a "sign-in-as" login panel) so you can switch which
seeded user you're viewing in-app — see **§A0**.

> **Naming for any external audience:** the entity is **23 Street**, the product/app
> is **Standard**. Avoid the "23-street" codename in anything shown on screen.

---

## 0. Prerequisites & stack startup

You need 4 things running. Open 3 terminals (DB is a container).

| Service | Port | Purpose |
|---|---|---|
| Postgres (`23-street-db` container) | 5432 | durable substrate (verdicts, holdings, roster) |
| NestJS API | 8080 | risk engine + Plaid + auth + SSE bus |
| Cardholder app (`standard-card`) | 5173 | the product |
| Dev/ops monitor | 8000 | cross-portfolio monitor (devops) |

```bash
# 1. DB (usually already up; persists seeded data in its volume)
docker compose up -d db
#    DATABASE_URL=postgresql://user:password@localhost:5432/dbname?connection_limit=5

# 2. API (loads ../../.env: DEMO_BEARER_TOKENS, DEMO_CORS_ORIGINS,
#    DEV_ENDPOINTS_ENABLED=true, Plaid sandbox keys)
pnpm --filter api start:dev          # → http://localhost:8080

# 3. Seed (or RESET to a clean state) the 9-user demo roster
curl -X POST http://localhost:8080/dev/reset \
  -H "Authorization: Bearer demo-token-devops" -H "Content-Type: application/json" -d '{}'
#    → {"reset":true,"usersReseeded":9,...}

# 4. Cardholder app (starts signed in as the UNCONNECTED user so the connect flow has somewhere to go)
cd "4. Code/standard-app/standard-card" && pnpm dev      # → http://localhost:5173

# 5. Dev/ops monitor (RoleGate auto-unlocks via VITE_DEVOPS_BEARER_TOKEN=demo-token-devops)
cd "4. Code/risk-engine/frontend" && pnpm dev            # → http://localhost:8000
```

> **Warm the verdicts (optional but recommended before showing the monitor):** a
> snapshot is created the first time a user is assessed. To pre-populate the
> monitor's overview, hit each connected user's summary once:
> ```bash
> for s in eligible-low eligible-med eligible-high eligible-critical ineligible multi-account unconnected unconnected-eligible-1 unconnected-eligible-2; do
>   curl -s -o /dev/null "http://localhost:8080/portfolio/summary" -H "Authorization: Bearer demo-token-$s"; done
> ```

---

## 1. The demo roster (states & credentials)

`GET /dev/roster` (devops) returns all nine. Each cardholder state has its own
bearer token (`demo-token-<state>`); the monitor uses `demo-token-devops`.

| User (userId) | Bearer token | State | Verdict shown |
|---|---|---|---|
| demo-eligible-low | `demo-token-eligible-low` | eligible, connected | **$15,778**, LTV 30%, **APR 12%** |
| demo-eligible-med | `demo-token-eligible-med` | eligible, connected | $25,000 (capped), 30%, 12% |
| demo-eligible-high | `demo-token-eligible-high` | eligible, connected | $25,000, 30%, 12% |
| demo-eligible-critical | `demo-token-eligible-critical` | eligible, connected | $25,000, 30%, 12% |
| demo-unconnected | `demo-token-unconnected` | not connected (primary) | $1,500, —, **APR 30%** |
| demo-unconnected-eligible-1 | `demo-token-unconnected-eligible-1` | not connected (eligible prospect) | $1,500, —, **APR 30%** |
| demo-unconnected-eligible-2 | `demo-token-unconnected-eligible-2` | not connected (eligible prospect) | $1,500, —, **APR 30%** |
| demo-ineligible | `demo-token-ineligible` | ineligible fixture | $1,000, — (see caveat §5) |
| demo-multi-account | `demo-token-multi-account` | 2 brokerages aggregated | $25,000, 35%, 12% (5 holdings = 2+3) |
| — (monitor) | `demo-token-devops` | devops | sees ALL of the above |

> **⚠️ Credit values updated (commit `a32f0f9`):** the upper credit cap was
> **REMOVED entirely** — `clampCreditLimit` is now floor-only ($1k floor) — so
> connected verdicts show their **real engine credit** (e.g. eligible-med ~**$58k**,
> not the old "$25,000 (capped)"). The "$25,000 (capped)" figures in the table
> above are pre-removal — expect the real engine numbers on med/high/critical/multi.
> Eligible-Low (~$16k) is unchanged; the 35% LTV ceiling is unchanged.

---

## Part A — Cardholder app (the headline flow)  → http://localhost:5173

The app opens on a **demo account picker** (`/`) listing all 9 roster users — pick
one to "sign in as" that user. The selection is persisted (localStorage) and the
app reloads into the dashboard under that user's token; **Settings → Sign Out**
clears it and returns to the picker. (No `.env` editing / restart needed — the
build-time `VITE_DEMO_BEARER_TOKEN`/`VITE_DEMO_USER_ID` are now just the fallback.)

### A0 — Demo account picker (the login) ⭐ NEW
A demo-only "sign-in-as" panel — the cardholder app holds one bearer token at a
time, and this lets you switch which seeded user you're viewing **in-app**, with
no `.env` edit + restart.
1. Open **http://localhost:5173** → the picker panel: **"Demo · choose an account"**
   with all 9 roster users (label · `userId` · connection dot · expected verdict
   hint — mirrors the dev/ops monitor overview).
2. **Point out:** click any account → it persists the selection and reloads
   **signed in as that user** (the dashboard/card/verdict all reflect that user).
   The currently-selected account is marked **"current"** on the picker.
3. **Sign out loop:** from any screen go to **Settings → Sign Out** → the token is
   cleared and you're returned to this picker to choose another account.
4. **Talking point:** this is the fast way to walk an audience through every state
   (connected tiers / unconnected / ineligible / multi-account) back-to-back —
   each of the steps below is just "pick that account from A0."

> Implementation: `src/pages/SignIn.tsx` (picker) + `src/lib/demoAccounts.ts`
> (the hard-coded roster) + `src/lib/apiConfig.ts` (`setActiveAccount` /
> `clearActiveAccount`, localStorage-persisted; selecting full-reloads so React
> Query / linked-accounts / the verdict SSE refetch under the new token).

### A1 — Unconnected state (the "before")
1. Open **http://localhost:5173** → on the picker, choose **Unconnected — Eligible (Primary)**
   (`demo-unconnected`) → lands on **Dashboard / Card**.
2. **Point out:** Credit line **$1,500**, **APR ~30%**, and the prompt
   **"Connect a brokerage to drop your APR from ~30% to ~12%"** (D-05).
3. **Point out:** there's *no* manual-refresh control yet (nothing linked).

> **Three unconnected accounts** are seeded — **Unconnected — Eligible (Primary)**,
> **Unconnected — Eligible (1)**, and **Unconnected — Eligible (2)** — so you can run the §A2 connect flow on a fresh
> account each time without a `/dev/reset` between runs (once an account connects it's
> consumed for that session; switch to the next via Sign Out → picker).

> DevTools → Network: the app is calling the **live API** — `/portfolio/accounts`,
> `/risk/:userId`, and an open `/risk/stream` SSE (Authorization in the **header**,
> never a `?token=` query param — T-08-23). This is real, not mock.

### A2 — Real Plaid Sandbox connect → live verdict (the money shot)
1. Click **Connect** (the connect prompt on Card/Dashboard, or the **Invest** tab →
   Connect dialog). The **real Plaid Link** UI opens.
2. Choose **First Platypus Bank** (credential flow — simplest; OAuth institutions
   like Schwab open a popup, fine for a human but skip for a clean demo).
3. Credentials: username **`user_good`**, password **`pass_good`**.
   - If a Chrome "password found in a data breach" bubble appears, press **Esc**.
4. MFA code: **`1234`** → select an investment account (IRA/401k) → grant consent.
5. **Watch:** the app auto-navigates to the **Card** screen (D-03), and within ~5s
   the verdict appears **with no page reload** — credit line jumps **$1,500 → $25,000**,
   utilization drops, and **APR flips ~30% → ~12%** (Req 5/7).
   - This is the SSE push: `exchange-token` → engine re-assess → `NOTIFY` → the
     app's `/risk/stream` subscription invalidates the `/risk/:userId` read.

### A3 — Manual refresh (D-06, the third assess trigger)
1. On the **Card** screen, tap **Refresh** (visible only once connected).
2. DevTools → Network: a **`POST /portfolio/refresh`** fires → the verdict re-reads.
3. Tap **Refresh again immediately** → a friendly **"try again shortly"** state
   (the 1-per-4h **429** cooldown) — no crash, no leaked internals.

### A4 — Cancel / retry (Req 13)
1. Tap **Connect** again, then **close / cancel** the Plaid Link mid-flow.
2. **Point out:** you return to the pre-connect state with a **retry** affordance —
   no crash, no half-applied verdict. (Backend proof: the exchange is transactional;
   a cancelled/failed exchange leaves **0** rows — `plaid-cancel.spec.ts`.)

### A5 — Denial state (generic, Req 12)
1. **Sign Out** (Settings) → pick **Ineligible (generic denial)** from the picker —
   or show it from the monitor (§B3, where the *reasons* are visible).
2. **Point out:** the cardholder sees **one generic "access denied"** message —
   **no rule detail, no reason codes** (those are stripped server-side for
   cardholders and only shown to devops).
   - ⚠️ See **§5 caveat**: with the current sandbox fixture this user resolves to a
     placeholder verdict rather than a hard denial — talk to it as a known follow-up.

### A6 — Other states (in-app account switch)
**Settings → Sign Out** → pick another account from the picker (no restart):
- **Connected tiers** (`eligible-low/med/high/critical`) — credit = the real engine output (no upper cap).
- **Multi-account** (`multi-account`) — one verdict over **2 aggregated brokerages**
  (5 holdings = 2 + 3), LTV 35%.

---

## Part B — Dev/ops monitor  → http://localhost:8000

The same risk engine, seen from the operator side. The **entire** app is
devops-gated.

### B1 — RoleGate (the auth boundary)
1. Open **http://localhost:8000** → it **auto-unlocks** (the env devops token
   resolves) and the header reads **"7 portfolios · devops scope"**.
2. **Point out the boundary:** a cardholder/absent token gets a denial shell with
   **no monitor content** — the server-side `@Roles('devops')` is the real gate
   (a cardholder token returns **403**; show it via curl in §C1 if asked).

### B2 — Cross-portfolio overview
1. Top panel: **every** roster user in one table — verdict, **credit limit**,
   **LTV**, **APR**, connection status, last-updated.
2. **Point out:** these match the cardholder app exactly (same engine, same DB) —
   the operator sees the whole book at a glance.

### B3 — Switcher drill-in → pipeline health + reason codes
1. **Click a row** (e.g. **Ineligible (generic denial)**). The lower panels scope to
   that user.
2. **Pipeline health:** Plaid connection · holdings ingested · engine compute ·
   eligibility · assessment staleness · NOTIFY/push — the per-stage diagnostics.
3. **Eligibility reason codes (dev/ops only):** the *why* behind the verdict
   (e.g. `holding_excluded_no_ticker`, `coverage_below_80pct`,
   `engine_fallback_placeholder`). **This is the contrast with the cardholder app** —
   the operator sees the rationale the cardholder never does (Req 12 / D-14).

### B4 — Drive an account's live sim from the engine panel (Chart Stage 3) ⭐ NEW
> Replaces the old per-account "Day advancement" toggle. The operator now drives
> an account's cardholder-streaming sim through the FULL rich engine panel.
1. With a connected account selected, click **Import portfolio → Simulation** — its
   REAL holdings load into the engine **Setup** form (positions + the account name).
2. Tune anything (Model **Speed**, per-ticker drift/vol, **Jump-Diffusion**), then
   **RUN** (header **▶ Run** or the Setup RUN). The import control reads
   **"● Streaming live to {account}"**.
3. **The money shot:** open that same account in the **cardholder app** (§A) — the
   chart's **teal forward region + value/credit/LTV drift live**, driven by *this*
   engine sim. **1D** shows a real **intraday curve** (sub-day points); the status
   bar **fast-forwards the sim date**. **Pause/Reset** on the monitor; edits (Speed,
   Order-Entry buy/close live; per-ticker/Model/Jump params on **Reset→Run**) flow
   straight to the cardholder.
4. **Point out:** operator + cardholder see the **same sim** — one control surface,
   via the Adopt+Attach binding (`POST /dev/sim-live/attach`). Intraday 1D density is
   a one-line `INTRADAY_GRANULARITY` config ('30min'|'1h'|'4h'|'12h') in the backend.

### B5 — Live activity feed (the bus, visualized)
1. Bottom of the monitor panel: **Activity feed → "risk stream connected"**
   (`/risk/stream`, header-authenticated SSE).
2. **Tie it together:** trigger a cardholder connect/refresh (Part A) and watch the
   feed react — the same DB-as-bus push that drives the cardholder app drives the
   operator view.

### B6 — The full reused simulator (zero-regression + restored features)
Below the monitor panel is the **entire original risk simulator**, repointed at the
NestJS engine by a base-URL change only:
1. **Setup tab → QUICK LOAD → "1. Tech Mega-Cap" → Overwrite Portfolio** → positions load.
2. **RUN SIMULATION** (or banner **▶ Run**) → live ticks stream (`/api/sim/:id/stream`);
   **Pause**, **Reset** (confirm) all work.
3. **Analytics tab:** the **correlation heatmap**, **SBLOC-util** and **sensitivity**
   cards populate (these are the `/api/analytics/*` routes restored in 08-11).
4. **Setup → Generate Portfolio** → pick sectors → **Generate** → it fetches **live
   Yahoo prices** and produces a randomized portfolio preview (the previously-broken
   `/api/portfolio/generate-*` + `/api/tickers`, now working).
5. **Setup → Manage Saved Portfolios** / **Save Portfolio** → saved-portfolio CRUD
   (`/api/portfolios`), persists to the API.

> Talking point: 08-11's manual sweep caught that only `/api/sim/*` had been ported;
> the analytics / saved-portfolio / generation / market-data route families were
> restored on NestJS so the operator tool has **true zero-regression** against the
> original simulator. Console is clean (no 404s).

---

## Part C — Backend showcase (optional, for a technical audience)

### C1 — Auth + role gate
```bash
curl -s -o /dev/null -w "%{http_code}\n"  http://localhost:8080/api/portfolios                                   # 401 (no token)
curl -s -o /dev/null -w "%{http_code}\n"  http://localhost:8080/api/portfolios -H "Authorization: Bearer demo-token-unconnected"  # 403 (cardholder)
curl -s -o /dev/null -w "%{http_code}\n"  http://localhost:8080/api/portfolios -H "Authorization: Bearer demo-token-devops"       # 200 (devops)
```
Cardholder own-scope: `GET /risk/demo-eligible-low` with another cardholder's token → **403**; with its own or a devops token → **200**.

### C2 — Seed / reset / roster
```bash
curl -X POST http://localhost:8080/dev/reset       -H "Authorization: Bearer demo-token-devops" -d '{}'   # clean states
curl       http://localhost:8080/dev/roster        -H "Authorization: Bearer demo-token-devops"           # the 7 states
```

### C3 — DB-as-bus, live (the push)
In one terminal, open the devops stream; in another, trigger an assess and watch the event arrive:
```bash
# terminal 1 — subscribe (devops sees all userIds)
curl -N http://localhost:8080/risk/stream -H "Authorization: Bearer demo-token-devops"
# terminal 2 — cause a verdict write
curl -s -o /dev/null http://localhost:8080/portfolio/summary -H "Authorization: Bearer demo-token-eligible-low"
#   → terminal 1 prints a risk_updated event for demo-eligible-low
```

### C4 — Parity gate (Express ↔ NestJS) — this is the **08-12** sign-off artifact
```bash
node apps/api/tools/parity-harness.mjs          # → passed: true
cat  apps/api/tools/parity-report.json          # {passed:true, tolerance:1e-6, presets:4, diffs:[], ...}
```
`diffs: []` = the NestJS engine reproduces the Express engine **exactly** (within
1e-6, never exercised) across the seed presets.

### C5 — Market-data fallback (Yahoo → Massive)
```bash
curl -s "http://localhost:8080/api/tickers/AAPL?range=2y" -H "Authorization: Bearer demo-token-devops" | head -c 200
#   live Yahoo TickerPayload {drift, vol, lastClose, logReturns, ...}; Massive is the
#   supplement-fallback (only on Yahoo failure, key-gated; the demo never depends on it).
```

---

## 4. Suggested 5-minute demo arc

1. **(30s)** Frame it: portfolio-backed Visa; the limit moves with net worth.
2. **(90s)** Cardholder **unconnected → Plaid connect → live verdict** ($1.5k→$25k,
   APR 30%→12%, no reload) — **Part A1–A2**. This is the headline.
3. **(45s)** **Refresh** + **cancel/retry** robustness — A3–A4.
4. **(90s)** Flip to the **monitor**: whole-book overview, drill into a portfolio,
   show **pipeline health + reason codes** (the operator sees the *why*) — B1–B3.
5. **(45s)** Tie the bus together: trigger a cardholder refresh, watch the monitor's
   **activity feed** react live — B5.
6. **(30s, technical)** `parity-report.json` `diffs: []` — the engine lift is exact — C4.

---

## 5. Caveats / honest talking points

- **`demo-ineligible` doesn't hard-deny through the live pipeline (known gap).** The
  ineligible fixture is a naked-short-call option with **no market-data ticker**, so
  the engine *excludes it as unpriceable* (`engine_fallback_placeholder`) instead of
  the Phase-5.1 eligibility gate hard-rejecting it → it shows a $1,000 placeholder,
  not a true denial. The monitor's reason codes (§B3) **correctly diagnose** this.
  Fix is the eligibility-gate ↔ assess wiring (future). For a clean denial demo,
  lean on the **generic-denial UI** message rather than this specific user's number.
- **Plaid Sandbox holdings carry no tickers** → connected verdicts fall to a $25k
  placeholder with `ltv=null` (the dashboard's "Average LTV 60%" is a cosmetic
  mock-derived display when engine `ltv` is null). Real brokerage data carries
  tickers; this is a sandbox artifact, not a bug.
- **OAuth institutions (Schwab, etc.) use a popup.** Works for a human; for a
  scripted/recorded demo prefer **First Platypus Bank** (credential flow). A true
  human OAuth connect end-to-end additionally needs redirect-mode activation
  (register a redirect URI in the Plaid dashboard + set `PLAID_REDIRECT_URI`; the
  code is in place and dormant — commit `3caa0e9`).
- **`POST /portfolio/refresh` 500s for the *seeded* synthetic users** (they have no
  real Plaid access token). Run the **D-06 refresh** demo (§A3) on a **real
  Sandbox-connected** user (i.e. after doing the §A2 connect), not on a seeded user.
- **Run `phase.complete` only after the manual sweep signs off** — 08-10 (eyeball the
  4 demo states) + 08-12 (parity sign-off) are the remaining human checks.
