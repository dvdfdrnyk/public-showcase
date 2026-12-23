---
phase: 10-mca-parser
plan: 14
subsystem: api
tags: [nestjs, prisma, postgres, class-validator, tracking, offers, tenancy, audit]

# Dependency graph
requires:
  - phase: 10-13
    provides: SendRecord rows (the 'sent' events the response timeline merges in)
  - phase: 10-10
    provides: Lender model + OwnedRepository-backed lender ownership (the lender a response names)
  - phase: 10-04
    provides: OwnedRepository tenancy base + AuditService (append-only req 3) + JwtAuthGuard principal
  - phase: 10-02
    provides: Offer + SendRecord Prisma models (responseType/amount/factorRate/termMonths/paymentCadence)
provides:
  - "GET /deals/:id/timeline — merged sent (SendRecord) + response (Offer) events, time-ordered, org-scoped"
  - "POST /deals/:id/responses — manual response logging (approved | declined+reason | offer w/ amount/factor/term/cadence), audited"
  - "GET /deals/:id/offers — multi-offer comparison side by side + a deterministic bestOfferId (lowest total repayment)"
  - "LogResponseDto — conditional class-validator DTO (declineReason on declined; the four offer terms on offer); malformed -> 422"
  - "TrackingRepository / TrackingService / TrackingController / TrackingModule (the submission-tracking surface)"
affects: [10-15, 11-mca-parser-frontend, submission-tracking, offer-comparison]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Discriminated DTO via @ValidateIf on responseType (offer terms only validated when responseType==offer)"
    - "Timeline merge: two org-scoped Prisma findMany (SendRecord + Offer) merged + sorted by time in the repository"
    - "Deterministic best-offer as a pure total-ordering reduce (stable across repeated calls)"

key-files:
  created:
    - "underwriting-system/code/api/src/tracking/dto/log-offer.dto.ts"
    - "underwriting-system/code/api/src/tracking/tracking.repository.ts"
    - "underwriting-system/code/api/src/tracking/tracking.service.ts"
    - "underwriting-system/code/api/src/tracking/tracking.controller.ts"
    - "underwriting-system/code/api/src/tracking/tracking.module.ts"
    - "underwriting-system/code/api/test/tracking.e2e-spec.ts"
    - "underwriting-system/code/api/test/offer-comparison.e2e-spec.ts"
  modified:
    - "underwriting-system/code/api/src/app.module.ts"

key-decisions:
  - "Best-offer rule = lowest total repayment (amount*factorRate); ties: shorter term -> lower factor -> smallest id (stable final tiebreak)"
  - "Authoritative rule overrides the Python multi_offer fixture's self-inconsistent best_offer_lender label"
  - "Logging a response is rep-allowed (not admin-gated) — it is the rep's outcome-tracking job, unlike lender-criteria mutations"
  - "No new Prisma model + no migration — the Offer model (10-02) already carried every needed field"

patterns-established:
  - "Conditional DTO validation with @ValidateIf keyed on a discriminator field (responseType)"
  - "Repository-level event merge of two org-scoped tables into one time-ordered timeline"
  - "Deterministic ranking via a documented total-ordering comparator with a stable id final tiebreak"

requirements-completed: ["Req 12"]

# Metrics
duration: 30min
completed: 2026-06-12
---

# Phase 10 Plan 14: Submission Tracking + Manual Responses + Offer Comparison Summary

**Per-deal response timeline merging 10-13 sent events with logged lender responses (approved / declined+reason / offer), plus a multi-offer comparison with a deterministic lowest-total-repayment best-offer — all org-scoped and audited, closing the spine's final stage (req 12).**

## Performance

- **Duration:** ~30 min
- **Started:** 2026-06-12T22:15:00Z (approx)
- **Completed:** 2026-06-12T22:45:30Z
- **Tasks:** 2 (both TDD)
- **Files modified:** 8 (7 created, 1 modified)

## Accomplishments

- **Per-deal response timeline** (`GET /deals/:id/timeline`): merges SendRecord (sent, 10-13) + Offer (response) events into one time-ordered, org-scoped stream. Each event tagged `kind: 'sent' | 'response'`.
- **Manual response logging** (`POST /deals/:id/responses`): records approved / declined (with required reason) / offer (amount, factor rate, term, payment cadence) as an immutable Offer row. Each logged response writes ONE append-only audit entry (req 3, T-10-62).
- **Multi-offer comparison** (`GET /deals/:id/offers`): returns the logged offers side by side with the four comparison fields + a deterministic `bestOfferId`. Declined / approved-without-offer responses are excluded.
- **Validation hardening** (`LogResponseDto`): conditional class-validator so an approved/declined body needs no offer terms, a declined body requires a reason, and an offer body requires all four validated terms — a malformed payload (e.g. negative amount, declined-without-reason) is a 422, never a 500 (T-10-61).
- **Tenancy** (T-10-60): deal AND lender ownership proven first (orgId in every WHERE); a cross-tenant timeline/offer read or a cross-tenant logged response -> 403, no existence leak.

## Task Commits

Each task was committed atomically (TDD: test -> feat):

1. **Task 1 (RED): failing e2e for timeline + manual response logging** - `0ba0a10` (test)
2. **Task 1 (GREEN): per-deal timeline + manual response logging** - `c905a44` (feat)
3. **Task 2 (RED): failing e2e for multi-offer comparison + best-offer** - `253654d` (test)
4. **Task 2 (GREEN): offer-comparison view with deterministic best-offer** - `d42e187` (feat)

**Plan metadata:** (this SUMMARY commit)

## Files Created/Modified

- `src/tracking/dto/log-offer.dto.ts` - LogResponseDto: responseType @IsIn(approved/declined/offer); declineReason required on declined; amount/factorRate/termMonths/paymentCadence required + validated on offer (conditional @ValidateIf).
- `src/tracking/tracking.repository.ts` - OwnedRepository-extending data layer: createResponse (immutable Offer row), listResponsesForDeal, timeline (SendRecord + Offer merged time-ordered). orgId+dealId in every WHERE.
- `src/tracking/tracking.service.ts` - logResponse (deal+lender ownership first -> 403; Offer row; audit), getTimeline, compareOffers (deterministic best-offer comparator).
- `src/tracking/tracking.controller.ts` - POST /deals/:id/responses, GET /deals/:id/timeline, GET /deals/:id/offers.
- `src/tracking/tracking.module.ts` - wires the surface; exports service + repository for downstream use.
- `src/app.module.ts` - registered TrackingModule.
- `test/tracking.e2e-spec.ts` - 6 tests: approved/declined+reason/offer logged onto timeline; sent+response merged time-ordered; negative amount -> 422; cross-org -> 403; each response audited.
- `test/offer-comparison.e2e-spec.ts` - 4 tests: 3 fixture offers side by side; bestOfferId stable across calls; declined+approved-without-offer excluded; cross-org -> 403.

## Decisions Made

- **Best-offer rule (documented + deterministic):** lowest total repayment (`amount * factorRate`) wins; ties broken by shorter term, then lower factor rate, then the smallest opaque offer id (a stable final tiebreak guaranteeing identical results across repeated calls). For the multi_offer fixture: 45000×1.32=59400, 50000×1.28=64000, 40000×1.35=**54000** -> the 40000/1.35/6/daily offer (Beacon) is best.
- **Logging a response is rep-allowed (not admin-gated):** tracking a lender's outcome is the rep's job, distinct from the admin-only lender/criteria mutations (10-10). Reads + the response-log write are open to any authenticated principal in the org.
- **No schema change / no new dependency:** the Offer model (10-02) already carried responseType + declineReason + the four nullable offer terms; the plan needed no migration and no `pnpm add` (root + scoped lockfiles untouched).

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered

- **Fixture label inconsistency (resolved, not a code issue):** the Python `multi_offer` fixture's `expected.best_offer_lender` is "Basalt Cove Funding" (50000/1.28 = 64000, the HIGHEST total repayment) while its own comment claims "Lowest total payback ... is the best row." The plan's `<key_invariants>` rule (lowest total repayment) is authoritative, so the e2e asserts the deterministic plan rule (Beacon, 54000) rather than the mislabeled fixture field. Flagged here for the 10-15 FE + the final selling-state sweep so the fixture comment/label can be corrected upstream if desired.

## TDD Gate Compliance

Both tasks followed RED -> GREEN. Git log shows, for each task, a `test(10-14): ...` commit (RED, route 404 / DTO rejects) preceding its `feat(10-14): ...` commit (GREEN). No REFACTOR commits were needed (the implementation was clean as written). The RED runs both failed as expected (no premature pass).

## Verification

- `tracking.e2e` — 6/6 green (explicit `SUS_DATABASE_URL` on :5434 + `SUS_JWT_SECRET`).
- `offer-comparison.e2e` — 4/4 green (same explicit env).
- Full SUS api e2e suite — 12 suites / 73 tests green (no regressions).
- `pnpm build` (nest build) — clean.
- Zero row leak: after running only the two tracking suites, seed-org counts for offer / sendRecord / lender / auditEvent are all 0 (afterAll cleanup verified). The ~32 pre-existing parse_job rows are tracked debt, unrelated.
- Root `pnpm-lock.yaml`, the scoped `api/pnpm-lock.yaml`, and `prisma/schema.prisma` all untouched.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- The submission-tracking API surface is complete and exported (TrackingService + TrackingRepository) for the 10-15 frontend (`Tracking.tsx`): response timeline + offer-comparison table with the best-offer Positive border reading `GET /deals/:id/offers`.
- The fifth selling state (multi-offer comparison) is demonstrable end-to-end.
- Out of scope as planned (P2): outcome-trained fit models, inbound email parsing.

## Self-Check: PASSED

- All 7 created files present on disk (DTO, repository, service, controller, module, two e2e specs).
- All 4 task commits present in git history (0ba0a10, c905a44, 253654d, d42e187).
- 10-14-SUMMARY.md created.

---
*Phase: 10-mca-parser*
*Completed: 2026-06-12*
