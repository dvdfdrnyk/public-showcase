# Risk Engine — Latency Budget Decision Primer

> **Purpose:** This document explains Tier 3 Decision #2 for Phase 6 so that a non-specialist can make an informed choice before formal lock-in via `/gsd:discuss-phase 6`.
>
> **Status:** Tier 3 design decision — implementation is complete (Tier 1+2+4 shipped on `plaid-local-mvp`). The recommended option is a configuration + a small read-through helper, not new wiring. Phase 6 lock-in is blocked on confirming this and 4 other Tier 3 calls.

---

## What Is "Latency Budget" and Why Does It Matter?

When LendAPI's Decision Engine wants to underwrite or reprice a cardholder, it needs three pieces of data from 23-street:

1. `creditLimitRecommendation` (dollars)
2. `apr_tier` (`apr_tier_12` or `apr_tier_30`)
3. `reason_codes[]` (audit trail of how 23-street got there)

How LendAPI gets these data — and how fast they need to come back — is the **latency budget**. Two architectural patterns are possible:

- **Pull (per-decision call):** LendAPI calls 23-street's API in-flight during an underwriting decision; 23-street must respond before LendAPI times out.
- **Push:** 23-street writes data into LendAPI's "custom attributes" as a side effect of its own compute; LendAPI reads from its own store, no callback to 23-street.

Per `.planning/research/PLAID-LENDAPI-BOUNDARY.md` §3.1, the seam shape is fixed: three scalar attributes. But the **delivery mechanism** is open — that's the latency-budget question.

---

## Measured Performance of the Engine Today

The 2026-05-11 Tier 4 synthetic test ran the engine end-to-end with realistic inputs. Numbers:

| Phase | Time (warm cache) | Time (cold cache) |
|---|---|---|
| Plaid holdings already-persisted DB read | ~10–20ms | same |
| Yahoo per-symbol fetch | N/A (cache hit) | ~104ms first symbol; subsequent parallel | 
| Engine compute (parametric VaR + MC + histVaR + concentration + blendedCredit) | ~180–200ms | ~180–200ms |
| Total `RiskEngineService.assess()` | ~200ms | ~300ms (5 holdings) — ~400ms (20 holdings) |
| Persist `RiskAssessment` row | ~5ms | same |

Plus network: LendAPI → 23-street RTT realistically 50–100ms intra-AWS-region, 100–200ms cross-region.

**Cold-path P95 estimate for a 20-position portfolio:** ~500ms total. If LendAPI's timeout is 1 second, we're inside the budget but using most of it.

**Warm-path P95 estimate (cache hit):** ~150ms. Plenty of headroom.

---

## The Options

### Option A — Compute on Every Decision Engine Call

LendAPI calls 23-street → 23-street runs `RiskEngineService.assess()` synchronously → 23-street returns fresh result.

| Pros | Cons |
|---|---|
| Always-fresh data — no staleness possible | P95 may blow sub-500ms SLA on cache miss for large portfolios |
| Single code path — `assess()` is the only entry point | Burns Yahoo Finance quota on every LendAPI call (no batching) |
| | Doesn't scale if LendAPI polls (e.g., every-minute health check would 60× the engine load) |
| | Engine compute is non-trivial work (~200ms) on every read |

### Option B — Refactor-v1's 5-Minute Per-Symbol Yahoo Cache

`MarketDataService.getTicker()` already implements this — ported from refactor-v1. Cache hit = ~25ms, cache miss = ~104ms. Engine still runs on every call but skips the network on cached symbols.

| Pros | Cons |
|---|---|
| Cache hit means warm path on every call within 5 min | First call after cache expiry pays cold-fetch cost |
| Already implemented — we ported the cache | Engine logic (~200ms) still runs on every Decision Engine call |
| No code change needed | Doesn't help if LendAPI polls faster than the cache window |

### Option C — Read-Through to `RiskAssessment` Table (recommended)

LendAPI calls 23-street's read endpoint → 23-street returns the latest persisted `RiskAssessment` row from the DB. **No recompute on the hot path.** Recompute happens out-of-band per Decision #1's cadence (refresh-event + nightly cron).

| Pros | Cons |
|---|---|
| P95 < 100ms — just a Prisma `findFirst` + JSON serialization | Decision Engine sees data as old as the last recompute |
| Decouples Decision Engine latency from engine compute path | Per Decision #1, max staleness is ~24h on idle users; ~hours on active users |
| Scales to arbitrary LendAPI call frequency (poll-friendly) | Need to define "what does LendAPI see if the user has never been assessed?" (Cold-start path) |
| Engine compute load is bounded by user events + nightly cron, not by Decision Engine calls | Adds a tiny endpoint (`GET /risk/assessment/latest`) but no engine surface change |

### Option D — API Push (no per-decision call at all)

23-street pushes `creditLimitRecommendation` to LendAPI as a custom-attribute update whenever it changes. Decision Engine reads from its own store; never calls 23-street back.

| Pros | Cons |
|---|---|
| Eliminates latency budget entirely — 23-street is never on a decision's critical path | Requires LendAPI to support inbound webhook/push (open integration question) |
| LendAPI can underwrite even if 23-street is fully down | 23-street must detect "meaningful change" to avoid spamming pushes for noise |
| Lowest steady-state cost — only writes on actual change | Adds a publisher path; new code |
| | Failure modes (failed push, retries, dedup) need design |

---

## Why "Read-Through + Cache" Is the Right Default

LendAPI's published Decision Engine docs (per `.planning/research/VENDOR-STACK-SWAPS.md` §3.x and `PLAID-LENDAPI-BOUNDARY.md` §5 Q1) suggest a pull pattern — but the exact mechanism is unconfirmed. Until it is confirmed:

- **If LendAPI pulls** → Option C serves the pull. P95 < 100ms, no engine load. ✅
- **If LendAPI supports push** → Option C still works; we add Option D as an optimization later, the read-through endpoint becomes a fallback. ✅
- **If LendAPI demands fresh compute per call** → fall back to Option B (cache warmed by Decision #1's cadence). P95 ~300ms acceptable. ✅

In all three possible answers, Option C is at worst neutral. Option B is on-by-default regardless (already implemented in the port). Option D is upside if LendAPI supports push.

---

## Recommendation

**Adopt Option C (read-through) + keep Option B (cache) running.** Confirm LendAPI's actual call pattern during integration; if push is supported, layer Option D on top in Phase 6.5.

Concretely:

- Cache stays on (refactor-v1's 5-min per-symbol TTL, already shipped)
- New endpoint: `GET /internal/risk/last-assessment/:userId` returns the latest `RiskAssessment` row as JSON
- Phase 6.5 LendAPI integration wires the endpoint into LendAPI's Decision Engine pull URL
- Target SLA: **P95 < 100ms** for the read-through path; recompute stays async per Decision #1
- Cold-start (user never assessed): return `null` recommendation + `unconnected_30pct` apr_tier + reason code `assessment_pending` — LendAPI's Decision Engine handles default-tier behavior

---

## Code Hook (Where the Decision Lands)

| Surface | Today | After lock-in |
|---|---|---|
| Cache | `MarketDataCache<T>` (in-memory, async-swappable) — already shipped | No change. Acts as warm-up for Decision #1 recomputes. |
| `RiskEngineService.getLastAssessment(userId)` | Helper exists internally; not exposed | Wrap in a controller method `GET /internal/risk/last-assessment/:userId`; add Cognito-service-token auth guard for LendAPI's calling identity |
| `RiskComputeService` | Always runs on `assess()` | No change. Still the only entry point for recompute. |
| Persist behavior | `RiskAssessment` row written every `assess()` | No change |

Estimated implementation surface: 1 new controller method + 1 new auth guard for the LendAPI service token + 4-5 integration tests. ~3–4 hours including tests.

---

## Cross-Dependencies

- **Decision #1 (refresh cadence):** Option C is only viable because Decision #1 commits to event + nightly recomputes. If the cadence were event-only, Option C would serve stale data to inactive users. The cadence choice is the load-bearing prerequisite.
- **Decision #5 (degraded-Plaid):** when an Item is in `login_required` state, the read-through returns the last-good assessment for up to 7 days (per Decision #5 Option D) — the read-through endpoint doesn't care whether the underlying Item is healthy; that policy lives in the engine compute path.
- **Phase 6.5 wiring:** the new endpoint is consumed by the LendAPI integration phase; whoever plans Phase 6.5 owns the LendAPI-side configuration.
- **LendAPI integration question (Track A blocker #1):** confirms pull vs push pattern. Doesn't change the recommendation in this primer — Option C is robust to either outcome — but does decide whether we add Option D in Phase 6.5.

---

## What Could Make Us Revisit This Later

- **LendAPI requires sub-50ms P95:** if their Decision Engine has a tighter SLA than expected (unlikely, but possible if they batch-decision in tight underwriting loops), we may need to colocate the read-through endpoint with LendAPI infrastructure or pre-warm a CDN/edge cache. Option C's Prisma read is already ~10–20ms — additional shave would require architectural surgery.
- **LendAPI polls aggressively (sub-minute):** the read-through path doesn't care, but the `RiskAssessment` table read traffic grows. Mitigate with Redis cache layer in front of Prisma. The `MarketDataCache<T>` async interface is already designed for this swap.
- **Cardholder-spend triggers feed back into Decision Engine:** post-MVP, if every authorized transaction triggers a Decision Engine call (margin-monitoring), Option D push becomes more attractive — push only on threshold-crossings, not on every spend event.

---

## Next Steps

After reviewing this primer, run `/gsd:discuss-phase 6` and confirm:

1. Option C (read-through endpoint serving from `risk_assessments`) is the locked latency strategy.
2. Option B (per-symbol Yahoo cache) stays on by default — already implemented.
3. Option D (push) is deferred to Phase 6.5 planning, gated on LendAPI's answer about inbound webhook/push support.
4. P95 < 100ms is the locked SLA for the read-through path.

These confirmations will complete the Latency Budget section in `06-CONTEXT.md` and remove one of the five Tier 3 blockers for Phase 6.5.

---

_Created: 2026-05-14_
_Owner: Review before `/gsd:discuss-phase 6` lock-in_
_Companion docs: `.planning/todos/pending/2026-05-08-risk-engine-backend-lift.md`, `.planning/research/PLAID-LENDAPI-BOUNDARY.md`, `06-TIER-3-DESIGN-DECISIONS-FOR-REVIEW.md`_
