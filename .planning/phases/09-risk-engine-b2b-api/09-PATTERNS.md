# Phase 9: Risk Engine B2B Underwriting API (LendAPI Vendor Module) - Pattern Map

**Mapped:** 2026-06-03
**Files analyzed:** ~38 new/modified files (1 new shared package, 1 new NestJS backend app, 1 new React/Vite frontend app, edits to `apps/api`, infra)
**Analogs found:** 27 with a concrete in-repo analog / 38 total (the rest are genuinely net-new — see `## No Analog Found`)

> This phase is **REUSE-HEAVY**. RESEARCH.md (`09-RESEARCH.md`) already contains a verified file-by-file MOVE/STAY/SPLIT extraction manifest with `file:line` refs (Resolved Q1, lines 450-499), copy-pasteable patterns for FIELD_TIERS→OpenAPI (Resolved Q3, lines 569-644), the corrected Plaid Hosted Link mint+webhook (Resolved Q2, lines 505-567), and the BOLA reuse analog (Resolved sub-question, lines 646-665). **This PATTERNS.md does not duplicate those; it maps each NEW file to its closest CONCRETE in-repo analog and extracts the load-bearing excerpts the planner hands to executors.** Where RESEARCH already nailed an excerpt, this file cites the RESEARCH line range instead of re-pasting.
>
> Naming: externally-visible identifiers use `@standard/*` (per CLAUDE.md / memory `feedback_aws_resource_naming`). Internal-only packages may mirror the existing `@23-street/*` convention — **planner to confirm `@standard/risk-core` vs `@23-street/risk-core`**; the existing shared package is `@23-street/shared`.

---

## File Classification

### Shared package `packages/risk-core` (`@standard/risk-core`) — the D-24 extraction

| New/Modified File | Role | Data Flow | Closest Analog | Match Quality |
|-------------------|------|-----------|----------------|---------------|
| `packages/risk-core/package.json` | config | — | `packages/shared/package.json` | exact (mirror) |
| `packages/risk-core/tsconfig.json` | config | — | `packages/shared/tsconfig.json` + `@23-street/tsconfig` | exact |
| `packages/risk-core/src/compute/credit.ts` | utility (pure math) | transform | **MOVE** `apps/api/src/risk-engine/compute/credit.ts` | exact (git mv) |
| `packages/risk-core/src/compute/var.ts` | utility (pure math) | transform | **MOVE** `apps/api/src/risk-engine/compute/var.ts` | exact (git mv) |
| `packages/risk-core/src/compute/concentration.ts` | utility (pure math) | transform | **MOVE** `apps/api/src/risk-engine/compute/concentration.ts` | exact (git mv) |
| `packages/risk-core/src/compute/run.ts` (`runRiskCompute`) | utility (pure) | transform | **SPLIT** `apps/api/src/risk-engine/risk-compute.service.ts` (body) | exact (extract body) |
| `packages/risk-core/src/math/*.ts` | utility (pure math) | transform | **MOVE** `apps/api/src/risk-engine/math/{correlation,stats,prng,volatility}.ts` | exact (git mv) |
| `packages/risk-core/src/eligibility/strategy-classifier.ts` | utility (pure) | transform | **MOVE** `apps/api/src/eligibility/strategy-classifier.ts` | exact (git mv) |
| `packages/risk-core/src/eligibility/eligibility-gate.ts` | utility (pure) | transform | **MOVE** `apps/api/src/eligibility/eligibility-gate.ts` | exact (git mv) |
| `packages/risk-core/src/eligibility/reason-codes.ts` | utility (pure const) | — | **MOVE** `apps/api/src/eligibility/reason-codes.ts` | exact (git mv) |
| `packages/risk-core/src/eligibility/types.ts` | utility (types) | — | **MOVE** `apps/api/src/eligibility/types.ts` | exact (git mv) |
| `packages/risk-core/src/index.ts` | config (barrel) | — | `packages/shared/src/index.ts` (barrel convention) | role-match |

### Modified in `apps/api` (the seam side of the extraction)

| Modified File | Role | Data Flow | Change |
|---------------|------|-----------|--------|
| `apps/api/src/risk-engine/risk-compute.service.ts` | service | — | becomes a 3-line `@Injectable` wrapper around `runRiskCompute` from `@standard/risk-core` |
| `apps/api/src/eligibility/eligibility.service.ts` | service | — | one-line import rewrite: `./strategy-classifier`/`./eligibility-gate` → `@standard/risk-core` (svc:11-12) |
| `apps/api/package.json` | config | — | add `"@standard/risk-core": "workspace:*"` |
| `apps/api/tools/parity-harness.mjs` | test | — | extend to also run against `@standard/risk-core` directly (parity gate) |

### B2B backend `4. Code/b2b-api/backend` (`@standard/b2b-api-backend`) — second NestJS 11 app

| New File | Role | Data Flow | Closest Analog | Match Quality |
|----------|------|-----------|----------------|---------------|
| `src/auth/api-key.guard.ts` | middleware (guard) | request-response | `apps/api/src/auth/auth.guard.ts` | exact |
| `src/auth/api-key.registry.ts` (hash lookup) | service | request-response | `apps/api/src/auth/token-registry.ts` | exact |
| `src/auth/api-key.decorator.ts` (`@Public`, scope metadata, principal type) | utility | — | `apps/api/src/auth/roles.decorator.ts` | exact |
| `src/auth/auth.module.ts` | config (module) | — | `apps/api/src/auth/auth.module.ts` | exact |
| `src/keys/keys.service.ts` (mint/rotate/revoke/disable) | service | CRUD | `apps/api/src/auth/token-registry.ts` (mint half net-new) + RESEARCH Pattern 4 | role-match |
| `src/keys/keys.controller.ts` | controller | CRUD | `apps/api/src/portfolio/portfolio.controller.ts` | role-match |
| `src/keys/keys.module.ts` | config (module) | — | `apps/api/src/eligibility/eligibility.module.ts` | exact |
| `src/accounts/accounts.service.ts` (subscription tier, key-cap invariant) | service | CRUD | `apps/api/src/portfolio/portfolio.service.ts` (Prisma CRUD shape) | role-match |
| `src/underwrite/underwrite.controller.ts` (Modes A/B/C, sync) | controller | request-response | `apps/api/src/portfolio/portfolio.controller.ts` + `risk-read.controller.ts` | role-match |
| `src/underwrite/eligibility.adapter.ts` (DTO→Plaid-shape→classify) | service | transform | `apps/api/src/eligibility/eligibility.service.ts:139-242` (adapter + fail-closed wrap) | exact (lift the pure half) |
| `src/underwrite/risk-input.adapter.ts` (DTO→RiskComputeHolding) | service | transform | `apps/api/src/risk-engine/risk-input.adapter.ts` (STAYS; B2B writes own, no DB read) | role-match |
| `src/underwrite/report.serializer.ts` (FIELD_TIERS→shape) | utility | transform | `apps/api/src/risk-engine/risk-read.controller.ts:56-69` (the per-role strip — generalize, do NOT copy the if/else) | partial (replace pattern) |
| `src/underwrite/field-tiers.ts` (`FIELD_TIERS` SoT) | config (SoT) | — | none in-repo | **no analog** (RESEARCH Pattern 3, lines 232-256) |
| `src/underwrite/field-tiers.openapi.ts` (`buildTierSchema`) | config | transform | none in-repo | **no analog** (RESEARCH Resolved Q3, lines 580-616) |
| `src/underwrite/dto/*.ts` (Mode A/B/C request DTOs, class-validator) | model (DTO) | — | `apps/api/src/portfolio` DTOs / class-validator usage | role-match |
| `src/plaid/plaid-client.provider.ts` | provider | — | `apps/api/src/portfolio/plaid/plaid-client.provider.ts` | exact (reuse) |
| `src/plaid/hosted-link.service.ts` (Mode B mint) | service | request-response | `apps/api/src/portfolio/portfolio.service.ts:39-71` (`createLinkToken`) | exact (extend) |
| `src/plaid/plaid-webhook.controller.ts` (SESSION_FINISHED ingest) | controller | event-driven | `apps/api/src/portfolio/webhooks/plaid-webhook.controller.ts` | exact |
| `src/plaid/plaid-webhook.guard.ts` | middleware (guard) | request-response | `apps/api/src/portfolio/webhooks/plaid-webhook.guard.ts` | exact (reuse) |
| `src/plaid/ingest.service.ts` (exchange + holdingsGet) | service | request-response | `apps/api/src/portfolio/portfolio.service.ts:89-168` (exchange half only) | exact (lift) |
| `src/jobs/jobs.service.ts` (pg-boss enqueue + worker) | service | batch / pub-sub | none in-repo | **no analog** (RESEARCH Pattern 6, lines 300-311) |
| `src/jobs/jobs.controller.ts` (`GET /v1/jobs/:id`) | controller | request-response | `apps/api/src/risk-engine/risk-read.controller.ts` (param read + BOLA) | role-match |
| `src/reports/reports.repository.ts` (BOLA `findOwned`) | service (repository) | CRUD | `apps/api/src/auth/roles.decorator.ts:46-51` (`assertOwnScope` — principle, NOT mechanism) | partial (upgrade to WHERE-clause) |
| `src/reports/reports.controller.ts` (`GET /v1/reports/:id`) | controller | request-response | `apps/api/src/risk-engine/risk-read.controller.ts` | exact |
| `src/audit/audit.service.ts` (append-only writer) | service | CRUD (insert-only) | `apps/api/src/eligibility/eligibility.service.ts` (Prisma create + PII-redacted log) | role-match |
| `src/metering/metering.service.ts` (shadow meter) | service | event-driven | none in-repo | **no analog** (D-14) |
| `src/metering/pricing.config.ts` (one-line constants) | config (SoT) | — | none in-repo | **no analog** (D-14) |
| `src/ratelimit/api-key-throttler.guard.ts` | middleware (guard) | request-response | `apps/api/src/portfolio/portfolio.controller.ts:89-90` + `portfolio.module.ts:19-21` (ThrottlerModule usage) | role-match |
| `src/docs/openapi.bootstrap.ts` (`@nestjs/swagger`) | config | — | `apps/api/src/main.ts` (bootstrap shape) | partial |
| `src/main.ts` (helmet, pino, rawBody, swagger) | config | — | `apps/api/src/main.ts` | exact |
| `src/app.module.ts` (LoggerModule redact, APP_GUARD) | config | — | `apps/api/src/app.module.ts:32-40` | exact |
| `src/prisma/prisma.service.ts` | service | — | `apps/api/src/prisma/prisma.service.ts` | exact (copy) |
| `prisma/schema.prisma` (accounts/api_keys/reports/audit/jobs/access_groups) | model (migration) | — | `apps/api/prisma/schema.prisma` (model + `@@map`/`@@index` conventions) | role-match |
| `src/dev/seed-roster.ts` (subscriber roster) | utility (seed) | — | `apps/api/src/dev/seed-roster.ts` | exact |
| `jest.config.ts` + `test/**` fixtures | test (config) | — | `apps/api/jest.config.ts` + `apps/api/src/eligibility/test-fixtures.ts` | exact (mirror) |
| `package.json` (`@standard/b2b-api-backend`) | config | — | `apps/api/package.json` | exact (mirror) |
| `COSTS.md` (pricing file:line index) | doc | — | none (memory: COSTS.md SoT philosophy, D-14) | **no analog** |

### B2B frontend `4. Code/b2b-api/frontend` — React/Vite developer dashboard

| New File | Role | Data Flow | Closest Analog | Match Quality |
|----------|------|-----------|----------------|---------------|
| entire `frontend/` SPA (key lifecycle, cost view, report browser, drag-to-activate) | component/app | request-response | none in `apps/*` (the existing FE trees are in `4. Code/`, different domain) | **no analog** (net-new; D-15/16) |

### Infra / edge

| New File | Role | Data Flow | Closest Analog | Match Quality |
|----------|------|-----------|----------------|---------------|
| `docker-compose` gateway/WAF service (Traefik + Coraza) | config | — | existing `docker-compose` (db `:5432` + redis `:6379`) — attach point only | **no analog** (net-new; D-22) |
| Traefik labels + Coraza/OWASP-CRS config | config | — | none | **no analog** |

### Research deliverable

| New File | Role | Data Flow | Analog | Match Quality |
|----------|------|-----------|--------|---------------|
| `4. Code/b2b-api/LENDAPI-INTEGRATION-RESEARCH.md` | doc | — | none (research-only MD, D-26) | **no analog** |

---

## Pattern Assignments

### `src/auth/api-key.guard.ts` (middleware, request-response)

**Analog:** `apps/api/src/auth/auth.guard.ts` (the `BearerAuthGuard`). The B2B guard generalizes it: resolve `Authorization: Bearer sk_<env>_<random>` → `{accountId, env, outputTier, rateTier, apiKeyId}` (vs `{userId, role}`), attach to the request, honor `@Public()`. Replace the in-memory `Map` resolve with a hash-lookup (Pattern 4 / `api-key.registry.ts`).

**Guard skeleton + principal-attach** (`auth.guard.ts:34-67` — copy the control flow, swap the principal shape):
```typescript
canActivate(context: ExecutionContext): boolean {
  const isPublic = this.reflector.getAllAndOverride<boolean>(PUBLIC_KEY, [
    context.getHandler(), context.getClass(),
  ]);
  if (isPublic) return true;
  const req = context.switchToHttp().getRequest<{ headers: ...; }>();
  const token = this.extractBearer(req.headers['authorization']);   // auth.guard.ts:69-77 verbatim
  const principal = this.registry.resolveKey(token);                // hash lookup, not Map.get
  if (!principal) throw new UnauthorizedException('invalid or missing API key');
  req.account = { id: principal.accountId, env: principal.env };    // mirrors req.userId/userRole at :53-54
  req.apiKeyId = principal.apiKeyId; req.outputTier = principal.outputTier; req.rateTier = principal.rateTier;
  return true;
}
```
**`extractBearer` helper** (`auth.guard.ts:69-77`): copy verbatim — same `Authorization: Bearer <token>` parsing, same null-on-malformed contract (keys in header over TLS, never URL — D-25).

---

### `src/auth/api-key.registry.ts` (service, request-response — hash-at-rest lookup)

**Analog:** `apps/api/src/auth/token-registry.ts` (the `@Injectable` resolve-token service + "never log the secret" discipline). Reuse the structure (logger, validate-on-load, `resolve*` returning `null` on unknown). **Upgrade the mechanism**: instead of an env-JSON `Map<token, principal>`, look up by indexed `displayPrefix` then `timingSafeEqual` the SHA-256 hash (RESEARCH Pattern 4, lines 258-273). The "token VALUES are never logged — only counts/shapes" rule (`token-registry.ts:14-15`, repeated at `:59-60`, `:73`) carries verbatim.

**Mint (net-new, from RESEARCH Pattern 4)** — `node:crypto`, shown-once, hash-only at rest:
```typescript
import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';
function mintKey(env: 'sandbox' | 'live') {
  const secret = randomBytes(32).toString('base64url');
  const full = `sk_${env}_${secret}`;
  const displayPrefix = full.slice(0, 14);                       // shown in dashboard
  const hash = createHash('sha256').update(full).digest('hex');
  return { full, displayPrefix, hash };                          // store {displayPrefix, hash}; return full ONCE
}
```
Note `timingSafeEqual` + `createHash` are already imported and used this exact way at `apps/api/src/portfolio/webhooks/plaid-webhook.guard.ts:9, 65-70` — copy that comparison idiom.

---

### `src/auth/api-key.decorator.ts` (utility)

**Analog:** `apps/api/src/auth/roles.decorator.ts`. Reuse verbatim: `PUBLIC_KEY` const + `@Public()` (`roles.decorator.ts:22-28`), and the `AuthedRequest`-style typed request interface (`:34-37`) — renamed to carry `{ account, apiKeyId, outputTier, rateTier }`. **Do NOT** port `assertOwnScope` for reports (see BOLA section). Scope metadata (`@RequireTier`, etc.) follows the `SetMetadata` pattern at `:9-17`.

---

### `src/auth/auth.module.ts` + `src/keys/keys.module.ts` (config)

**Analogs:** `apps/api/src/auth/auth.module.ts` (providers/exports for guard+registry, `imports: [ConfigModule]`) and `apps/api/src/eligibility/eligibility.module.ts` (`imports: [PrismaModule]`, providers/exports, the explicit "must NOT import X — circular dep" header note). Mirror both: a guard is registered as `APP_GUARD` in `app.module.ts`; modules export their service.

---

### `src/underwrite/eligibility.adapter.ts` (service, transform) — Mode-A denial path

**Analog:** `apps/api/src/eligibility/eligibility.service.ts:139-242`. This is the highest-fidelity reuse in the phase. The B2B adapter **constructs Plaid-shaped `Holding[]`/`Security[]`/`AccountBase[]` directly from the Mode-A request DTO** (no DB read), then calls the now-`@standard/risk-core` pure `classifyHoldings` + `evaluateEligibility`, replicating the fail-closed wrap.

**The exact field set the adapter must produce** (`eligibility.service.ts:143-198` — the DTO mirror, D-17). Holdings (`:143-155`):
```typescript
plaidHoldings.push({
  account_id, security_id, quantity, institution_value, institution_price,
  cost_basis, iso_currency_code, unofficial_currency_code: null,
  vested_quantity, vested_value: null, institution_price_as_of,
} as Holding);
```
Securities incl. the 5.1a fields (`:169-188`): `subtype`, `option_contract`, `fixed_income`, `market_identifier_code`, `cfi_code`, `is_cash_equivalent` — these are the fields D-17 requires the Mode-A schema to accept.

**Fail-closed wrap** (`eligibility.service.ts:209-242`) — copy this try/catch → `classifier_error` structure (it is application policy, NOT engine math, so it lives in the B2B app, not in `@standard/risk-core`):
```typescript
try {
  const classification = classifyHoldings(plaidHoldings, plaidSecurities, plaidAccounts);
  outcome = evaluateEligibility(classification, refreshTrigger);
} catch (err) {
  const message = err instanceof Error ? err.message : 'unknown classifier error';
  this.logger.error({ errMsg: message, holdingCount: plaidHoldings.length, securityCount: plaidSecurities.length },
    'classifier_error fail-closed');           // PII-redacted: counts only, never raw holdings (T-5.1-PII1)
  outcome = { outcome: 'classifier_error', /* … REASON_CODES.classifier_error … */ engineInvoked: false };
}
```
**CRITICAL OMISSION (RESEARCH Pitfall 7, lines 404-407):** do NOT replicate the D-07 grace window (`eligibility.service.ts:249`, `:368-416`) — it is DB-history-dependent and out of scope for the stateless B2B path. A `lone_leg_no_cover` hard_reject returns directly as a denial.

---

### `src/underwrite/risk-input.adapter.ts` + the compute call (service, transform)

**Analog:** `apps/api/src/risk-engine/risk-compute.service.ts` shows the exact compute-input shape the B2B app must build. `RiskComputeInput`/`RiskComputeHolding` (`risk-compute.service.ts:48-73`) is the target shape; `runRiskCompute` (extracted body, `:95-217`) is the pure entry point now in `@standard/risk-core`. The B2B adapter maps its request DTO → `RiskComputeHolding[]` (per-position `vol`/market-data sourcing is the B2B app's concern — `RiskInputAdapter` STAYS in apps/api because it does `portfolioHolding.findMany`). `computeBlendedCredit` math (`compute/credit.ts:109-143`) confirms the D-18 credit-limit-floor input.

---

### `src/underwrite/report.serializer.ts` (utility, transform) — FIELD_TIERS

**Analog (anti-pattern to REPLACE):** `apps/api/src/risk-engine/risk-read.controller.ts:56-69` strips fields per-role with an explicit `if (req.userRole === 'cardholder') { const { reasonCodes, ...rest } = snapshot; ... }`. The B2B serializer must **derive** the shape from the `FIELD_TIERS` map instead (no per-field if/else) — RESEARCH Pattern 3 (lines 245-256) has the copy-pasteable `serialize()`; RESEARCH Resolved Q3 (lines 580-642) has the matching `buildTierSchema()` + bootstrap injection. Reuse from `risk-read.controller.ts`: the **server-side derivation of `denied`** before stripping (`:35-39`, `isDeniedSnapshot` + `DENIAL_REASON_CODES`) — the same "compute decision_status server-side, then minimize output" discipline (D-18 + Req 14).

---

### `src/plaid/hosted-link.service.ts` (service) + webhook ingest (Mode B)

**Analog:** `apps/api/src/portfolio/portfolio.service.ts:39-71` (`createLinkToken`) for the mint, and `:89-168` (`exchangePublicToken`) for the exchange+holdings-ingest half. **Extend** the mint with a populated `hosted_link` config object (RESEARCH Resolved Q2 corrected mint, lines 527-543 — supersedes the empty-object hint). **Reuse only the exchange half** (`itemPublicTokenExchange` at `:95`, `investmentsHoldingsGet` at `:114`); Mode B has no Link UI (RESEARCH Pitfall 5). The all-or-nothing transactional persistence pattern at `:123-168` is the template for how ingested holdings feed the compute (B2B does NOT persist raw input — Req 8 — so the B2B version computes-then-discards, keeping only the report).

**Webhook controller/guard:** copy `apps/api/src/portfolio/webhooks/plaid-webhook.guard.ts` **verbatim** (ES256 JWT verify, `request_body_sha256` body-hash check, 5-min replay window, `rawBody` requirement — `:31-72`). Note `main.ts:10` sets `rawBody: true`, required by the guard — the B2B `main.ts` must do the same. Webhook ingest handler: iterate `public_tokens[]` on `webhook_type==='LINK' && webhook_code==='SESSION_FINISHED' && status==='SUCCESS'` (RESEARCH Resolved Q2, lines 546-558). Include the key-gated sandbox smoke (RESEARCH lines 562-567).

---

### `src/reports/reports.repository.ts` + `reports.controller.ts` (BOLA, D-08)

**Analog (principle, NOT mechanism):** `apps/api/src/auth/roles.decorator.ts:46-51` (`assertOwnScope`) + its use at `risk-read.controller.ts:51`. RESEARCH Resolved sub-question (lines 646-665) is explicit: reuse (a) guard-attaches-principal (`auth.guard.ts:53-54`), (b) all-scope-bypass idea, (c) 403-on-mismatch — but **UPGRADE** from the param-equality check to a WHERE-clause query (ownership IS the query, never `findById` then compare — RESEARCH Pattern 7, lines 314-322; Pitfall 4).
```typescript
const report = await reports.findOne({
  where: { id, accountId: req.account.id, env: req.account.env /*, access-group */ },
});
if (!report) throw new ForbiddenException();   // 403 for BOTH not-found and not-yours — non-enumerable UUID
```
**Controller shape:** copy `risk-read.controller.ts` (param read + guard-attached `req` + `NotFoundException`/`ForbiddenException`), but route the ownership through the repository, not a standalone assert. Cross-tenant 403 test is a SPEC Req 10 acceptance.

---

### `src/audit/audit.service.ts` (service, insert-only)

**Analog:** `apps/api/src/eligibility/eligibility.service.ts` — the Prisma `create` pattern + the PII-redacted logging discipline (`:217-220`: log structural counts + masked ids only, never raw holdings/secrets). Audit row = `{apiKeyId, endpoint, subjectRef, timestamp, outcome, sourceIP}` (Req 9) — store `apiKeyId`, NEVER the key value (mirrors `token-registry.ts:14-15`).

---

### `src/ratelimit/api-key-throttler.guard.ts` (middleware)

**Analog:** `apps/api/src/portfolio/portfolio.controller.ts:89-90` (`@UseGuards(ThrottlerGuard)` + `@Throttle(...)`) and `apps/api/src/portfolio/portfolio.module.ts:19-21` (`ThrottlerModule.forRoot([{ name, limit, ttl }])`). The existing usage is a single named throttler; the B2B guard needs **named tiers + custom `getTracker`/`generateKey`** (per-key pool + per-IP) — RESEARCH Pattern 2 (lines 205-227). The README hardening note at `portfolio/README.md:97` already documents the Redis-storage multi-instance upgrade (flag, don't build — RESEARCH Pitfall 6).

---

### `src/prisma/prisma.service.ts` + `prisma/schema.prisma`

**Analog:** `apps/api/src/prisma/prisma.service.ts` — copy verbatim (`PrismaClient` + `@prisma/adapter-pg` `PrismaPg`, `onModuleInit`/`onModuleDestroy`, `DATABASE_URL` required). For the schema, follow `apps/api/prisma/schema.prisma` conventions: `@id @default(uuid())`, `@map("snake_case")`, `@@map("table")`, `@@index([fk])`, `created_at/updated_at` timestamps (schema.prisma:10-45). New tables: `accounts`, `api_keys` (store `display_prefix` + `hash`, never the secret; index `display_prefix`), `reports` (env-tagged, `subject_ref`, UUID id), `audit` (append-only), `jobs` (pg-boss owns its own tables; the app-facing job-state mirror if any), `access_groups`.

---

### `src/main.ts` + `src/app.module.ts`

**Analogs:** `apps/api/src/main.ts` (helmet, `nestjs-pino` logger, `rawBody: true` for the Plaid webhook guard, CORS allowlist, `enableShutdownHooks`) and `apps/api/src/app.module.ts:32-40` (the pino `redact` config). Reuse the redact paths and **extend** them:
```typescript
LoggerModule.forRoot({ pinoHttp: { redact: { paths: [
  'req.headers.authorization',   // app.module.ts:37 — already covers the sk_ key
  'req.headers.cookie', 'res.headers["set-cookie"]',
  // add: 'req.headers["x-api-key"]' if any non-Authorization key path is added
] } } })
```
B2B `main.ts` adds the `@nestjs/swagger` `SwaggerModule.createDocument`/`setup` bootstrap with the three injected tier schemas (RESEARCH Resolved Q3, lines 618-625).

---

### `src/dev/seed-roster.ts` (subscriber roster)

**Analog:** `apps/api/src/dev/seed-roster.ts` — the all-paths-roster model. Mirror its "single source of truth for seeded entities + the four states" structure (`:9-31`) for the B2B subscriber roster: cover every subscription tier (base/standard/full), accounts with/without keys, at-cap accounts, sandbox + live keys (D-15). Reuse the AAPL naked-short-call hard_reject fixture (`:14-21`) for the Mode-A denial-path test portfolio.

---

### `apps/api/tools/parity-harness.mjs` (test — the D-24 gate)

**Analog:** itself. The harness already exists (`diffOutputs`, `1e-6` tolerance, `PARITY_SEED_INDICES = [1,25,24,26]`, `--write`/`--json` flags — `parity-harness.mjs:43-67`). Extend `engineSummary()` to also import + run `@standard/risk-core`'s `runRiskCompute` directly and diff against the same baseline. Capture baseline BEFORE the extraction, re-run from both `apps/api` AND `@standard/risk-core` AFTER (RESEARCH Pattern 1 + Pitfall 3). This is the FIRST plan; gates everything else.

---

## Shared Patterns

### Authentication (guard-attaches-principal)
**Source:** `apps/api/src/auth/auth.guard.ts:34-67` + `roles.decorator.ts:22-37`
**Apply to:** B2B `api-key.guard.ts`, every controller (the guard runs as `APP_GUARD`; `@Public()` opts out — e.g. the Plaid webhook + `/docs`).
The guard resolves the principal and attaches it to `req` (`auth.guard.ts:53-54`); controllers read `req.account` rather than re-resolving.

### Secret hygiene (never log key values)
**Source:** `apps/api/src/auth/token-registry.ts:14-15, 59-60, 73` + `app.module.ts:35-40` (pino redact) + `eligibility.service.ts:217-220` (PII-redacted error log)
**Apply to:** `api-key.registry.ts`, `audit.service.ts`, every catch/log site. Log counts/shapes/masked-ids only; pino redacts `req.headers.authorization`; audit stores `apiKeyId`, never the secret (Req 5/9).

### Prisma persistence + transactional all-or-nothing
**Source:** `apps/api/src/prisma/prisma.service.ts` (client wiring) + `portfolio.service.ts:123-168` (`prisma.$transaction`, invalidate-on-failure, no-orphan-rows)
**Apply to:** `accounts.service.ts`, `keys.service.ts`, `reports.repository.ts`, `audit.service.ts`. Schema conventions from `schema.prisma:10-45`.

### NestJS module-per-domain
**Source:** `apps/api/src/eligibility/eligibility.module.ts` + `auth/auth.module.ts`
**Apply to:** every B2B feature folder gets a module with explicit providers/exports and a circular-dep note where relevant.

### Plaid webhook verification
**Source:** `apps/api/src/portfolio/webhooks/plaid-webhook.guard.ts:31-72` (ES256, body-hash, replay window) + `main.ts:10` (`rawBody: true`)
**Apply to:** B2B Mode-B `plaid-webhook.guard.ts` (copy verbatim) + B2B `main.ts`.

### Rate limiting
**Source:** `apps/api/src/portfolio/portfolio.controller.ts:89-90` + `portfolio.module.ts:19-21` (`@nestjs/throttler` already a dep)
**Apply to:** `api-key-throttler.guard.ts` — extend to named tiers + custom keying (RESEARCH Pattern 2).

### Parity discipline (engine-touching changes)
**Source:** `apps/api/tools/parity-harness.mjs` (1e-6, fixed seeds, `--write`/`--json`)
**Apply to:** the D-24 extraction (the ONLY engine-touching change this phase). Before AND after; never loosen tolerance.

### Test mandate (RED→GREEN, key-gated smokes)
**Source:** `apps/api/src/eligibility/test-fixtures.ts`, `eligibility.service.spec.ts` (PII-redaction assertions), `q5-short-stock-spike.mjs`; `jest.config.ts`
**Apply to:** every B2B feature, esp. compliance controls (RESEARCH Test Map, lines 695-712). External-dep smokes use `describe.skip` without sandbox keys.

---

## No Analog Found

Genuinely net-new — the planner should use RESEARCH.md patterns / from-scratch guidance, not pattern-match against `apps/api`:

| File | Role | Data Flow | Reason | RESEARCH ref |
|------|------|-----------|--------|--------------|
| `src/underwrite/field-tiers.ts` (`FIELD_TIERS` SoT) | config (SoT) | — | No field→tier map exists; field exposure is hard-coded per-role in `risk-read.controller.ts`. Hard architectural requirement (D-02). | Pattern 3, lines 232-256 |
| `src/underwrite/field-tiers.openapi.ts` (`buildTierSchema`) | config | transform | No OpenAPI generation in `apps/api` at all. | Resolved Q3, lines 580-616 |
| `src/docs/openapi.bootstrap.ts` + `@nestjs/swagger` setup | config | — | No OpenAPI/swagger anywhere in `apps/api`. | Resolved Q3, lines 618-642 |
| `src/jobs/jobs.service.ts` (`pg-boss` async-bulk) | service | batch/pub-sub | No async job queue exists; `pg-boss` is a new dep. | Pattern 6, lines 300-311 |
| `src/metering/metering.service.ts` + `pricing.config.ts` + `COSTS.md` | service/config/doc | event-driven | No metering exists; the one-line-constant + file:line-index SoT is a fresh design value (D-14). | D-14; CONTEXT specifics |
| `4. Code/b2b-api/frontend/**` (React/Vite dashboard) | component/app | request-response | No comparable SPA in `apps/*`; subscriber auth ≠ B2B keys; drag-to-activate is a bespoke QoL feature (D-15/16). | Structure, lines 170-172 |
| `docker-compose` Traefik + Coraza WAF service + config | config | — | No gateway/WAF in the repo; only db+redis compose services exist as the attach point (D-22). | SOTA lines 421; Stack lines 60-61 |
| `4. Code/b2b-api/LENDAPI-INTEGRATION-RESEARCH.md` | doc | — | Research-only deliverable; no code analog (D-26). | Req 15 |
| `pnpm-workspace.yaml` edit (`+ "4. Code/b2b-api/*"`) | config | — | One-line glob addition; net-new workspace member (the LANDMINE — Pitfall 1). `packages/*` already globs `risk-core`. | Pitfall 1, lines 374-378 |

---

## Metadata

**Analog search scope:** `apps/api/src/{auth,risk-engine,eligibility,portfolio,dev,prisma}/**`, `apps/api/{prisma/schema.prisma,tools/parity-harness.mjs,src/main.ts,src/app.module.ts}`, `packages/{shared,tsconfig}/`, `pnpm-workspace.yaml`. (`.planning/codebase/*.md` maps are STALE — dated 2026-03-23, predate `apps/api` — not used, per CONTEXT line 148.)
**Files scanned (read in full or targeted):** auth.guard.ts, roles.decorator.ts, token-registry.ts, auth.module.ts, risk-read.controller.ts, risk-compute.service.ts, compute/credit.ts, eligibility.service.ts (1-250), eligibility.module.ts, strategy-classifier/eligibility-gate (header-confirmed via RESEARCH manifest), portfolio.service.ts (39-174), plaid-webhook.guard.ts, seed-roster.ts (1-70), main.ts, app.module.ts (redact), prisma.service.ts, schema.prisma (1-60), parity-harness.mjs (1-70), pnpm-workspace.yaml, packages/shared/package.json. Throttler usage located via grep.
**Skills:** no `.claude/skills/` or `.agents/skills/` directory present.
**Pattern extraction date:** 2026-06-03
**No source files were modified.** Only this PATTERNS.md was written.
