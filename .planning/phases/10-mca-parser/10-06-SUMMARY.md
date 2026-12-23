---
phase: 10-mca-parser
plan: 06
subsystem: api
tags: [nestjs, prisma, multer, deal-intake, consent-gate, parse-queue, multi-tenant, bola]

# Dependency graph
requires:
  - phase: 10-04
    provides: OwnedRepository org-scoping base, JwtAuthGuard/RolesGuard global guards, @CurrentUser, AuditService, AllExceptionsFilter, DevModule two-org seed
  - phase: 10-02
    provides: Prisma schema (Deal, DealFile, ParseJob with queue columns, consentArtifactId on Deal)
  - phase: 10-05
    provides: Python parse-worker contract (claims parse_job via FOR UPDATE SKIP LOCKED, writes terminal status)
provides:
  - "POST /deals — validated merchant/business intake (status Processing, org-scoped)"
  - "GET /deals — org-scoped filterable (?status=) + searchable (?search= on legalName/dba/ein) deal list"
  - "GET /deals/:id — org-scoped single deal (null -> 403, D-19)"
  - "POST /deals/:id/files — multi-file upload, per-file fileType tagging, parse_job enqueue per statement"
  - "POST /deals/:id/send — consent HARD-GATE (403 without a signed merchant-authorization artifact)"
  - "GET /parse-jobs/:id — org-scoped parse-job status read"
  - "ParseJobsService.enqueue — writes a parse_job row status queued (the row IS the queue, D-07; no broker)"
affects: [10-07-document-pipeline, 10-08-rest-read-sse, 10-13-review-send, 11-security-hardening]

# Tech tracking
tech-stack:
  added: ["@types/multer@2.1.0 (api scoped lock only; root pnpm-lock.yaml unchanged)"]
  patterns:
    - "DealsRepository extends OwnedRepository (orgId in every WHERE; cross-tenant -> null -> 403)"
    - "Consent hard-gate: assertConsent throws ForbiddenException when consentArtifactId is null; enforced server-side, not UI-only (T-10-27)"
    - "parse_job row IS the queue (D-07): enqueue = prisma.parseJob.create status queued, no broker call"
    - "Server-assigned uuid upload path under per-org/per-deal dir (T-10-29 path-traversal mitigation); client filename never used to build the path"
    - "Route-scoped MulterExceptionFilter maps Multer limit/non-PDF rejects to 422 (lets a service-thrown 403 fall through to the global filter)"
    - "Request-time env-driven file-count cap (currentMaxFiles) as the authoritative DoS guard, independent of decorator-eval load order"

key-files:
  created:
    - "underwriting-system/code/api/src/deals/dto/create-deal.dto.ts"
    - "underwriting-system/code/api/src/deals/dto/upload-files.dto.ts"
    - "underwriting-system/code/api/src/deals/deals.repository.ts"
    - "underwriting-system/code/api/src/deals/deals.service.ts"
    - "underwriting-system/code/api/src/deals/deals.controller.ts"
    - "underwriting-system/code/api/src/deals/deals.module.ts"
    - "underwriting-system/code/api/src/deals/upload.config.ts"
    - "underwriting-system/code/api/src/deals/multer-exception.filter.ts"
    - "underwriting-system/code/api/src/parse-jobs/parse-jobs.service.ts"
    - "underwriting-system/code/api/src/parse-jobs/parse-jobs.controller.ts"
    - "underwriting-system/code/api/src/parse-jobs/parse-jobs.module.ts"
    - "underwriting-system/code/api/test/deals.e2e-spec.ts"
    - "underwriting-system/code/api/test/consent-gate.e2e-spec.ts"
  modified:
    - "underwriting-system/code/api/src/app.module.ts (registered DealsModule + ParseJobsModule)"
    - "underwriting-system/code/api/.gitignore (ignore local uploads dirs)"
    - "underwriting-system/code/api/package.json + pnpm-lock.yaml (scoped @types/multer; root lock unchanged)"

key-decisions:
  - "Consent gate uses ForbiddenException (403) — the plan's primary expectation; the blocked send attempt is audited (Repudiation mitigation)"
  - "File-count cap enforced at request time from the live env (currentMaxFiles) rather than relying on the Multer limits option, which is fixed at decorator-eval and cannot see a test-set env var"
  - "Default upload root is os.tmpdir()/sus-uploads (outside the repo) so e2e uploads never pollute the working tree"

patterns-established:
  - "DealsRepository extends OwnedRepository — every owned read/write carries orgId in the Prisma WHERE (D-19)"
  - "assertConsent is a reusable server-side hard-gate any future send/package path calls"
  - "ParseJobsService.enqueue is the canonical DB-as-queue enqueue (no broker, D-07)"

requirements-completed: [Req 4]

# Metrics
duration: 11min
completed: 2026-06-12
---

# Phase 10 Plan 06: Deal Intake + Consent Gate Summary

**Deal-intake spine on the SUS NestJS API: validated merchant/business intake, org-scoped filterable/searchable deal list, multi-file upload with per-file type tagging, a parse_job enqueue per statement (the row IS the queue, D-07), and a server-side consent HARD-BLOCK on every send action.**

## Performance

- **Duration:** ~11 min
- **Started:** 2026-06-12T16:00:16Z
- **Completed:** 2026-06-12T16:10:49Z
- **Tasks:** 2 (both TDD: RED test -> GREEN feat)
- **Files modified/created:** 16 (13 created, 3 modified)

## Accomplishments

- **Deal intake (req 4):** `POST /deals` with a fully-constrained `CreateDealDto` (every field validated — `@Matches` on EIN, `@IsIn` on entityType/state; malformed -> 422 via the global pipe). `GET /deals` is org-scoped and supports a `?status=` chip filter and a case-insensitive `?search=` over legalName/dba/ein. `GET /deals/:id` resolves a cross-org id to 403 (D-19). Create + view each write an append-only audit row (req 3).
- **Multi-file upload + type tagging:** `POST /deals/:id/files` accepts a multipart batch, tags every file by `fileType` (statement/application/voided_check/consent), and stores a `DealFile` row per file (org-scoped). Files land at a SERVER-ASSIGNED uuid path under a per-org/per-deal dir (T-10-29 path-traversal mitigation); only `application/pdf` is accepted; an env file-count cap and a per-file size cap bound an upload bomb (T-10-28) -> 422.
- **Parse-job enqueue (D-07):** every `statement` upload calls `ParseJobsService.enqueue`, which inserts ONE `parse_job` row `status: 'queued'` and returns immediately — NO Redis/pg-boss/broker. The row IS the queue; the Wave-1 Python worker claims it via SKIP LOCKED. `GET /parse-jobs/:id` is org-scoped (cross-tenant id -> 403).
- **Consent HARD-BLOCK (T-10-27, req 4):** `assertConsent` throws `ForbiddenException` (403) when a deal's `consentArtifactId` is null. `POST /deals/:id/send` is blocked at the API (403) until a signed merchant-authorization artifact is uploaded (`fileType=consent` records it on the deal); with consent present the gate passes (200). The blocked attempt is audited. This is a structural server-side control — a UI-only block is bypassable.

## Task Commits

Each task was committed atomically (TDD RED -> GREEN):

1. **Task 1: Deal CRUD + intake DTO + org-scoped filter/search**
   - `36b40d8` test(10-06): add failing deals CRUD + intake + filter/search e2e
   - `62768c5` feat(10-06): deal intake CRUD + org-scoped filterable/searchable list
2. **Task 2: Multi-file upload + type tagging + parse-job enqueue + consent hard-block**
   - `0172915` test(10-06): add failing multi-file upload + consent hard-block e2e
   - `de9aab3` feat(10-06): multi-file upload + parse-job enqueue + consent hard-block

**Plan metadata:** _final docs commit (this SUMMARY) — see PLAN COMPLETE report._

## Files Created/Modified

- `src/deals/dto/create-deal.dto.ts` — fully-constrained intake DTO (EIN `@Matches`, entityType/state `@IsIn`, FICO/ownership/TIB bounds)
- `src/deals/dto/upload-files.dto.ts` — `fileType` `@IsIn(statement|application|voided_check|consent)`
- `src/deals/deals.repository.ts` — extends OwnedRepository; createDeal (status Processing), listForOrgFiltered (status + search), findOwnedDeal, createFile, setConsentArtifact (orgId in WHERE)
- `src/deals/deals.service.ts` — create/list/get with audit; uploadFiles (store + enqueue per statement + record consent); assertConsent hard-gate; send scaffold (consent enforcement only)
- `src/deals/deals.controller.ts` — POST /deals, GET /deals, GET /deals/:id, POST /deals/:id/files (FilesInterceptor + MulterExceptionFilter + request-time count cap), POST /deals/:id/send
- `src/deals/deals.module.ts` — imports ParseJobsModule
- `src/deals/upload.config.ts` — pdf-only filter, env count/size caps, server-assigned uuid storage path under per-org/per-deal dir
- `src/deals/multer-exception.filter.ts` — maps Multer limit / non-PDF rejects to 422; lets a service 403 fall through
- `src/parse-jobs/parse-jobs.service.ts` — enqueue (parse_job status queued, no broker) + getOwnedJob (org-scoped)
- `src/parse-jobs/parse-jobs.controller.ts` — GET /parse-jobs/:id (org-scoped, audited)
- `src/parse-jobs/parse-jobs.module.ts` — exports ParseJobsService
- `src/app.module.ts` — registered DealsModule + ParseJobsModule
- `.gitignore` — ignore local uploads dirs
- `test/deals.e2e-spec.ts` — 8 specs (create/list/filter/search/cross-org-403/422)
- `test/consent-gate.e2e-spec.ts` — 8 specs (upload tagging/enqueue/consent-block/caps/non-PDF/BOLA)

## Test Results

Run against the live SUS Postgres on :5434 with explicit `SUS_DATABASE_URL` + `SUS_JWT_SECRET` (never unset, never :5432/:5433).

- **deals.e2e-spec.ts:** 8/8 pass
- **consent-gate.e2e-spec.ts:** 8/8 pass
- **Full e2e suite (5 suites):** 27/27 pass (no regressions — health, roles, tenancy, deals, consent-gate)
- **Unit suite (no-DB):** 12/12 pass (audit, schema-drift)
- **Build/typecheck:** `pnpm build` clean

## Decisions Made

- **Consent gate returns 403 (ForbiddenException), not 409.** The plan allowed 403/409; 403 is the success-criteria primary and is fully handled by the existing AllExceptionsFilter. The blocked attempt is recorded as a `send-blocked-no-consent` audit row (Repudiation mitigation).
- **Default upload root = OS tmpdir** (`os.tmpdir()/sus-uploads`), env-overridable via `SUS_UPLOAD_DIR`. Keeps e2e uploads out of the working tree; encryption-at-rest + signed URLs remain explicitly Phase 11.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] File-count cap was not enforced (env read at decorator-eval, before the test set it)**
- **Found during:** Task 2 (consent-gate e2e — the over-cap test returned 201 instead of 422)
- **Issue:** `buildUploadOptions()` reads `SUS_MAX_FILES` and is passed to `@UseInterceptors(FilesInterceptor(...))`, which evaluates at controller class-load time — BEFORE the suite's `beforeAll` sets `process.env.SUS_MAX_FILES`. So the Multer `limits.files` cap was the stale default (20) and a 6-file over-cap upload passed.
- **Fix:** Added `currentMaxFiles()` (reads the env at call time) and an authoritative request-time count check in the upload handler that throws `UnprocessableEntityException` (422). The Multer `limits.files` remains as the secondary streaming-level guard. This makes the cap correct regardless of decorator-eval load order.
- **Files modified:** `src/deals/upload.config.ts`, `src/deals/deals.controller.ts`
- **Verification:** consent-gate over-cap test -> 422; full suite green.
- **Committed in:** `de9aab3` (Task 2 GREEN commit)

**2. [Rule 2 - Missing Critical] MulterExceptionFilter to map upload rejects to 422 (not 500/400)**
- **Found during:** Task 2 (a Multer limit breach throws a bare `MulterError` -> global filter would map it to 500; the fileFilter non-PDF reject throws `BadRequestException` -> 400)
- **Issue:** The plan requires over-cap -> 422 and non-PDF -> rejected; without a route filter these surfaced as 500/400, not 422.
- **Fix:** Added a route-scoped `MulterExceptionFilter` (`@Catch(MulterError, BadRequestException, PayloadTooLargeException)`) mapping those to 422 with a sanitized body. It deliberately does NOT catch a plain HttpException, so a service-thrown `ForbiddenException` (cross-tenant 403) falls through to the global filter and keeps its 403.
- **Files modified:** `src/deals/multer-exception.filter.ts` (new), `src/deals/deals.controller.ts`
- **Verification:** non-PDF -> 422, over-cap -> 422, cross-org upload -> 403 (all e2e green).
- **Committed in:** `de9aab3` (Task 2 GREEN commit)

**3. [Rule 2 - Missing Critical] .gitignore entry for local uploads dirs**
- **Found during:** Task 2 (uploaded artifacts stored on local disk in Ph10)
- **Issue:** A repo-local `SUS_UPLOAD_DIR` could leak uploaded PDFs into the working tree / commits.
- **Fix:** Added `uploads` / `sus-uploads` to the api `.gitignore`. (Default root is the OS tmpdir, so no pollution by default.)
- **Files modified:** `underwriting-system/code/api/.gitignore`
- **Verification:** post-test `git status` shows no untracked upload artifacts.
- **Committed in:** `de9aab3` (Task 2 GREEN commit)

---

**Total deviations:** 3 auto-fixed (1 bug, 2 missing-critical). All within Task 2.
**Impact on plan:** All three are correctness/security fixes needed to satisfy the plan's acceptance criteria (422 caps, non-PDF reject, no repo pollution). No scope creep; no architectural change.

## Dependency Install Note (pnpm-only, root lock integrity)

`@types/multer@2.1.0` was added as a dev dependency in the **api scoped** package (`pnpm add -D --ignore-workspace @types/multer` in the api dir). `multer@2.1.1` itself is already bundled by `@nestjs/platform-express`. The **root `pnpm-lock.yaml` is UNCHANGED** — verified by md5 (identical before/after: `319a511918b6136bcb6e39ca4c008beb`), by `git status` (no diff), and by `pnpm install --frozen-lockfile` at the repo root passing clean.

## Known Stubs

- **`POST /deals/:id/send` is a consent-gate scaffold only.** It enforces the consent hard-block and audits the attempt, then returns `{ dealId, consentOk: true }`. The actual package generation + addressed (unsent) email body + per-send record is Plan 10-13 (req 11). This is intentional and documented in the plan (Task 2 action: "the real package/send is 10-13; here it ONLY enforces the gate"). Not a goal-blocking stub for 10-06.

## Issues Encountered

- The file-count cap timing bug (deviation 1) was the only non-trivial issue; resolved by moving the cap check to request time. No DB, env, or tooling problems — the SUS DB on :5434 was healthy throughout.

## User Setup Required

None — no external service configuration required. (The consent artifact is an uploaded PDF; no third-party signing service in Phase 10.)

## Next Phase Readiness

- The intake spine is ready for the document-processing pipeline (10-07): `parse_job` rows land in `queued` state for the Wave-1 worker to claim, carrying orgId/dealId/dealFileId.
- The SSE-as-invalidation read surface (10-08) can build on `GET /deals/:id` and `GET /parse-jobs/:id`.
- The send/package plan (10-13) inherits the `assertConsent` hard-gate and the `POST /deals/:id/send` route to extend with real package assembly.
- **Phase 11 carry-forward:** uploaded PDFs are stored plaintext on local disk (T-10-32, deferred) — encryption-at-rest + signed/expiring URLs are Phase 11.

## Self-Check: PASSED

All 13 created source/test files verified present on disk; all 4 task commit hashes (`36b40d8`, `62768c5`, `0172915`, `de9aab3`) verified in git history; SUMMARY present.

---
*Phase: 10-mca-parser*
*Completed: 2026-06-12*
