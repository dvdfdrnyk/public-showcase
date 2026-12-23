---
phase: 09-risk-engine-b2b-api
plan: 11
subsystem: docs
tags: [openapi, swagger, field-tiers, source-of-truth, versioned-api, d-25, req-13, req-4, getting-started]

# Dependency graph
requires:
  - phase: 09-04
    provides: "buildAllTierSchemas() / buildTierSchema(tier) — the FIELD_TIERS-derived OpenAPI SchemaObject generator (the SoT the docs derive from)"
  - phase: 09-06
    provides: "main.ts bootstrap (AllExceptionsFilter + ValidationPipe + body-size limit) — the swagger setup is appended after these without clobbering them; UnderwriteController to decorate"
  - phase: 09-09
    provides: "underwrite.controller.ts Modes B/C endpoints to decorate"
  - phase: 09-10
    provides: "jobs.controller.ts bulk + poll endpoints to decorate"
provides:
  - "openapi.bootstrap.ts: setupOpenApi(app) + buildOpenApiDocument(app) — versioned OpenAPI 3 doc (D-25) with a Bearer 'ApiKey' header-only security scheme; injects the three FIELD_TIERS-generated UnderwriteReport_<tier> schemas into document.components.schemas; served at /docs"
  - "API_KEY_SECURITY_SCHEME ('ApiKey') + OPENAPI_DOCS_PATH ('docs') exported constants (the dashboard, Plan 13, links to /docs)"
  - "TIERED_REPORT_RESPONSE: the shared @ApiOkResponse oneOf(getSchemaPath x3) referencing the injected tier schemas"
  - "Decorated public /v1 surface: underwrite (Mode A/B/C), reports/:id, jobs bulk + poll"
  - "GETTING-STARTED.md: sandbox key (sk_sandbox_) issuance -> POST /v1/underwrite -> tiered report -> /docs"
  - "test/openapi.spec.ts: DB-free OpenAPI-validates assertion (every public endpoint + internal-surface exclusion + the three SoT tier schemas + Mode-A oneOf refs)"
affects: [09-13]

# Tech tracking
tech-stack:
  added:
    - "@nestjs/swagger ^11.4.4"
  patterns:
    - "OpenAPI tier schemas INJECTED from the FIELD_TIERS SoT (buildAllTierSchemas) rather than hand-written — the Req-4 edit-only-the-map property extends to the docs (doc/serializer cannot drift, T-09-44)"
    - "DB-free document test: createNestApplication() WITHOUT init() populates the route-scanner container without instantiating providers, so the OpenAPI document is built + asserted with no Postgres/pg-boss dependency"
    - "Internal/infra controllers (@ApiExcludeController) kept off the public spec: dev seed/reset, the Plaid webhook receiver, and the dashboard key-lifecycle routes (T-09-42)"

key-files:
  created:
    - "4. Code/b2b-api/backend/src/docs/openapi.bootstrap.ts"
    - "4. Code/b2b-api/backend/GETTING-STARTED.md"
    - "4. Code/b2b-api/backend/test/openapi.spec.ts"
  modified:
    - "4. Code/b2b-api/backend/src/main.ts"
    - "4. Code/b2b-api/backend/src/underwrite/underwrite.controller.ts"
    - "4. Code/b2b-api/backend/src/reports/reports.controller.ts"
    - "4. Code/b2b-api/backend/src/jobs/jobs.controller.ts"
    - "4. Code/b2b-api/backend/src/keys/keys.controller.ts"
    - "4. Code/b2b-api/backend/src/dev/dev.controller.ts"
    - "4. Code/b2b-api/backend/src/plaid/plaid-webhook.controller.ts"
    - "4. Code/b2b-api/backend/package.json"
    - "pnpm-lock.yaml"

key-decisions:
  - "The three tier schemas are injected from buildAllTierSchemas() (Plan 04) into document.components.schemas — generated, never hand-written — so a field added to FIELD_TIERS surfaces in the docs with no other edit (Req 4 SoT extends to docs)"
  - "The Plan-04 local SchemaObject is cast to the real @nestjs/swagger SchemaObject at injection only (structurally compatible); buildTierSchema stays the SoT generator and took no swagger dependency"
  - "dev/keys/plaid-webhook excluded from the public spec via @ApiExcludeController (T-09-42): they are NODE_ENV-gated infra, dashboard-auth (D-15), or a Plaid-callee webhook — not the customer product surface"
  - "openapi.spec.ts builds the document DB-free (createNestApplication without init()) — the document is a pure read of decorator metadata, so the test needs no Postgres/pg-boss"
  - "setupOpenApi(app) is called in main.ts AFTER the Plan-06 global filter + ValidationPipe + body-size limit (verified not regressed); /docs is served by Swagger middleware so the global ApiKeyGuard does not gate it"

patterns-established:
  - "TIERED_REPORT_RESPONSE is the single shared oneOf(getSchemaPath x3) decorator reused by every tiered endpoint (underwrite Mode A/C, reports/:id) so the documented response stays one reference to the injected SoT schemas"

requirements-completed: ["Req 13", "Req 4", "D-25"]

# Metrics
duration: 21min
completed: 2026-06-03
---

# Phase 09 Plan 11: Versioned OpenAPI 3 Spec from FIELD_TIERS + Decorators + Getting-Started Summary

**A versioned OpenAPI 3 document (D-25) served at `/docs`, generated from the Nest controller decorators and INJECTED with the three FIELD_TIERS-generated `UnderwriteReport_<tier>` schemas (Plan 04 `buildAllTierSchemas`) — so the documented per-tier response shape is derived from the same single source of truth the runtime serializer uses and cannot drift — fronted by a Bearer `ApiKey` header-only security scheme, with a getting-started walkthrough that runs a sandbox key to a first report.**

## Performance

- **Duration:** ~21 min
- **Started:** 2026-06-03T22:22:26Z (Wed Jun 3, 6:22 PM EDT)
- **Completed:** 2026-06-03T22:43:21Z (Wed Jun 3, 6:43 PM EDT)
- **Tasks:** 2 (Task 2 TDD)
- **Files:** 3 created + 9 modified

## Accomplishments

- **Task 1 — swagger bootstrap + injected tier schemas + decorated /v1 surface.** Installed `@nestjs/swagger ^11.4.4` (pnpm, lockfile importers intact). `openapi.bootstrap.ts` exports `setupOpenApi(app)` (+ a `buildOpenApiDocument(app)` the test reuses): a `DocumentBuilder` titled "Standard Risk Underwriting API" version `v1` with a Bearer `ApiKey` security scheme documenting `Authorization: Bearer sk_<env>_...` over TLS (keys never in a URL — D-25, T-09-43), then `SwaggerModule.createDocument`, then the Resolved-Q3 injection: `buildAllTierSchemas()` (Plan 04) into `document.components.schemas` for the three `UnderwriteReport_<tier>` keys, then `SwaggerModule.setup('docs', ...)`. `main.ts` calls `setupOpenApi(app)` AFTER the Plan-06 global filter + ValidationPipe + body-size limit (verified not regressed). The underwrite (Mode A/B/C), reports, and jobs controllers are decorated with `@ApiTags`/`@ApiOperation`/`@ApiSecurity('ApiKey')`; the tiered endpoints carry the shared `TIERED_REPORT_RESPONSE` = `@ApiOkResponse({ schema: { oneOf: [getSchemaPath('UnderwriteReport_base'|'_standard'|'_full')] } })`. The dev seed/reset, Plaid webhook receiver, and dashboard key-lifecycle controllers are `@ApiExcludeController()` (T-09-42).
- **Task 2 (TDD) — OpenAPI-validates test + getting-started.** `test/openapi.spec.ts` builds the document DB-free (`createNestApplication()` without `init()`) and asserts: valid OpenAPI 3 (`openapi` 3.x + title/version + `paths` + `components`); every public `/v1` endpoint present (Mode A `/v1/underwrite`, Mode B `/v1/underwrite/plaid-link`, Mode C `/v1/underwrite/delegated`, bulk `/v1/underwrite/bulk`, `GET /v1/jobs/{id}`, `GET /v1/reports/{id}`) and every path under `/v1`; internal surface excluded (`/dev`, `/v1/plaid/webhook`, `/v1/keys`); the Bearer `ApiKey` scheme is `http`/`bearer` and never `in: query`; the three tier schemas exist with exactly their FIELD_TIERS-derived properties (cumulative ladder asserted against the actual map, `reason_codes` full-only — D-29); and the Mode-A response `oneOf`-references the three injected schemas. `GETTING-STARTED.md` walks: start the stack -> `POST /dev/seed-roster` + pick "Acme Lending (full)" (`11111111-…`) -> copy its `sk_sandbox_` `A-sandbox` secret -> `curl -H "Authorization: Bearer sk_sandbox_..." -X POST /v1/underwrite` with a real Mode-A body -> read the tiered report -> `/docs` for the full spec + the env-prefix/tier semantics.

## Docs surface

- **Spec URL:** `/docs` (e.g. `http://localhost:8090/docs`) — `OPENAPI_DOCS_PATH = 'docs'`. The dashboard (Plan 13) links here.
- **Security scheme name:** `ApiKey` (`API_KEY_SECURITY_SCHEME`), Bearer/http, header-only.

## Task Commits

1. **Task 1: swagger bootstrap injecting FIELD_TIERS tier schemas + decorate /v1 endpoints** — `7c22d62` (feat)
2. **Task 2: OpenAPI-validates spec (every endpoint + SoT tier schemas) + getting-started** — `f49b18e` (test, GREEN)

_TDD (Task 2): the openapi.spec.ts is the new SoT-coverage anchor; it was authored and run GREEN against the Task-1 bootstrap (the implementation it documents already existed), committed together with GETTING-STARTED.md._

## Decisions Made

- The tier schemas are **injected** from `buildAllTierSchemas()` (generated from FIELD_TIERS), not duplicated — the Req-4 edit-only-the-map property now provably extends to the docs (the openapi test asserts each tier's properties against the live map).
- The Plan-04 local `SchemaObject` is cast to the real `@nestjs/swagger` `SchemaObject` **only at injection** (`as unknown as SwaggerSchemaObject`); `buildTierSchema` keeps its zero-swagger-dependency SoT role.
- `dev`/`keys`/`plaid-webhook` are excluded from the public spec (`@ApiExcludeController`) rather than tagged — they are not the customer product surface (T-09-42).
- The openapi test builds the document **without `app.init()`** so it needs no live DB/queue (the document is decorator-metadata only); this keeps the assertion in the fast unit/integration lane (no DATABASE_URL).

## Deviations from Plan

None — plan executed exactly as written. Two within-scope adjustments:

- **[Rule 3 — Blocking] `as const` on `TIERED_REPORT_RESPONSE` broke the `@ApiOkResponse` type.** The readonly `oneOf` tuple was not assignable to swagger's mutable `(SchemaObject|ReferenceObject)[]`. Dropped `as const` (the constant is a plain mutable object). Pure type fix, no behavior change. (commit `7c22d62`)
- **Scope-consistent exclusions:** the plan named dev/webhook exclusion explicitly; I also `@ApiExcludeController()`-excluded `KeysController` (dashboard subscriber-auth, D-15 — never a B2B-key-callable endpoint, and the controller's own comment says it is "not registered in the public /v1 surface"). This is the T-09-42 disposition the plan calls for, applied to the one additional non-product controller.

No Rule 1/2/4 items.

## Threat Surface

All three threat-register mitigations applied:

- **T-09-42** (OpenAPI over-exposing internals) — schemas generated from FIELD_TIERS (tier-gated); dev/keys/plaid-webhook excluded via `@ApiExcludeController`; the openapi test asserts those paths are absent from the document.
- **T-09-43** (docs suggesting keys in a URL) — a single Bearer `ApiKey` `in: header` security scheme; the test asserts the scheme is `http`/`bearer` and never `in: query`.
- **T-09-44** (doc/serializer drift) — the three tier schemas are injected from the SAME FIELD_TIERS map the serializer iterates; the test asserts each tier's properties against the live map (cumulative ladder + `reason_codes` full-only).

No new security surface beyond the threat register. No stubs.

## User Setup Required

None for the spec/test. To exercise GETTING-STARTED.md end-to-end a developer needs the B2B Postgres up (`DATABASE_URL` to a separate DB), the migration applied, and `DEV_ENDPOINTS_ENABLED=true` to seed — all documented in the walkthrough. The `/docs` UI is served automatically when the API runs.

## Test Results

- `pnpm --filter @23-street/b2b-api-backend build` — clean (nest build exit 0).
- `pnpm --filter @23-street/b2b-api-backend test openapi` — 8 passed.
- **Full b2b backend suite (`jest --runInBand --ci`): 30 suites passed (1 skipped — the DB-backed e2e without DATABASE_URL), 175 tests passed + 7 skipped, 0 failed.**
- Task-1 gate: `openapi.bootstrap.ts` contains `components.schemas` + `buildAllTierSchemas`; `underwrite.controller.ts` contains `getSchemaPath` — OK.
- Task-2 gate: `GETTING-STARTED.md` contains `sk_sandbox` + `/v1/underwrite` — OK.
- pnpm-lock.yaml importers intact after `@nestjs/swagger` add (no lockfile clobber).

## Next Phase Readiness

- **Plan 13 (dashboard):** link the SPA to `/docs` (`OPENAPI_DOCS_PATH`); the dashboard issues the `sk_sandbox_`/`sk_live_` keys the getting-started doc walks (the `KeysController` lifecycle routes are the backend it drives, behind subscriber-auth — not the public spec).
- The versioned spec + getting-started are the Req-13 deliverable for the multi-tenant API; adding a report field is still one FIELD_TIERS edit (serializer + OpenAPI both follow).

## Self-Check: PASSED

All three created files exist on disk; both task commits (`7c22d62`, `f49b18e`) are in history.
