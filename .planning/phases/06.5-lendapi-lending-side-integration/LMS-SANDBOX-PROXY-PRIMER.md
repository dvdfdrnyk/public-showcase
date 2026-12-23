# LMS Sandbox Proxies — Decision Primer

> **Purpose:** This document explains how the two trickiest Phase 6.5 success criteria — **#5 Metro 2 bureau furnishing** and **#7 interchange settlement reconciliation** — should pass in a demo-only / Railway / vendor-sandbox posture, where no real bureaus and no real Visa/MC interchange flows are reachable.
>
> **Status:** Phase 6.5 SPEC is in active drafting; ambiguity score 0.25; only the Acceptance Criteria dimension remains under min (0.68 vs 0.70). This primer is what unblocks Round 3 of the Socratic interview.
>
> **Why it's a primer not a plain question:** the right sandbox proxy depends on real-world FCRA / Reg V / Visa interchange mechanics that aren't obvious from the success criteria alone. Picking the wrong proxy here makes #5/#7 either an empty pass (no compliance signal) or an impossibly-scoped pass (real bureaus + real settlement).

---

## The Two Success Criteria (verbatim from ROADMAP.md)

> **#5** Metro 2 monthly tradeline reports fire from the LMS to the major bureaus per BUREAU-01, and FCRA §623 furnisher disputes route through the LMS for resolution.
>
> **#7** Interchange settlement flow is wired end-to-end (card processor → issuing bank → LMS posting) such that the net interchange margin per REVENUE-01 can be reconciled against the LMS ledger.

Both criteria, **as written**, presume production-live wiring. In demo-only mode neither is reachable as written. We need explicit sandbox proxies.

---

## Background: What Real Metro 2 Furnishing Looks Like

### The flow in production

```
23-street → LMS (Peach or Embarc)
  ↓ (LMS owns the loan ledger)
  Metro 2 file generation (monthly batch — typically 1st of each month)
  ↓
  e-OSCAR transmission to TU + Equifax + Experian (three separate transmissions)
  ↓
  Bureaus update consumer tradeline records (~2–10 day lag to appear on credit reports)
  ↓
  Consumer disputes a tradeline (FCRA §611, §623)
  ↓
  Bureau emits ACDV (Automated Consumer Data Verification) message via e-OSCAR back to LMS
  ↓
  LMS routes ACDV to 23-street for response within 30 days (FCRA §623(a)(8))
  ↓
  23-street investigates + responds → LMS emits AUD (Automated Universal Dataform) back to bureau
```

### Metro 2 file format

Metro 2 is a **fixed-width text format** maintained by the Consumer Data Industry Association (CDIA). One row per tradeline per consumer per reporting period. Key fields:

- **Header record** — reporting bureau, reporter ID, processing date, reporter name
- **Base segment** — consumer SSN/name/address/DOB, account number, account type, status, balance, payment history (24-month grid), date opened, date of last payment, ECOA code, terms duration
- **Tail segments** — K1 (original creditor), K2 (purchased portfolio), K3 (specialty), L1 (account-status change details), N1 (employment), M1 (mortgage), J1/J2 (associated consumers)

### FCRA §623 furnisher obligations (the load-bearing legal hooks)

- **Accuracy (§623(a)(1)(A))** — furnisher must not knowingly report inaccurate information.
- **Updates (§623(a)(2))** — furnisher must promptly correct inaccuracies and notify bureaus.
- **Disputes (§623(a)(8))** — furnisher must investigate consumer disputes received via the bureau within 30 days; if dispute is meritorious, correct and notify all bureaus.
- **Identity theft (§623(a)(6))** — furnisher must accept identity-theft reports and cease reporting disputed accounts.

**23-street retains §623 liability** even when furnishing is delegated to the LMS (per BUREAU-01: "23-street retains FCRA liability even when dispute resolution is delegated to the LMS"). The LMS is a vendor — the furnisher-of-record is 23-street.

### Why demo-only can't transmit

Bureaus require a contract + furnisher ID + e-OSCAR membership + Metro 2 certification + production data quality SLAs. No demo posture meets these. Even if we wanted to transmit, the bureaus would reject our submissions. The only "real" outputs Phase 6.5 can produce on the Metro 2 axis are:

1. A correctly-formatted Metro 2 file written somewhere local
2. A simulated ACDV dispute that 23-street can route + respond to (without bureau involvement)

---

## Background: What Real Interchange Settlement Looks Like

### The flow in production

```
Cardholder swipes card at merchant
  ↓
  Merchant acquirer (bank) submits authorization request to Visa/MC network
  ↓
  Visa/MC routes to issuer's processor (the card processor)
  ↓
  The card processor forwards authorization to issuer's bank-of-record (the issuing bank)
  ↓
  The issuing bank checks credit line + holds amount → APPROVE/DECLINE
  ↓
  Cardholder transaction succeeds; auth becomes a "pending" charge
  ↓
  (T+1 to T+2) Merchant acquirer submits clearing batch via Visa/MC
  ↓
  Visa/MC computes interchange: transaction amount × interchange rate
  ↓
  Net settlement T+1 to T+2:
    Acquirer bank pays issuer bank: (transaction amount − interchange fee)
    Issuing bank receives: interchange fee minus the card processor's processing fee
    23-street's net (per REVENUE-01): interchange − cashback − processor fee
  ↓
  The issuing bank posts settlement into its core ledger
  ↓
  23-street's LMS receives the posted transaction:
    - Debits the cardholder's revolving balance by the transaction amount
    - Credits cashback adjustment of 1.5% of the transaction amount (REVENUE-02)
    - Records the net interchange line for 23-street's revenue accounting
  ↓
  All three movements reconcile on the cardholder's statement at month-end
```

### The reconciliation problem

There are **three parallel ledgers** for one logical transaction:
1. **Card processor ledger** — issuer-side authoritative on auth + interchange
2. **Issuing bank core ledger** — bank-of-record authoritative on actual funds settlement
3. **LMS ledger** (Peach/Embarc) — loan-product authoritative on cardholder balance + cashback + revenue

Phase 6.5 criterion #7 requires that all three reconcile. In production this is a non-trivial recurring reconciliation job — vendor APIs disagree on event timing and amount granularity.

### Why demo-only can't settle

The card processor's sandbox doesn't connect to Visa/MC. The issuing bank's sandbox doesn't connect to FedWire. No real money moves. Sandbox webhooks emit *simulated* interchange amounts but the underlying settlement-rail flow doesn't exist. The only "real" outputs Phase 6.5 can produce on the interchange axis are:

1. A simulated card-processor webhook → LMS-sandbox posting → CI assertion that the three ledger numbers match for a known fixture
2. A schema validation that 23-street's reconciliation service correctly maps card-processor events to LMS entries
3. A 23-street-internal ledger fixture that asserts the net arithmetic

---

## The Three Options — Side-by-Side

### Option A — File/Webhook-Based Proxies (HIGHEST FIDELITY)

**For #5 Metro 2:** The chosen LMS sandbox (Peach or Embarc) generates a well-formed Metro 2 file (or row payload) for a known set of demo cardholders on a configured monthly cadence. The file lands in a known location (S3, log, DB row). 23-street's CI test:
1. Asserts the file conforms to Metro 2 fixed-width specification (column positions, field types)
2. Asserts expected values for a fixture cardholder (account number, status, balance, payment history)
3. Asserts the FCRA §623 dispute pipeline: when a simulated ACDV is injected, the LMS routes it to 23-street's `DisputeController`, 23-street posts a response within the 30-day window, and the LMS emits the AUD response.

No transmission to real bureaus.

**For #7 Interchange:** The card processor's sandbox emits a transaction webhook (`transaction.created`) with simulated authorization + clearing amounts. 23-street's `InterchangeReconciliationService`:
1. Receives the card-processor webhook
2. Reads the LMS sandbox's ledger for the same transaction reference
3. Computes net interchange = gross interchange − cashback (txn × 1.5%) − processor fee
4. Posts a reconciliation row in 23-street's internal `interchange_reconciliation` table with all four values matched

CI assertion: for a fixture $100 transaction, the reconciliation row contains the expected `{gross, cashback, processor_fee, net}` values from the fixture's configured rates, and the LMS ledger entry has balance += $100, cashback_credit -= $1.50.

| Pros | Cons |
|------|------|
| End-to-end pass/fail clarity — assertion is grounded in real LMS output + real card-processor webhook | Requires LMS sandbox to support Metro 2 generation (Peach: yes per public docs; Embarc: TBD per pre-commit blocker #2 in `2026-05-01-lendapi-vendor-evaluation.md`) |
| Compliance signal is meaningful — Metro 2 schema conformance + §623 dispute round-trip both verified | Requires the card processor's sandbox to support transaction webhook emit (well-established; low risk) |
| Reusable for production smoke testing — same fixtures, swap sandbox→prod env vars | Higher implementation cost — Metro 2 schema validation + dispute round-trip is ~2 weeks of work |
| Acceptance criterion #5/#7 maps to clean CI test | If LMS sandbox can't do Metro 2 generation, this option silently degrades to Option B |

**When this fits:** the LMS sandbox can produce a Metro 2 artifact AND we want compliance-grade verification before declaring Phase 6.5 done. Aligns with "production-credentials-validated" posture if we ever shift off demo-only.

---

### Option B — Schema-Only Proxies (LOWER FIDELITY, LOWER VENDOR DEPENDENCY)

**For #5 Metro 2:** 23-street writes its own Metro 2 row to an internal `metro2_staging` table with the correct schema, populated from fixture data. No LMS involvement. CI asserts schema validity. No FCRA §623 dispute round-trip — dispute handling stays a `TODO(post-phase-6.5)`.

**For #7 Interchange:** 23-street writes interchange ledger entries based on a hardcoded fixture. No card-processor sandbox webhook integration. CI asserts that 23-street's `InterchangeService` produces the correct net arithmetic from a transaction input.

| Pros | Cons |
|------|------|
| Lowest vendor-sandbox dependency — works even if Embarc lacks Metro 2 capability | Compliance signal is weak — schema validation alone doesn't prove dispute pipeline works |
| Faster to ship (~3 days of work for both criteria) | §623 dispute round-trip stays TODO — 23-street retains liability with no verification |
| Decoupled from vendor decisions — Phase 6.5 can ship before LMS pick is finalized | Acceptance criterion as written ("Metro 2 fires FROM THE LMS") is technically not met |
| Doubles as the in-house fallback if neither LMS supports Metro 2 natively | Reconciliation is internal-only — processor/bank/LMS three-ledger reconciliation problem unverified |

**When this fits:** the LMS sandbox can't reliably produce Metro 2 output, vendor decisions are unresolved, or we want Phase 6.5 to ship before the Track A LendAPI/Peach integration questions settle.

---

### Option C — Defer #5 and #7 Entirely

**For #5 Metro 2:** Phase 6.5 ships #1–#4 + #6 as full pass/fail. #5 becomes an explicit `TODO(phase-6.5b)` — a follow-up phase tasked solely with bureau-furnishing wire-up after the LMS vendor is locked.

**For #7 Interchange:** Same — `TODO(phase-6.5b)` for interchange reconciliation.

| Pros | Cons |
|------|------|
| Phase 6.5 scope shrinks by ~30% — ships faster | ROADMAP says these are Phase 6.5 success criteria — deferral is a roadmap rewrite |
| Both criteria have the most vendor-sandbox unknowns — deferring isolates the unknown into a follow-up phase | Two of seven criteria deferred means "Phase 6.5 done" no longer = "lending-side integration done"; need a follow-up phase tracked separately |
| Reduces vendor-decision coupling — Phase 6.5 ships before LendAPI/Peach selection finalized | Compliance / revenue accounting both deferred — open audit holes |
| Lower regret risk — if vendor pick changes mid-Phase-6.5, the deferred criteria don't have to rework | Conflicts with the user's R1 answer "all 7 success criteria as separate pass/fail" — that answer locked all 7 |

**When this fits:** vendor decisions are still upstream of this phase AND ROADMAP can absorb a Phase 6.5 → Phase 6.5a + Phase 6.5b split.

---

### Option D — Asymmetric: File-Proxy for #5, Schema-Only for #7

**For #5 Metro 2:** Option A — full LMS Metro 2 file generation + §623 dispute round-trip.
**For #7 Interchange:** Option B — 23-street-internal schema validation + arithmetic check only; no card-processor webhook integration.

**Rationale:**
- Metro 2 furnishing is **compliance-critical** under FCRA. Getting it wrong has direct consumer-harm + regulatory consequences. The dispute pipeline must work end-to-end to validate 23-street's §623 liability posture.
- Interchange settlement is **revenue accounting**. Getting the schema right + the arithmetic right is sufficient at demo-only stage. The processor→bank→LMS three-ledger reconciliation is a real production concern but doesn't carry compliance risk if it's wrong at sandbox stage.

| Pros | Cons |
|------|------|
| Rigor matches downstream consequence — compliance gets full proxy; accounting gets light proxy | Adds complexity — two different proxy patterns to maintain |
| Recognizes Metro 2 is the higher-risk surface in production | Still requires Metro 2-capable LMS sandbox (Embarc TBD risk persists) |
| Smaller scope than Option A; larger compliance signal than Option B | Acceptance criterion #7 as written ("card processor → issuing bank → LMS reconciliation") is not technically met for the three-ledger problem |
| Allows ROADMAP to keep #5 and #7 as Phase 6.5 criteria (no roadmap rewrite) | Defends a position that might re-litigate during code review |

**When this fits:** the user wants Phase 6.5 to keep all 7 criteria but recognizes that #5 and #7 should not have identical rigor in demo-only mode.

---

## Decision Matrix

| | Option A | Option B | Option C | Option D |
|---|---|---|---|---|
| **Metro 2 sandbox proxy** | LMS file + §623 round-trip | 23-street-internal schema only | Deferred to Phase 6.5b | LMS file + §623 round-trip |
| **Interchange sandbox proxy** | Card-processor webhook + LMS reconciliation | 23-street-internal arithmetic only | Deferred to Phase 6.5b | 23-street-internal arithmetic only |
| **Phase 6.5 scope** | All 7 criteria | All 7 criteria | 5 criteria | All 7 criteria |
| **Implementation time** | ~3 weeks | ~3 days | ~1 week | ~2 weeks |
| **Vendor-sandbox dependency** | High (Metro 2 + card processor) | Low | None | Medium (Metro 2 only) |
| **Compliance signal** | High (§623 verified) | Low | None | High (§623 verified) |
| **Revenue accounting signal** | High (three-ledger reconciled) | Medium (arithmetic only) | None | Medium (arithmetic only) |
| **Vendor-decision coupling** | High | Low | None | Medium |
| **Roadmap rewrite needed** | No | No | Yes | No |

---

## Recommendation

**Option D (Asymmetric)** is the strongest default for the demo-only / Railway / sandbox posture, for three reasons:

1. **Rigor matches downstream consequence.** Metro 2 furnishing carries direct FCRA §623 liability for 23-street even in production. Getting the dispute pipeline working end-to-end on sandbox surfaces design issues now (e.g., 30-day SLA enforcement, ACDV → AUD round-trip latency, 23-street's response template format) that would otherwise surface during a real consumer dispute and trigger a real audit finding. Interchange settlement is real money in production but at sandbox stage it's accounting math; the three-ledger reconciliation problem is a production concern not a demo concern.

2. **Preserves the R1 lock.** User answered Round 1 Q3 with "all 7 success criteria as separate pass/fail." Option D keeps all 7 in scope; Option C breaks that lock.

3. **Lowest vendor-decision coupling that still gives compliance signal.** Option A requires Embarc-or-Peach to support Metro 2 sandbox output AND card-processor sandbox webhook delivery — two upstream dependencies. Option D only depends on the Metro 2 sandbox capability (which Peach's public docs show and Embarc is TBD on per pre-commit blocker #9). Interchange goes 23-street-internal, decoupling Phase 6.5 from card-processor sandbox surprises.

**Caveat:** Option D's Metro 2 leg depends on the LMS pick. If Embarc is selected and turns out to have no native Metro 2, **fall back to Option B for #5** (in-house Metro 2 generator stays 23-street-internal). The transition path from D→B for criterion #5 is mechanical: replace LMS-sandbox-generated file with 23-street-generated file; everything else stays the same.

---

## Definition of "Pass" Under Option D

**Criterion #5 — Metro 2 furnishing:**
- [ ] LMS sandbox emits a Metro 2 file (or row payload) on configured monthly cadence for 3+ fixture cardholders
- [ ] File conforms to CDIA Metro 2 fixed-width specification (validated by external schema validator OR 23-street's own validator with documented spec compliance)
- [ ] For a fixture cardholder, the Metro 2 row reflects the expected `account_status`, `current_balance`, `payment_rating`, `terms_duration`, `ECOA_code` values
- [ ] When a fixture ACDV is injected into the LMS sandbox, 23-street's `DisputeController` receives it within 30 seconds
- [ ] 23-street posts a fixture response within the 30-day SLA window
- [ ] LMS sandbox emits the corresponding AUD response back to the dispute origin

**Criterion #7 — Interchange settlement reconciliation (Option D variant):**
- [ ] 23-street's `InterchangeService` accepts a transaction input (amount, merchant, timestamp)
- [ ] Service computes `{gross_interchange: txn × interchange_rate, cashback_credit: txn × 1.5%, processor_fee: txn × processor_fee_rate, net_revenue: gross_interchange − cashback_credit − processor_fee}`
- [ ] For fixture $100 transaction, output equals the fixture's expected four values exactly (no rounding loss)
- [ ] Service writes a `interchange_reconciliation` row in 23-street's internal table with all four values
- [ ] CI test asserts arithmetic correctness across 5+ fixture transactions at varying amounts (round numbers + odd cents)
- [ ] **`TODO(phase-6.5b)`:** full processor-bank-LMS three-ledger reconciliation deferred to Phase 6.5b when production-credentials-validated posture activates

---

## Open Sub-Questions (downstream of this primer)

These don't block Round 3 but should surface in discuss-phase:

1. **What Metro 2 file location?** S3 sandbox bucket, in-DB blob column, or local filesystem in the Railway demo? Affects CI test harness design.

2. **What's the "demo cardholder" set?** Reuse the Phase 7 demo accounts (4 accounts, $512K portfolio) or create a dedicated lending-side fixture set?

3. **What's the fixture ACDV format?** Real e-OSCAR ACDV XML schema vs simplified JSON proxy?

4. **Should 23-street build a CDIA Metro 2 validator or rely on a vendor library?** Vendor libraries exist (Equifax CompliMate, Experian Source One); none have permissive licenses suitable for embedding in a demo build.

5. **Where does the `interchange_reconciliation` table live?** In the same Prisma schema as `RiskAssessment` + `eligibility_evaluation`, or a separate `lending_side` schema for forward-compatibility with the Phase 6.5b production-credentials swap?

---

## Source References

- ROADMAP.md Phase 6.5 success criteria #5 + #7 (lines 247 + 249)
- REQUIREMENTS.md BUREAU-01 (line 134) + REVENUE-01..03 (lines 83–85) + LENDAPI-02 (line 106)
- `.planning/PROJECT.md` Key Decisions: Credit bureau split (2026-05-01, line 137) + Revenue model swap (2026-05-01, line 136)
- `.planning/research/VENDOR-STACK-SWAPS.md` §3.3 (LMS evaluation) + §4 (pre-commit blockers)
- `.planning/todos/pending/2026-05-01-lendapi-vendor-evaluation.md` blockers #8 (cashback) + #9 (Metro 2)
- FCRA §623 codified at 15 U.S.C. § 1681s-2
- CDIA Metro 2 format reference: https://www.cdiaonline.org/standards/metro-2/
- The card processor's transaction webhook docs

---

*Phase: 06.5-lendapi-lending-side-integration*
*Primer created: 2026-05-16*
*Resolves: Round 3 deferred question — what sandbox proxies for criteria #5 + #7 in demo-only mode*
*Next step: User reviews primer → resumes Socratic interview Round 3 with Option A/B/C/D decision*
