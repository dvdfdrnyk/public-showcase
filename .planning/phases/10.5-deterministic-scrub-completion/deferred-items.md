# Phase 10.5 — Deferred Items

Out-of-scope discoveries logged during execution (per the executor scope-boundary rule).
These are NOT fixed by the discovering plan; they are recorded for the owning plan / verifier.

---

## DEFERRED-10.5-B: analytics.e2e fails when the FULL api e2e suite runs in one process (shared-:5434 cross-suite isolation debt) — PRE-EXISTING, not 10.5

- **Discovered during:** W2 close-out integration gate (`pnpm test:e2e`, all 18 suites, one jest process) — 108/109 passed; the 1 red was `analytics.e2e-spec.ts › GET /analytics/operational` (`parseFailureRate` Expected 0.2 / 1-of-5, Received 0.04 / 1-of-25).
- **Root cause (proven, NOT a 10.5 regression):**
  - `analytics.service.ts` `parseFailureRate` = `parseJob.count({ where: { orgId } })` over ALL of the org's parse jobs.
  - `/dev/seed-two-orgs` hands EVERY e2e suite the **same fixed** orgA/orgB. Many suites seed parse_jobs under that shared orgA and don't all clean up, so when analytics runs LATE in the full process it sees ~20 other-suite rows + its own 5 = 25 → 1/25.
  - **Empirical proof it is pre-existing + transient:** the analytics source + spec are **byte-identical to `main`** (`git diff fe767e4..HEAD` over `src/analytics` + the spec = empty); the dev-seed (`dev/dev.controller.ts`) was last touched at 10-04 and creates **zero** parse jobs; and run **in isolation from a clean `parse_job` table the suite passes 4/4** and cleans back to 0. 10.5 (W0–W2) did not touch the analytics path.
- **Class:** the SUS analog of the Phase-10 `test_claim.py` shared-DB flakiness (deferred-items / `2026-06-09-b2b-e2e-teardown` for the b2b side). The real fix is cross-suite e2e isolation (per-suite unique orgs OR a global per-suite DB reset), which touches many suites and is out of scope for 10.5 execution.
- **Status / impact:** does NOT block 10.5. W2's own suites + the api unit suite (64/64) are green; the full-suite red is this ordering artifact only. Verifier should run e2e suites per-file (or fix isolation) rather than treat the single-process full-run red as a 10.5 defect.

## DEFERRED-10.5-A: api-side schema-shape guard stale (model count 19 -> 21) — ✅ RESOLVED 2026-06-18 (orchestrator cross-plan fix)

> **RESOLVED 2026-06-18 (orchestrator, W2 close-out).** Fixed `api/test/schema.spec.ts`: count bumped 19→21, and `MODELS` had been missing BOTH `OrgSetting` (Phase-10 10-18) and `Discrepancy` (10.5-01) — added both. The strict `@@index([orgId])` tenant-invariant was relaxed to also accept `orgId @unique` so the singleton-per-org `OrgSetting` (one settings row per tenant, where the `@unique` IS the index) passes without weakening tenant isolation. schema.spec → 8/8 green. This was the only red in the api suite after W2.

- **Discovered during:** plan 10.5-05 execution (running `pnpm test` unit suite from `api/`).
- **File:** `underwriting-system/code/api/test/schema.spec.ts`
- **Symptom:** two assertions fail —
  - `declares exactly the 19 SUS models` (expects 19; the schema now has 21)
  - `maps every model to a snake_case table (@@map)` (expects `@@map` count == 19; now 21)
- **Root cause:** plan **10.5-01** added the `§1` identity columns and the new `Discrepancy`
  model to `api/prisma/schema.prisma` (commit `4792378`) and updated the WORKER-side drift test
  (`backend/tests/test_schema_drift.py`, 20 -> 21) but did NOT update this api-side unit guard,
  which still hard-codes 19 (its `MODELS` list also omits `Discrepancy` and predates the 10-11
  `Lender.affinity`/20th-model addition). This failure pre-dates plan 10.5-05; it is not caused
  by the §9/Discrepancy-Review/send-gate work.
- **Why deferred (not auto-fixed here):** out-of-scope per the executor scope boundary — a
  pre-existing failure in a file plan 10.5-05 does not own or modify. The correct fix is to
  bump the count to 21 and add `Discrepancy` (and confirm the 20th model) to the `MODELS` list,
  which belongs to the schema-owning plan (10.5-01) / the phase verifier, alongside re-checking
  the model census against the live schema.
- **Suggested fix (for the owner):** in `test/schema.spec.ts`, set the count to `21`, add
  `'Discrepancy'` to `MODELS`, and reconcile the full census with `schema.prisma`
  (`Org, User, AuditEvent, Deal, DealFile, ParseJob, Statement, Transaction, ReconResult,
  ScrubMetric, Discrepancy, DetectedPosition, Lender, LenderCriteriaVersion, MatchRun,
  MatchResult, SubmissionPackage, SendRecord, Offer, FunderSignature` = 20; verify the 21st).
- **Plan 10.5-05 status:** all of this plan's own e2e + unit verification is green
  (39 e2e across cross-reference/discrepancy-review/send-record/consent-gate/dup-guard;
  56 unit). The only red is this pre-existing 10.5-01 guard.
