# Risk Engine — Privacy / Retention Policy Decision Primer

> **Purpose:** This document explains Tier 3 Decision #4 for Phase 6 so that a non-specialist (including someone with no prior FCRA / GLBA / state-privacy background) can make an informed choice before formal lock-in via `/gsd:discuss-phase 6`.
>
> **Status:** Tier 3 design decision — Tier 1 already ships cascade-delete on user-account-closure. This decision extends that with a bounded retention window for the partial-removal case. Phase 6 lock-in is blocked on confirming this and 4 other Tier 3 calls.

---

## What Is in the `risk_assessments.inputs` JSONB Column?

When `RiskEngineService.assess()` runs, it persists a `RiskAssessment` row to the database. The row contains:

- The output (`creditLimitRecommendation`, `apr_tier`, `reason_codes[]`)
- The compute trace (engine version, gates fired, market-data snapshot used)
- **The input snapshot (`inputs` jsonb)** — a copy of the raw Plaid holdings + security metadata that fed the assessment

The `inputs` column is the load-bearing audit field. It's what lets 23-street defend a furnished credit limit to a bureau, or reconstruct exactly why a specific assessment landed where it did.

It also contains data that the user-side regulations care about:

- Ticker symbols + quantities + values (financial information)
- Security identifiers (CUSIPs, sometimes account-segregated IDs)
- Cost basis (when Plaid returns it)
- Account masks (partial account numbers, e.g., `****1234`)

Implicit through joins: the row links to a `User` and a `PlaidItem`, both of which carry PII (email, name, institution).

---

## The Four Trigger Events for Retention Logic

Retention isn't a single policy — it depends on which event happens:

| Event | Description | Current behavior |
|---|---|---|
| **User account closure** | User closes their entire 23-street account | Cascade-delete: all assessments wiped via `Prisma.User.onDelete: Cascade` chain |
| **Plaid Item removal** | User disconnects one brokerage but keeps their 23-street account | Cascade-delete on `Item.assessments` via `onDelete: Cascade` |
| **Plaid Item error / stale** | Item flips to `error`/`login_required` for an extended period | No deletion — assessments stay; engine fallback path engages (Decision #5) |
| **Time-based expiry** | Assessment is just old | No automatic purge — assessments accumulate indefinitely |

The **per-event retention policy** is what this decision locks. Today's defaults (cascade-on-close + cascade-on-Item-removal + no time-based purge) are MVP-shippable but have audit-defense and storage-cost gaps.

---

## The Regulatory Frame (Why Each Constraint Exists)

Four tensions pull this decision in opposing directions:

### Tension 1 — Data Minimization (Privacy Pressure)

**Sources:** GDPR (if any EU users), CCPA (California), NY SHIELD Act, GLBA (Gramm-Leach-Bliley federal), state-by-state financial-privacy rules.

**What it demands:** Keep personal data only as long as you have a legitimate business purpose. When the purpose ends, delete. Failure exposes 23-street to state-AG action or class-action.

**Pulling toward:** Aggressive deletion. Cascade everything as soon as possible.

### Tension 2 — Audit Defense (FCRA Furnisher Obligation)

**Sources:** FCRA §623(b), the 2026-05-01 bureau-split decision.

**What it demands:** When a cardholder disputes a furnished tradeline at the bureau, 23-street has **30 days** to investigate and respond. The `RiskAssessment` that supports the furnished value must survive long enough to defend the dispute.

**Pulling toward:** Keep assessments for at least 30 days after the furnishing event; realistically longer to cover sequential disputes.

### Tension 3 — Adverse-Action Follow-Up (ECOA Reg B)

**Sources:** ECOA Reg B §1002.9.

**What it demands:** When an adverse-action notice fires, the applicant has **60 days** to request the specific reasons in writing. 23-street must produce them. The reason codes + the underlying assessment must survive that window.

**Pulling toward:** Keep assessments for at least 60 days after an adverse-action notice fires.

### Tension 4 — Regulatory Books-and-Records (General Banking)

**Sources:** Bank Secrecy Act §1023.5 (records retention 5 years for transactions), Reg V §1022.83 (no specific retention but implied for furnishing audit trails), state-level financial-services rules (NY: 7 years for financial records).

**What it demands:** Keep certain financial records for multi-year periods.

**Pulling toward:** Long retention — at least 5–7 years for anything that hits the bureau or supports a furnished tradeline.

---

## How the Four Tensions Resolve

The tensions sort by **who keeps the data:**

- **User-side privacy minimization** wants 23-street's databases short.
- **Audit-defense + adverse-action follow-up** wants 30–60 days minimum.
- **Books-and-records (5–7 years)** is typically satisfied by the **LMS** (Embarc/Peach in Phase 6.5) — the LMS is the system-of-record for the credit account and carries the multi-year retention obligation natively. 23-street doesn't have to mirror the LMS for the 5–7-year window if the LMS has it.

So 23-street's specific retention question narrows to: **how long does 23-street hold its own engine-trace data after the user has signaled "I'm done with this brokerage"?**

That's the 30–60-day window from FCRA + ECOA.

---

## The Options

### Option A — Aggressive: Cascade-Delete on User OR Item Removal (current default)

Anytime the user closes the 23-street account OR removes a Plaid Item, all related assessments are wiped immediately.

| Pros | Cons |
|---|---|
| Simplest implementation — already shipped | Removes audit-defense window completely |
| Maximum minimization — easy GDPR/CCPA story | If a user removes a Plaid Item right after a furnished tradeline appears on their bureau report → dispute fires → 23-street can't produce the supporting assessment |
| | LMS records (Embarc/Peach) survive, but they don't contain the *engine* trace — just the resulting limit/APR. Reproducing the *why* is impossible |
| | FCRA §623 30-day investigation may default against 23-street for inability to produce evidence |

### Option B — Conservative: Cascade on User-Closure Only; Retain Indefinitely on Item-Removal

User closing the entire 23-street account → cascade. User just removing a brokerage → keep all related assessments forever.

| Pros | Cons |
|---|---|
| Audit-defense preserved indefinitely | Indefinite retention is a privacy nightmare |
| Maximum FCRA / ECOA defensibility | Every user who has ever linked a brokerage carries assessment trail forever |
| | State-AG action risk on minimization compliance |
| | Storage costs grow unbounded |
| | Hard to explain in a privacy policy ("we keep your data forever even when you tell us to stop") |

### Option C — 90-Day Retention Window After Item Removal (recommended)

User closes the 23-street account → cascade-delete immediately (no change from current Tier 1 shipped behavior). User removes a Plaid Item without closing the account → assessments retained for **90 days**, then purged via nightly job.

| Pros | Cons |
|---|---|
| Covers FCRA's 30-day investigation window with a buffer | Edge case: a dispute opened on day 91 can't be defended |
| Covers ECOA's 60-day adverse-action follow-up window with a buffer | Requires a new nightly purge job |
| Bounded retention story for privacy review | The `Item.removedAt` timestamp field needs to be added to Phase 4's schema |
| Aligns with industry-standard practice for furnisher dispute windows | |
| Storage cost bounded — 90 days × event rate is a tractable steady-state |  |

### Option D — Per-Jurisdiction Retention Matrix (post-MVP, deferred)

Map each user's state-of-residence to the right retention period. NY: 7 years. CA: shorter. EU: GDPR rules. Etc.

| Pros | Cons |
|---|---|
| Maximally defensible per jurisdiction | Complex implementation |
| Demonstrates regulatory maturity | Requires accurate state-of-residence per user (KYC dependency) |
| | Compliance-review-intensive |
| | Most retention >90 days is satisfied by the LMS already (system-of-record), not 23-street's engine trace |
| | Out of scope for MVP per `.planning/PROJECT.md` |

---

## Why 90 Days Specifically

The number falls out of stacking the windows that actually drive disputes:

- FCRA §623 investigation: 30 days
- Investigation extension on consumer-supplied info: +15 days = 45 days total
- ECOA Reg B adverse-action follow-up: 60 days from notice
- Buffer for stacked disputes (cardholder disputes initial bureau response, second-round investigation): ~30 days

90 days covers all of the above with margin. Could be 75 or 100 with similar effect. 90 is a clean round number that aligns with industry practice for furnisher dispute windows.

Tunable later. The purge job's threshold is a config value, not a structural choice.

---

## Recommendation

**Option C.** MVP retention policy:

1. **User account closure → cascade-delete immediately** (no change; already shipped).
2. **Plaid Item removal → 90-day retention, then nightly purge** (new — adds `Item.removedAt` timestamp + a `RiskAssessmentPurgeService` cron).
3. **No time-based purge for active Items** — assessments live as long as the Item is `active`/`login_required`/`error`. They're bounded by user-closure cascade and by Item-removal retention; no third bound needed.

**Defer Option D** to a post-MVP compliance review (separate workstream). Not a blocker for v1 — the LMS holds the long-tail records.

---

## Code Hook (Where the Decision Lands)

| Surface | Today | After lock-in |
|---|---|---|
| Prisma `onDelete: Cascade` on `User.assessments` | Shipped | No change |
| Prisma `onDelete: Cascade` on `Item.assessments` | Shipped — too aggressive per Option C | **Change to `onDelete: SetNull` on the foreign key** (or split into a separate `removedAt` semantic — see below) |
| `Item.removedAt` field | Doesn't exist | **New nullable timestamp.** Soft-delete pattern: when user removes an Item, set `removedAt = NOW()` rather than `DELETE FROM items`. Existing `Item` row stays for 90 days. |
| `RiskAssessmentPurgeService` | Doesn't exist | **New cron** at `0 6 * * *` (alongside Decision #1 cron): `DELETE FROM risk_assessments WHERE item_id IN (SELECT id FROM items WHERE removed_at < NOW() - INTERVAL '90 days')` |
| Final Item hard-delete | Implicit on user account close | After 90 days of `removedAt` set: nightly job hard-deletes the `Item` row itself + cascades the assessments |
| Audit query | Today: deleted on Item removal | After lock-in: queryable for 90 days after removal — `SELECT * FROM risk_assessments WHERE item_id = ?` works regardless of Item status |

Estimated implementation: ~half a day for the schema migration + cron service + 5-6 integration tests. Schema migration is non-trivial (changes ON DELETE behavior + adds soft-delete column) — needs review against Phase 4's existing webhook handlers that consume `Item.status`.

---

## Cross-Dependencies

- **Decision #1 (refresh cadence):** Option C of Decision #1 produces more rows than the alternatives; Option C of this Decision #4 bounds the cost. They're complementary.
- **Decision #5 (degraded-Plaid):** Items in `login_required`/`error` are NOT removed — they stay `active` from a retention perspective. The 7-day grace period in Decision #5 lives in the engine path, not the retention path.
- **Decision #3 (reason codes):** reason codes are part of every `RiskAssessment` row; retention here = retention of reason codes for that user.
- **Phase 4 (Plaid)**: the `Item.removedAt` field needs to be added to Phase 4's existing `Item` schema. Phase 4's plans are STALE per the rescoping todo, so this can be folded into Phase 4's re-plan rather than its own migration. Alternatively, ship the migration as a Phase 6.5 prerequisite. Strawman: ship in Phase 6.5.
- **LendAPI integration question (Track A):** does the LMS own the cardholder-facing dispute receipt (UI + initial intake), with 23-street only producing the assessment on request? If yes — 23-street's role is narrow: produce the `RiskAssessment` row + reason codes when LMS forwards a dispute. Confirms 90-day retention is sufficient because dispute initiation always goes through LMS first.
- **GLBA Privacy Notice obligations:** 23-street's privacy notice (Phase 1 disclosures page) needs to state the retention windows. Cleanup: when the policy lands, update the privacy notice copy to mention "90-day retention after brokerage disconnection."

---

## What Could Make Us Revisit This Later

- **State-AG enforcement action against a peer fintech** with a similar retention policy — would push toward shorter windows or per-jurisdiction matrix (Option D).
- **A high-profile cardholder dispute that fails on day 91** — would push toward longer window (120 or 180 days).
- **EU expansion:** GDPR's "right to be forgotten" interacts with retention; would require explicit purge-on-request flow.
- **LMS migration:** if 23-street ever changes LMS vendors, the system-of-record for long-term records changes; retention of the engine-side trace may need to extend to cover the migration window.
- **Litigation hold:** any active litigation involving a specific cardholder requires that user's data be preserved indefinitely; need a tagging mechanism (`Item.legalHold: boolean`) that exempts from the purge job.

---

## Next Steps

After reviewing this primer, run `/gsd:discuss-phase 6` and confirm:

1. Option C (90-day retention after Plaid Item removal; cascade on user-closure) is the locked policy.
2. The schema change (`Item.removedAt` soft-delete + `RiskAssessmentPurgeService` cron) lands in Phase 6.5 prerequisites (not Phase 4 re-plan).
3. Option D (per-jurisdiction matrix) is deferred to post-MVP compliance review.
4. 23-street's privacy notice (Phase 1 disclosures page) gets a retention-window mention as a follow-up Phase 1 polish item.

These confirmations will complete the Retention Policy section in `06-CONTEXT.md` and remove one of the five Tier 3 blockers for Phase 6.5.

---

_Created: 2026-05-14_
_Owner: Review before `/gsd:discuss-phase 6` lock-in (compliance counsel review recommended before final commit, especially on the 90-day specific number)_
_Companion docs: `.planning/todos/pending/2026-05-08-risk-engine-backend-lift.md`, `.planning/research/RISK-ENGINE-INPUTS.md` §3.4 (MVP retention call), `.planning/PROJECT.md` Key Decisions [Bureau 2026-05-01], `06-TIER-3-DESIGN-DECISIONS-FOR-REVIEW.md`_
