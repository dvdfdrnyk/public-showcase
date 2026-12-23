[Showcase](../README.md) › [B2B API](README.md) › **How it's built**

[Overview](README.md) · [Code](code/) · **How it's built** · [Planning: the agentic workflow's phase docs](PLANNING.md)

# B2B Underwriting API: how it's built

## Prerequisites and consumers

- **Builds on [risk-core](../risk-core/PROJECT-DETAILS.md)**, the shared risk and eligibility
  engine in this repo's top-level `risk-core/` folder. The B2B API runs the same eligibility gate
  and risk compute as the [card API](../card-api/README.md): I extracted the engine into risk-core
  so both services share one source of truth. The backend depends on it with an npm `file:`
  dependency (`backend/package.json`), and its Docker image is built from the repository root so
  it can compile risk-core first (`backend/Dockerfile`).
- **Built to be called by** lenders' backends (the public `/v1` API, with API keys; never
  launched) and by the developer dashboard (the `/subscriber` routes, with a signed session).

## Features

**Three ways in** (`backend/src/underwrite/`, `backend/src/plaid/`)
- **Mode A, raw holdings:** the lender posts the borrower's positions (ticker, quantity, value,
  security type, option and fixed-income details). Self-reported, so the APR tier is the 30%
  unconnected tier.
- **Mode B, Plaid Hosted Link:** the API mints a Plaid Hosted Link for the borrower. Plaid calls
  back with a `SESSION_FINISHED` webhook; the API verifies its ES256 signature and body hash,
  rejects anything older than five minutes, exchanges the tokens, underwrites and stores the
  report. The tenant is recovered from the link token, so a webhook can never be credited to the
  wrong lender.
- **Mode C, delegated access token:** the lender passes a Plaid access token it already holds; the
  API pulls the holdings server-side and returns the report inline. Plaid-verified holdings earn
  the 12% connected tier.
- **Compute, then discard:** raw holdings live only in memory for the request. Only the report and
  a pseudonymous subject reference are stored, never the holdings or a Plaid token. A bulk job's
  request waits in the queue table only until the worker takes it; the worker deletes the job once
  the report is stored.

**The underwriting report** (`backend/src/underwrite/`)
- Every mode converges on one compute path: risk-core's options-strategy classifier and
  eligibility gate (a naked short call is denied with a reason code; a covered call passes with
  the option leg left out of the collateral), then its risk compute: Value at Risk three ways
  (parametric, Monte Carlo, historical) with expected shortfall, concentration (HHI, effective
  number of positions, largest component VaR), the blended loan-to-value ratio and the credit line.
- **Tiered output:** one map, `FIELD_TIERS` (`field-tiers.ts`), says which tier first sees each
  field. Base gets the decision, credit line, APR tier and portfolio value; standard adds the LTV,
  the APR in basis points and the timestamp; full adds the reason codes, the inputs summary, VaR
  and concentration. The serializer trims every response to the presenting key's tier, and the
  same map generates the OpenAPI schemas, so the docs can't drift from what's served.
- **Async bulk:** `POST /v1/underwrite/bulk`, and any Mode A call with more than 20 positions, go
  to a Postgres-backed job queue (pg-boss) and return 202 with a job to poll. An
  `Idempotency-Key` header makes retries safe: the same key returns the same job or report, for 24
  hours, and only for the account and environment that sent it.

**API keys and tenancy** (`backend/src/auth/`, `backend/src/keys/`, `backend/src/accounts/`)
- Keys look like `sk_sandbox_...` or `sk_live_...`. Only a hash and a display prefix are stored;
  the whole key is shown once.
- Each key has an environment, an output tier and a rate tier, capped by the account's
  subscription: 1, 5 or 23 active keys for base, standard and full. Keys can be rotated (the old
  key keeps working for a 24-hour grace window), revoked, disabled and reactivated, or promoted
  into the active set; a tier downgrade disables the keys over the new cap. The account's tier is
  the ceiling for every key's output and rate tiers, checked on every request.
- **Tenant isolation:** every read has the account and environment in the query itself, so another
  company's report id, or a sandbox key reading a live report, gets 403 with no hint that the
  record exists.

**Rate limits** (`backend/src/ratelimit/`): a hybrid limiter on every keyed call: a per-minute
limit by tier (6, 30 or 60), a rolling daily quota (60, 300 or 600), a burst allowance (3 calls in
2 seconds) and a per-IP cap (120 a minute) that can't be multiplied by holding more keys. Over the
limit returns 429 with `Retry-After` and a structured body, and logs an alert.

**The developer dashboard** (`frontend/`)
- Sign-in from a seeded roster: the session is a signed token (the account id and an expiry, with
  an HMAC over a server-only secret), separate from the API keys, and lasts 8 hours.
- **Keys & tier:** generate (shown once, with a sample report for the chosen tier), copy, rotate,
  revoke, delete, a drag-and-drop active set, tier changes with warnings before keys are grayed.
- **Usage & cost:** the shadow meter's simulated cost per call (per request, compute, market data,
  overage and tier premium) over a chosen window. No billing code exists.
- **Reports:** sandbox and live tabs, each report's JSON (trimmed to the account's tier, the
  subject reference masked), and delete.
- **Tiers:** the plan limits and the fields each tier returns.

**Hardening:** Helmet headers; a 256 KB body cap; validation that returns 422 for malformed input;
one exception filter that turns every error into `{error, code, message}` with no stack trace or
internal id, and logs only a summary of it; a CORS allowlist; request logs with keys, session
tokens, cookies and personal fields redacted; an append-only audit log of who called what; dev
routes that exist only outside production and only when switched on. The
[security model](#security-model) below sets out what each control covers.

**The API reference:** OpenAPI 3, generated in code at `/docs` (Swagger UI, themed to the
brand) and `/docs-json`, with request and response examples for approved and denied reports. The
API console page (`frontend/public/api-harness.html`) calls every endpoint from the browser and
exports the reference as Markdown, HTML or a print-ready PDF.

**The optional gateway** (`gateway/`): Traefik in front of the API, terminating TLS, with a coarse
per-IP rate cap and the Coraza web application firewall running OWASP Core Rule Set style rules
(SQL injection, XSS and path traversal get 403 at the edge). The in-app guards stay authoritative,
so a request that skips the gateway is still checked. Its own [README](code/gateway/README.md)
covers running and probing it.

## Tech stack and how each piece is used

| Piece | Use |
|---|---|
| NestJS 11, TypeScript | The API: a module per domain, two ordered global guards (API key, then rate limit), interceptors for idempotency |
| Postgres 16, Prisma 7 | Accounts, API keys, reports, audit, usage, access groups, job state and idempotency keys (8 tables, 8 migrations) |
| risk-core | The strategy classifier, eligibility gate and risk compute behind every report |
| pg-boss | The async bulk queue, on the same Postgres |
| Plaid Node SDK | Hosted Link, token exchange, holdings and webhook keys (a local stand-in in this copy) |
| jose | Plaid webhook signature verification (ES256) |
| @nestjs/throttler | The hybrid rate limiter, extended with per-key tracking and tier selection |
| @nestjs/swagger | The OpenAPI document and Swagger UI |
| pino | Structured, redacted request logs |
| React 18, Vite 6 | The developer dashboard, served by nginx in the Docker stack |
| Traefik 3, Coraza | The optional gateway and web application firewall |
| Jest, Supertest, Vitest, Testing Library | The backend and dashboard tests |
| Docker Compose | The local stack, the test database and the optional gateway |

## Tests

264 tests, all passing: 254 backend Jest tests in 39 files (7 more are skipped: the live Plaid
smoke test needs Plaid keys, and the live gateway checks need the gateway running) and 10 dashboard
Vitest tests in 2 files.

| Area | What's tested |
|---|---|
| Underwriting modes | Mode A on raw holdings; Modes B and C get the Plaid-verified 12% tier; Mode B mints a Hosted Link; Plaid holdings map to the internal shape without being stored |
| Eligibility and the report | The eligibility adapter on approved and denied portfolios, the risk input adapter, VaR and concentration in the report, the sync and async split over 20 positions |
| Field tiers | The tier map is the single source of truth: the serializer trims to each tier, and the OpenAPI schemas are generated from it |
| Keys | Minting and hashing, environment prefixes, the per-tier caps, rotate with a grace window, revoke, disable and reactivate, prefix collisions; the account tier as the ceiling on every request, a downgrade clamping the rate tier too, and rotation refused for revoked, disabled or already-rotated keys |
| Tenant isolation | End to end on Postgres: another tenant's report, a random id and a live report read with a sandbox key all get 403; keys and usage stay per tenant; revoked and unknown keys get 401; the dashboard routes need the signed session, not a bare account id; every dashboard key, report and access-group route refuses another tenant's ids; bulk job polls and idempotency keys stay per tenant; the dashboard's report view is trimmed to the account's tier; expired or tampered sessions get 401; the `/dev` routes refuse a foreign `Origin` |
| Rate limits | The per-minute tiers, the daily quota, the burst, the per-IP cap aggregated by IP, the 429 contract, and keyless calls held only to the per-IP cap |
| Jobs and idempotency | The bulk queue (with a mocked pg-boss), job polling scoped to the tenant, the bulk route's validation, a repeated key returning the same job, the worker deleting each handled job, the idempotency interceptor and its replay |
| Plaid webhook | Every verification failure (malformed token, unknown key id, bad signature, expired token, body mismatch) is 401, and a replayed JWT is refused |
| Errors, audit, metering | The safe-error filter leaks no stack or connection string and answers an oversize body with 413; logs carry no Plaid credentials or tokens, and request logs censor the credential headers; a token Plaid rejects is a 400; the audit log is append-only; the shadow meter's cost dimensions; end to end, only calls that reach a report are metered (never a 401, 403, 422, 429 or a rejected Plaid token), and the usage summary adds up exactly the calls the usage list shows; a Hosted Link report is metered under the key that minted the link, at that key's tier |
| Persistence | Compute is stateless; only pseudonymous reports are stored |
| OpenAPI and gateway | The generated document and its tier schemas; the gateway's config files |
| Dashboard | The keys page (shown-once secret, copy, rotate offered only where the API allows it, revoke, downgrade warning, drag to activate) and the UI primitives |

The backend suite runs with `docker compose --profile test run --build --rm tests` on its own in-memory
Postgres (see the [README](README.md#tests)). The end-to-end suites run only when the database is
named `standard_b2b`, a guard from the original that kept them away from any other database. The
repo's GitHub Actions smoke test runs both suites on every push.

## The local stack

`code/docker-compose.yml` runs:

| Service | What it does |
|---|---|
| `db` | Postgres 16, kept in memory so each start is clean |
| `backend` | Applies the migrations, then starts the API on port 8090 (bound to this machine only) |
| `seed` | Seeds the four subscriber companies and runs five sample underwriting calls (`backend/scripts/seed-demo.mjs`) |
| `dashboard` | nginx serving the built dashboard on port 5180, forwarding the API paths to the backend |
| `test-db`, `tests` | Profile `test` only: the full backend suite on its own in-memory Postgres |

**The Plaid stand-in** (`backend/src/plaid/plaid-standin.client.ts`, `PLAID_MODE=standin`)
implements the Plaid calls the API makes, with Plaid-shaped responses for three sample portfolios
(diversified, covered call, naked call), so the real ingest, webhook and compute code runs. It
makes a webhook signing key pair at startup and serves the public half the way Plaid does, and
`POST /dev/standin/hosted-link/complete` (`backend/src/dev/standin.controller.ts`) signs and sends
the `SESSION_FINISHED` webhook that Plaid would, so the real signature check runs too. The backend
logs a warning at startup, and the dashboard shows a notice on every screen. Unset, the API uses
the real Plaid client.

## Security model

What each control covers, and the choices that are deliberate in this copy.

**API keys** (`backend/src/auth/`, `backend/src/keys/`). A key is `sk_<env>_` plus 32 random
bytes (256 bits). Only its SHA-256 hash and a 14-character display prefix are stored, and the whole
key is shown once, at creation. A plain hash is enough for a random 256-bit secret; a slow password
hash is for secrets people can guess. A lookup goes by the prefix, which is indexed and not secret,
then compares the hash in constant time. A revoked or disabled key, or a rotated-out key past its
24-hour grace window, gets 401. The account's subscription tier is the ceiling for every key: the
guard holds each key's output tier and rate tier to it on every request, so a downgrade takes
effect at once. Only an active key that hasn't been rotated yet can be rotated, and the replacement
gets the account's current tier, so rotation can't bring back a revoked or disabled key, a higher
tier, or a key over the cap.

**Tenancy.** Every read has the account (and, on the public API, the environment) in the query
itself: reports, jobs, idempotency keys, and the dashboard's keys, reports and access groups. The
dashboard's key changes first check ownership with an account-scoped query. Another tenant's id gets
403, the same answer as an id that doesn't exist (a report delete answers 204 and deletes
nothing). The database-backed
suites in `backend/test/` (`bola`, `tenancy` and `subscriber`) check this route by route.

**The dashboard session.** Separate from the API keys: a signed token (the account id and an
expiry, with an HMAC-SHA256 over a server-only secret) sent in a header, never a cookie, so there is
nothing for a cross-site request to ride on. It lasts 8 hours. The secret is random per process
unless `SUBSCRIBER_SESSION_SECRET` is set, so a restart signs everyone out. The dashboard keeps the
token in sessionStorage (this tab only), and the API console keeps keys the same way.

**Sign-in and the `/dev` routes are local only.** There is no production sign-in: the dashboard
signs in by picking an account from `GET /dev/roster`, which hands out a session token for each
seeded account. That route and the other `/dev` routes (seed, reset, and the stand-in's webhook
signer) take no credentials, on purpose. They exist only outside production (the module isn't
loaded when `NODE_ENV=production`) and only when `DEV_ENDPOINTS_ENABLED=true` or under the test
runner. The Docker stack binds the API and the dashboard to 127.0.0.1, so nothing else on the
network can reach them. A web page open in the same browser still could, so the `/dev` routes
refuse any request whose `Origin` header isn't the dashboard's: that stops a cross-site POST to
`/dev/reset` and a DNS-rebinding page reading the roster's tokens. The seed step and the guided
tour send no `Origin` and pass.

**The Plaid stand-in.** `PLAID_MODE=standin` replaces Plaid with a local class that answers the
same calls with three sample portfolios and accepts only its own sample tokens. It makes its
webhook signing key pair at startup, and the dev route signs the `SESSION_FINISHED` webhook with
it, so the real verification runs. Unset, the real Plaid client is used, and in production the API
refuses to start without Plaid credentials.

**The webhook.** `POST /v1/plaid/webhook` takes no API key: Plaid's signature is the credential.
The guard checks the ES256 JWT against Plaid's published key, rejects a token older than five
minutes, checks the SHA-256 of the exact body bytes, and accepts each JWT once. Any failure is 401.
The record of accepted JWTs is kept in memory, per process; Plaid's public tokens are single-use,
which stops a replay that reaches another instance at the token exchange. The tenant comes from the
link token the API minted, never from the webhook body.

**Secrets in responses and logs.** No response carries a key hash, a Plaid token or a stack trace:
one exception filter turns every error into `{error, code, message}`, with a correlation id on a
500. The log gets a summary of each error (type, message, stack and codes), never the error object
itself, because an error from the Plaid SDK holds its request, with the Plaid credentials and the
token. Request logs censor the Authorization, session and webhook-signature headers and cookies. A
token Plaid rejects is a 400 to the caller; Plaid being unreachable is a 502. The OpenAPI document
is public by design and lists only the `/v1` routes; the dashboard, dev and webhook routes are left
out. Nothing here claims encryption at rest: the demo database lives in memory.

**Input.** Every request body is a validated class (malformed input gets 422 and unknown fields are
dropped, so a body can't set an account or a tier it doesn't own), JSON bodies are capped at
256 KB, and there is no raw SQL: Prisma parameterizes every query. The `Idempotency-Key` header is
capped at 255 characters.

**Rate limits.** In memory, per process (Redis would be the multi-instance store). The limiter runs
after the key guard so it can count by key; a request with an unknown key gets 401 before it is
counted, and guessing a 256-bit key isn't feasible. The per-IP cap uses the socket address:
Express's `trust proxy` is off, so an `X-Forwarded-For` header can't move a caller into another
bucket. Behind a proxy (the dashboard's nginx, the optional gateway) all callers share the proxy's
bucket.

**Browser side.** The API sends Helmet's headers and allows CORS only for the dashboard's origins,
without credentials. The dashboard's nginx sends a Content Security Policy (bundled scripts only;
the API console page also allows its own inline scripts), frame and content-type headers, and no
referrer. Reports are rendered as text, never as HTML.

**The optional gateway.** Off by default and in its own compose file, so it changes nothing when it
isn't running. Its firewall runs three hand-written rules in the style of the OWASP Core Rule Set, and its Traefik
dashboard is unauthenticated on 127.0.0.1:8081. The in-app guards stay authoritative either way.

**Dependencies** (`npm audit`, as of 2026-12-23). The backend has no high or critical advisories:
an override holds `mysql2`, which Prisma pulls in, at a patched version (the API only talks to
Postgres either way). Its three moderate ones are in the Nest CLI's file globbing, build tooling
that never runs in the API. The dashboard's production dependencies are clean; its two high
advisories are in jsdom's HTML parser, the test environment, which never ships.

## What's in `code/`

| Path | What it is |
|---|---|
| `backend/src/` | The API, by module: `underwrite`, `plaid`, `auth`, `keys`, `accounts`, `reports`, `jobs`, `idempotency`, `ratelimit`, `metering`, `audit`, `subscriber`, `docs`, `dev` |
| `backend/prisma/` | The schema and migrations |
| `backend/test/` | End-to-end and cross-cutting tests, and their fixtures |
| `backend/scripts/` | The seed step and the guided tour |
| `backend/GETTING-STARTED.md` | The integrator's guide |
| `backend/COSTS.md` | Where each simulated price is set |
| `backend/Dockerfile` | The image, built from the repository root with risk-core |
| `frontend/` | The developer dashboard, its tests, the API console page and its nginx image |
| `gateway/` | The optional Traefik and Coraza gateway |
| `docker-compose.yml` | The local stack and the test profile |
| `start.cmd`, `start.sh` | `docker compose up --build` |

---

**Related:** [risk-core](../risk-core/README.md) (prerequisite)

[Showcase](../README.md) › [B2B API](README.md) › **How it's built**
