# Risk Engine — Refresh Cadence Decision Primer

> **Purpose:** This document explains Tier 3 Decision #1 for Phase 6 so that a non-specialist can make an informed choice before formal lock-in via `/gsd:discuss-phase 6`.
>
> **Status:** Tier 3 design decision — implementation is complete (Tier 1+2+4 shipped on `plaid-local-mvp`). This decision is a configuration / scheduling choice, not new code. Phase 6 lock-in is blocked on confirming this and 4 other Tier 3 calls.

---

## What Is "Refresh Cadence" and Why Does It Matter?

The risk engine produces a `RiskAssessment` row every time it runs. That row contains the credit-limit recommendation, the APR tier, the reason codes, and the input snapshot that fed the decision. LendAPI's Decision Engine (Phase 6.5) reads the latest row to make underwriting + repricing calls.

The question is: **when does 23-street recompute?** Four candidate triggers exist:

1. On every successful `/portfolio/refresh` call (event-driven, user-initiated)
2. On a scheduled cron (time-driven, system-initiated)
3. On a LendAPI applicant-state change (external-event-driven, LendAPI-initiated)
4. On cardholder transaction/spend events (post-MVP, out of scope)

Each trigger has tradeoffs against three concerns:

- **Freshness** — how stale can the assessment be when LendAPI reads it?
- **Cost** — every recompute writes a row + costs a Plaid quota slot for `/investments/holdings/get`
- **Coverage** — inactive users still need an up-to-date assessment because their portfolio value drifts with the market

---

## Constraints From the Surrounding System

**Plaid rate limits** (per `.planning/research/PLAID-PRICING-RATELIMITS.md`):

- `/investments/holdings/get` — 15 calls/min per Item
- Aggregate cap — 2,000 calls/min per client (across all Items)

**Existing 23-street throttle** (Phase 4 D-07):

- `refreshHoldings()` accepts at most 1 call per user per 4 hours; further calls return cached result without hitting Plaid

**Engine compute cost** (per Tier 4 synthetic test):

- 5-position portfolio, warm cache: ~202ms
- Reads 1 row + writes 1 row to `risk_assessments`
- Calls Yahoo Finance for each unique ticker (parallelized; cache TTL = 5min in refactor-v1's pattern)

**Storage cost:**

- Each `RiskAssessment` row carries an `inputs` jsonb (~5–20 KB for realistic portfolios)
- 10K active users × 1 assessment/day × 365 days = ~3.65M rows/year × 10 KB = ~36 GB
- Bounded by retention policy (Decision #4 — 90 days post-Item-removal)

---

## The Options

### Option A — Event-Only (every `refreshHoldings()` success)

Engine fires whenever the user opens the app, taps "refresh," or whenever a Plaid webhook triggers a refresh on 23-street's side. No scheduled component.

| Pros | Cons |
|---|---|
| Sub-second freshness when user is active | Inactive users get stale assessments forever |
| No idle compute cost (zero rows for users who don't open the app) | Bear-market drift goes undetected for dormant cardholders |
| Simplest implementation — one trigger | LendAPI Decision Engine pull may return data weeks/months old |
| Refresh-throttle (1/user/4h) already caps Plaid quota | Adverse-action notices that fire post-quiet-period may be based on stale collateral assumptions |

### Option B — Scheduled-Only (nightly cron)

Engine fires on a fixed schedule (e.g., 6 AM UTC daily) for every active Item. No event-driven path.

| Pros | Cons |
|---|---|
| Predictable load profile, easy to capacity-plan | Recent user actions go ungraded for up to 24h |
| Catches market-driven drift on inactive users | Burns Plaid quota for every Item even when data hasn't changed |
| Single trigger to reason about | Engine sees yesterday's portfolio on Decision Engine pulls even when user just refreshed |
| | Doesn't react to user-initiated changes |

### Option C — Hybrid: Event + Nightly Cron (recommended)

Both: every successful `refreshHoldings()` (subject to the 4h throttle) + nightly cron @ 6 AM UTC for every active Item that hasn't recomputed in the last 18h.

| Pros | Cons |
|---|---|
| Fresh on user action (event path) + baseline coverage for idle users (cron) | Slightly more `RiskAssessment` row growth than Option A — mitigated by Decision #4's 90-day retention |
| The 4h refresh throttle already caps the event-path Plaid quota | Cron must internally rate-limit to stay under the 2,000/min client-wide cap |
| Cron skips Items that already recomputed in the last 18h, so high-activity users don't double-burn | Two code paths instead of one (acceptable — both share `RiskEngineService.assess()` as the single compute entry) |
| LendAPI sees at most 24h-old data even for fully idle users | |

### Option D — Add LendAPI Applicant-State-Change Path

On top of Option C, also recompute when LendAPI signals an applicant has reached a milestone (e.g., decisioning, repricing, periodic-review).

| Pros | Cons |
|---|---|
| Just-in-time freshness for Decision Engine pulls | Adds a third recompute trigger; depends on LendAPI's actual call pattern |
| LendAPI sees data computed within seconds of their request | May be unnecessary if Decision Engine reads cached row via Option C's persisted state |
| | Unknown whether LendAPI supports webhook-out-to-23-street (open integration question in `2026-05-01-lendapi-vendor-evaluation.md` Q1) |

---

## Plaid Rate-Limit Math for the Cron Path

Naive cron: 10K active Items × 1 holdings call each = 10K calls. At 2,000/min client cap, that's 5 minutes of saturation. Probably fine for one nightly window but no headroom for concurrent user-event refreshes.

Recommended cron pacing:

- Stagger across a 4-hour window starting 6 AM UTC
- ~2,500 Items per hour = ~42/min aggregate
- Plenty of headroom for user-event refreshes (which peak in business hours not at 6 AM UTC)
- Skip Items that recomputed in the last 18h (event-path covered them)

If Item count grows to 100K, cron pacing becomes 25,000/hr = ~417/min — still under cap, still leaves headroom for events.

---

## Recommendation

**Option C now.** Add Option D only after LendAPI's Decision Engine pull pattern is confirmed. If LendAPI polls (vs push), and they need sub-day freshness on the pull path, then we add D as a third trigger; otherwise C alone covers the freshness story.

The 18h skip threshold for the cron is tunable. Strawman 18h means "if you opened the app today, you don't need a 6 AM recompute tomorrow." If LendAPI's actual pull cadence is daily-or-faster, 18h is fine. If they pull weekly, we could relax to "if you computed in the last 3 days, skip." That's a one-line config change.

---

## Code Hook (Where the Decision Lands)

This decision is a configuration choice, not new wiring. The implementation surface is small:

| Surface | Today | After lock-in |
|---|---|---|
| Event-path trigger | Already wired — `RiskEngineService.assess()` called from `PortfolioController.refresh` after `refreshHoldings()` success | No change |
| Cron service | Does not exist | New `PortfolioRefreshCronService` in `apps/api/src/portfolio/` calling `RiskEngineService.assess()` for stale Items via `@Cron('0 6 * * *', { name: 'risk-recompute' })` |
| Stale-Item query | N/A | `prisma.item.findMany({ where: { status: 'active', lastAssessmentAt: { lt: NOW() - 18h } } })` |
| Rate-limiter | Per-Item refresh-throttle (4h) shipped | Add aggregate rate-limiter in the cron loop (Bottleneck or similar) to respect Plaid 2,000/min client cap |

Estimated implementation: half a day for the cron service + integration test. Zero changes to the engine itself.

---

## Cross-Dependencies

- **Decision #2 (latency budget):** Option C makes the read-through pattern viable — LendAPI reads from `risk_assessments` directly without triggering a recompute. If we hadn't chosen C, every LendAPI call would force a fresh compute and the latency budget would be very different.
- **Decision #4 (retention):** Option C produces more rows than A. 90-day retention bounds the growth.
- **LendAPI integration question (Track A blocker #1):** their call pattern decides whether D is needed. Without that answer, we can ship C and add D in Phase 6.5 if needed.
- **Plaid `/investments/refresh` metering:** whether bulk batch refreshes are metered affects cron strategy. If `/investments/refresh` is unmetered (or pooled), it's a cheaper cron path than `/investments/holdings/get` per-Item.

---

## What Could Make Us Revisit This Later

- **Real-time risk monitoring (post-MVP, far horizon):** if 23-street ever needs to react to intraday portfolio moves (e.g., circuit-breaker on a sharp drawdown), event-path expands to include market-data webhooks, not just Plaid-driven refreshes. Engine compute path may need to move from request-response to streaming. Not relevant for MVP.
- **Cardholder-spend trigger:** if business logic ever wants the engine to react to every authorized transaction (e.g., trigger margin-call alert at 85% utilization), spend events become a fourth trigger. Out of scope for MVP per `.planning/PROJECT.md` [Business model 2026-05-01].
- **Scaling past 100K active Items:** cron pacing may need to shift from "single nightly window" to "rolling window throughout the day." Config-only change.

---

## Next Steps

After reviewing this primer, run `/gsd:discuss-phase 6` and confirm:

1. Option C (event + nightly cron, 18h skip threshold) is the locked cadence.
2. Option D (LendAPI applicant-state-change path) is deferred to Phase 6.5 planning, gated on LendAPI's answer.
3. The cron schedule (6 AM UTC, 4h stagger window) is acceptable for ops monitoring.

These confirmations will complete the Refresh Cadence section in `06-CONTEXT.md` and remove one of the five Tier 3 blockers for Phase 6.5.

---

_Created: 2026-05-14_
_Owner: Review before `/gsd:discuss-phase 6` lock-in_
_Companion docs: `.planning/todos/pending/2026-05-08-risk-engine-backend-lift.md`, `.planning/research/RISK-ENGINE-INPUTS.md`, `06-TIER-3-DESIGN-DECISIONS-FOR-REVIEW.md`_
