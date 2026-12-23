# Massive Capabilities — Risk-Engine Input MD (D-21 / D-22)

**Produced:** 2026-05-29 (Phase 8, plan 08-07 — Wave 3a blocking gate)
**Purpose:** The readable input the risk-engine team uses to decide Massive's role in the market-data layer (the deferred D-21 question). This MD **does NOT pre-decide the role** — it lays out findings + options; the human checkpoint (Task 2) selects.
**Confidence:** **MEDIUM.** `https://massive.com/docs` is JS-rendered and not server-readable, and no `MASSIVE_API_KEY` was present in env at write time (no live probe was run). Findings below are sourced from `08-RESEARCH.md` (preliminary Massive findings, gathered via search + endpoint-shape inspection) and the repo's existing market-data service shape. **Every dimension below should be re-confirmed with a live key at adapter-build time (08-09)** — see "Confidence & confirmation" at the end (T-08-20).

---

## ⮕ LONG-TERM DIRECTION (added 2026-06-01) — Massive becomes the PERMANENT PRIMARY

> **The D-21 `supplement-fallback` decision below is the V1 demo decision, correct under the free-tier constraint — but it is NOT the end state.** Direction set 2026-06-01: once we pay for Massive, **Massive becomes the primary and sole market-data provider, and Yahoo Finance is fully retired.** Massive is the better provider for the live + historical data the risk engine needs at our intended scale.
>
> **Two completion states:**
> - **State 1 / v1 demo (CURRENT):** entirely functional with **Yahoo Finance primary**; Massive = supplement-fallback (the D-21 decision). We are on the **free tier**, so Yahoo must stay primary (5 req/min can't serve multi-position assessment in the ~5s budget; demo must not depend on Massive — Req 14).
> - **State 2 / v2 demo (TARGET):** entirely functional with **identical outputs**, but the **paid Massive API swapped in for Yahoo**, which is then **fully retired**. Massive covers **Stocks + ETFs** live first; **Options, Bonds, etc. migrate from Yahoo→Massive later.**
>
> **Trigger:** subscribe to a paid Massive tier **+** store the live `MASSIVE_API_KEY` in the root `.env` (provided in a Claude session) → that lifts the gate.
>
> **Migration plan (the "how"):** `.planning/todos/pending/2026-06-01-massive-primary-swap-v2.md`. Priority for v2 = maintain/expand ALL current functionality with **zero regression** (identical engine outputs from a different provider). The `replace-Yahoo` option called "excluded" below is **excluded for v1 only** — it is the **v2 target**.

---

## How Massive must plug in (repo ground truth)

The existing `MarketDataService.getTicker(symbol, range)` (`apps/api/src/market-data/market-data.service.ts`) returns a `TickerPayload`:

```
TickerPayload { drift, vol, lastClose, logReturns, adjClose, timestamps }
```

It builds that payload by (1) fetching daily bars, (2) extracting the close series, (3) running `computeReturns(closes)` to derive `{drift, vol, logReturns}`. Yahoo is the current primary feed (`yahoo-finance.service.ts`). **Any Massive adapter must produce the identical `TickerPayload`** so the engine consumes it unchanged — i.e. Massive only needs to yield a daily-close array; `computeReturns` does the rest. This is the literal "parse Massive into existing outputs" scope of Req 14 (no new Massive-derived outputs this phase).

---

## D-22 Dimension 1 — Real-time / intraday quotes

- **Offered?** Yes — Massive exposes a Polygon.io-style **aggregates (bars)** endpoint, `/v2/aggs/ticker/{ticker}/range/{multiplier}/{timespan}/{from}/{to}`, supporting intraday timespans (minute/hour) as well as daily. This covers both the daily-close series the engine needs today and finer intraday granularity if ever required.
- **Latency / delay?** The **free tier serves delayed data** (not real-time). Real-time / low-latency quotes are gated behind paid tiers (typical of Polygon-compatible vendors). For the Phase 8 demo the engine consumes **daily closes**, so delayed data is functionally acceptable — but real-time intraday quotes would require a paid tier.
- **Which tiers?** Delayed bars on free; real-time on paid (from ~$199/mo, see SLA below).
- **Engine fit:** The daily-bar `c` (close) field maps directly into `computeReturns(closes)` → identical `TickerPayload`. Intraday quotes are NOT needed for the current verdict math (drift/vol from daily log-returns).

## D-22 Dimension 2 — Fundamentals / reference data

- **Available?** Polygon-compatible APIs expose **reference data** (tickers/instruments metadata, exchanges) and **fundamentals** (financials) endpoints. Massive, being Polygon-API-compatible, is expected to surface the same family. **MEDIUM confidence** — the exact fundamentals field set and tier gating were NOT confirmed against live docs (JS-rendered) and should be probed with a key at 08-09.
- **Which fields?** Reference/instrument metadata is well-supported in the Polygon shape; detailed financials (income statement / balance-sheet line items) availability + tier is **unconfirmed**.
- **Engine fit (important scope note):** Phase 8 **parses Massive into EXISTING engine outputs only** — there is **no existing consumer for fundamentals** in the current verdict path (the engine wants drift/vol/lastClose, not P/E or financials). Routing Massive at fundamentals would therefore drift toward a NEW output, which is **out of scope** for Phase 8. This is the central tension in the "fundamentals-source" role option below.

## D-22 Dimension 3 — Reliability / SLA

- **Stated uptime / SLA:** No formal uptime SLA was confirmable from the JS-rendered docs (**MEDIUM/LOW confidence on a contractual SLA** — confirm with the vendor / live tier terms at 08-09).
- **Rate limits:** **Free tier = 5 requests / minute** (confirmed in 08-RESEARCH, Pitfall 5) **+ delayed data.** Paid tiers raise the limit substantially.
- **Pricing:** Paid plans **from ~$199/mo** (entry paid tier). Higher tiers add real-time data, higher rate limits, and presumably firmer support terms.
- **Support terms:** Not confirmed from docs; assume standard paid-tier support on $199+/mo plans (confirm at 08-09).

### ⚠ The 5 req/min constraint — why Massive is NOT viable as PRIMARY

The engine's `tryRunEngine` fetches a ticker **per holding**. A multi-position portfolio (e.g. 10 positions) issuing 10 fetches against a **5 req/min** free tier would be **throttled / 429'd**, serializing the fetches and **blowing the ~5s freshness budget** (Pitfall 5). Yahoo (the current primary, parallelized via `Promise.all` + a 5-min in-memory cache) keeps the budget. **Conclusion: on the free tier Massive cannot be the primary multi-position feed.** A paid tier would lift the rate limit, but the demo done-state must not depend on Massive (Req 14), so Massive stays supplemental regardless.

## D-22 Dimension 4 — Coverage (instruments / exchanges / history)

- **Exchanges / instruments:** **US exchanges + OTC + dark pools** (broad US equity coverage). Sufficient for the demo's US-equity portfolios.
- **History depth:** Daily history back to **2003** — more than enough for the engine's 1y/2y/5y `TickerRange` lookbacks (`VALID_RANGES = {1y,2y,5y}`).
- **Engine fit:** Coverage + history comfortably exceed what `getTicker` needs for any seed portfolio.

---

## Auth mechanism

- **Bearer token** via `Authorization: Bearer <key>` header (also accepts a Polygon-style `?apiKey=<key>` query param). The adapter would read the key from `process.env.MASSIVE_API_KEY` server-side only.
- **Security (T-08-19):** the API key is read from env exclusively — **never written into this MD, into logs, or into any committed artifact.** No live probe was run for this MD (no key in env).

## Polygon-API compatibility (confirmation)

Massive is **API-compatible with Polygon.io**:
- **Path match:** `/v2/aggs/ticker/{ticker}/range/{multiplier}/{timespan}/{from}/{to}` (Polygon aggregates path verbatim).
- **Schema match:** results carry `{o, h, l, c, v, vw, t, n}` (open/high/low/close/volume/vwap/timestamp/trade-count) — the Polygon bar schema.
- **Tooling:** an official `client-python` fork of Polygon's client exists, reinforcing drop-in compatibility.

**Consequence for the adapter:** a Massive adapter fetches daily bars, maps `results[].c` → a `closes: number[]` array, and feeds the **existing** `computeReturns(closes)` — producing a byte-shape-identical `TickerPayload`. No engine-math change is required. This is the cleanest possible integration: Massive becomes a second source behind the same `MarketDataService` interface, with graceful fallback (D-23: Yahoo → Massive → last-known cache, never crash the verdict).

---

## Role options for the risk-engine team (DECISION DEFERRED — do NOT pick here)

These options are surfaced for the human checkpoint (Task 2). All sit inside the locked constraints: Massive is **supplemental**, **Yahoo stays primary**, the **demo done-state must NOT depend on Massive**, and the 5 req/min free tier rules Massive out as primary for multi-position assessment within ~5s. New Massive-derived outputs are out of scope.

| Role option | Tradeoffs |
|-------------|-----------|
| **Supplement + fallback tier** (08-RESEARCH recommendation) | **Pros:** honors Yahoo-primary; graceful Yahoo→Massive→cache fallback (D-23); lowest risk to the ~5s budget; smallest adapter scope. **Cons:** Massive rarely exercised in the demo (only on Yahoo failure) — a smoke test is the main proof it works. |
| **Supplement, used specifically for fundamentals/reference data** | **Pros:** uses a dimension Yahoo is weaker on; non-critical-path. **Cons:** Phase 8 parses into EXISTING outputs only — fundamentals would need an existing consumer or it drifts toward a new output (out of scope). |
| **Wire the adapter + smoke test ONLY; defer any production routing** | **Pros:** satisfies Req 14 (reachable smoke + parses into existing outputs) with minimal commitment; matches "wired + smoke-tested" SPEC language exactly. **Cons:** Massive contributes nothing to live verdicts this phase (acceptable — non-critical-path by design). |

> A fourth option — **replace Yahoo as primary** — is excluded **for v1** by the locked constraints (5 req/min free tier + "demo must not depend on Massive" + Yahoo-primary). **As of 2026-06-01 this is the V2 TARGET** (paid tier retires the constraint): see the LONG-TERM DIRECTION banner above + `2026-06-01-massive-primary-swap-v2.md`.

**The role decision (which of the above) is the human checkpoint in Task 2 of plan 08-07.** It is NOT made in this document.

---

## Decision (D-21 gate, resolved)

**Resolved:** 2026-05-29 by the risk-engine team (human checkpoint, Task 2 of plan 08-07).

**Role selected: `supplement-fallback`** (the 08-RESEARCH recommendation).

The constraint plan **08-09** (the Massive adapter build, Wave 4) MUST honor:

1. **Yahoo stays PRIMARY** market-data feed.
2. **Massive is a SUPPLEMENTAL fallback** — a graceful **Yahoo → Massive → cache** fallback chain (D-23). Massive is exercised only on Yahoo failure.
3. **The demo done-state must NOT depend on Massive** — it is non-critical-path; the **smoke test** is its main proof it works (Req 14).
4. **Parse into the EXISTING `TickerPayload` outputs only** — Massive yields a daily-close array → the existing `computeReturns(closes)` → an identical `TickerPayload`. **No new Massive-derived outputs** this phase (Req 14).

The `fundamentals-source` and `defer-wiring` options were NOT selected; the `replace-Yahoo` option was excluded **for v1** by the locked constraints (5 req/min free tier + Yahoo-primary + demo-must-not-depend-on-Massive).

> **Superseded for the long term (2026-06-01):** `replace-Yahoo` IS the **v2 demo** end state — paid Massive becomes primary, Yahoo fully retired. The v1 `supplement-fallback` decision stands until the paid-tier trigger fires. See the LONG-TERM DIRECTION banner (top) + `.planning/todos/pending/2026-06-01-massive-primary-swap-v2.md`.

---

## Confidence & confirmation (T-08-20)

All findings above are **MEDIUM confidence**, derived from 08-RESEARCH (search + endpoint-shape inspection) because `massive.com/docs` is JS-rendered and unreadable server-side, and no live key was available at write time. **Action for 08-09 (adapter build):** with a live `MASSIVE_API_KEY`, confirm (1) the aggregates endpoint path + bar schema return as expected, (2) Bearer auth works, (3) the free-tier rate limit / delayed-data behavior, and (4) whether fundamentals/reference endpoints + fields exist at the chosen tier. Treat any divergence from this MD as a finding to fold back into the adapter, not as a blocker to the role decision (which is constrained to "supplemental, non-critical-path" regardless).
