# Deferred Items — Phase 10 (MCA Parser)

Out-of-scope discoveries logged during plan execution. NOT fixed in the plan that found them.

## 10-07: Pre-existing `test_claim.py` failures from shared-DB pollution — ✅ RESOLVED (2026-06-12 resume session)

**RESOLUTION:** Added a module-local autouse fixture `_isolate_claim_queue` in
`tests/test_claim.py` that, before each claim test, deletes EXACTLY `claim()`'s eligible set
(`status='queued'` OR an `in_progress` row with an expired `visible_at` lease) — never terminal
or future-leased rows. Each claim test now starts from an empty claimable queue regardless of
shared-DB cruft; the per-test `finally` cleanup is retained (defense in depth). NOT a logic change
to `claim.py` (the primitive is correct). **Verified against 137 leftover claimable rows on :5434:
`test_claim.py` 6/6 green, full worker suite 96 passed / 2 deselected (exit 0), and the run left
parse_job at 0/0 (cruft cleared, zero leak).** The 10-16 acceptance gate's full py run is now clean.
The original analysis is preserved below for the record.

### Original analysis (now resolved)

**Found during:** 10-07 baseline run (before any 10-07 change).
**Symptom:** 5 failures in `tests/test_claim.py` (`test_claim_flips_queued_to_in_progress`,
`test_two_concurrent_claimers_get_different_jobs`, `test_fresh_in_progress_not_reclaimed`,
`test_mark_complete_ownership_guard`, `test_mark_failed_ownership_guard`).
**Root cause:** The dedicated SUS Postgres on :5434 had ~28 leftover `parse_job` rows from a
prior session's run (org `org_aaaa1111`, all `in_progress` with expired-ish leases). `claim()`
orders by `created_at` globally (correct production behavior), so it leases one of those
stale rows instead of the test's freshly-inserted row — the per-test `org_id` isolation in
`test_claim.py` only scopes its own cleanup, not the global claim ordering. NOT a logic bug in
`claim.py`; the claim primitive is correct. Pre-existing — present before any 10-07 edit, and
NOT caused by 10-07 changes (10-07 adds reconciliation + the failure ladder; it does not touch
`claim.py` or `test_claim.py`).
**Why deferred:** Out of scope for 10-07 (Req 6 + Req 7). Fixing it belongs with the queue/claim
plan (10-05) or a test-hygiene pass: either (a) clear `parse_job` before the claim suite via an
autouse fixture, or (b) have `test_claim.py` scope claims to a per-run sentinel so global rows
can't be picked up. 10-07's own DB-touching tests are written to be robust against this
pollution (they insert + drive their own jobs by id, and never depend on global `claim()`
ordering).
**Suggested owner:** 10-05 follow-up or a dedicated test-hygiene task.

**10-09 re-confirmation (2026-06-12):** Same 6 `test_claim.py` failures observed in the
10-09 baseline (the leftover `parse_job` count is now 32). Unchanged and still out of scope —
10-09 (scrub metrics / position detection / fraud signals / summary PDF) does not touch
`parse_job`, `claim.py`, or `test_claim.py`. All 10-09 DB-touching tests insert + drive their
own rows under a unique per-run org and clean up in a `finally`, so they add zero net rows.

**✅ LANDED 2026-06-12 (resume session)** — the autouse isolation described above shipped, so the
10-16 acceptance gate's full py run is clean. (Originally: "Should land BEFORE Wave 6's 10-16
acceptance gate, which runs the full e2e spine + 5 selling-state assertions including a full py run.")

## 10-14: "Best offer" formula — ✅ RESOLVED (founder review 2026-06-12, resume session)

**Found during:** Wave 5 / 10-14 (offer comparison, req 12) — the `multi_offer` fixture was
self-contradictory about which offer is "best".
**Resolution (founder review, 2026-06-12):** the BLOCKING review is CLOSED. The founder weighed
lowest factor rate vs. lowest total payback vs. APR/cost-of-capital and **confirmed lowest factor
rate as the locked v1 rule** (for a classic MCA, factor rate is the honest cost-per-dollar; total
payback merely rewards smaller advances). Two changes shipped this session:
  1. the screen-9 highlight is now LABELLED — `compareOffers` returns a machine-readable
     `bestOfferCriterion` (`'lowest_factor_rate'`) so the FE renders WHY a row won (10-15 reads it
     from the API, never hardcodes the rule);
  2. artifacts re-synced — `tracking.service.ts`/`.controller.ts` comments flipped
     provisional→confirmed, `offer-comparison.e2e-spec.ts` asserts the criterion (4/4 green),
     `selling_states.py` `_multi_offer` adds `best_offer_criterion`, and 10-15/10-16 plans lock it.
**Tracked-at (now closed):** moved `pending/2026-06-12-phase10-best-offer-formula-review.md` →
`resolved/`.

### → Phase 11 carryover: per-org CUSTOMIZABLE best-offer weighting
The founder's secondary ask — "expand the options for what goes into best-offer with
customization" — is intentionally NOT built in Phase 10. v2 = a per-org/per-broker preference that
weights {factor rate, total payback, term, payment cadence, amount-vs-requested} into the ranking,
a broker-preference config surface that belongs with the other Phase 11 external/preference
surfaces (e.g. the shareable lender link). The v1 API shape already anticipates it: a Phase 11 rule
change only needs to vary `bestOfferCriterion` (and the comparator), with no schema change.
