# Phase 10: Standard Underwriting System (SUS) - Pattern Map

**Mapped:** 2026-06-12
**Files analyzed:** 41 new/modified files across 4 surfaces (NestJS API, Python parse-worker, Vite/React FE, Prisma schema + docker-compose)
**Analogs found:** 33 with a strong in-repo match / 41 (the Python parse-worker surface has no in-repo analog — RESEARCH.md patterns govern it)

> **Read-only mapping.** This file is the only artifact written. All cited paths are real and were read this session. Excerpts are short and load-bearing; line numbers are the analog's, not the new file's.
>
> **Repo roots used as analog sources** (relative to the monorepo root):
> - NestJS blueprint: `b2b-api/backend/`
> - FE stack + SSE-invalidation: `standard-app/standard-card/`
> - SUS scaffold being filled: `underwriting-system/code/` (`frontend/`, `backend/`, `docs/`)
> - Visual SOT: `underwriting-system/code/frontend/reference/standard-underwriting-system-v1.html` (7.5 MB minified React artifact — NOT human-grep-able; the **authoritative screen spec is `underwriting-system/code/docs/sus-design-prompt.md`**, which enumerates all 10 screens + the token block + component specs. Build FROM the design-prompt spec, render-match against the mockup.)

---

## Architecture-to-analog at a glance

| SUS surface | Closest analog | Notes |
|-------------|----------------|-------|
| NestJS API (auth, tenancy, audit, CRUD, jobs-enqueue, SSE) | `b2b-api/backend/src/**` | Reimplement standalone (D-04); do NOT import from b2b-api. Reuse the *patterns* file-by-file below. |
| Prisma schema + migration story | `b2b-api/backend/prisma/schema.prisma` + `prisma.service.ts` | Same `@@map` snake_case + `@@index([tenant])` + adapter-pg + deferred-`$connect` discipline. |
| FE app (Vite + React 18 + shadcn + TanStack Query) | `standard-app/standard-card/` | Mirror `vite_react_shadcn_ts` (D-03), swap DM Sans → Inter, drop lenis/three/gsap, keep framer-motion minimal (restrained motion only). |
| FE parse-status streaming | `standard-app/standard-card/src/lib/useVerdict.ts` + `apiConfig.ts` | SSE-as-invalidation + TanStack-Query REST read, Authorization header via `@microsoft/fetch-event-source` (D-02). Verbatim pattern. |
| Python parse-worker (parse → canonical → recon → scrub → fraud → positions) | **NO in-repo analog** | Governed by RESEARCH.md "Recommended Project Structure (Python worker)" + Architecture Patterns 1-4. SQLAlchemy 2.0 hand-kept models; NEVER prisma-client-py. |
| docker-compose (dedicated PG + API + worker + FE) | RESEARCH.md System Architecture + repo per-product-DB precedent (:5432/:5433 → SUS new port) | No compose file in-repo to copy; D-21/D-22 + RESEARCH govern. |

---

## File Classification

### NestJS API (`underwriting-system/code/api/` — new standalone Nest app; dir name a planner choice)

| New/Modified File | Role | Data Flow | Closest Analog | Match Quality |
|-------------------|------|-----------|----------------|---------------|
| `src/main.ts` | config/bootstrap | request-response | `b2b-api/backend/src/main.ts` | exact |
| `src/app.module.ts` | config | request-response | `b2b-api/backend/src/app.module.ts` | exact |
| `src/prisma/prisma.service.ts` | service | CRUD | `b2b-api/backend/src/prisma/prisma.service.ts` | exact |
| `src/auth/*.guard.ts` (JWT/session) | middleware/guard | request-response | `b2b-api/backend/src/subscriber/subscriber-auth.guard.ts` + `auth/api-key.guard.ts` | role-match |
| `src/auth/current-user.decorator.ts` | utility | request-response | `b2b-api/backend/src/auth/api-key.decorator.ts` | exact |
| `src/auth/roles.guard.ts` (rep/admin) | guard | request-response | `b2b-api/backend/src/auth/api-key.guard.ts` (Reflector metadata flow) | role-match |
| `src/audit/audit.service.ts` | service | event-driven (append-only) | `b2b-api/backend/src/audit/audit.service.ts` | exact |
| `src/common/all-exceptions.filter.ts` | middleware | request-response | `b2b-api/backend/src/common/all-exceptions.filter.ts` | exact |
| `src/deals/deals.controller.ts` | controller | CRUD + file-I/O | `b2b-api/backend/src/subscriber/subscriber.controller.ts` | role-match |
| `src/deals/deals.repository.ts` (org-scoped) | repository | CRUD | `b2b-api/backend/src/reports/reports.repository.ts` | exact |
| `src/deals/dto/create-deal.dto.ts` | model/DTO | request-response | `b2b-api/backend/src/underwrite/dto/mode-a.dto.ts` | exact |
| `src/parse-jobs/parse-jobs.service.ts` (enqueue row) | service | event-driven | `b2b-api/backend/src/jobs/jobs.service.ts` | role-match |
| `src/parse-jobs/parse-jobs.controller.ts` (status REST) | controller | request-response | `b2b-api/backend/src/jobs/jobs.controller.ts` | role-match |
| `src/stream/deals-sse.controller.ts` (`@Sse`) | controller | streaming (SSE) | **server-side `@Sse` has no in-repo analog**; consumer = `useVerdict.ts`; protocol = NestJS `@Sse` + the DB-as-bus contract | partial |
| `src/lenders/lenders.controller.ts` | controller | CRUD | `subscriber.controller.ts` + `reports.repository.ts` | role-match |
| `src/lenders/lender-criteria.service.ts` (versioned) | service | CRUD (new-row-per-edit) | `reports.repository.ts` create + `schema.prisma` versioning shape | partial |
| `src/matching/matching.service.ts` (knockout + fit) | service | transform/batch | **logic is novel (D-13/D-14)**; structure mirrors a stateless compute service (`underwrite.service` tail referenced in `jobs.worker.ts`) | partial |
| `src/matching/dup-guard.service.ts` | service | CRUD | `jobs.service.ts` TTL-window-on-read pattern | role-match |
| `src/review/package.service.ts` (PDF + email body) | service | file-I/O | no in-repo PDF analog; RESEARCH (reportlab in Python OR Nest) | partial |
| `src/tracking/tracking.controller.ts` (offers/timeline) | controller | CRUD | `subscriber.controller.ts` | role-match |
| `src/metering/metering.service.ts` (parse latency/resource) | service | event-driven | `b2b-api/backend/src/metering/metering.service.ts` | role-match |
| `src/dev/seed.controller.ts` (fixtures, NODE_ENV-gated) | controller | batch | `b2b-api/backend/src/dev/dev.controller.ts` + `app.module.ts` gating | exact |
| `prisma/schema.prisma` | model/migration | CRUD | `b2b-api/backend/prisma/schema.prisma` | exact |

### Python parse-worker (`underwriting-system/code/backend/app/**` — scaffold dirs already exist)

| New/Modified File | Role | Data Flow | Closest Analog | Match Quality |
|-------------------|------|-----------|----------------|---------------|
| `app/db/models.py` (SQLAlchemy 2.0) | model | CRUD | **NONE in-repo** → RESEARCH Pattern 2 + `schema.prisma` (mirror tables by hand) | no-analog |
| `app/db/session.py` (engine/session) | config | CRUD | **NONE** → RESEARCH Standard Stack (SQLAlchemy 2.0 + psycopg3) | no-analog |
| `app/jobs/claim.py` (`FOR UPDATE SKIP LOCKED`) | service | event-driven (queue) | **NONE** → RESEARCH Pattern 1 (SQL excerpt) | no-analog |
| `app/parsing/*` (opendataloader, Tier-0 classify) | service | file-I/O | **NONE** → RESEARCH Pattern 3 + Code Examples | no-analog |
| `app/schema/canonical.py` (pydantic, OFX-shaped) | model | transform | **NONE** → RESEARCH MCA Domain Ref (OFX/STMTTRN table) | no-analog |
| `app/reconciliation/*` | service | transform | **NONE** → RESEARCH Code Example `reconcile_month` | no-analog |
| `app/scrub/*` (revenue/ADB/NSF/trend) | service | transform | **NONE** → RESEARCH MCA Domain Ref formulas | no-analog |
| `app/positions/*` (funder fingerprint) | service | transform | **NONE** → RESEARCH Code Example `match_funder` | no-analog |
| `app/fraud/*` | service | transform | **NONE** → RESEARCH (recon-break/metadata/font) | no-analog |
| `app/reporting/summary_pdf.py` (reportlab) | service | file-I/O | **NONE** → RESEARCH Standard Stack (reportlab) | no-analog |
| `tests/` (pytest, 5 fixtures + per-stage + e2e) | test | batch | **NONE** (Python); discipline mirrors b2b-api Jest specs + RESEARCH Validation Architecture | no-analog |

### Vite/React FE (`underwriting-system/code/frontend/**` — scaffold exists; deps NOT installed)

| New/Modified File | Role | Data Flow | Closest Analog | Match Quality |
|-------------------|------|-----------|----------------|---------------|
| `package.json` (add the stack) | config | — | `standard-app/standard-card/package.json` | exact (curate per D-03) |
| `src/App.tsx` (providers + router) | provider/router | — | `standard-app/standard-card/src/App.tsx` | exact |
| `src/main.tsx` | bootstrap | — | `standard-app/standard-card/src/main.tsx` | exact |
| `src/lib/apiConfig.ts` (base URL + auth header) | utility | request-response | `standard-app/standard-card/src/lib/apiConfig.ts` | exact |
| `src/lib/useDealStream.ts` (parse-status SSE) | hook | streaming | `standard-app/standard-card/src/lib/useVerdict.ts` | exact |
| `src/components/ui/*` (shadcn primitives) | component | — | `standard-app/standard-card/src/components/ui/*` (54 primitives) | exact |
| `src/screens/Dashboard.tsx` ... `Settings.tsx` (10) | component | request-response | v1 mockup screens 1-10 (visual SOT) + design-prompt spec | exact-visual |
| `tailwind.config.ts` + `src/index.css` (tokens) | config | — | design-prompt token block (already stubbed in scaffold) | exact |

### Infra

| New/Modified File | Role | Data Flow | Closest Analog | Match Quality |
|-------------------|------|-----------|----------------|---------------|
| `docker-compose.yml` (PG + api + worker + fe) | config | — | **NONE in-repo** → RESEARCH System Architecture + D-21/D-22 | no-analog |
| `backend/Dockerfile` (Java 11 + Python + model prefetch) | config | — | **NONE** → RESEARCH Pitfall 3 + install block | no-analog |

---

## Pattern Assignments

### `src/prisma/prisma.service.ts` (service, CRUD)

**Analog:** `b2b-api/backend/src/prisma/prisma.service.ts` (whole file, 32 lines)

Copy this verbatim, only swapping the env var name to the SUS-dedicated DB URL (D-21). The load-bearing discipline: **`$connect` is deferred to `onModuleInit`, NOT the constructor**, so `Test.createTestingModule().compile()` works without a live DB (lines 6-20). Uses `PrismaPg` adapter.

```typescript
constructor() {
  const connectionString = process.env.DATABASE_URL ?? '';   // SUS: use SUS_DATABASE_URL
  const adapter = new PrismaPg({ connectionString });
  super({ adapter });
}
async onModuleInit() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL environment variable is required');
  await this.$connect();
}
```

> Project-memory hook: b2b tests hit a LIVE DB when the URL is unset (the b2b-tests live-DB note). SUS Jest specs MUST run with an explicit ephemeral `SUS_DATABASE_URL` on a distinct port — never unset, never :5432/:5433.

---

### `prisma/schema.prisma` (model, CRUD)

**Analog:** `b2b-api/backend/prisma/schema.prisma` (267 lines)

Copy these conventions exactly:
- **snake_case `@@map` + `@map`** on every model/column (e.g. `@@map("parse_job")`, `@map("org_id")`) — the Python worker's hand-kept SQLAlchemy `__tablename__` must match these (RESEARCH Pattern 2, line 304).
- **Tenant scoping = a plain `orgId String @map("org_id")` column on EVERY table + `@@index([orgId])`**, mirroring how b2b uses `accountId`/`env` (schema.prisma lines 55, 87, 134, 239). For SUS the BOLA composite is `@@index([orgId])` (+ `dealId` where relevant).
- **Append-only audit table** (lines 142-157): six logical fields, `@default(now())` timestamp, **NO FK relation** to the actor (a plain `actorId String` column) so a user delete never cascades the log. SUS audit = `{actorId, action, targetType, targetId, orgId, timestamp}`.
- **Job mirror table** (`JobState`, lines 214-241): `status @default("queued")`, nullable `completedAt`, and the SUS additions from RESEARCH Pattern 1 — `visibleAt DateTime?`, `workerId String?`, `attempts Int @default(0)`.
- Opaque `@default(uuid())` ids; `createdAt`/`updatedAt` pair.

Generator block uses `binaryTargets = ["native", "linux-musl-openssl-3.0.x"]` (line 23) — keep for the Docker/Railway target.

New SUS models to author here (Prisma owns ALL DDL; Python never migrates — D-08): `Org`, `User`, `AuditEvent`, `Deal`, `DealFile`, `ParseJob`, `Statement`, `Transaction`, `ReconResult`, `ScrubMetric`, `DetectedPosition`, `Lender`, `LenderCriteriaVersion`, `MatchRun`, `MatchResult`, `SubmissionPackage`, `SendRecord`, `Offer`, `FunderSignature`.

---

### `src/auth/*.guard.ts` + `current-user.decorator.ts` (guard + utility, request-response)

**Analogs:** `subscriber-auth.guard.ts` (human session, 139 lines) + `api-key.guard.ts` (Reflector `@Public()` flow, 68 lines) + `api-key.decorator.ts` (principal + param decorator, 76 lines)

SUS auth is email+password → JWT/session (D-20), which is closest to the **`SubscriberAuthGuard` HMAC-token-in-a-header** shape, upgraded to a verified JWT. Reuse:

**Header extraction + verify-then-attach** (subscriber-auth.guard.ts lines 95-128):
```typescript
async canActivate(context: ExecutionContext): Promise<boolean> {
  const req = context.switchToHttp().getRequest<SubscriberRequest>();
  const token = this.extractSession(req.headers[SUBSCRIBER_SESSION_HEADER]);
  if (!token) throw new UnauthorizedException('missing subscriber session');
  // ... verify signature/JWT, then attach the principal ...
  req.subscriber = { accountId: account.id };   // SUS: req.user = { id, orgId, role }
  return true;
}
```

**`@Public()` skip + Reflector** (api-key.guard.ts lines 33-38) for unauthenticated routes (login, health):
```typescript
const isPublic = this.reflector.getAllAndOverride<boolean>(PUBLIC_KEY, [context.getHandler(), context.getClass()]);
if (isPublic) return true;
```

**Principal type + `@CurrentUser()` param decorator** (api-key.decorator.ts lines 26-75) — copy the `createParamDecorator` shape; SUS principal = `{ userId, orgId, role: 'rep' | 'admin' }`. The rep/admin gate is a second `RolesGuard` reading `@Roles('admin')` metadata via the same Reflector pattern (req 2 acceptance: a rep cannot reach admin-only lender-criteria/team routes).

> **Standalone, not coupled (D-04):** reimplement; do NOT import b2b-api's guard. The HMAC-secret-from-env discipline (lines 65-68: env secret, per-process random fallback) carries to the JWT signing secret.

---

### `src/audit/audit.service.ts` (service, event-driven append-only)

**Analog:** `b2b-api/backend/src/audit/audit.service.ts` (whole file, 90 lines)

Copy the **create-only + query-only, no update/delete** shape (req 3). The typed `AuditEntry` interface deliberately excludes any secret/raw-input field so a caller cannot smuggle one in (lines 22-34). The tenant-scoped read intersects the requested filter with the caller's own ids (lines 71-89, BOLA).

```typescript
async record(entry: AuditEntry): Promise<void> {
  await this.prisma.auditEvent.create({ data: { /* snake_case-mapped fields */ } });
}
```

SUS records `{actorId, action, targetType, targetId, orgId}` on every view/edit/send/criteria-change/login. Call `record()` from each mutating service (the b2b precedent calls it once per request in the controllers/worker).

---

### `src/common/all-exceptions.filter.ts` (middleware, request-response)

**Analog:** `b2b-api/backend/src/common/all-exceptions.filter.ts` (whole file, 140 lines)

Copy verbatim. Maps every error to a sanitized `{error, code, message}` (+ `correlationId` on 500s), never leaks a stack/internal id (lines 81-123). Wired in `main.ts` via `app.useGlobalFilters(new AllExceptionsFilter())`. The `codeForStatus`/`safeMessage` tables (lines 38-79) are reusable as-is. This satisfies req 7's "never a silent failure" at the HTTP layer (the worker handles the parse-failure-routing half).

---

### `src/main.ts` (config/bootstrap, request-response)

**Analog:** `b2b-api/backend/src/main.ts` (whole file, 87 lines)

Copy the bootstrap order exactly: `helmet()` → body-size cap → **global `AllExceptionsFilter`** (line 32) → **global `ValidationPipe({ whitelist: true, transform: true, errorHttpStatusCode: 422 })`** (lines 37-43) → CORS allowlist from an env var (lines 49-75) → `enableShutdownHooks()` → listen on `process.env.PORT`. SUS adds `rawBody: true` only if a webhook needs it (it does not in Ph10). The pino redaction block (`app.module.ts` lines 62-74: strips `authorization`, `*.password`, `*.ssn`, `*.secret`) carries over directly given SUS handles PII-adjacent merchant data.

---

### `src/app.module.ts` (config)

**Analog:** `b2b-api/backend/src/app.module.ts` (whole file, 109 lines)

Reuse: `ConfigModule.forRoot({ isGlobal: true, envFilePath: ['.env.local', '.env'] })` (lines 46-55, the `.env.local`-overrides-`.env` precedence keeps the SUS DB URL from bleeding); `LoggerModule` (nestjs-pino) with the redact block; **ordered `APP_GUARD`s** — for SUS that is `JwtAuthGuard` FIRST (attaches `req.user`), then `RolesGuard` (reads the attached role) — same registration-order dependency the b2b comment calls out (lines 100-107); and the **`DevModule` registered only outside production** (`...(process.env.NODE_ENV === 'production' ? [] : [DevModule])`, line 98) for the fixture-seed surface (req 15).

---

### `src/deals/deals.repository.ts` (repository, CRUD) — the multi-tenant boundary

**Analog:** `b2b-api/backend/src/reports/reports.repository.ts` (whole file, 136 lines) — **this is the canonical D-19 tenancy pattern.**

**Ownership lives IN the WHERE clause** — never fetch-by-id-then-compare (lines 59-77). Copy `findOwned`, `listForAccount`, `create` shapes, swapping `accountId`+`env` → `orgId`:

```typescript
async findOwned(scope: { id: string; orgId: string }) {
  return this.prisma.deal.findFirst({ where: { id: scope.id, orgId: scope.orgId } });
}
async listForOrg(scope: { orgId: string }) {
  return this.prisma.deal.findMany({ where: { orgId: scope.orgId }, orderBy: { createdAt: 'desc' } });
}
```

The controller maps `null → 403` for both not-found and not-yours so an id leaks no existence (req 1 acceptance: org A cannot read org B's rows, proven by a two-org seed test). EVERY SUS repository (deals, lenders, statements, offers, audit) follows this — see **Shared Patterns → Tenant Scoping**.

---

### `src/deals/dto/create-deal.dto.ts` (model/DTO, request-response)

**Analog:** `b2b-api/backend/src/underwrite/dto/mode-a.dto.ts` (218 lines)

Copy the class-validator decorator discipline: every field constrained (`@IsString @Length`, `@IsIn`, `@Matches(/regex/)`, `@IsArray @ArrayMaxSize`, nested `@ValidateNested @Type(() => ...)`). The env-driven array cap (line 43, `MAX_POSITIONS = Number(process.env... ?? 100)`) maps to a SUS upload-count cap. Malformed input → 422 via the global pipe, never a 500 (lines 9-13 comment). `@ApiProperty` decorators are optional (only if SUS adds Swagger — b2b uses explicit decorators, not the CLI plugin, line 16-17).

SUS DTOs: `CreateDealDto` (merchant + business: legal name, DBA, EIN `@Matches`, NAICS, state, time-in-business, entity type), `LenderCriteriaDto` (the structured questionnaire — D-17, all `@IsIn`/scale fields), `LogOfferDto` (amount, factor, term, cadence).

---

### `src/parse-jobs/parse-jobs.service.ts` (service, event-driven) — NestJS enqueue side

**Analog:** `b2b-api/backend/src/jobs/jobs.service.ts` (228 lines) — **adapt the SHAPE, change the mechanism.**

b2b uses pg-boss; **SUS does NOT (D-07: a plain DB-backed `parse_job` table the Python worker claims via SKIP LOCKED).** Reuse from `jobs.service.ts`:
- The **app-facing mirror-row enqueue** (lines 137-161): write a `parse_job` row `status: 'queued'` and return the job id immediately. SUS drops the `boss.send` call entirely — the row IS the enqueue.
- The **`markDone`/`markFailed` terminal-write callbacks** (lines 205-227) become the contract the **Python worker** fulfils (writing `status='complete'|'failed'`), not Nest.
- The **TTL/visibility-window-on-read** idea (getJob lines 184-191) informs the SUS "stuck job" reclaim (RESEARCH Pattern 1 `visible_at`).
- Tenant scope (orgId) is in the WHERE clause of the status read (lines 178-181), same BOLA discipline.

```typescript
async enqueue(input: { orgId: string; dealId: string; filePath: string }) {
  const job = await this.prisma.parseJob.create({
    data: { orgId: input.orgId, dealId: input.dealId, filePath: input.filePath, status: 'queued' },
  });
  return { jobId: job.id, status: job.status };   // no broker call — the row is the queue (D-07)
}
```

> Do NOT pull Redis/Celery/pg-boss forward (D-07 / RESEARCH anti-pattern). The claim loop is Python (RESEARCH Pattern 1).

---

### `src/parse-jobs/parse-jobs.controller.ts` (controller, request-response) — status REST read

**Analog:** `b2b-api/backend/src/jobs/jobs.controller.ts` (219 lines, esp. the `GET /v1/jobs/:id` tenant-scoped poll, lines 6-13 header comment + handler)

This is the **REST "read" half of the SSE-as-invalidation contract (D-02)**: `GET /deals/:id` returns the deal + per-file parse status + canonical results, org-scoped (BOLA: cross-tenant/unknown id → 403, no existence leak). Each enqueue + each poll writes one audit row (lines 11-13). The FE's `useDealStream` hook (see below) calls this on every SSE event.

---

### `src/stream/deals-sse.controller.ts` (controller, streaming) — the SSE emit side

**Analog (consumer + contract):** `standard-app/standard-card/src/lib/useVerdict.ts` (157 lines). **There is NO server-side `@Sse` controller anywhere in the repo** — only this FE consumer. The server emitter is net-new; use NestJS's built-in `@Sse()` + `Observable<MessageEvent>`.

The **contract** to implement (read `useVerdict.ts` lines 1-29 header verbatim — it documents push-then-read precisely):
- Stream endpoint emits a lightweight `deal_updated` / `file_parsed` event (NO payload data needed beyond the event name + dealId) when the worker flips a `parse_job`/`statement` row to a terminal state.
- The event is **an invalidation signal, not a data carrier**; the FE re-reads the REST snapshot (the DB is the bus — D-07, RESEARCH System Architecture step 4-5).
- **Auth is the Authorization header** (the FE uses `@microsoft/fetch-event-source` precisely because native `EventSource` cannot set headers — useVerdict.ts lines 11-14, 113-117). The server filters the stream to the bearer's org/deal scope (mirrors useVerdict's "server filters by the bearer's userId", line 7).
- How the API learns of a worker write in Ph10: simplest is a short DB poll on the changed `parse_job` rows (single-worker scale, A1) emitted into the SSE `Observable`; flag a LISTEN/NOTIFY or Redis upgrade for Ph11 (consistent with D-07).

---

### `src/lenders/lender-criteria.service.ts` (service, CRUD versioned)

**Analog:** `reports.repository.ts` create-shape + `schema.prisma` row-per-record. **Versioning is new-row-per-edit** (req 9): each edit writes a new `LenderCriteriaVersion` row with an `effectiveAt`, prior rows retained and retrievable; the active version is the latest by `effectiveAt`. A `MatchRun` persists `criteriaVersionId` (req 10 dispute reproducibility) — same "store the inputs you computed from" discipline as `Report.inputsSummary` (schema.prisma lines 115-117).

---

### `src/matching/matching.service.ts` (service, transform) — knockout-then-fit

**Analog (structure only):** the stateless-compute-service shape referenced by `jobs.worker.ts` (the SHARED `underwrite.service` tail — one deterministic compute path). **The logic is novel and user-gated (D-13/D-14).**

Implement RESEARCH **Pattern 4 (knockout-then-score)**: Stage 1 binary knockouts → plain-English reason strings; Stage 2 deterministic weighted-headroom 0-100 fit score with per-criterion contribution shown (RESEARCH "Fit score inputs" + MCA Domain Ref). **Determinism is testable** (req 10 acceptance: identical inputs → identical score). **The formula itself is surfaced to the user before locking (D-14)** — the plan must include a USER-REVIEW checkpoint, not auto-lock.

---

### `src/dev/seed.controller.ts` (controller, batch) — fixtures

**Analog:** `b2b-api/backend/src/dev/dev.controller.ts` + the `app.module.ts` NODE_ENV gate (line 98) + `b2b-api/backend/src/dev/seed-roster.ts`.

The 5 selling-state fixtures + the two-org tenant seed + the e2e fixture merchant (req 15/16) live behind a **`DevModule` registered only outside production**, with a runtime `requireDev()` belt-and-suspenders (the b2b dev.controller pattern). Fixtures are **synthetic/test-only and MUST NOT carry into Ph11** (D-23).

---

### `src/metering/metering.service.ts` (service, event-driven)

**Analog:** `b2b-api/backend/src/metering/metering.service.ts` (246 lines)

SUS meters **parse latency + a resource proxy per deal** in parse metadata (req 13), not dollars. Reuse the `increment(event)` / `query(filter)` accumulator shape (lines 135-191) and the **fire-and-forget optional DB persist** (lines 159-165) so a metering hiccup never blocks the hot path. The b2b "in-memory resets on restart; persist before it drives billing" caveat (lines 24-27) is irrelevant to SUS (no billing) but the persist-to-`parse_job`-metadata approach is the right call so latency/resource survive.

---

### FE: `src/lib/useDealStream.ts` (hook, streaming) — THE D-02 pattern, verbatim

**Analog:** `standard-app/standard-card/src/lib/useVerdict.ts` (157 lines) — **copy this hook's structure 1:1.**

The full push-then-read mechanism (lines 94-154):
```typescript
const query = useQuery({ queryKey: dealQueryKey(dealId), queryFn: () => fetchDeal(dealId), enabled: hasAuth, staleTime: 0 });
useEffect(() => {
  if (!hasAuth) return;
  const controller = new AbortController();
  void fetchEventSource(`${API_BASE}/deals/stream`, {
    headers: { ...authHeader() },          // Authorization HEADER — never ?token= (D-02)
    signal: controller.signal,
    openWhenHidden: true,
    onmessage(ev) {
      if (!ev.data) return;
      void queryClient.invalidateQueries({ queryKey: dealQueryKey(dealId) });  // SSE = invalidate, REST = read
    },
    onerror() { return undefined as unknown as number | void; },  // return (not throw) → fetch-event-source retries
  }).catch(() => { /* graceful fallback to last REST read (D-02) */ });
  return () => controller.abort();
}, [hasAuth, dealId, queryClient]);
```
Load-bearing details to preserve: `onerror` **returns** (does not throw — throwing aborts the stream permanently, line 124-128); the `.catch` is the graceful-degradation-to-last-REST-read path (D-02); `staleTime: 0` so each invalidation forces a fresh read.

---

### FE: `src/lib/apiConfig.ts` (utility, request-response)

**Analog:** `standard-app/standard-card/src/lib/apiConfig.ts` (117 lines)

Copy `API_BASE` (env-overridable, trailing-slash-stripped, lines 31-34), `authHeader()` returning `{ Authorization: 'Bearer ...' }` (lines 62-65), and the localStorage token persistence for the demo sign-in (lines 81-116). SUS swaps the cardholder-token model for an email+password JWT but the seam is identical: token in `Authorization` header, never a URL query param (lines 20-23).

---

### FE: `src/App.tsx` (provider/router) + `package.json` + `src/components/ui/*`

**Analogs:** `standard-app/standard-card/src/App.tsx` (providers + `react-router-dom` `Routes`, lines 20-50), `package.json` (the `vite_react_shadcn_ts` dependency set), `src/components/ui/*` (54 shadcn primitives), `src/main.tsx`.

- **`App.tsx`:** wrap in `<QueryClientProvider client={new QueryClient()}>` → `<TooltipProvider>` → `<BrowserRouter><Routes>...`. Add `<Sonner />` (sonner toasts) + a `<ScrollToTop />`. SUS keeps the `dark` wrapper (the whole app is the dark institutional register).
- **`package.json` (D-03 curation):** mirror the standard-card deps — Radix primitives, `@tanstack/react-query@^5`, `@microsoft/fetch-event-source@^2`, `react-hook-form@^7`, `@hookform/resolvers`, `zod@^3`, `recharts@^2`, `lucide-react`, `sonner`, `class-variance-authority`, `clsx`, `tailwind-merge`, `tailwindcss-animate`. **OMIT** `lenis`/`three`/heavy `gsap` (D-03); keep `framer-motion` only if a 300ms transition needs it (restrained motion, design-prompt line 62). **Swap `@fontsource/dm-sans` → `@fontsource/inter`** (D-03; design-prompt typography). The current `mca-parser/frontend/package.json` is bare (only react/router/recharts/lucide/cva/clsx/tailwind-merge) — this is the file to expand.
- **shadcn `ui/` primitives:** copy the standard-card `src/components/ui/*` set (button, table, dialog, tabs, select, checkbox, tooltip, etc.) and re-skin to SUS tokens via `tailwind.config.ts` + `index.css` (do NOT hand-restyle each primitive's colors — drive them from the token CSS vars).
- **`pnpm` only** (CLAUDE.md) for FE + API; the `mca-parser` FE is standalone (not a root workspace member) so keep installs scoped and re-verify the root lock with `--frozen-lockfile` (project memory: the pnpm ignore-workspace lockfile note).

---

### FE: the 10 screens (`src/screens/*.tsx`, component, visual)

**Analog (visual SOT):** `underwriting-system/code/frontend/reference/standard-underwriting-system-v1.html` (the rendered mockup) + the authoritative spec in `underwriting-system/code/docs/sus-design-prompt.md` (lines 68-113).

> The mockup HTML is a 7.5 MB minified single-file React artifact — render it in a browser to eyeball-match; do NOT try to diff its source. The design-prompt's screen-by-screen spec is what the planner writes tasks against. The current scaffold `frontend/src/App.tsx` already stubs a 6-item nav and references this migration.

**D-01 hybrid build:** preserve each screen's visuals pixel-faithfully; rebuild only the data-bearing parts (tables, recon panel, scrub metrics, match list, offer comparison) to read from a **customizable seed file first, then the live API**.

Screen → component → primary data source / API map:

| # | Screen (design-prompt) | Component | Data-bearing parts → source |
|---|------------------------|-----------|------------------------------|
| 1 | Dashboard | `Dashboard.tsx` | 4 headline stats + status breakdown + activity feed → `GET /analytics/summary` |
| 2 | Deal list | `Deals.tsx` | filterable/searchable deal table + status chips → `GET /deals` (org-scoped) |
| 3 | New deal intake | `NewDeal.tsx` | two-col form (react-hook-form + zod) + drag-drop multi-upload + **consent gate** + dup-warning banner → `POST /deals` (consent hard-block, req 4) |
| 4 | Deal detail: processing | `DealProcessing.tsx` | per-file status (SSE via `useDealStream`) + per-month recon math (May FAIL with variance) + fraud-flag panel → `GET /deals/:id` |
| 5 | Deal detail: merchant profile | `MerchantProfile.tsx` | headline scrub metrics + 3-mo revenue bar (recharts) + detected-positions table + per-metric "How this is calculated" (req 8/13 explanation invariant) → `GET /deals/:id/scrub` |
| 6 | Deal detail: matches | `Matches.tsx` | qualified (fit score + per-criterion headroom, expandable) + disqualified (plain reason) + locked dup-guard row → `GET /deals/:id/matches` |
| 7 | Review and send | `ReviewSend.tsx` | lender checklist + package preview + "Send to N lenders" + sent-confirmation (NO transmit, req 11) → `POST /deals/:id/send` |
| 8 | Lender management | `Lenders.tsx` | lender table + structured criteria editor (admin-only) + criteria-sheet confirm flow → `GET/POST/PUT /lenders` |
| 9 | Submission tracking | `Tracking.tsx` | response timeline + offer-comparison table (best-offer Positive border) → `GET /deals/:id/offers`, `POST /offers` |
| 10 | Settings and auto-send | `Settings.tsx` | team list + roles + sending-identity + plan/usage + **DESK-TIER-gated disabled auto-send** → `GET /settings`, `GET /team` |

**Tokens/typography (req 14):** the design-prompt token block (lines 19-35) is already stubbed in `frontend/src/index.css` + `tailwind.config.ts`. Enforce: no color/font outside the block; Playfair Display for screen titles + headline figures ONLY, Inter + `tabular-nums` everywhere else; right-align numeric columns; status-chip color map (design-prompt line 53). UI copy: no exclamation marks, no em dashes, no emoji (a lint/review check, req 14 acceptance).

---

## Shared Patterns

### Tenant Scoping (the D-19 / req 1 invariant)
**Source:** `b2b-api/backend/src/reports/reports.repository.ts` lines 59-77 (`findOwned`), reinforced by `audit.service.ts` lines 71-89 and `jobs.service.ts` lines 178-181.
**Apply to:** EVERY SUS repository/service that reads or writes a tenant-owned row (deals, files, statements, transactions, recon, scrub, positions, lenders, criteria, matches, packages, sends, offers, audit, parse-jobs).
**Rule:** ownership (`orgId`, + `dealId` where relevant) is **IN the Prisma WHERE clause** — never fetch-then-compare. Controller maps `null → 403` so an opaque id leaks no existence. The Python worker also carries `org_id` on every row it writes (RESEARCH Pattern 2, line 306). Proven by a two-org seed test (req 1 acceptance).
```typescript
this.prisma.deal.findFirst({ where: { id, orgId } });   // not findUnique({where:{id}}) then if(row.orgId!==orgId)
```

### Append-Only Audit
**Source:** `b2b-api/backend/src/audit/audit.service.ts` (create+query only, no update/delete) + `schema.prisma` lines 142-157 (no-FK actor column, `@default(now())`).
**Apply to:** every mutating service path — view/edit/send/criteria-change/login (req 3). Call `audit.record({ actorId, action, targetType, targetId, orgId })` once per tracked action.

### Safe Error Handling
**Source:** `b2b-api/backend/src/common/all-exceptions.filter.ts` (whole file) + `main.ts` lines 30-43 (global filter + ValidationPipe → 422).
**Apply to:** the whole API — wired once in `main.ts`. Never leak a stack/internal id; validation failures are 422 not 500. Pairs with the worker's graceful-failure routing (req 7) for the non-HTTP half.

### Input Validation
**Source:** `b2b-api/backend/src/underwrite/dto/mode-a.dto.ts` (class-validator decorators) on the API; `pydantic` on the worker (RESEARCH Standard Stack).
**Apply to:** all API DTOs (`@IsString @Length @Matches @IsIn @ValidateNested`, env-driven caps) AND all worker parse-output validation (the canonical schema is a pydantic model — req 5 acceptance needs schema validation).

### Dev-Only Seed Surface
**Source:** `b2b-api/backend/src/app.module.ts` line 98 (`...(NODE_ENV === 'production' ? [] : [DevModule])`) + `dev/dev.controller.ts` `requireDev()` gate.
**Apply to:** the 5-fixture + two-org + e2e-merchant seed (req 15/16). Synthetic, test-only, do not carry to Ph11 (D-23).

### Prisma-owns-DDL, Python-reads/writes-only (D-08, cross-language)
**Source:** RESEARCH.md Architecture Pattern 2 (no in-repo analog) + `schema.prisma` `@@map` conventions.
**Apply to:** the worker's `app/db/models.py` — hand-kept SQLAlchemy 2.0 declarative models whose `__tablename__`/columns mirror the Prisma `@@map`/`@map` names exactly. **NEVER `prisma-client-py` (deprecated/archived — RESEARCH Pitfall 5).** A CI test diffing the SQLAlchemy field set against `schema.prisma` catches drift (RESEARCH Pattern 2 line 313).

---

## No Analog Found

These files have no in-repo match; the planner uses RESEARCH.md patterns (cited) instead.

| File / surface | Role | Data Flow | Authoritative source (no codebase analog) |
|----------------|------|-----------|--------------------------------------------|
| `backend/app/db/models.py`, `session.py` | model/config | CRUD | RESEARCH Pattern 2 + Standard Stack (SQLAlchemy 2.0, psycopg3) |
| `backend/app/jobs/claim.py` | service | queue | RESEARCH Pattern 1 (`FOR UPDATE SKIP LOCKED` + visibility timeout SQL) |
| `backend/app/parsing/*` | service | file-I/O | RESEARCH Pattern 3 (per-job subprocess) + Code Examples (opendataloader hybrid) + Pitfall 6 (Tier-0 classify) |
| `backend/app/schema/canonical.py` | model | transform | RESEARCH MCA Domain Ref (OFX/STMTTRN field table) + pydantic |
| `backend/app/reconciliation/*` | service | transform | RESEARCH Code Example `reconcile_month` ($0.01) |
| `backend/app/scrub/*` | service | transform | RESEARCH MCA Domain Ref (true revenue exclusions, ADB carry-forward, NSF, consistency, trend) |
| `backend/app/positions/*` | service | transform | RESEARCH Code Example `match_funder` (ACH Company ID + description + cadence, NEVER amount — D-15) |
| `backend/app/fraud/*` | service | transform | RESEARCH (recon-break / PDF-metadata / font-inconsistency / missing-month) |
| `backend/app/reporting/summary_pdf.py` | service | file-I/O | RESEARCH Standard Stack (reportlab; weasyprint only if brand-faithful PDF needed) |
| `backend/tests/*` (5 fixtures + per-stage + e2e) | test | batch | RESEARCH Validation Architecture (pytest; the 5 synthetic selling-state corpora, D-23) |
| `src/stream/deals-sse.controller.ts` (server `@Sse`) | controller | streaming | NestJS built-in `@Sse()` + `Observable<MessageEvent>`; CONTRACT = `useVerdict.ts` (consumer) + D-07 DB-as-bus |
| `src/review/package.service.ts` (PDF + email body) | service | file-I/O | RESEARCH Architectural Responsibility Map note (summary PDF in Python/reportlab, package assembly + addressed-unsent email body in Nest) |
| `docker-compose.yml`, `backend/Dockerfile` | config | — | RESEARCH System Architecture + Pitfall 3 (Java 11 + model prefetch + `DOCLING_ARTIFACTS_PATH`) + D-21/D-22 |

---

## Metadata

**Analog search scope:**
- `b2b-api/backend/src/**` (read: prisma.service, app.module, main, audit.service, all-exceptions.filter, api-key.guard, api-key.decorator, subscriber-auth.guard, subscriber.controller, reports.repository, jobs.service, jobs.worker, jobs.controller, metering.service, mode-a.dto) + `prisma/schema.prisma`
- `standard-app/standard-card/src/**` (read: useVerdict.ts, apiConfig.ts, App.tsx, main.tsx) + `package.json`; grep-confirmed the SSE consumer is FE-only (no server `@Sse` in either backend)
- `underwriting-system/code/**` (scaffold state: bare `frontend/package.json`, empty `backend/app/*` dirs, `pyproject.toml` with no deps, `docs/sus-design-prompt.md` 10-screen spec, the v1 mockup HTML)

**Files scanned:** ~30 read in full + 6 grep/glob sweeps.
**Pattern extraction date:** 2026-06-12
