# Risk Engine — ECOA Reason-Code Taxonomy Decision Primer

> **Purpose:** This document explains Tier 3 Decision #3 for Phase 6 so that a non-specialist (including someone with no prior ECOA / Reg B background) can make an informed choice before formal lock-in via `/gsd:discuss-phase 6`.
>
> **Status:** Tier 3 design decision — implementation is complete in the loose-string form (Tier 1+2+4 shipped on `plaid-local-mvp`); the taxonomy lock is a new enum + mapping table, not new wiring. Phase 6 lock-in is blocked on confirming this and 4 other Tier 3 calls.

---

## What Is a "Reason Code" and Why Does It Matter?

Every credit decision the risk engine emits comes with a `reason_codes[]` array that explains why the decision landed where it did. Reason codes are how downstream consumers — operators, auditors, the cardholder, the credit bureau, the regulator — answer the question "why was my limit / APR set to that?"

**Today's reason codes are loose strings.** Examples currently emitted by `RiskComputeService` + `RiskInputAdapter`:

- `engine_v1_blended_ltv` (engine path fired with full coverage)
- `engine_fallback_placeholder` (coverage < 80% threshold, fallback recommendation served)
- `unconnected_30pct` (user never linked Plaid)
- `connected_12pct` (Plaid-linked user, default incentive tier)
- `holding_excluded_no_ticker` (individual Plaid holding had no resolvable ticker — e.g., a private-equity stub)
- `coverage_below_80pct` (aggregate coverage failure)
- `plaid_connected` / `portfolio_present` (positive context)
- `plaid_not_connected` (negative context)
- `unsecured_default_tier` (default APR tier applied)
- `no_recent_portfolio_refresh` (no Plaid refresh in N days)

Plus Phase 5.1's eligibility reason codes (`position_fixed_income`, `portfolio_naked_short_call`, `derivative_unknown_form`, etc. — closed enum already locked).

**The problem:** these are programmer-shaped strings, not regulator-shaped strings. They drift over time as new code paths emit new codes. They don't map cleanly to the categories regulators (or LendAPI's adverse-action notice generator) expect.

---

## The Regulatory Frame

Three regulations turn reason codes into a load-bearing audit surface:

### 1. ECOA / Regulation B — Adverse-Action Notices

When a creditor (23-street, via LendAPI) denies an application or issues credit on terms less favorable than requested, the applicant must receive an **adverse-action notice** stating the specific reason(s).

Reg B Appendix C, Model Notice B-9, lists **9 standard adverse-action reasons:**

1. Credit application incomplete
2. Insufficient number of credit references provided
3. Unacceptable type of credit references provided
4. Temporary or irregular employment
5. Unable to verify employment
6. Length of employment
7. Income insufficient for amount of credit requested
8. Excessive obligations in relation to income
9. Inadequate collateral

There's also a 10th category by convention: **"value or type of collateral not sufficient"** — directly relevant for portfolio-backed credit.

Notices must use these or substantially equivalent language. Loose engineering strings like `engine_fallback_placeholder` won't survive a regulator's review of a notice template.

### 2. FCRA §623 — Furnisher Dispute Resolution

The 2026-05-01 bureau-split decision (PROJECT.md [Bureau 2026-05-01]) puts 23-street on the furnisher side: 23-street reports cardholder tradelines TO bureaus via Metro 2 (Equifax / Experian / TransUnion). When a cardholder disputes a furnished tradeline, 23-street has 30 days to investigate and respond. The reason code is part of the audit trail that defends the furnished value.

If the cardholder disputes "my limit should be higher," 23-street must produce the `RiskAssessment` row that led to the current limit, including its reason codes, in a form that the bureau (and ultimately a regulator) can audit.

### 3. UDAAP — Unfair, Deceptive, or Abusive Acts or Practices

Reason codes that are misleading or that mask the real basis of a decision can trigger UDAAP exposure. "Insufficient collateral" is fine if accurate; `engine_fallback_placeholder` looks evasive if it surfaces verbatim in customer-facing communications.

---

## The Options

### Option A — Loose Strings + Manual Triage at Notice Time

Engine keeps emitting free-form strings. When an adverse-action notice fires, LendAPI's LMS (or a manual ops workflow) maps engine codes to ECOA categories at notice-generation time.

| Pros | Cons |
|---|---|
| Zero engine-side code change | Mapping logic lives in two places (engine emits; LMS/notice maps) — drift risk |
| Engine codes can be more granular than ECOA's 9 categories — useful for engineering debugging | Audit trail is fragile: regulator asks "why did you say 'inadequate collateral'?" — answer requires reconstructing the engine→ECOA mapping by reading code |
| | Compliance review will flag the unmapped strings as ambiguous |
| | When LMS owner changes (e.g., we swap Embarc → Peach), the mapping logic has to be rewritten |

### Option B — Build a Static Mapping Table (recommended)

Each engine reason code is statically mapped to one ECOA category (or "credit_extended_as_requested" for approvals). The mapping is code-level, version-controlled, auditable, and lives in a single file.

| Pros | Cons |
|---|---|
| Single source of truth — engineering, ops, compliance all read the same table | New engine codes require updating the table (good — forces explicit categorization on add) |
| Audit-defensible: regulator asks "why did `engine_fallback_placeholder` map to 'inadequate collateral'?" — 23-street shows the table + the rationale comment | Some codes don't fit perfectly into ECOA's 9 categories (e.g., `no_recent_portfolio_refresh` is closer to "application incomplete" than "inadequate collateral") |
| Easy to evolve: when LendAPI or compliance gives feedback, change the mapping cell, not the engine | The "approval-with-terms" cases (`unconnected_30pct`, `connected_12pct`) need careful framing: ECOA's adverse-action rules don't apply when credit is extended on the offered terms |

### Option C — Replace Engine Codes With ECOA Codes Directly

Engine emits only ECOA codes. No separate engineering taxonomy.

| Pros | Cons |
|---|---|
| Simplest mapping (none needed) — engine output = regulatory output | Loses engineering-level detail — "why did this user get the fallback?" requires log digging |
| Maximum auditability | Two users with very different underlying causes (no ticker resolution vs. options-heavy portfolio) collapse to the same code; bad for debugging |
| | Engine becomes coupled to ECOA — if regulations change, engine output schema changes |
| | Phase 5.1 already emits granular eligibility codes; we'd lose that granularity |

---

## Suggested Mapping Table (Option B Strawman)

This is what the new `apps/api/src/risk-engine/reason-codes.ts` enum + mapping would look like. Open for revision in the discuss-phase.

| Engine code | ECOA / Reg B category | Rationale |
|---|---|---|
| `engine_v1_blended_ltv` | `credit_extended_as_requested` | Approval; engine ran cleanly with full coverage |
| `connected_12pct` | `credit_extended_as_requested` | Approval-with-terms; 12% APR is the incentive tier — terms are the offer, not adverse |
| `unconnected_30pct` | `credit_extended_as_requested` | Approval-with-terms; 30% APR is the standard unsecured offer — not adverse action under ECOA when those are the offered terms |
| `engine_fallback_placeholder` | `inadequate_collateral` | Coverage < 80% threshold; engine can't confidently price collateral, falls back |
| `holding_excluded_no_ticker` | `inadequate_collateral` | Individual holding contributes to coverage shortfall |
| `coverage_below_80pct` | `inadequate_collateral` | Aggregate coverage failure |
| `no_recent_portfolio_refresh` | `credit_application_incomplete` | Stale data; user must refresh Plaid |
| `plaid_link_required` (Decision #5) | `credit_application_incomplete` | Re-auth needed; not denial, just incomplete |
| `assessment_pending` (Decision #2 cold-start) | `credit_application_incomplete` | User hasn't been assessed yet |
| `portfolio_naked_short_call` (Phase 5.1) | `inadequate_collateral` | Uncapped-loss strategy disqualifies collateral |
| `position_fixed_income` (Phase 5.1) | `inadequate_collateral` | Asset class not eligible for collateralization |
| `position_alternatives` (Phase 5.1) | `inadequate_collateral` | Asset class not eligible |
| `derivative_unknown_form` (Phase 5.1) | `inadequate_collateral` | Fail-closed reject on ambiguous derivative |
| `portfolio_present` | (context, not adverse) | Positive context only; not surfaced in adverse-action notices |
| `plaid_connected` | (context, not adverse) | Positive context only |
| `plaid_not_connected` | (context, not adverse) | Negative context, but with `unconnected_30pct` as approval-with-terms it doesn't trigger an adverse-action notice |

**Implementation note:** the table includes a `context_only` flag for codes that describe state without driving an adverse-action category (e.g., `plaid_connected`). These are emitted for engineering visibility but excluded from notice generation.

---

## Recommendation

**Option B.** Lock the taxonomy as an enum in `apps/api/src/risk-engine/reason-codes.ts`, with a mapping table from engine code → ECOA category + a per-row rationale comment. Use the strawman above as the starting point; expect 2–3 cells to change after a compliance-counsel pass.

The mapping table is a **regulatory artifact** as much as a code artifact. Treat its review with the same rigor as a contract. Diff it carefully on every change.

---

## Code Hook (Where the Decision Lands)

This decision creates a small new file but no engine surface change.

| Surface | Today | After lock-in |
|---|---|---|
| Engine reason-code emission sites | `RiskComputeService`, `RiskInputAdapter`, `EligibilityService` all emit strings | No change — same strings, same emission paths |
| Reason-code taxonomy | Implicit — strings scattered across the codebase | New file `apps/api/src/risk-engine/reason-codes.ts` exports `REASON_CODES` enum + `mapToECOA(code) → ECOACategory` mapping |
| Existing eligibility codes (Phase 5.1) | Closed enum `REASON_CODES` in `apps/api/src/eligibility/types/reason-codes.ts` | Merge or import into the unified taxonomy file — eligibility codes are the precedent for the closed-namespace shape |
| Adverse-action notice generation | Doesn't exist | Phase 6.5 LendAPI integration — LMS owns notice text generation; 23-street exposes ECOA codes via mapping |
| Audit query | `SELECT reason_codes FROM risk_assessments WHERE user_id = ?` returns strings | Same query; downstream code can `.map(mapToECOA)` to get the regulatory view |

Estimated implementation: ~1 hour for the file + mapping function + 5–10 unit tests covering each code's mapping. Zero engine logic changes.

---

## Cross-Dependencies

- **Phase 5.1 eligibility codes:** the `REASON_CODES` enum at `apps/api/src/eligibility/types/reason-codes.ts` is already a closed namespace. The Phase 6 risk-engine codes should follow the same pattern. The decision here is whether to merge them into one taxonomy file or keep two parallel ones. **Recommendation: merge into one** at `apps/api/src/risk-engine/reason-codes.ts` — eligibility codes are a strict subset of "reasons the engine could surface," and a unified namespace simplifies the ECOA mapping table. The existing eligibility threat-model T-5.1-05 (closed reason-code namespace) carries over to the unified file.
- **Decision #5 (degraded-Plaid):** adds the new code `plaid_link_required` to the taxonomy. Listed in the strawman above.
- **Decision #2 (latency budget):** adds the new code `assessment_pending` for cold-start path. Listed in the strawman above.
- **Decision #4 (retention):** the mapping is decoupled from retention; reason codes are part of every `RiskAssessment` row so they're retained as long as the row is retained.
- **LendAPI integration question (Track A blocker #1 + #5):** does the LMS own the adverse-action notice template generation, or does 23-street? If LMS owns: 23-street exposes ECOA codes via the mapping; LMS converts to notice text. If 23-street owns: 23-street also owns template content. **Strawman: LMS owns notice generation** (Embarc/Peach should support this natively for revolving-credit cards — confirm during integration).
- **BUREAU-01 (Metro 2 furnishing):** Metro 2 has its own "reason for closure" codes for closed accounts. Those are a separate Metro-2-specific code set, not ECOA. Mapping is one extra cell per row but doesn't affect the engine-side taxonomy.

---

## What Could Make Us Revisit This Later

- **Reg B revision:** the 9 standard categories haven't changed in decades but periodic revisions happen. Update the mapping table.
- **State-specific adverse-action rules:** some states (NY, CA) have augmented adverse-action requirements layered on Reg B. If 23-street ever needs per-state notice variants, mapping table gains a state column.
- **Adverse-action notice automation in Phase 6.5:** when LendAPI's notice generator is wired up, expect 1–2 cells to be tweaked based on its actual template language.
- **New engine code paths:** when post-MVP scope adds LTV-driven collateralized recommendations, new codes like `collateral_haircut_excessive` will need mapping. Make adding-a-code require a mapping-table update via code review — no orphan codes.

---

## Next Steps

After reviewing this primer, run `/gsd:discuss-phase 6` and confirm:

1. Option B (static mapping table in a new `reason-codes.ts` file) is the locked approach.
2. The strawman mapping (above) is the starting point — flagging any cells where the rationale needs compliance-counsel review.
3. Phase 5.1's eligibility-reason-code enum is merged into the unified `apps/api/src/risk-engine/reason-codes.ts` (or imported from it).
4. Adverse-action notice generation lives in LendAPI's LMS (per strawman); 23-street exposes ECOA codes via the mapping — to be confirmed during the LendAPI integration.

These confirmations will complete the Reason-Code Taxonomy section in `06-CONTEXT.md` and remove one of the five Tier 3 blockers for Phase 6.5.

---

_Created: 2026-05-14_
_Owner: Review before `/gsd:discuss-phase 6` lock-in (compliance counsel review recommended before final commit)_
_Companion docs: `.planning/todos/pending/2026-05-08-risk-engine-backend-lift.md`, `.planning/PROJECT.md` Key Decisions [Bureau 2026-05-01], `06-TIER-3-DESIGN-DECISIONS-FOR-REVIEW.md`, `apps/api/src/eligibility/types/reason-codes.ts` (Phase 5.1 enum precedent)_
