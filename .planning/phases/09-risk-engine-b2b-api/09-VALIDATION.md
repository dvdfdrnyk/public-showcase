---
phase: 09
slug: risk-engine-b2b-api
status: ready
nyquist_compliant: true
wave_0_complete: false
created: 2026-06-03
revised: 2026-06-03
---

# Phase 09 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution. Transcribed from
> 09-RESEARCH.md "Validation Architecture" (the worked per-task test map). All `pnpm --filter`
> targets use the existing `@23-street/*` workspace scope (RESEARCH's `@standard/*` examples are
> superseded — see 09-01-PLAN.md "Naming": `@standard`/`23 Street` are external/AWS-visible only;
> an npm scope is internal). pnpm-only (zero npx/npm).

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | Jest `^29.7.0` + `ts-jest` `^29.2.5` + `supertest` `^7.0.0` (mirrors apps/api) |
| **Config file** | `4. Code/b2b-api/backend/jest.config.ts` (mirror of `apps/api/jest.config.ts`, created Wave 0 / Plan 01); frontend uses `4. Code/b2b-api/frontend` Vitest/Jest (Plan 13) |
| **Quick run command** | `pnpm --filter @23-street/b2b-api-backend test <spec-name>` (per-spec, the relevant file) |
| **Full suite command** | `pnpm test` (turbo, all packages) **plus** `node apps/api/tools/parity-harness.mjs` for the engine parity gate |
| **Frontend command** | `pnpm --filter @23-street/b2b-api-frontend test` + `pnpm --filter @23-street/b2b-api-frontend build` (Plan 13) |
| **Estimated runtime** | unit/integration specs ~30–60s; e2e (bola/tenancy) requires a migrated DB (Plan 08) |

---

## Sampling Rate

- **After every task commit:** Run `pnpm --filter @23-street/b2b-api-backend test <the task's spec>` (quick).
- **After every plan wave:** Run `pnpm test` (turbo full) + the parity harness (engine gate).
- **Before `/gsd-verify-work`:** Full suite green + parity diffs empty (1e-6, never loosened) + DB-backed e2e (bola/tenancy) green + the batched manual pass-throughs signed off (D-28).
- **Max feedback latency:** < 60 seconds for the per-task quick run.

---

## Per-Task Verification Map

> One row per real (non-checkpoint) code-producing task across Plans 01–14. Wave numbers reflect the
> revised DAG (metering call-site wiring serialized 05/06 behind the Plan-07 meter). "File Exists" = ❌ W0
> means the spec is a Wave-0 RED stub (Plan 01 Task 3) turned GREEN by this task.

| Task ID | Plan | Wave | Requirement | Threat Ref | Secure Behavior | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|------------|-----------------|-----------|-------------------|-------------|--------|
| 09-01-01 | 01 | 0 | D-23/D-24 | T-09-01/02 | Workspace member, no lockfile clobber, risk-core zero-runtime-dep | build/install | `pnpm install --frozen-lockfile` (+ node assertion) | ✅ (this task) | ⬜ pending |
| 09-01-02 | 01 | 0 | D-24 | T-09-04 | Pre-extraction parity baseline captured (1e-6 anchor) | parity-snapshot | node assert on `apps/api/tools/parity-baseline-precore.json` | ✅ (this task) | ⬜ pending |
| 09-01-03 | 01 | 0 | Req 1/8/13/14/D-28 | T-09-03 | Jest runs in new pkg; fixtures + 12 RED stub specs exist | smoke + stubs | `pnpm --filter @23-street/b2b-api-backend test` (+ stub-existence node gate) | ✅ (creates the stubs) | ⬜ pending |
| 09-02-01 | 02 | 1 | D-24 | T-09-05 | Pure compute/eligibility moved; zero runtime deps | build/purity | `pnpm --filter @23-street/risk-core build` (+ purity grep) | ✅ (this task) | ⬜ pending |
| 09-02-02 | 02 | 1 | D-24/Req 1 | T-09-05 | apps/api consumes @23-street/risk-core, builds clean | build | `pnpm --filter api build` | ✅ (this task) | ⬜ pending |
| 09-02-03 | 02 | 1 | D-24/D-28 | T-09-04/06 | **[BLOCKING parity]** byte-identical from both sources, 1e-6 | parity | `pnpm --filter api test` + node assert `parity-report.json` (passed, tol≤1e-6, diffs empty) | ✅ (this task) | ⬜ pending |
| 09-03-01 | 03 | 2 | Req 5 | T-09-07/08 | Hash-at-rest (sha256+timingSafeEqual); unknown/revoked/disabled→401; no secret logged | unit | `pnpm --filter @23-street/b2b-api-backend test api-key.registry` → `keys.lifecycle.spec.ts` | ❌ W0 → GREEN | ⬜ pending |
| 09-03-02 | 03 | 2 | Req 5/D-03/06/16 | T-09-09/10 | Cap 1/5/23; downgrade disables (not deletes); rotate grace; revoke immediate | unit | `pnpm --filter @23-street/b2b-api-backend test keys.service` | ❌ W0 → GREEN | ⬜ pending |
| 09-04-01 | 04 | 2 | Req 3/D-01/02/29 | T-09-12/13 | FIELD_TIERS SoT serializer; base omits ltv/reason_codes; D-29 ECOA comment | unit | `pnpm --filter @23-street/b2b-api-backend test field-tiers` → `field-tiers.serializer.spec.ts` | ❌ W0 → GREEN | ⬜ pending |
| 09-04-02 | 04 | 2 | Req 4/D-02/25 | T-09-14 | buildTierSchema from SAME map; edit-only-the-map proven (no drift) | unit | `pnpm --filter @23-street/b2b-api-backend test field-tiers` → `field-tiers.sot.spec.ts` | ❌ W0 → GREEN | ⬜ pending |
| 09-05-01 | 05 | 4 | Req 8/D-09 | T-09-17 | Schema: no raw-input table; hash-only keys; uuid report ids | schema | `pnpm --filter @23-street/b2b-api-backend exec prisma validate` (+ grep gate) | n/a (schema) | ⬜ pending |
| 09-05-02 | 05 | 4 | Req 10/11/D-07/08 | T-09-15/16/18 | BOLA WHERE-clause findOwned; cross-tenant→403; fetch audits + meters once | integration | `pnpm --filter @23-street/b2b-api-backend test reports.repository` → `bola.spec.ts` + `persistence.stateless.spec.ts` + `metering` fetch assertion | ❌ W0 → GREEN | ⬜ pending |
| 09-05-03 | 05 | 4 | Req 9/D-09 | T-09-18/19 | Append-only audit, six fields, no secret/PII; one row/request | integration | `pnpm --filter @23-street/b2b-api-backend test audit.service` → `audit.spec.ts` | ❌ W0 → GREEN | ⬜ pending |
| 09-06-01 | 06 | 5 | Req 1/D-17/18 | T-09-20/24 | Mode-A DTO + eligibility adapter (reuse pure fns, fail-closed, NO grace) | integration | `pnpm --filter @23-street/b2b-api-backend test eligibility.adapter` → `underwrite.modes.spec.ts` | ❌ W0 → GREEN | ⬜ pending |
| 09-06-02 | 06 | 5 | Req 1/2/8/11/D-18/29 | T-09-23/25/34 | Decision/floor; no raw input; audits+**meters once**; D-29 comment on denied path | integration | `pnpm --filter @23-street/b2b-api-backend test underwrite.service` (+ grep: `.increment(`, `D-29`, `MeteringModule`) | ❌ W0 → GREEN | ⬜ pending |
| 09-06-03 | 06 | 5 | Req 14 | T-09-22 | Safe-error filter: no stack/internal-id leak; 403/422/500 generic | integration | `pnpm --filter @23-street/b2b-api-backend test all-exceptions.filter` → `safe-errors.spec.ts` | ❌ W0 → GREEN | ⬜ pending |
| 09-07-01 | 07 | 3 | Req 6/D-11/12/13 | T-09-26/27 | D-11 FULL: per-min tiers + rolling daily (86_400_000) + burst + per-IP; 429+Retry-After+alert | integration | `pnpm --filter @23-street/b2b-api-backend test api-key-throttler.guard` → `ratelimit.spec.ts` (+ grep `86_400_000`,`burst`) | ❌ W0 → GREEN | ⬜ pending |
| 09-07-02 | 07 | 3 | Req 11/D-14 | T-09-29 | Shadow meter increments + simulated cost matches sequence; no billing; COSTS.md | integration | `pnpm --filter @23-street/b2b-api-backend test metering.service` → `metering.spec.ts` (+ grep `increment(`, no `stripe/charge/invoice`) | ❌ W0 → GREEN | ⬜ pending |
| 09-08-01 | 08 | 6 | Req 5/D-03/15 | T-09-31 | Prisma repos + ordered APP_GUARDs (ApiKeyGuard before throttler) + all-paths roster | build | `pnpm --filter @23-street/b2b-api-backend build` (+ guard-order grep) | ✅ (this task) | ⬜ pending |
| 09-08-03 | 08 | 6 | Req 10/13/D-07/08 | T-09-30/32/33 | E2E ≥2 tenant isolation + BOLA 403 vs live schema (skip-guarded on no DB) | e2e | `[ -z "$DATABASE_URL" ] && echo SKIP && exit 0 \|\| pnpm --filter @23-street/b2b-api-backend test bola.e2e tenancy.e2e` → `tenancy.spec.ts` | ✅ (this task) | ⬜ pending |
| 09-09-01 | 09 | 6 | Req 1/D-19 | (Plaid handoff) | Hosted Link mint (Mode B) + delegated ingest (Mode C) + verified SESSION_FINISHED webhook; no Link UI | integration | `pnpm --filter @23-street/b2b-api-backend test hosted-link.service` | ✅ (this task) | ⬜ pending |
| 09-09-02 | 09 | 6 | Req 1/D-17/18 | (provenance) | Mode B/C endpoints → connected_12pct; key-gated sandbox smoke (describe.skip w/o key) | integration + key-gated smoke | `pnpm --filter @23-street/b2b-api-backend test underwrite` (smoke skips w/o `PLAID_SECRET`) | ✅ (this task) | ⬜ pending |
| 09-10-01 | 10 | 7 | Req 2/10/D-21 | (job BOLA) | pg-boss bulk enqueue (singletonKey) + tenant-scoped poll → `underwrite.jobs.spec.ts` | integration | `pnpm --filter @23-street/b2b-api-backend test jobs.service` | ✅ (this task; jobs stub W0) | ⬜ pending |
| 09-10-02 | 10 | 7 | Req 2/D-20 | (idempotency) | Stripe-style Idempotency-Key interceptor: prior report within TTL, no controller edit | integration | `pnpm --filter @23-street/b2b-api-backend test idempotency.service` | ✅ (this task) | ⬜ pending |
| 09-11-01 | 11 | 8 | Req 13/4/D-25 | (A7 docs) | Swagger bootstrap injects FIELD_TIERS-generated tier schemas; every /v1 decorated | build | `pnpm --filter @23-street/b2b-api-backend build` (+ grep buildTierSchema/getSchemaPath) | ✅ (this task) | ⬜ pending |
| 09-11-02 | 11 | 8 | Req 13/4 | (A7 docs) | OpenAPI validates (every endpoint + SoT) + getting-started runs | integration | `pnpm --filter @23-street/b2b-api-backend test openapi` | ✅ (this task) | ⬜ pending |
| 09-12-01 | 12 | 7 | Req 7/D-22 | (WAF) | Traefik+Coraza compose + OWASP-CRS config valid | config | node grep gate + `docker compose ... config` (when docker available) | ✅ (this task) | ⬜ pending |
| 09-13-01 | 13 | 9 | Req 11/12/D-15 | (subscriber authz) | Subscriber-auth backend (separate from B2B keys) routes present | build | `pnpm --filter @23-street/b2b-api-backend build` (+ route grep) | ✅ (this task) | ⬜ pending |
| 09-13-02 | 13 | 9 | Req 12/D-15/16 | (dashboard) | React/Vite SPA: key lifecycle + tier + cost view + report browser + drag-to-activate | build + component | `pnpm --filter @23-street/b2b-api-frontend build` + `pnpm --filter @23-street/b2b-api-frontend test` | ✅ (this task) | ⬜ pending |
| 09-14-01 | 14 | 9 | Req 15/D-26/29 | (research) | LendAPI integration research MD (no code, ≥3000 chars, required sections) | doc-lint | node content gate on `LENDAPI-INTEGRATION-RESEARCH.md` | ✅ (this task) | ⬜ pending |
| D-24-parity | 02/01 | 1 | D-24 | T-09-04 | Engine parity before/after extraction (1e-6, both sources) | parity | `node apps/api/tools/parity-harness.mjs` (extended for @23-street/risk-core direct) | ✅ (harness exists; extend) | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

**Nyquist continuity check:** No span of 3 consecutive code-producing tasks lacks an automated verify
— every row above has an `<automated>` command (or a Wave-0 RED stub anchor that the task turns GREEN).
`nyquist_compliant: true`.

---

## Wave 0 Requirements

The Wave-0 RED stub spec files (Plan 01 Task 3) — failing/`it.todo` placeholders that each downstream
plan turns GREEN — created at the test-map paths above:

- [ ] `4. Code/b2b-api/backend/jest.config.ts` — mirror apps/api (Plan 01)
- [ ] `4. Code/b2b-api/backend/test/fixtures/portfolios.ts` — known portfolios incl. naked-short-call hard-reject (Plan 01)
- [ ] `4. Code/b2b-api/backend/test/fixtures/roster.ts` — two tenants, all tiers, sandbox+live keys (Plan 01)
- [ ] `src/underwrite/underwrite.modes.spec.ts` — RED stub (Req 1, Plan 06/09)
- [ ] `src/underwrite/underwrite.jobs.spec.ts` — RED stub (Req 2, Plan 10)
- [ ] `src/underwrite/field-tiers.serializer.spec.ts` — RED stub (Req 3, Plan 04)
- [ ] `src/underwrite/field-tiers.sot.spec.ts` — RED stub (Req 4, Plan 04)
- [ ] `src/auth/keys.lifecycle.spec.ts` — RED stub (Req 5, Plan 03)
- [ ] `src/ratelimit/ratelimit.spec.ts` — RED stub (Req 6, Plan 07)
- [ ] `src/reports/persistence.stateless.spec.ts` — RED stub (Req 8, Plan 05/06)
- [ ] `src/audit/audit.spec.ts` — RED stub (Req 9, Plan 05)
- [ ] `test/bola.spec.ts` — RED stub (Req 10, Plan 05/08)
- [ ] `src/metering/metering.spec.ts` — RED stub (Req 11, Plan 07)
- [ ] `test/tenancy.spec.ts` — RED stub (Req 13, Plan 08)
- [ ] `src/common/safe-errors.spec.ts` — RED stub (Req 14, Plan 06)
- [ ] BOLA cross-tenant 403 fixture (two tenants, two reports) — in `test/fixtures/roster.ts`
- [ ] Extend `apps/api/tools/parity-harness.mjs` to also run against `@23-street/risk-core` directly (Plan 02)
- [ ] Key-gated Plaid Hosted Link smoke (`describe.skip` without sandbox key) — `public_tokens[]` + `status:'SUCCESS'` (Plan 09)
- [ ] FIELD_TIERS → OpenAPI unit (buildTierSchema + serializer iterate same map) (Plan 04)

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Apply the Prisma migration to live Postgres (09-08 Task 2) | Req 8/9/10/13 | `prisma migrate dev` on a fresh DB can hit an interactive prompt a non-interactive shell can't answer | Ensure docker-compose db up + B2B DATABASE_URL set (separate DB from apps/api per CISO §3.4); run `pnpm --filter @23-street/b2b-api-backend exec prisma migrate dev --name init_b2b` (db push fallback if blocked); confirm `prisma migrate status` up-to-date; seed via `POST /dev/seed-roster`; resume-signal "applied" |
| Defense-in-depth via gateway (09-12 Task 2) | Req 7/D-22 | Requires docker up + reachability through Traefik+Coraza vs direct in-app guard hits | Bring up `docker compose -f "4. Code/b2b-api/gateway/docker-compose.gateway.yml" up`; confirm API reachable through the gateway AND that ApiKeyGuard/ApiKeyThrottlerGuard still 401/429 on direct hits; describe results |
| Dashboard flow + drag-to-activate UX (09-13 Task 3) | Req 12/D-15/16 | Visual/interactive SPA verification (key shown-once, regenerate→401, tier change, drag promotes grayed key) | Run the Vite dev server; sign in as a pre-seeded subscriber; generate a key (secret shown once), regenerate (old→401), change tier, view cost breakdown, drag a grayed key into the active set; confirm UX |

> These three are the batched human-verify/human-action checkpoints. Per the project pattern, they may
> be deferred into one global manual-verify sweep at end-of-buildout; keep building on automated
> evidence and track each deferred item until the sweep signs off (D-28: MVP validated by manual
> pass-throughs + test results).

---

## Validation Sign-Off

- [x] All tasks have `<automated>` verify or Wave 0 dependencies
- [x] Sampling continuity: no 3 consecutive tasks without automated verify
- [x] Wave 0 covers all MISSING (❌ W0) references
- [x] No watch-mode flags (no `--watch` anywhere; `test:watch` is not the default script)
- [x] Feedback latency < 60s (per-task quick run)
- [x] All `pnpm --filter` targets use `@23-street/*` (not `@standard/*`)
- [x] `nyquist_compliant: true` set in frontmatter

**Approval:** approved 2026-06-03 (revision: VALIDATION map filled, @23-street/* corrected, waves resynced)
