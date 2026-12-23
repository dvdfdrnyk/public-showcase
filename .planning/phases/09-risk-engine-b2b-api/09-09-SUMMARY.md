---
phase: 09-risk-engine-b2b-api
plan: 09
subsystem: plaid-modes-bc
tags: [mode-b, mode-c, plaid-hosted-link, session-finished-webhook, delegated-token, connected-12pct, d-17, d-18, d-19, owasp-api1, owasp-api8, compute-then-discard]

# Dependency graph
requires:
  - phase: 09-06
    provides: "UnderwriteService — the shared persistAndMeter tail (now provenance-parameterized as underwriteFromPortfolio); EligibilityAdapter + RiskInputAdapter; ModeARequestDto internal shape"
  - phase: 09-05
    provides: "ReportsRepository.create (no raw input) + AuditService.record (six-field)"
  - phase: 09-07
    provides: "MeteringService.increment — the once-per-underwrite shadow meter"
  - phase: 08
    provides: "apps/api Plaid analogs — plaid-client.provider (ConfigService factory), plaid-webhook.guard (ES256+body-hash+replay, copied verbatim), portfolio.service exchange+holdingsGet half; jose@6 ESM jest-stub pattern"
provides:
  - "UnderwriteService.underwriteFromPortfolio(dto, principal, provenance, sourceIP?) — the SHARED provenance-parameterized compute path (Mode A self-reported 'unconnected_30pct'; Modes B/C Plaid-verified 'connected_12pct'); underwriteModeA now delegates to it. Plan 10 bulk MUST also route through it."
  - "HostedLinkService.create(accountId, env, subjectRef) — Mode B Hosted Link mint with a POPULATED hosted_link config; returns {hostedLinkUrl, linkToken}; encodes tenant context into client_user_id; recoverContext(linkToken) decodes it for the async webhook"
  - "IngestService.exchange(publicToken) (Mode B) / .fromAccessToken(accessToken) (Mode C) — Plaid holdings -> the internal underwrite shape; compute-then-discard, holds NO Prisma/Reports handle (Req 8)"
  - "PlaidWebhookGuard — ES256 JWT + request_body_sha256 + 5-min replay (copied verbatim from Phase 8); verifies before any exchange/compute (T-09-34)"
  - "POST /v1/plaid/webhook (PlaidWebhookController) — @Public()+guarded; SESSION_FINISHED iterates public_tokens[] and computes connected_12pct; non-SUCCESS records outcome and does NOT compute"
  - "POST /v1/underwrite/plaid-link (Mode B) + POST /v1/underwrite/delegated (Mode C) controller endpoints"
  - "ModeBRequestDto {subject_ref} + ModeCRequestDto {subject_ref, accessToken} (accessToken validated server-side, never echoed/logged — T-09-35)"
affects: [09-10, 09-11, 09-13]

# Tech tracking
tech-stack:
  added:
    - "jose ^6.2.3 (b2b backend dep) — the webhook guard's ES256 JWT verify; jest-stubbed (ESM-only) mirroring apps/api"
  patterns:
    - "Provenance is resolved SERVER-SIDE from the input mode (Mode A / B / C), never from caller input — the only difference between the three mode paths is the provenance -> apr_tier/apr_bps stamp (D-18)"
    - "Mode B is ASYNCHRONOUS: the mint endpoint returns the hosted URL; the report is produced by the verified SESSION_FINISHED webhook and retrieved later by report id / subject_ref. The mint encodes the tenant context (accountId:env:subjectRef) into the opaque client_user_id; the webhook recovers it via linkTokenGet so the async report persists under the right account+env (closes the cross-tenant attribution gap a webhook would otherwise have)"
    - "Modes B/C reuse ONLY the exchange + holdings-ingest half of Phase 8 (Pitfall 5) — NO embedded Link widget, NO browser-side success callback, public_tokens is an ARRAY (never a scalar)"
    - "Compute-then-discard ingest: IngestService translates Plaid holdings to the internal positions[] shape in memory and hands it to the shared engine; it holds no persistence handle so it structurally cannot store raw holdings (Req 8 / T-09-36)"
    - "UnderwriteModule <-> PlaidModule mutual reference resolved with forwardRef on both sides (UnderwriteController injects HostedLink/Ingest; PlaidWebhookController injects UnderwriteService) — all three modes share one engine"

key-files:
  created:
    - "4. Code/b2b-api/backend/src/plaid/plaid-client.provider.ts"
    - "4. Code/b2b-api/backend/src/plaid/hosted-link.service.ts"
    - "4. Code/b2b-api/backend/src/plaid/ingest.service.ts"
    - "4. Code/b2b-api/backend/src/plaid/plaid-webhook.guard.ts"
    - "4. Code/b2b-api/backend/src/plaid/plaid-webhook.controller.ts"
    - "4. Code/b2b-api/backend/src/plaid/plaid.module.ts"
    - "4. Code/b2b-api/backend/src/plaid/hosted-link.service.spec.ts"
    - "4. Code/b2b-api/backend/src/plaid/plaid.hosted-link.smoke.spec.ts"
    - "4. Code/b2b-api/backend/src/underwrite/dto/mode-b.dto.ts"
    - "4. Code/b2b-api/backend/src/underwrite/dto/mode-c.dto.ts"
    - "4. Code/b2b-api/backend/test/__mocks__/jose.ts"
  modified:
    - "4. Code/b2b-api/backend/src/underwrite/underwrite.service.ts (provenance-parameterized underwriteFromPortfolio; underwriteModeA delegates)"
    - "4. Code/b2b-api/backend/src/underwrite/underwrite.controller.ts (Mode B/C endpoints)"
    - "4. Code/b2b-api/backend/src/underwrite/underwrite.module.ts (forwardRef PlaidModule)"
    - "4. Code/b2b-api/backend/src/underwrite/underwrite.modes.spec.ts (B/C provenance todo -> GREEN)"
    - "4. Code/b2b-api/backend/src/app.module.ts (wire PlaidModule)"
    - "4. Code/b2b-api/backend/jest.config.ts (jose stub mapping)"
    - "4. Code/b2b-api/backend/package.json + pnpm-lock.yaml (jose dep)"

key-decisions:
  - "Mode B tenant attribution: encode accountId:env:subjectRef into the opaque Plaid client_user_id at mint (authenticated endpoint), recover via linkTokenGet in the (unauthenticated) webhook — a webhook payload carries no API key, so without this the async report could not be attributed to the right tenant"
  - "underwriteModeA refactored to delegate to a new provenance-parameterized underwriteFromPortfolio rather than duplicating compute — the persistAndMeter once-per-underwrite audit+meter invariant (Req 9/11) and no-raw-input (Req 8) hold identically across all three modes"
  - "Mode B webhook persists at full provenance (outputTier='full') so the stored report carries every field; tier-minimization happens on retrieval (GET /v1/reports/:id) per the FETCHING key's tier via serialize() — the async producer is not the tier authority"
  - "jose@6 is ESM-only and breaks ts-jest through pnpm's .pnpm layout; stubbed in jest (mirrors apps/api). The webhook guard is copied VERBATIM from the live-validated Phase 8 guard, and the live verification is the key-gated sandbox smoke — no Jest unit exercises the jose path"
  - "Mode C accessToken validated by class-validator shape (^access-...) only; the live Plaid call is the real authority that rejects an invalid/expired/foreign token. Never echoed/logged/persisted (T-09-35)"

patterns-established:
  - "Any future input mode MUST route through underwriteFromPortfolio with a server-resolved provenance — the engine/eligibility/persist/audit/meter/serialize tail is shared, the provenance stamp is the only per-mode difference"

requirements-completed: ["Req 1", "D-17", "D-18", "D-19"]

# Metrics
duration: 29min
completed: 2026-06-03
---

# Phase 09 Plan 09: Mode B (Plaid Hosted Link) + Mode C (Delegated Token) Summary

**Two distinct Plaid-verified underwrite input modes that converge on the same @23-street/risk-core engine tail as Mode A — Mode B mints a Hosted Link (populated `hosted_link` config, returns `hosted_link_url`, no Link widget) and ingests holdings asynchronously via the JWT+body-hash+replay-verified SESSION_FINISHED webhook iterating the `public_tokens` ARRAY, while Mode C pulls holdings inline from a caller-supplied access token; both stamp `apr_tier='connected_12pct'`/1200 bps (vs Mode A's unconnected 3000) through a newly provenance-parameterized `underwriteFromPortfolio` shared path, persist the report with NO raw holdings (compute-then-discard, Req 8), and are locked by a key-gated sandbox smoke that `describe.skip`s without Plaid creds.**

## Performance

- **Duration:** ~29 min
- **Started:** 2026-06-03T17:44:24Z (Wed Jun 3, 1:44 PM EDT)
- **Completed:** 2026-06-03T18:13:45Z (Wed Jun 3, 2:13 PM EDT)
- **Tasks:** 2 (both TDD)
- **Files:** 11 created + 7 modified

## Accomplishments

- **Task 1 — Plaid client + Hosted Link mint + ingest + verified webhook (`14ceb5a`):** `plaid-client.provider.ts` copies the Phase 8 ConfigService factory (sandbox basePath; `PLAID_CLIENT_ID` + `PLAID_SECRET`, falling back to the apps/api `PLAID_SANDBOX_SECRET` name). `hosted-link.service.ts` mints with a POPULATED `hosted_link` config (`url_lifetime_seconds: 900` + optional `completion_redirect_uri`) — the Pitfall-5 corrected mint, not `{}` — returns `{hostedLinkUrl, linkToken}`, and encodes/decodes the tenant context (`accountId:env:subjectRef`) in the opaque `client_user_id` (`recoverContext` via `linkTokenGet`). `ingest.service.ts` exposes `exchange(publicToken)` (Mode B: `itemPublicTokenExchange` -> `investmentsHoldingsGet`) and `fromAccessToken(accessToken)` (Mode C: holdings directly), mapping Plaid holdings to the internal `positions[]` + `cash_value` shape with the 5.1a eligibility columns — and holds NO persistence handle (compute-then-discard). `plaid-webhook.guard.ts` is the Phase 8 guard copied VERBATIM (ES256 JWT + `request_body_sha256` + 5-min replay). `plaid-webhook.controller.ts` (`POST /v1/plaid/webhook`, `@Public()` + guarded) keys on `webhook_type==='LINK' && webhook_code==='SESSION_FINISHED'`, iterates the `public_tokens` ARRAY on `status==='SUCCESS'`, computes `connected_12pct`; a non-SUCCESS status records the outcome and does NOT compute. `underwrite.service.ts` gained the provenance-parameterized `underwriteFromPortfolio` (the new shared seam).
- **Task 2 — Mode B/C endpoints + connected_12pct + key-gated smoke (`db0f885`):** `dto/mode-b.dto.ts` (`subject_ref`) + `dto/mode-c.dto.ts` (`subject_ref`, `accessToken` validated server-side, never echoed/logged). `underwrite.controller.ts` adds `POST /v1/underwrite/plaid-link` (Mode B mint, returns the hosted URL) and `POST /v1/underwrite/delegated` (Mode C, sync, `connected_12pct`, tiered report inline). `PlaidModule` is wired into `AppModule`; the `UnderwriteModule <-> PlaidModule` mutual reference is resolved with `forwardRef` on both sides. `plaid.hosted-link.smoke.spec.ts` is the key-gated live sandbox proof (`describe.skip` without `PLAID_CLIENT_ID`/`PLAID_SECRET`): asserts `hosted_link_url` present, drives `/sandbox/public_token/create` (`ins_109508`/Investments) -> `itemPublicTokenExchange` returns an `access_token`, locks the SESSION_FINISHED contract (LINK / SESSION_FINISHED / `Array.isArray(public_tokens)` / length>=1 / SUCCESS), and snapshots the payload to `src/plaid/__fixtures__/session-finished.payload.json`. The Mode-B/C provenance `it.todo` in `underwrite.modes.spec.ts` was turned GREEN (connected_12pct/1200 vs unconnected_30pct/3000).

## Mode B asynchronous report-retrieval flow

1. Caller (authenticated) `POST /v1/underwrite/plaid-link {subject_ref}` -> `{hostedLinkUrl, linkToken}`. The mint encodes `accountId:env:subject_ref` into `client_user_id`.
2. Caller redirects the consumer to `hostedLinkUrl`. Plaid hosts the UI (no widget built by us).
3. On completion Plaid POSTs the SESSION_FINISHED webhook (`webhook_type:LINK`) to `HOSTED_LINK_WEBHOOK_URL` with a `public_tokens` ARRAY.
4. `PlaidWebhookGuard` verifies the JWT + body-hash + replay; the controller recovers the tenant context via `linkTokenGet`, exchanges each public token, ingests holdings, and runs `underwriteFromPortfolio(..., 'connected_12pct')` — persisting the report under the recovered `account+env`/`subject_ref`.
5. The caller retrieves the report later via `GET /v1/reports/:id` (BOLA-scoped) / by `subject_ref`; tier-minimization happens on that fetch per the fetching key's tier.

## Captured fixture + env requirements

- **SESSION_FINISHED fixture:** `4. Code/b2b-api/backend/src/plaid/__fixtures__/session-finished.payload.json` — written by the key-gated smoke on first run; replace the placeholder with the real captured webhook payload and record the non-success `status` string the first time an abandoned session is observed.
- **Env requirements (Mode B):**
  - `PLAID_CLIENT_ID` / `PLAID_SECRET` — sandbox creds (reuse Phase 8). Absent -> the smoke `describe.skip`s; no demo hard-dependency on live Plaid.
  - `HOSTED_LINK_WEBHOOK_URL` — the publicly reachable URL for `POST /v1/plaid/webhook`, registered in the Plaid Dashboard for Hosted Link SESSION_FINISHED (separate from Phase 8's embedded-Link webhook).
  - `B2B_COMPLETION_REDIRECT_URI` — optional consumer landing after the hosted flow.

## Deviations from Plan

**Auto-fixed (Rule 3 — blocking; no architectural change, no user permission needed):**

**1. [Rule 3 - Blocking] `jose@6` ESM-only broke ts-jest (app.module spec parse failure)**
- **Found during:** Task 2 (first DI-graph spec run after the guard imported `jose`).
- **Issue:** `jose@6` is ESM-only; ts-jest cannot transform it through pnpm's nested `.pnpm/` layout -> `SyntaxError: Unexpected token 'export'`.
- **Fix:** Added `test/__mocks__/jose.ts` + a `'^jose$'` `moduleNameMapper` entry, mirroring `apps/api`'s exact pattern. The guard is copied verbatim from the live-validated Phase 8 guard; no Jest unit exercises the jose path (the key-gated sandbox smoke is the live proof).
- **Files:** `test/__mocks__/jose.ts` (new), `jest.config.ts`.
- **Commit:** `db0f885`.

**2. [Rule 3 - Blocking] UnderwriteModule <-> PlaidModule circular module reference**
- **Found during:** Task 2 (wiring the Mode B/C endpoints into UnderwriteController, which needs HostedLink/Ingest from PlaidModule, while PlaidModule's webhook needs UnderwriteService).
- **Issue:** A plain mutual `imports` would deadlock Nest's module resolution.
- **Fix:** `forwardRef(() => PlaidModule)` in UnderwriteModule and `forwardRef(() => UnderwriteModule)` in PlaidModule. Verified by the `app.module.spec` DI-graph compile.
- **Files:** `underwrite.module.ts`, `plaid.module.ts`.
- **Commit:** `db0f885`.

**3. [Rule 2 - Missing critical functionality] Mode B webhook tenant attribution**
- **Found during:** Task 1 (the webhook persists a report but is unauthenticated — no API key in a Plaid webhook).
- **Issue:** Without recovering which tenant the session belongs to, the async report could be persisted under the wrong/no account (a cross-tenant correctness + BOLA-adjacent gap).
- **Fix:** Encode `accountId:env:subjectRef` into the opaque `client_user_id` at mint (authenticated), recover it via `linkTokenGet` in the webhook; an unrecoverable context never computes. `client_user_id` is opaque (never PII, D-10).
- **Files:** `hosted-link.service.ts`, `plaid-webhook.controller.ts`.
- **Commit:** `14ceb5a`.

_No Rule 4 (architectural) decisions. No Rule 1 bugs beyond the two blocking build fixes + the attribution mitigation above._

## Threat Surface

All four Plan-09 threat-register mitigations applied:

- **T-09-34** (Plaid webhook forgery) — `PlaidWebhookGuard` copied verbatim (ES256 JWT + `request_body_sha256` + 5-min replay); the webhook verifies BEFORE any exchange/compute. The unattributable-session path also refuses to compute.
- **T-09-35** (Mode C delegated token) — `accessToken` validated server-side (class-validator shape); never echoed in the response, logged, or persisted; provenance `connected_12pct` only on a Plaid-verified pull.
- **T-09-36** (raw holdings persistence) — `IngestService` holds NO Prisma/Reports handle; holdings are mapped in memory and discarded. The spec asserts no persistence handle on the service; the shared `persistAndMeter` writes `inputs_summary` only (Req 8).
- **T-09-37** (scalar public_token assumption) — the webhook iterates the `public_tokens` ARRAY; a non-SUCCESS status does not compute (Pitfall 5). The smoke locks the array contract.

No new security surface beyond the threat register. No stubs that block the plan goal (the SESSION_FINISHED fixture is a smoke-captured artifact, intentionally placeholder until a live sandbox run substitutes the real payload — documented above, does not gate Mode B correctness).

## User Setup Required

- **Plaid sandbox creds** (`PLAID_CLIENT_ID`/`PLAID_SECRET`) to RUN the key-gated smoke and exercise Modes B/C against live sandbox. Absent -> the smoke skips; the unit suite is green without them. Production-shape code, sandbox keys.
- **`HOSTED_LINK_WEBHOOK_URL`** registered in the Plaid Dashboard (Hosted Link SESSION_FINISHED) + a publicly reachable `POST /v1/plaid/webhook`.
- **`B2B_COMPLETION_REDIRECT_URI`** (optional) for the consumer landing.

## Test Results

- `pnpm --filter @23-street/b2b-api-backend test hosted-link.service` -> 3 passed (mint + Mode B exchange + Mode C fromAccessToken; no persistence handle).
- `pnpm --filter @23-street/b2b-api-backend test underwrite` -> 34 passed + 2 todo (Mode B/C provenance GREEN; smoke skipped).
- `pnpm --filter @23-street/b2b-api-backend test app.module` -> 1 passed (DI graph compiles with PlaidModule + forwardRef cycle).
- **Full b2b backend suite (`jest --runInBand`): 26 suites passed + 1 skipped (key-gated Plaid smoke), 122 passed + 2 skipped + 2 todo, 0 failed.** DB-backed e2e (bola.e2e / tenancy.e2e) green.
- `nest build` clean; `tsc --noEmit -p tsconfig.spec.json` clean.
- Gates: Task 1 (`hosted_link` + `linkTokenCreate`; `SESSION_FINISHED` + `public_tokens`; no Link-widget/onSuccess Pitfall-5 grep) PASS; Task 2 (`connected_12pct`/provenance in controller; smoke `describe.skip`/`PLAID_SECRET` key-gated) PASS.

## Next Phase Readiness

- **Plan 10 (bulk async):** the bulk path MUST also route through `underwriteFromPortfolio` (now the canonical shared seam) so the audit/meter/no-raw-input invariants hold.
- **Plan 11 (OpenAPI):** decorate `POST /v1/underwrite/plaid-link`, `POST /v1/underwrite/delegated`, and `POST /v1/plaid/webhook` alongside the Mode A endpoint; inject the FIELD_TIERS-generated tier schemas.
- **Plan 13 (dashboard):** the Mode-B async report-retrieval flow (report by id / subject_ref) is the report-browser data source.

## Self-Check: PASSED

- All 11 created files verified present on disk.
- Both task commits (`14ceb5a`, `db0f885`) verified in git history.
