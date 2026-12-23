---
phase: 10-mca-parser
plan: 13
subsystem: api
tags: [nestjs, prisma, pdf, sha256, review-queue, submission-package, send-record, no-transmission, consent-gate, dup-guard, req-14]

# Dependency graph
requires:
  - phase: 10-mca-parser (10-06)
    provides: consent hard-gate (DealsService.assertConsent), deal intake + file upload, deal status pipeline
  - phase: 10-mca-parser (10-09)
    provides: the Python/reportlab summary-sheet PDF written to SubmissionPackage.summaryPath
  - phase: 10-mca-parser (10-11)
    provides: ranked matches (MatchingService) + the dup-guard (DupGuardService.isLocked, resubmission-window lock)
  - phase: 10-mca-parser (10-02)
    provides: SubmissionPackage / SendRecord / Deal Prisma models
provides:
  - "Org-scoped review queue (GET /review): deals awaiting action, oldest-first, with assignment"
  - "Deal assignment (PATCH /review/:dealId/assign)"
  - "Submission-package assembly (POST /deals/:id/package): application PDF + statements + summary sheet, stable sha256 contentsHash, persisted SubmissionPackage"
  - "Addressed-but-UNSENT email body (POST /deals/:id/email-body): recipients + subject + body, declarative voice"
  - "Simulated SEND (POST /deals/:id/send): per-send SendRecord {contentsHash, recipients, emailBody, sentAt}, status -> Sent, audited; consent + dup-guard re-checked; NOTHING transmitted"
affects: [phase-11, email-transmission, sending-identity, lender-contact-directory, frontend-ReviewSend]

# Tech tracking
tech-stack:
  added: []   # NO new dependency — PDF emitted by a dependency-free writer; no email/SMTP lib (req 11 boundary)
  patterns:
    - "Dependency-free single-page PDF writer (src/review/pdf.ts) — no PDF lib added; repo lock stays byte-identical"
    - "Stable contentsHash = sha256 over ordered package contents (application bytes + each statement file's bytes/identity + summary sheet) — deterministic for identical contents (dispute anchor)"
    - "Per-send record IS the artifact (req 11): no transmission code path exists; the SendRecord row is the dispute trail"
    - "Send-time re-check of the consent gate (DealsService.assertConsent, made public static) + dup-guard (DupGuardService.isLocked) — structural server-side controls, not UI-only"

key-files:
  created:
    - "underwriting-system/code/api/src/review/review.service.ts"
    - "underwriting-system/code/api/src/review/review.controller.ts"
    - "underwriting-system/code/api/src/review/package.service.ts"
    - "underwriting-system/code/api/src/review/email-body.service.ts"
    - "underwriting-system/code/api/src/review/review.module.ts"
    - "underwriting-system/code/api/src/review/pdf.ts"
    - "underwriting-system/code/api/src/review/dto/review.dto.ts"
    - "underwriting-system/code/api/test/send-record.e2e-spec.ts"
    - "underwriting-system/code/api/test/no-transmit.spec.ts"
  modified:
    - "underwriting-system/code/api/src/app.module.ts"
    - "underwriting-system/code/api/src/deals/deals.service.ts"
    - "underwriting-system/code/api/src/deals/deals.controller.ts"
    - "underwriting-system/code/api/src/common/all-exceptions.filter.ts"

key-decisions:
  - "Application PDF assembled in NestJS via a dependency-free PDF writer (D-63 discretion) — keeps the Python summary sheet (10-09) and adds NO PDF/email dependency (root lock untouched, no-transmission boundary held)"
  - "Lender recipient is a deterministic desk address derived from the lender name (slug@lenders.sus.local) — no Lender.email column added (a real sending identity / lender contact directory is Phase 11; avoided a schema migration, Rule 4)"
  - "POST /deals/:id/send moved from the 10-06 DealsController scaffold to the ReviewController; empty lenderIds preserves the 10-06 consent-only contract ({consentOk:true}), lenderIds runs the full send"
  - "Dup-lock rejection is a 409 Conflict (added a CONFLICT->conflict code mapping to the sanitizing filter); the exact unlock date is surfaced on the matches view (the dup-guard's match-time surface), not leaked through the internals-free error body"

patterns-established:
  - "Pattern: no-transmit.spec proves the boundary two ways — zero outbound calls during send (fetch + http/https request/get spied via writable CommonJS module refs) AND no email-transmission dependency in package.json"
  - "Pattern: contentsHash folds a missing-on-disk file as a deterministic identity (path+id) so assembly never throws yet stays stable"

requirements-completed: ["Req 11"]

# Metrics
duration: 13min
completed: 2026-06-12
---

# Phase 10 Plan 13: Review + Simulated Send Summary

**Review queue (oldest-first, org-scoped, assignable) + submission-package assembly (application PDF + statements + the 10-09 summary sheet, stable sha256 contentsHash) + addressed-but-UNSENT email body + a per-send SendRecord — with the consent gate and the dup-guard re-checked at send time and ZERO email transmission (the SendRecord IS the artifact; real send is Phase 11).**

## Performance

- **Duration:** 13 min
- **Started:** 2026-06-12T22:21:16Z
- **Completed:** 2026-06-12T22:34:50Z (Fri Jun 12, 6:34 PM EDT)
- **Tasks:** 2 (both TDD: RED -> GREEN)
- **Files modified:** 13 (9 created, 4 modified)

## Accomplishments
- **Review queue + assignment:** `GET /review` returns the org's deals awaiting action (NeedsReview | Matched), oldest-first (createdAt asc — oldest = highest priority), with `assignedRepId`; `PATCH /review/:dealId/assign` sets the assignee. Org-scoped (cross-tenant -> 403).
- **Submission-package assembly:** `POST /deals/:id/package` builds the standardized application PDF in Nest (from the deal intake), bundles the merchant statement PDFs + the Python summary sheet (10-09), computes a STABLE sha256 contentsHash over the ordered contents (identical contents -> identical hash), and persists a `SubmissionPackage` row. The application PDF is a real, openable `%PDF-1.4` file written by a dependency-free writer (no PDF lib added).
- **Addressed-but-UNSENT email body:** `POST /deals/:id/email-body` returns `recipients` + `subject` + `body` addressed to the real lender (a deterministic desk address derived from the lender name), in the SUS declarative voice (no exclamation / em-dash / emoji / non-ASCII — req 14).
- **Simulated SEND + the no-transmission guarantee:** `POST /deals/:id/send` re-checks consent (403 without) + the dup-guard (409 with the lock), assembles the package, builds the email body, writes a per-send `SendRecord` {contentsHash, recipients, emailBody, sentAt}, advances the deal to `Sent`, and audits the action. NOTHING is transmitted — `no-transmit.spec` proves zero outbound network calls during send AND that the API package.json carries no email-transmission dependency.

## Task Commits

Each task was committed atomically (TDD: test -> feat):

1. **Task 1: Review queue + submission-package assembly + addressed email body**
   - `e05a7e5` (test) — failing e2e for the queue + package + email body (404, routes absent)
   - `1f40762` (feat) — review module, package.service, email-body.service, pdf.ts, wired into AppModule
2. **Task 2: Per-send record + the NO-TRANSMISSION guarantee + consent/dup re-check**
   - `61849c5` (test) — no-transmit.spec + extended send-record e2e (send/consent/dup)
   - `c9effd1` (feat) — ReviewService.send, route move, public static assertConsent, CONFLICT mapping

**Plan metadata:** committed with this SUMMARY (docs).

_Note: TDD tasks have test -> feat commits. No refactor commit was needed (GREEN was clean)._

## Files Created/Modified
- `src/review/review.service.ts` - Review queue + assignment + the simulated `send` (consent/dup re-check, package + email body, SendRecord write, status -> Sent, audit)
- `src/review/review.controller.ts` - GET /review, PATCH /review/:dealId/assign, POST /deals/:id/package, /email-body, /send
- `src/review/package.service.ts` - `assemblePackage`: application PDF + statements + summary sheet, stable sha256 contentsHash, persisted SubmissionPackage (org-scoped)
- `src/review/email-body.service.ts` - `buildEmailBody`: addressed-but-UNSENT recipients + subject + body, declarative voice; deterministic lender desk address
- `src/review/pdf.ts` - Dependency-free single-page PDF writer + the req-14 ASCII/voice sanitizer (no PDF dep, lock untouched)
- `src/review/review.module.ts` - Wires the review surface; imports Lenders/Deals/Matching for the lender lookup + consent gate + dup-guard; pulls in NO email dependency
- `src/review/dto/review.dto.ts` - AssignDto / EmailBodyDto / SendDto (class-validator; whitelisted so the body cannot smuggle orgId)
- `src/app.module.ts` - Registered ReviewModule
- `src/deals/deals.service.ts` - `assertConsent` made a public static reusable gate; the 10-06 send scaffold retired
- `src/deals/deals.controller.ts` - The scaffold POST /deals/:id/send route retired (moved to ReviewController)
- `src/common/all-exceptions.filter.ts` - Added the CONFLICT (409) -> `conflict` code mapping for the dup-lock rejection
- `test/send-record.e2e-spec.ts` - End-to-end: queue, package (stable hash), email body, send (record + status + audit), no-consent 403, dup-lock 409, cross-tenant 403
- `test/no-transmit.spec.ts` - The no-transmission proof (zero network calls + no email dependency)

## Decisions Made
- **Application PDF in NestJS, dependency-free (D-63 discretion).** The plan recommended keeping the Python summary sheet (10-09) and assembling/bundling in Nest. To produce a real application PDF without adding a dependency (the root `pnpm-lock.yaml` must stay byte-identical at blob `054afc8`, and the no-transmission boundary forbids pulling libs), the application PDF is emitted by a hand-written, dependency-free `%PDF-1.4` writer. No `pdf-lib`/`reportlab`-in-Node was added.
- **Deterministic lender desk address (no schema change).** The Lender model carries no email column in Phase 10 and `whitelist:true` strips an `email` body field. Rather than a schema migration (Rule 4 — architectural), the recipient is a deterministic desk address derived from the lender name (`slug@lenders.sus.local`); the lender name appears in the body. A real sending identity / lender contact directory is explicitly Phase 11.
- **Send route consolidation.** `POST /deals/:id/send` moved from the 10-06 DealsController scaffold to the ReviewController (the real 10-13 send). Empty `lenderIds` preserves the 10-06 consent-only contract (`{consentOk:true}`, status untouched) so the existing consent-gate e2e stays green; `lenderIds` runs the full per-lender send.
- **Dup-lock = 409 Conflict.** Added a CONFLICT -> `conflict` code to the sanitizing filter. The exact unlock date is NOT leaked through the internals-free error body (filter discipline); it is surfaced on the matches view, which already returns `unlockDate` (the dup-guard's match-time surface).

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Made DealsService.assertConsent a public reusable gate**
- **Found during:** Task 2 (send path needs to re-check the 10-06 consent gate at the API)
- **Issue:** `assertConsent` was a private instance method on DealsService; the 10-13 send path (ReviewService) must re-check the same gate server-side, but could not reach a private method.
- **Fix:** Promoted it to a public `static assertConsent(deal)` so the send path enforces the identical gate without re-fetching; the 10-06 consent-only scaffold (DealsController/DealsService `send`) was retired in favor of the full 10-13 send.
- **Files modified:** src/deals/deals.service.ts, src/deals/deals.controller.ts
- **Verification:** consent-gate.e2e-spec still green (no-consent -> 403, with-consent -> {consentOk:true}); send-record e2e proves the same gate at the real send.
- **Committed in:** c9effd1 (Task 2 commit)

**2. [Rule 3 - Blocking] Added the CONFLICT (409) code mapping to the sanitizing filter**
- **Found during:** Task 2 (dup-locked send returned 409 status but an `internal_error` body code)
- **Issue:** `AllExceptionsFilter.codeForStatus` had no CONFLICT case, so a `ConflictException` got a generic `internal_error` code (the 409 status was correct, but the body code was wrong/misleading).
- **Fix:** Added `CONFLICT -> 'conflict'` (and a safe generic message) so the dup-lock rejection is a clean, internals-free 409.
- **Files modified:** src/common/all-exceptions.filter.ts
- **Verification:** send-record e2e asserts the 409 + `body.code === 'conflict'`; full e2e (63) + unit (58) green.
- **Committed in:** c9effd1 (Task 2 commit)

---

**Total deviations:** 2 auto-fixed (2 blocking)
**Impact on plan:** Both were necessary to wire the send path's server-side re-checks and return a faithful 409. No scope creep — no schema change, no new dependency, the no-transmission boundary held.

## Issues Encountered
- **`jest.spyOn(http, 'request')` is not portable** — ts-jest compiles `import * as http` to a getter-only namespace, so neither `jest.spyOn` nor direct assignment works. Resolved by acquiring the writable CommonJS module object via `require('node:http')` and swapping the function refs (saved + restored), counting calls to assert zero transmission. (no-transmit.spec)
- **Lender has no email column** — handled by the deterministic-desk-address decision above (no migration).

## User Setup Required
None - no external service configuration required. (Real email send / sending identity is Phase 11.)

## Known Stubs
None that block the plan goal. Two intentional Phase-11 simulation seams (documented in Decisions):
- The lender recipient is a derived desk address (`slug@lenders.sus.local`), not a real lender contact — the real sending identity / lender contact directory is Phase 11.
- The send writes a SendRecord and stops — there is deliberately NO transmission code path (req 11 boundary). Real email send is Phase 11.

## Next Phase Readiness
- The spine's output stage is complete minus transmission: review -> select lenders -> package -> addressed email body -> per-send record (the dispute trail), with consent + dup gates enforced at send time.
- Phase 11 picks up: real email transmission (add an email provider here, not before), a real lender contact directory / sending identity, and Postgres RLS as the belt-and-suspenders to the app-layer org scoping.
- FE `ReviewSend.tsx` (design-prompt screen 7) can wire to GET /review, POST /deals/:id/package, /email-body, /send.

## Self-Check: PASSED
- All 9 created files verified present on disk (review service/controller/package/email-body/module/pdf/dto + send-record.e2e + no-transmit.spec).
- All 4 task commits verified in git history: e05a7e5 (test T1), 1f40762 (feat T1), 61849c5 (test T2), c9effd1 (feat T2).
- Test gates green: send-record e2e 8/8, no-transmit 2/2; full e2e 63/63, full unit 58/58.
- Zero row leak (my suite isolated leaves 0 rows across submission_package/send_record/lender/deal_file/deal/audit_event).
- Root pnpm-lock.yaml byte-identical (blob 054afc8); API package.json carries no new / no email dependency.

---
*Phase: 10-mca-parser*
*Completed: 2026-06-12*
