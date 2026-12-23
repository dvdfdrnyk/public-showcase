# Phase 6: Risk Engine & Credit Modeling - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in `06-CONTEXT.md` `<tier_3_decisions>` (T3-01..T3-06) — this log preserves the alternatives considered and the founder's reasoning at each decision point.

**Date:** 2026-05-15
**Phase:** 06-risk-engine-credit-modeling
**Workflow:** `/gsd:discuss-phase 6` (founder walkthrough mode, no team sign-off yet)
**Ratification:** 2026-05-15 — team formally ratified all six T3-XX answers as drafted. Status flipped DRAFT → LOCKED in `06-CONTEXT.md` and the team-review chart.
**Areas discussed:** Tier 3 decisions #1–#6 (Refresh cadence, Latency budget, ECOA reason-code taxonomy, Retention, Degraded-Plaid behavior, Foreign-listed equities)
**Source chart:** `06-TIER-3-DESIGN-DECISIONS-FOR-REVIEW.md`

---

## Pre-walkthrough context

- Existing `06-CONTEXT.md` (D-01..D-22, gathered 2026-03-24, updated 2026-03-30) reflects pre-rescoping Phase 6 design (collateralized credit, bucket-tier monitoring, IBKR streaming, liquidation pipeline). Now substantially post-MVP per 2026-05-01 business-model revision.
- 5 plans (`06-01-PLAN.md` through `06-05-PLAN.md`) exist on disk, created before this walkthrough. Walkthrough decisions do NOT ripple into those plans automatically — `/gsd:plan-phase 6` rerun needed to reconcile.
- User chose option "Walk through them first (no team sign-off yet)" from the resume-work routing question; outputs captured as DRAFT/PRE-TEAM-RATIFICATION pending formal team review.

---

## T3-01 — Refresh cadence

| Option | Description | Selected |
|--------|-------------|----------|
| Accept as drafted | Compute on refreshHoldings() + nightly cron 6 AM UTC + defer LendAPI-state-change | |
| Accept with modifications | Adjust cron time, active-items predicate, or LendAPI-state-change deferral | ✓ |
| Discuss further | Explore tradeoff space before drafting | |
| Defer this one | Skip drafting in this pass | |

**User's modification:** "the refresh rate will be determined by the 'risk buckets' we organize customer portfolios into. riskier ports will be refreshed more often than less risky ones, and this will all depend on any payment network / bank requirements in the future"

**Effect:** Reinstated the bucket-driven cadence design (aligns with original D-03..D-06). MVP keeps interim global cron because bucket classifier is post-MVP. Compliance constraints (Visa scheme rules, issuing-bank policies, state lender licensing) noted as cadence-shaping inputs.

### Follow-up Q1 — MVP interim shape

| Option | Description | Selected |
|--------|-------------|----------|
| Keep nightly cron (treat-everyone-as-low-risk) | Forward-compat with eventual Low-Risk tier | ✓ |
| Drop cron entirely for MVP | Event-only; introduce all tiers cohesively post-MVP | |
| Discuss the tradeoff | | |

### Follow-up Q2 — Compliance research stub

| Option | Description | Selected |
|--------|-------------|----------|
| Yes, add the stub | Captures Visa/issuing-bank/state-lender as future research deliverable | ✓ |
| No, leave it out | | |

**Notes:** Locked: bucket-driven cadence design + MVP interim (on-refresh + nightly cron) + compliance refresh-cadence research stub added to canonical_refs. Active-items predicate cross-linked to T3-05.

---

## T3-02 — Latency budget + market-data lanes

| Option | Description | Selected |
|--------|-------------|----------|
| Accept as drafted (homogeneous staleness) | Read-through-from-RiskAssessment, 5-min Yahoo TTL, P95 < 100ms | |
| Accept + extend with bucket-driven staleness | Same as above + explicit design lock on per-bucket staleness post-MVP | |
| Accept with different modifications | Different TTL/SLA/LendAPI-pull-pattern relationship | ✓ |
| Discuss further | | |

**User's modification:** "note option 2's bucket-specific staleness for future review. the data will be pulled from IBKR and not Yahoo Finance which is the current placeholder, and we will want to store the data from IBKR in a database to pull from for end users rather than having their accounts pull live information directly"

**Effect:** Three architectural locks: (1) IBKR replaces Yahoo as the market-data source post-MVP; (2) market-data persistence DB layer between IBKR and engine; (3) bucket-specific staleness deferred for future review.

### Follow-up — Yahoo → IBKR migration timing

| Option | Description | Selected |
|--------|-------------|----------|
| Yahoo is throwaway placeholder — rip out when IBKR is wired | Hard cutover, no coexistence | ✓ |
| Yahoo and IBKR coexist post-cutover | | |
| Defer the cutover model to actual migration time | | |

**User's clarification:** "option 1, but also note that Plaid is used to inform what gets searched on IBKR and is not itself used for accessing any live market data"

**Notes:** Locked data-flow lanes (Plaid = portfolio discovery; IBKR = live market data; Yahoo = throwaway placeholder; market-data DB = persistence cache). This is a substantial architectural lock that constrains Phase 5 (IBKR Gateway) integration handoff design.

---

## T3-03 — ECOA reason-code taxonomy

| Option | Description | Selected |
|--------|-------------|----------|
| Accept as drafted | Engine→ECOA mapping enum in apps/api/src/risk-engine/reason-codes.ts | ✓ (with modification) |
| Accept with modifications | | |
| Discuss further | Walk through the 9 ECOA codes + 23-street's current reason-code list | |
| Defer this one | | |

**User's modification:** "do option 1 but ensure the table is easily modifiable. we are waiting for compliance documentation so it is possible that the current table will change once it is received"

**Effect:** Established the "structure-lock, content-provisional" pattern that propagates to T3-04 and T3-05. Single source-of-truth file; no scattered string literals; content amendable when compliance docs land.

**Notes:** Research-needed stub added: "Compliance taxonomy + LMS reason-code expectations" — drives content of `reason-codes.ts` when legal review + the LendAPI integration questions resolve.

---

## T3-04 — Retention

| Option | Description | Selected |
|--------|-------------|----------|
| Accept as drafted (90-day post-removeItem) | Chart's recommendation: 90-day retention + nightly purge | |
| Accept with modifications | Different retention window / scope / semantics | |
| Discuss further | Walk through FCRA timing / cascade-delete interaction | ✓ (deeper pushback) |
| Defer this one | | |

**User's pushback (open question, not a structured option):** "before doing option 1, is there any reason we cannot hold the data indefinitely for future statistics and reference?"

**Founder analysis surfaced:** GLBA, CCPA/CDPA/CPA/CPRA, FCRA §623, Reg B §1002.12, industry-norm review. Conclusion: no legal blocker to indefinite retention; chart's 90-day cap was minimization-biased and short-by-industry-norm. Flipped the chart.

### Follow-up — Revised retention question

| Option | Description | Selected |
|--------|-------------|----------|
| Lock indefinite retention as MVP default | Config constant, cascade-delete-on-user-closure stays, no purge job | ✓ (with note) |
| Indefinite by default, soft-anonymize on user-closure | Heavier engineering; max stats preservation | |
| Stick with chart's 90-day cap | Conservative posture; lose stats optionality | |
| Discuss further | | |

**User's modification:** "do option 1, but note the intent to anonymize data in the future"

**Notes:** Indefinite retention locked as MVP default; cascade-delete preserved for CCPA right-to-delete; post-MVP anonymization captured in deferred section. Same content-provisional pattern as T3-03 — config constant amendable when compliance docs land.

---

## T3-05 — Degraded-Plaid behavior (two-part)

| Option | Description | Selected |
|--------|-------------|----------|
| Accept both parts as drafted | 7-day last-good + controller-coalesce | ✓ (with note) |
| Accept Part B, change Part A | Part A revision | |
| Accept Part A, change Part B | Part B revision (e.g., dual-shape downstream) | |
| Discuss further | | |

**User's modification:** "do option 1, but note the alternatives for future review"

**Notes:** Both parts locked: (A) 7-day grace window as config constant + reason code `plaid_link_required` after; (B) controller-coalesce at `PlaidWebhookController`. Alternatives noted in audit-trail (3d/14d windows; downstream dual-shape) for future review. Cross-links to T3-01 (active-items predicate includes `login_required`) and T3-03 (new reason code in enum).

---

## T3-06 — Foreign-listed equities, eligibility-filter

| Option | Description | Selected |
|--------|-------------|----------|
| Accept 1b + 2b as drafted (founder pre-team-vote) | Lock recommendation; F12 deferred; spec amendment queued | |
| Stricter posture (1a + 2a status quo) | Drop all ADRs + all non-US MICs | |
| Looser posture (1c + 2c) | Curated ADR allowlist + OpenFIGI fallback | |
| Discuss further | | ✓ (with team context) |

**User's team-context clarification:** "the team confirmed that any tickers on US exchanges should be valid. does option 1 cover this?"

**Founder analysis surfaced:** The chart's 1b wording was ambiguous on null-MIC ADRs (strict-fails-closed vs lenient-fails-open). Strict 1b drops null-MIC ADRs (loses legitimate US-listed ADRs from Plaid Sandbox null-MIC quirks); lenient 1b passes them. Team's "any US-exchange ticker valid" direction lands cleanest with the lenient implementation (relocate gate #1 below gate #3).

### Follow-up — Lock the lenient interpretation

| Option | Description | Selected |
|--------|-------------|----------|
| Yes, lock lenient-1b + 2b + add F13 | Relocate gates; F12 + F13 + classifier + spec amendment as one bundle | ✓ |
| Lock lenient-1b + 2b but defer F13 | Same impl; only F12 in bundle | |
| Strict-1b (chart's literal wording) + 2b | Null-MIC ADRs drop; doesn't fully capture team intent | |
| Discuss further | | |

**Additional user direction (post-selection):** "note the q6 decision F13 inclusion in case tickers that shouldnt be allowed are not filtered, so there is a trail of the decision"

**Effect:** Explicit failure-mode audit trail added to both `06-CONTEXT.md` T3-06 and `06-TIER-3-DESIGN-DECISIONS-FOR-REVIEW.md`. Captures: deliberate-trade-off rationale, known residual risk (non-US-exchange ADR with null MIC slips through), detection hook (per-holding eligibility-reason logging — deferred follow-up #5), remediation paths (flip to strict-1b OR escalate to 2c OpenFIGI), and 8-step decision lineage from 2026-05-14 Beta-6 sweep through team pre-confirmation today.

---

## Claude's Discretion

None this walkthrough — every decision had a user-locked stance or explicit defer.

---

## Deferred Ideas

All deferred items captured in `06-CONTEXT.md` `<deferred>` "Tier 3 Deferred (added 2026-05-15)" subsection:

- Bucket classifier (post-MVP; T3-01)
- Bucket-specific staleness thresholds (post-MVP; T3-02)
- Yahoo Finance → IBKR cutover (Phase 5 dependency; T3-02)
- Market-data persistence DB (post-MVP; T3-02)
- Anonymization of `RiskAssessment` data (post-MVP; T3-04)
- OpenFIGI active lookup (sub-option 2c; post-MVP; T3-06)
- Country-by-country curated ADR-sponsor allowlist (sub-option 1c; post-MVP; T3-06)

---

## Carry-forward to next session

- ✅ **Team formal ratification** — done 2026-05-15. All six T3-XX answers as drafted are the team's decisions; status flipped DRAFT → LOCKED.
- ✅ **T3-06 bundle** — shipping in companion commit (classifier relocate + F12 + F13 + spec amendment).
- **Compliance documentation arrival** — T3-03 + T3-04 content gets amended in config constants; structure unchanged.
- **`/gsd:plan-phase 6` rerun** — existing 5 plans were created against the original (pre-rescoping) CONTEXT.md and do not reflect Tier 3 ratified answers. Replan as the next planning step.

---

*Phase: 06-risk-engine-credit-modeling*
*Walkthrough date: 2026-05-15*
*Team ratification: 2026-05-15*
*Generated by `/gsd:discuss-phase 6` (no team sign-off mode); ratified separately the same day.*
