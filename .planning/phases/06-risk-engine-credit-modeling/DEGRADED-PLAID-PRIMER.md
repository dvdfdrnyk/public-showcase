# Risk Engine — Degraded-Plaid Behavior Decision Primer

> **Purpose:** This document explains Tier 3 Decision #5 for Phase 6 so that a non-specialist can make an informed choice before formal lock-in via `/gsd:discuss-phase 6`.
>
> **Status:** Tier 3 design decision — Tier 1+2+4 are shipped, including the webhook signal path verified end-to-end via the 2026-05-11 ngrok test. This decision picks a UX/financial-risk tradeoff and resolves a Sandbox-vs-Production webhook-shape inconsistency surfaced during that test. Phase 6 lock-in is blocked on confirming this and 4 other Tier 3 calls.

---

## What Is "Degraded-Plaid" and Why Does It Matter?

Plaid Items can be in one of several states:

| Status | Meaning | Engine should... |
|---|---|---|
| `active` | All good; holdings refreshable on schedule | ...recompute normally per Decision #1 cadence |
| `login_required` | User needs to re-auth via Plaid Link (password changed, MFA expired, bank revoked OAuth token) | ...?? this primer answers |
| `error` | Plaid couldn't connect (transient or persistent error) | ...?? this primer answers |
| `pending_expiration` | OAuth token will expire soon (warning state) | ...recompute normally; surface re-auth banner |
| `pending_disconnect` | User has chosen to disconnect (warning state) | ...recompute normally; surface confirmation prompt |

The two states that matter for this decision are `login_required` and `error`. They represent **stale Plaid data with no automatic refresh path** — the user has to do something (re-link) before holdings can be fetched again.

What should 23-street's risk engine serve while a user is in this state?

**This is a UX vs. financial-risk tradeoff.** A cardholder who just changed their bank password and hasn't re-authed yet probably shouldn't have their APR jump from 12% to 30% overnight. But a cardholder who hasn't re-authed in months and whose underlying portfolio has cratered shouldn't keep getting the favorable rate forever.

---

## The Two Sub-Questions

This decision has two parts that are usefully separated:

1. **Engine behavior** — what does `RiskEngineService.assess()` return when called against a degraded Item?
2. **Controller-coalesce** — how does 23-street store the Plaid Item status, given that Sandbox and Production fire different webhook shapes for the same logical state?

### Sub-Question 1: Engine Behavior

When the engine is asked to assess a user with a `login_required` Item, four shapes are possible:

- **Refuse:** return `null`/error → LMS handles by suspending the card or showing a "needs re-auth" banner
- **Last-good:** return the last successful assessment until the user re-auths
- **Downgrade:** treat the user as if they never connected → `unconnected_30pct` flat
- **Hybrid:** last-good for N days, then downgrade

### Sub-Question 2: Controller-Coalesce

The 2026-05-11 Tier 4 ngrok test verified the Plaid → 23-street signal path end-to-end and surfaced a Sandbox-vs-Production webhook-shape difference:

| Source | `webhook_code` (top-level) | `error.error_code` (nested) | DB shape produced |
|---|---|---|---|
| Production (per Plaid docs) | `ITEM_LOGIN_REQUIRED` | (not relevant) | `Item.status = login_required`, `error_code = ITEM_LOGIN_REQUIRED` |
| Sandbox (via `/sandbox/item/reset_login`) | `ERROR` | `ITEM_LOGIN_REQUIRED` | `Item.status = error`, `error_code = ITEM_LOGIN_REQUIRED` |

Same logical state ("user needs to re-auth"), two different DB shapes. Every downstream consumer (refresh blocker, re-auth UI banner, engine fallback path, ECOA reason code emission) has to match BOTH shapes or coalesce upstream.

The controller-coalesce question is whether 23-street normalizes these two paths at the webhook ingestion point, or carries the dual shape downstream.

---

## Why the Sandbox-vs-Production Inconsistency Exists

Plaid Sandbox is intentionally limited in what `webhook_code` values can be fired directly. Per Plaid Sandbox API docs (`POST /sandbox/item/fire_webhook`), only **`ERROR`** and **`PENDING_DISCONNECT`** can be fired as top-level webhook codes for items. Other webhook codes (including `ITEM_LOGIN_REQUIRED`) are production-only.

So when you call `/sandbox/item/reset_login`, Plaid simulates the *underlying* failure (login required) but transmits it via the `ERROR` webhook envelope with the actual error_code nested. In production, the dedicated `ITEM_LOGIN_REQUIRED` envelope is used.

This is a Plaid platform constraint, not a 23-street bug. But it means 23-street's controller code has a dedicated `ITEM_LOGIN_REQUIRED` branch (lines 43-48 of `plaid-webhook.controller.ts`) that doesn't get exercised in any non-production environment.

---

## Sub-Question 1: Engine Behavior Options

### Option A — Refuse (return null)

When called against a degraded Item, engine returns `null` `creditLimitRecommendation` + reason code `assessment_unavailable` + apr_tier unchanged.

| Pros | Cons |
|---|---|
| Simplest — no time-based logic | LMS sees missing data → may trigger "applicant data incomplete" path |
| No risk of stale-data bias | Bad UX — cardholder's APR could "blank out" until they re-auth |
| | Downstream confusion: is `null` a denial, a hold, or a permissions error? |

### Option B — Last-Good Indefinitely

Engine returns the last successful assessment until the user re-auths. No time-based degradation.

| Pros | Cons |
|---|---|
| Best UX — cardholder keeps using the card at their current APR | Financial risk grows with time — user could be margin-called in the underlying brokerage and engine wouldn't know |
| Most cardholders re-auth within hours | Adverse-action notice obligation is unclear — engine isn't "denying" anything, just serving stale data |
| | Unlimited stale-data window is hard to defend to regulators if questioned |

### Option C — Downgrade Immediately

On any non-active Item status, engine treats user as never-connected → `unconnected_30pct` flat + reason code `plaid_link_required`.

| Pros | Cons |
|---|---|
| Financially safe — engine never serves rate based on stale data | Punitive UX — cardholder goes from 12% APR to 30% APR overnight without warning |
| Simple | Triggers ECOA adverse-action notice on day 1 of `login_required` — heavy lift for transient errors |
| | Most `login_required` errors are short-lived (hours, not days) — overreacting to a minor transient |

### Option D — Hybrid: 7-Day Grace, Then Downgrade (recommended)

On `login_required`/`error`:

- **Day 0 to Day 7:** engine serves last-good assessment. Cardholder UX: re-auth banner appears immediately; APR doesn't change.
- **Day 8 onward:** engine downgrades to `unconnected_30pct` + reason code `plaid_link_required`. ECOA adverse-action notice fires at the day-7 boundary.

| Pros | Cons |
|---|---|
| Good UX for transient errors (hours-to-days re-auth window) | Edge cases at the day-7 boundary need defined behavior (timezone, clock skew) |
| Financial risk capped at 7 days of stale data | Need a re-auth banner UI from day 1 (UX hint) |
| Adverse-action notice fires at a predictable point with a defined trigger | Adverse-action timing has compliance implications: ECOA requires notice within 30 days of "adverse action" — day-7 trigger is well inside that window, defensible |
| Aligns with industry practice for stale-data degradation in financial UX | |

---

## Sub-Question 2: Controller-Coalesce Options

### Option A — Accept Dual Shape Downstream

Every downstream consumer checks both `status='login_required'` AND `(status='error' AND error_code='ITEM_LOGIN_REQUIRED')`.

| Pros | Cons |
|---|---|
| Truest-to-Plaid — no transformation of platform data | Every new consumer must remember to check both shapes |
| Zero information loss | Drift risk over time — easy for a new code path to forget the second check |
| | The two existing controller branches (`ITEM_LOGIN_REQUIRED` line 43-48, `ERROR` line 57-66) need to be kept in sync forever |

### Option B — Coalesce in Controller (recommended)

When `webhook_code=ERROR` arrives with `error.error_code=ITEM_LOGIN_REQUIRED`, the controller writes `status=login_required` (not `status=error`). Downstream consumers check exactly one field.

| Pros | Cons |
|---|---|
| Single check downstream — lowest cognitive load | Mild semantic drift — `Item.status` is now 23-street's logical state, not Plaid's raw webhook envelope |
| No information loss — originating webhook is logged verbatim via Pino regardless | Need to document the coalesce rule clearly in `PlaidWebhookController` |
| The two existing controller branches can collapse to one shared handler | Future code reviewers might be confused why `status=login_required` was set from a `webhook_code=ERROR` event without reading the rationale comment |

### Option C — Unit Test the Dedicated Branch Only

Keep dual shape downstream, but cover the production-only `ITEM_LOGIN_REQUIRED` branch via a unit test (mock guard + synthetic payload). Rely on production validation for the live path.

| Pros | Cons |
|---|---|
| Zero production code change | Still has the dual-shape drift problem |
| Closes the "we have a code branch we never exercise live" testing gap | Unit test mock may drift from Plaid's actual production payload shape |

---

## Recommendation

**Engine: Option D (7-day grace, then downgrade).** Aligns UX with financial-risk discipline. Adverse-action obligation fires at a well-defined trigger.

**Controller: Option B (coalesce in controller).** Eliminates dual-shape drift. Originating webhook payload is still logged for forensics; no information loss.

Together, these mean:

1. Plaid webhook arrives (any shape) → `PlaidWebhookController` normalizes to `Item.status = login_required` (when applicable) → DB has one shape.
2. User opens app or `RiskEngineService.assess()` runs → engine checks `Item.status + last_good_assessment_age`:
   - `status=login_required` AND `age < 7 days` → return last-good assessment + reason code `plaid_link_required_grace`
   - `status=login_required` AND `age >= 7 days` → return `unconnected_30pct` + reason code `plaid_link_required` + fire ECOA adverse-action notice path (via LMS in Phase 6.5)
3. User re-auths → webhook fires → `Item.status` flips to `active` → next assess() call recomputes normally.

---

## Code Hook (Where the Decisions Land)

### Engine hook (Sub-Question 1)

| Surface | Today | After lock-in |
|---|---|---|
| `RiskEngineService.assess()` | Always recomputes if Item is found | **New branch at the top:** check `plaidItem.status`. If `login_required`/`error`, check `last_good_assessment.created_at`. Return last-good (within grace) or downgrade (post-grace). |
| Last-good lookup | Helper exists (`getLastAssessment`) | Reused — no new query |
| Grace clock | Doesn't exist | **New field:** `Item.degradationStartedAt` timestamp. Set when status flips to `login_required`/`error` via the controller. Cleared when status returns to `active`. |
| Reason codes | `plaid_link_required` not yet emitted | **Add two codes to taxonomy (Decision #3):** `plaid_link_required_grace` (within 7-day window) + `plaid_link_required` (post-grace). |

### Controller hook (Sub-Question 2)

| Surface | Today | After lock-in |
|---|---|---|
| `PlaidWebhookController` `ITEM_LOGIN_REQUIRED` branch | Lines 43-48 — sets `Item.status = login_required` directly | No change — still handles direct Production path |
| `PlaidWebhookController` `ERROR` branch | Lines 57-66 — sets `Item.status = error` + records `error_code` | **Modify:** if `error.error_code = ITEM_LOGIN_REQUIRED`, route to the same handler as the dedicated `ITEM_LOGIN_REQUIRED` branch (i.e., set `status=login_required`, not `error`). For all other `error_code` values, retain existing behavior. |
| Logging | Pino logs raw webhook | No change — full audit trail preserved regardless of coalesce |

Estimated implementation:

- Engine branch + grace clock: half a day (logic + 4-5 unit tests + 1 integration test)
- Controller coalesce: ~2 hours (10 lines of switch logic + 3 unit tests covering both incoming shapes converging to one DB shape)

Combined: ~1 day total. No new module; both changes land in existing files.

---

## Cross-Dependencies

- **Decision #1 (cadence):** the cron path should SKIP Items with `status=login_required`/`error` — no point burning Plaid quota on a degraded Item. (The 18h staleness threshold ensures normal active recomputes still occur post-re-auth.)
- **Decision #2 (latency budget):** the read-through path doesn't care about Item status — engine compute path (not read-through) is where the degraded logic lives. LendAPI's Decision Engine sees the last-good assessment during the grace window, then the downgraded assessment post-grace.
- **Decision #3 (reason codes):** adds two new codes to the taxonomy — `plaid_link_required_grace` (within grace) and `plaid_link_required` (post-grace). Both map to ECOA category — strawman: `credit_application_incomplete` for grace (no adverse action yet); `inadequate_collateral` for post-grace (collateral data is unavailable). Confirm in the discuss-phase.
- **Decision #4 (retention):** an Item in `login_required` state is NOT considered "removed" — `Item.removedAt` is null. Assessments retain via their normal active-Item retention path. The 90-day post-removal retention clock only starts when the user explicitly removes the Item.
- **LendAPI integration question (Track A blocker #1):** does the LMS own the cardholder-facing re-auth banner UX, or does 23-street? Strawman: 23-street owns the in-app banner from day 1 (user-app concern, post-MVP Phase 8 surface); LMS owns the adverse-action notice fired at day 7 (notice-generation concern). Confirm during integration.
- **Phase 4 webhook code:** the controller-coalesce change touches `PlaidWebhookController` which is shipped under Phase 4. Plan 04-03's plan file is currently STALE per the rescoping todo; this coalesce change can be a Phase 6.5 prerequisite migration or rolled into Phase 4 re-plan when that runs. Strawman: ship as Phase 6.5 prerequisite alongside the engine grace-clock change, so both halves of the decision land atomically.

---

## What Could Make Us Revisit This Later

- **Adverse-action notice timing pushback from compliance counsel:** the day-7 trigger is config; could move to day-14 or day-30 if counsel prefers a longer pre-notice window.
- **High frequency of false-`error` webhooks:** if Plaid's `error` envelope fires for many non-`login_required` causes (e.g., transient outages, rate-limit reasons), and those resolve themselves without user action, the 7-day grace logic could be too eager. Mitigation: introspect `error_code` more carefully in the controller before triggering degradation.
- **Real-time market-driven margin-call signal (post-MVP):** if 23-street ever adds an intraday risk monitor, the grace window may need to be shorter when underlying portfolio value drops past a threshold during the degraded window. Out of MVP scope.
- **Re-auth UI in app:** the in-app banner is currently mocked in the standard-app demo and not yet wired to live `Item.status`. Phase 8 will close that gap.
- **Plaid Sandbox `fire_webhook` capability extension:** if Plaid adds the ability to fire `ITEM_LOGIN_REQUIRED` directly in Sandbox, the production-only branch could be exercised in dev — minor improvement, no decision change.

---

## Next Steps

After reviewing this primer, run `/gsd:discuss-phase 6` and confirm:

1. Engine: Option D (7-day grace then downgrade) is the locked behavior. Day-7 grace window is the working strawman — adjust if counsel prefers a different number.
2. Controller: Option B (coalesce `ERROR + nested ITEM_LOGIN_REQUIRED` to `status=login_required`) is the locked normalization.
3. New reason codes (`plaid_link_required_grace`, `plaid_link_required`) are added to the Decision #3 taxonomy with ECOA mappings.
4. Cardholder-facing re-auth banner UX is owned by 23-street's app (day 1+); adverse-action notice is owned by LendAPI's LMS (day 7) — to be confirmed during the LendAPI integration.
5. Code changes (engine grace clock + controller coalesce) land as Phase 6.5 prerequisites, not held until Phase 4 re-plan.

These confirmations will complete the Degraded-Plaid Behavior section in `06-CONTEXT.md` and remove the last of the five Tier 3 blockers for Phase 6.5.

---

_Created: 2026-05-14_
_Owner: Review before `/gsd:discuss-phase 6` lock-in (compliance counsel review recommended on the day-7 grace window)_
_Companion docs: `.planning/todos/pending/2026-05-08-risk-engine-backend-lift.md` Tier 4 ngrok section, `apps/api/src/portfolio/webhooks/plaid-webhook.controller.ts`, `06-TIER-3-DESIGN-DECISIONS-FOR-REVIEW.md`_
