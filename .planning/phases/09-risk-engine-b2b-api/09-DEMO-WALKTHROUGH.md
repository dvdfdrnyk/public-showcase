---
title: Phase 9 — Demo Walkthrough (showcase + feature-verification guide)
phase: 09-risk-engine-b2b-api
created: 2026-06-04
audience: presenter (partner/investor demo) + verifier (feature sign-off)
---

# Phase 9 Demo Walkthrough

**What Phase 9 delivers:** the Standard risk engine, exposed as a **paid, API-key-gated,
multi-tenant B2B underwriting API** — a generic vendor module (the LendAPI integration
target). A subscriber authenticates with an opaque `sk_sandbox_*` / `sk_live_*` key, sends
a portfolio (three ways: raw holdings, a Plaid Hosted Link, or a delegated Plaid token), and
gets back a **tiered underwriting report** (credit limit / LTV / APR tier, with field
visibility scaling by subscription tier). The same engine math that powers the cardholder app
(Phase 8) is reused **byte-identically** via the extracted `@23-street/risk-core` package — proven
by a 1e-6 parity gate. A self-service **developer dashboard** lets subscribers manage keys,
tiers, usage, and reports.

> **Naming for any external audience:** the entity is **23 Street**, the product is
> **Standard**. The `@23-street/*` npm scope is build-internal only — never shown to subscribers.
> Avoid the "23-street" codename in anything on screen.

> **Build status:** all 14 plans built + code-reviewed (16/16 findings fixed) + verified
> (15/15 must-haves). Three items are **deferred to this manual sweep** — see **§7**. The phase
> is intentionally **not** marked `phase.complete` until you sign those off.

---

## 0. Prerequisites & stack startup

Two services + a database. The DB is a **dedicated** container (segregated from `apps/api`'s
`23_street_dev`), already created during the build.

| Service | Port | Purpose |
|---|---|---|
| Postgres (`standard-b2b-db` container) | **5433** | b2b persistence (accounts, api_keys, reports, audit, jobs) — db `standard_b2b` |
| B2B API (NestJS, `@23-street/b2b-api-backend`) | **3000** | auth · underwrite (A/B/C) · rate-limit · metering · jobs · OpenAPI |
| Developer dashboard (`@23-street/b2b-api-frontend`) | **5180** | self-service key/tier/usage/reports SPA (pinned off 5173 to avoid the Phase 8 cardholder-app clash) |
| (optional) Traefik + Coraza WAF gateway | 80/443 | edge WAF in front of the API — **deferred verify, §7.1** |

```bash
# 1. DB — the dedicated b2b container (start if not already running)
docker start standard-b2b-db        # db: standard_b2b, port 5433
#    DATABASE_URL lives in (gitignored) "4. Code/b2b-api/backend/.env.local":
#    postgresql://user:password@localhost:5432/dbname

# 2. API — run on :3000 so the dashboard's Vite proxy lines up; enable the demo/seed routes
#    (PowerShell:  $env:PORT="3000"; $env:DEV_ENDPOINTS_ENABLED="true"; pnpm --filter @23-street/b2b-api-backend start)
PORT=3000 DEV_ENDPOINTS_ENABLED=true pnpm --filter @23-street/b2b-api-backend start   # → http://localhost:3000

# 3. Seed the all-paths subscriber roster. This RETURNS the minted full key secrets ONCE
#    (hash-at-rest — they are never persisted or shown again). Grab one for §A.
curl -s -X POST http://localhost:3000/dev/seed-roster | python -m json.tool   # or | jq
#    → { "seeded": 4, "roster": [ { accountId, subscriptionTier, keys:[{label, secret:"sk_sandbox_...", env, ...}] }, ... ] }

# 4. Developer dashboard
pnpm --filter @23-street/b2b-api-frontend dev          # → http://localhost:5180
```

> The b2b tree is a first-class pnpm **workspace member** — only ever `pnpm install`
> at the repo root (NEVER `--ignore-workspace`; it clobbers the root lockfile).

---

## 1. The seeded roster (tenants, tiers, keys)

`POST /dev/seed-roster` materializes 4 tenants covering every path. The response gives you
real `sk_*` secrets (once). `GET /dev/roster` (no secrets) returns each account + a signed
**`sessionToken`** the dashboard signs in with.

| Tenant (accountId) | Sub. tier (key cap) | Keys minted |
|---|---|---|
| A — `1111…1111` | **full** (cap 23) | `sk_sandbox_*` (full), `sk_live_*` (standard), + a **revoked** sandbox key |
| B — `2222…2222` | **base** (cap 1) | one `sk_sandbox_*` (base) — **at cap** |
| C — `3333…3333` | **standard** (cap 5) | **none** (the empty-account path) |
| D — `4444…4444` | **standard** (cap 5) | `sk_sandbox_*` (standard), `sk_live_*` (base), + a **disabled** sandbox key |

Pick **Tenant A's `sk_sandbox_*`** from the seed response for the API examples below
(full output tier → you see every report field). Export it:

```bash
export KEY="sk_sandbox_...."   # paste from the seed response (PowerShell: $env:KEY="sk_sandbox_...")
```

---

## Part A — The API (the machine-caller surface) → http://localhost:3000

### A1 — Auth boundary (Req 5)
```bash
# No key / unknown / revoked / disabled → 401 (no detail leak)
curl -s -o /dev/null -w "%{http_code}\n" -X POST http://localhost:3000/v1/underwrite      # → 401
curl -s -o /dev/null -w "%{http_code}\n" -H "Authorization: Bearer sk_sandbox_bogus" \
  -X POST http://localhost:3000/v1/underwrite                                              # → 401
```
**Check:** missing/garbage/revoked keys are rejected; the key is never echoed or logged
(secrets are hashed at rest, compared timing-safely).

### A2 — Mode A underwrite (raw holdings — the v1 default) ⭐ the headline
```bash
curl -s -X POST http://localhost:3000/v1/underwrite \
  -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \
  -d '{
    "subject_ref": "demo-subject-001",
    "cash_value": 5000,
    "positions": [
      { "ticker": "AAPL", "quantity": 200, "value": 36000, "cost_basis": 24000, "type": "equity" },
      { "ticker": "VTI",  "quantity": 100, "value": 25000, "cost_basis": 20000, "type": "equity" }
    ]
  }' | python -m json.tool
```
**Check:** returns a tiered report — `decision_status` (approved/denied), `credit_limit`,
`ltv`, `apr_tier` (`unconnected_30pct` — Mode A is self-reported, not Plaid-connected) + `apr_bps`.
The engine output is produced by `@23-street/risk-core` (the same code as the cardholder app).
`subject_ref` is opaque (validated charset, never PII). Each position's `value` is its total USD
market value (not a per-share price); `type` is one of `equity | derivative | fixed income | other`
(an ETF is `equity`). The exact request/response schema is authoritative at `/docs` (§A10).

### A3 — Mode C: delegated Plaid token (server-side holdings pull)
```bash
curl -s -X POST http://localhost:3000/v1/underwrite/delegated \
  -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \
  -d '{ "subject_ref": "demo-subject-002", "accessToken": "access-sandbox-...." }'
```
**Check:** with a sandbox Plaid access token the API pulls holdings server-side and returns a
tiered report inline (`apr_tier: connected_12pct`). The access token is validated server-side
and never echoed. (Needs sandbox `PLAID_CLIENT_ID`/`PLAID_SECRET` in `.env.local`; without
them this returns a safe error — that's expected, the demo doesn't hard-depend on live Plaid.)

### A4 — Mode B: Plaid Hosted Link (async) 
```bash
# Mint a hosted-link session (subscriber sends their end-user to the returned URL)
curl -s -X POST http://localhost:3000/v1/underwrite/plaid-link \
  -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \
  -d '{ "subject_ref": "demo-subject-003" }'
#   → { hosted_link_url, ... }
```
**Check:** returns a `hosted_link_url`. When the end-user finishes, Plaid POSTs
`SESSION_FINISHED` to `POST /v1/plaid/webhook` (ES256-JWT + body-hash + replay-window
verified; `public_tokens` handled as an **array**); the API exchanges + computes + persists a
report, retrieved later via `GET /v1/reports/:id`. This is the async mode — the mint returns
immediately, the report arrives via the webhook. (Webhook delivery needs a public
`HOSTED_LINK_WEBHOOK_URL` registered in the Plaid dashboard; locally, inspect the verified-guard
logic + the `session-finished.payload.json` fixture.)

### A5 — Tiered output (FIELD_TIERS single-source-of-truth, D-02)
Repeat **A2** with keys of different output tiers (Tenant B's **base** key vs Tenant A's
**full** key).
**Check:** lower tiers see fewer fields (extended fields are **absent**, not null); the
`reason_codes` field appears **only at the full tier** (the D-29 ECOA wrinkle — counsel-gated,
documented in `LENDAPI-INTEGRATION-RESEARCH.md`). One map (`field-tiers.ts`) drives both the
serializer and the OpenAPI schemas — no duplicated tier lists.

### A6 — Generic denial (safe errors)
Send a hard-reject portfolio (e.g. a lone short call with no covering stock — the canonical
`naked_short_call` fixture).
**Check:** `decision_status: denied` with a **generic** denial — internal reason codes are not
leaked above the caller's tier. Malformed input → `422` via the global exception filter with a
sanitized `{error, code, message}` shape (no stack traces / internal detail).

### A7 — Reports fetch + BOLA (multi-tenancy, Req 13)
```bash
# Use the report id returned by A2:
curl -s -H "Authorization: Bearer $KEY" http://localhost:3000/v1/reports/<reportId>      # → 200, your report
curl -s -o /dev/null -w "%{http_code}\n" -H "Authorization: Bearer $KEY" \
  http://localhost:3000/v1/reports/00000000-0000-4000-8000-000000000000                 # → 403 (random uuid)
```
**Check:** you can read your own report (200); a random/another-tenant's report id → **403**,
not 404 (non-enumerable, no existence leak). Ownership is enforced in the query WHERE-clause
(`account_id` + `env`), not fetch-then-compare. Each fetch writes exactly one audit row + meters
once.

### A8 — Async bulk + idempotency (D-21 / D-20)
```bash
# Size-uncapped bulk job on its own lane; replay-safe via Idempotency-Key.
# The batch body is the bulk request payload (see /docs §A10 for the exact shape);
# it is queued as-is and processed off the sync request path.
curl -s -X POST http://localhost:3000/v1/underwrite/bulk \
  -H "Authorization: Bearer $KEY" -H "Idempotency-Key: demo-batch-1" -H "Content-Type: application/json" \
  -d '{ ...batch payload per /docs... }'
#   → { jobId, status: "queued" }
curl -s -H "Authorization: Bearer $KEY" http://localhost:3000/v1/jobs/<jobId>            # poll → status/result
```
**Check (the three things that matter):** bulk returns a `jobId` immediately (pg-boss lane,
separate from the sync rate limit); polling another tenant's / unknown jobId → **403** (no
existence leak); re-POST with the **same** `Idempotency-Key` → returns the original result,
**no recompute, no double-meter**.

### A9 — Rate limits (D-11 full hybrid algo)
Fire requests in a tight loop with one key.
**Check:** per-minute tier caps (base/standard/full = **6 / 30 / 60**), a rolling **daily**
quota, a small **burst** allowance, and a **per-IP** floor all apply; over-limit → `429` +
`Retry-After`. The per-IP floor keys on the source IP (CR-03 fix), so N keys behind one IP
don't multiply the floor.

### A10 — OpenAPI 3 docs (D-25)
Open **http://localhost:3000/docs**.
**Check:** versioned OpenAPI 3 spec with a header-only `ApiKey` Bearer scheme; the three
per-tier response schemas (`UnderwriteReport_base/standard/full`) are generated from the same
FIELD_TIERS map; internal routes (`/dev`, `/subscriber`, the Plaid webhook) are excluded.
`GETTING-STARTED.md` walks a new developer from key → first underwrite.

---

## Part B — Developer dashboard (self-service) → http://localhost:5180

The dashboard signs in with a **signed session token** (the `sessionToken` from
`GET /dev/roster`, sent in the `X-Subscriber-Session` header) — **not** a `sk_*` key and
**not** the bare account id (CR-04 fix).

### B1 — Sign in
Open `:5180` → the **SubscriberAuth** picker lists the seeded tenants (over `/dev/roster`).
Pick **Tenant A**.
**Check:** you land in the dashboard scoped to that account; no other tenant's data is visible.

### B2 — Key lifecycle (show-once)
Generate a key.
**Check:** the **full secret shows exactly once** (+ copy button); reload → only the masked
`sk_sandbox_xxxx…` prefix remains. **Rotate** a key → the old secret stops working after the
grace window (CR-02 fix: probe the old value on `/v1/underwrite` → 401). **Revoke** → immediate
401.

### B3 — Tier control + drag-to-activate (D-15/16) ⭐
Change the subscription tier **up**, then **down** below the active-key count.
**Check:** downgrade prompts a confirm; excess keys **gray out** (newest N stay active). **Drag**
a grayed key into the active set → it promotes and the oldest active key is bumped out. Re-activate
within cap works; over cap is blocked. (This is one of the deferred visual-verify items, §7.2.)

### B4 — Usage & cost
Open the usage/cost tab after making some A2 requests.
**Check:** a **simulated** cost breakdown reflects the requests made, clearly labeled
"no charge" (the shadow meter — `COSTS.md` is the pricing SoT; no billing path exists).

### B5 — Reports
Open the Reports tab.
**Check:** lists the account's reports, env-isolated (sandbox vs live); no other tenant's
reports appear.

---

## Part C — Security & multi-tenancy showcase (technical audience)

All of these are covered by automated e2e (`bola.e2e-spec.ts`, `tenancy.e2e-spec.ts` — GREEN),
and are the substance of the §7.3 security sign-off.

- **C1 — BOLA / tenant isolation:** every report/job/key read scopes ownership in the SQL
  WHERE-clause; cross-tenant access → 403 (indistinguishable from not-found).
- **C2 — Env isolation (D-07):** a `sk_sandbox_*` key cannot read a `live` report and vice
  versa.
- **C3 — The 4 critical code-review fixes (09-REVIEW-FIX.md):**
  - **CR-01** — the old unauthenticated `/v1/keys` controller (body-supplied `accountId`) is
    **gone**; keys are managed only via `/subscriber/*` behind the session guard.
  - **CR-02** — rotated keys actually stop resolving after `KEY_ROTATION_GRACE_MS`.
  - **CR-03** — the per-IP DoS floor keys by source IP, not API key.
  - **CR-04** — the dashboard session is a signed HMAC token, not a guessable account UUID.
- **C4 — No raw input persisted (Req 8):** reports store an `inputs_summary` only — never the
  raw holdings/positions. Audit is append-only.
- **C5 — WAF gateway (deferred verify, §7.1):** Traefik + Coraza/OWASP-CRS sits in front of the
  API as defense-in-depth; in-app guards remain primary and independent.

---

## Part D — Engine integrity & infra (the foundation)

- **D1 — The parity gate (the [BLOCKING] gate that governed the phase):**
  ```bash
  node apps/api/tools/parity-harness.mjs        # → "PASS — all numeric fields within tolerance" (exit 0)
  ```
  **Check:** `apps/api` produces **byte-identical** verdicts (1e-6) after the pure compute +
  eligibility were extracted into `@23-street/risk-core`. The cardholder app's engine math is
  unchanged; the B2B API reuses the exact same code.
- **D2 — DB segregation:** `docker ps` shows `standard-b2b-db` (:5433) distinct from `23-street-db`
  (:5432). The b2b migrations (`init_b2b`, `add_job_state`, `add_idempotency`) live only in
  `standard_b2b`; `apps/api`'s data is untouched.
- **D3 — Full suite:** `pnpm --filter @23-street/b2b-api-backend test -- --runInBand` →
  30 suites / 181 passed (DB-backed BOLA + tenancy e2e green). Frontend: `pnpm --filter
  @23-street/b2b-api-frontend test` → 6/6.

---

## 7. Manual-verify sweep (gates `phase.complete`)

These three were deferred during the autonomous build (per the batch-manual-verify pattern).
Tracked in **`09-HUMAN-UAT.md`**; run `/gsd:verify-work 9` to record results.

### 7.1 — Gateway/WAF live Docker bring-up (09-12)
```bash
# backend on :3000 + standard-b2b-db up, then (generate a local self-signed cert per gateway/README.md):
docker compose -f "4. Code/b2b-api/gateway/docker-compose.gateway.yml" up
```
**Verify:** a valid `Bearer sk_sandbox_*` request through the edge → 200 + report; a
SQLi/XSS/path-traversal probe → **403 from Coraza** (CRS 942xxx/941xxx/930xxx); a per-IP flood
→ some 429 at the edge; a direct hit to `:3000` bypassing the gateway still 401s unauthenticated.
*Degraded path:* if images can't pull, the in-app guards remain primary — approve with that note.

### 7.2 — Dashboard visual + drag-to-activate UX (09-13)
**Verify:** Part B end-to-end by eye — show-once secret, rotate→401, tier-down graying +
drag-to-activate promote/bump, simulated usage, env-isolated reports, no cross-tenant leakage.

### 7.3 — Security behavior sign-off (CR-01..04 + WR-06)
**Verify:** confidence pass on Part C — unauthenticated key-mint is gone, rotation grace
expires, per-IP floor aggregates by IP, the subscriber session is a signed token, and a
key-prefix collision doesn't 401 a valid key.

---

## 8. Suggested ~5-minute demo arc

1. **D1 parity gate** (10s) — "same engine as the app, proven identical."
2. **A2 Mode A underwrite** (curl) — a portfolio in, a tiered credit verdict out.
3. **A5 tiering** — same request, base vs full key → fewer fields → "this is how we price access."
4. **A7 BOLA 403** — "tenant isolation is enforced in the query, not bolted on."
5. **Dashboard (B2/B3)** — generate a key (show-once), drag-to-activate on downgrade.
6. **A10 /docs** — "self-serve OpenAPI; this is the LendAPI vendor-module surface."

---

## 9. Caveats / honest talking points

- **Demo / sandbox grade.** Production hardening (Redis-backed rate-limit + idempotency
  reservation, real billing, AWS WAF, Cognito) is intentionally out of scope.
- **Shadow metering only.** Costs are simulated and the in-memory meter resets on restart
  (documented launch-blocker IN-04). No money moves.
- **Idempotency is best-effort under high concurrency** (WR-07) — a hard reservation is deferred.
- **Plaid is sandbox-only and key-gated.** Modes B/C return safe errors without sandbox keys;
  the demo never hard-depends on live Plaid.
- **Gateway/WAF + dashboard UX are pending the §7 manual sweep** — the API itself is fully
  exercised by automated e2e.
- **The D-29 ECOA reason-code wrinkle is counsel-gated**, not resolved as policy — see
  `4. Code/b2b-api/LENDAPI-INTEGRATION-RESEARCH.md`.
- **Naming:** 23 Street (entity) / Standard (product) on screen; `@23-street/*` is build-internal.
