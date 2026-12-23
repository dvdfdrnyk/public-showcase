[Showcase](../README.md) › [Card API](README.md) › **How it's built**

[Overview](README.md) · [Code](code/) · **How it's built** · [Planning: the agentic workflow's phase docs](PLANNING.md)

# Card API: how it's built

## Prerequisites and consumers

- **Builds on [risk-core](../risk-core/PROJECT-DETAILS.md)**, the shared risk and eligibility
  engine in this repo's top-level `risk-core/` folder. The API depends on it with an npm `file:`
  dependency (`api/package.json`), and its Docker image is built from the repository root so it
  can compile risk-core first (`api/Dockerfile`).
- **Called by the [card app](../card-app/PROJECT-DETAILS.md)** (the cardholder's view) and by the
  [risk engine monitor](../risk-engine/PROJECT-DETAILS.md) (the dev/ops view).

## Features

**Linking a brokerage** (`src/portfolio/`)
- Plaid Link flow: the API mints a link token, exchanges the app's public token for an access
  token and ingests the holdings. The exchange is all or nothing: every Plaid call the link depends
  on happens before one database transaction (the ACATS capture runs after it, best-effort), so a
  cancel or failure leaves no partial account behind.
- Access tokens never reach the browser. They are encrypted with AES-256-GCM in a local secret
  store that stands in for a cloud secrets manager.
- ACATS transfer details are captured at link time, with the account number encrypted at the
  column level.
- Holdings refresh on demand (rate-limited to once per cardholder every four hours, keyed by the
  cardholder rather than the IP) and in a daily job at 06:00 UTC. A refresh or removal names an
  item id, and the API checks the item belongs to the caller before it reads a token or calls Plaid.
- Plaid webhooks are accepted only with a valid signed JWT whose body hash matches the request.

**Eligibility** (`src/eligibility/`): every refresh runs risk-core's strategy classifier and
eligibility gate in the same transaction as the new holdings, so the outcome and the data it judged
always commit together. Outcomes are published as events (logged locally).

**The verdict** (`src/risk-engine/`)
- `assess()` turns a portfolio into a verdict: the APR tier (12% connected or 30% unconnected),
  the credit limit and the LTV, using risk-core's compute with live volatility and returns.
  Unconnected cardholders get a $1,500 unsecured starting line.
- Verdicts are stored, and Postgres `NOTIFY` fans each change out to a `LISTEN` connection that
  feeds a server-sent-events stream (`GET /risk/stream`). Each cardholder receives only their own
  updates, and the stream pushes each new verdict as it is stored.
- Reading a verdict is scoped: a cardholder reads only their own; dev/ops reads anyone's. The app
  never shows reason codes: `GET /risk/:userId` strips them for cardholders, and the app shows one
  generic message.

**Market simulation and analytics** (`src/risk-engine/`)
- A live simulation per cardholder (`live-sim/`), seeded from their linked holdings, moves prices
  forward in accelerated time and re-runs the credit line each simulated day, streamed to the
  app's chart with intraday points every 30 minutes of chart time (48 per simulated day).
- A full simulation sandbox for the monitor (`sim/`, `/api/sim`): sessions, orders, position
  trims, a risk log, credit acknowledgements and backtests.
- Analytics for the monitor (`monitor-rest/`): concentration, correlation, performance and rolling
  metrics, a sensitivity table, VaR term scaling and credit utilization, plus a portfolio
  generator and saved portfolios.

**Market data** (`src/market-data/`): Yahoo's chart API as the primary feed, a paid feed as a
supplement, a five-minute cache and a last-known-good fallback, so a feed outage never blocks a
verdict. The chart endpoint rebuilds a cardholder's portfolio value curve from their holdings and
historical closes.

**Hardening:** every route requires a bearer token unless explicitly marked public; cardholder and
dev/ops roles; request bodies validated against DTO classes, with unknown fields dropped; Helmet
headers; a JSON body-size cap; a CORS allowlist that fails loudly when empty; structured logging
with authorization headers, tokens and personal fields redacted; correlation ids on every request.
The full picture, including what is deliberately left open in this local copy, is in the
[Security model](#security-model).

## Tech stack and how each piece is used

| Piece | Use |
|---|---|
| NestJS 11, TypeScript | The API: modules per domain, a global auth guard, scheduled jobs, SSE endpoints |
| Postgres 16, Prisma 7 | Users, linked items, securities, holdings, verdicts and eligibility outcomes (7 tables, 7 migrations); `LISTEN/NOTIFY` for verdict updates |
| risk-core | Eligibility, risk compute and the credit limit |
| Plaid Node SDK | Link, holdings, balances and webhook keys (a local stand-in in this copy) |
| RxJS | The verdict and simulation streams behind SSE |
| pino | Structured, redacted request logs |
| jose | Plaid webhook signature verification |
| Jest, Supertest | 245 tests in 41 suites: unit, integration and end-to-end |
| Docker Compose | The local stack: Postgres, the API and a seed step |

## Tests

245 Jest tests in 41 files (243 pass; 2 are skipped: a manual Plaid-sandbox experiment and a live
market-data test that needs an API key). Unit tests sit
next to the code (`*.spec.ts`); end-to-end tests are in `api/test/`.

| Area | What's tested |
|---|---|
| Auth | The bearer guard and token registry: roles, missing or malformed tokens, public routes |
| Security hardening | The refresh cooldown per cardholder (not per IP), body validation, the item ownership check, the webhook guard's failure paths, the dev-route guard, the market-data routes needing a token, AES-GCM tamper and truncation, log redaction, the correlation id, and the production start refusing demo values |
| Eligibility | The eligibility service on Plaid-shaped holdings, its transaction with the holdings refresh, and the outcome events |
| Verdict | The risk-compute wrapper, the input adapter that builds a portfolio from holdings and market data, the APR flip from 30% to 12% on connect, and listener ordering |
| Real-time | The Postgres `LISTEN/NOTIFY` bus feeding SSE, and own-scope reads (a cardholder gets 403 on another cardholder) against a live database |
| Live simulation | The per-cardholder market simulation, its daily verdicts, and the cardholder SSE controller |
| Monitor analytics | Sensitivity tables, monitor compute and the simulation controller |
| Portfolio | The exchange's all-or-nothing behavior on a cancelled link, the account snapshot, the value-curve chart, multi-account aggregation |
| Market data | The Yahoo client, the paid-feed fallback adapter and its symbol rules |
| End to end | `GET /health`, and the engine on a synthetic portfolio (including one holding with no price) |

The suite runs with `npx jest` (see the [overview](README.md#tests)) and in the repo's GitHub
Actions smoke test against Postgres.

## The local stack

`code/docker-compose.yml` runs:

| Service | What it does |
|---|---|
| `db` | Postgres 16, kept in memory so each start is clean |
| `api` | Applies the migrations, then starts the API on port 8080 (bound to localhost only), as an unprivileged user |
| `seed` | Seeds the nine demo cardholders, then stores each starting verdict (`api/scripts/seed-demo.mjs`) |

**Stand-ins used here:**
- **Plaid** (`src/portfolio/plaid/plaid-standin.client.ts`, `PLAID_MODE=standin`): implements the
  Plaid calls the API makes with Plaid-shaped responses for three sample brokerages, so the real
  link, exchange, refresh and encryption code all run. Seeded accounts get stand-in tokens too, so
  Refresh works on them.
- **Market data** (`src/market-data/fixture-market-data.service.ts`, `MARKET_DATA_MODE=fixture`): a
  deterministic random walk per ticker, ending at a fixed price, in Yahoo's response shape.
- Both are selected by environment variables; unset, the API uses the real services.

## Security model

What this copy protects, and what it leaves open on purpose because it is a local demo.

**Sign-in and roles**
- Every route needs `Authorization: Bearer <token>` unless it is marked `@Public()`. The token maps
  to a user id and a role, cardholder or dev/ops, through `DEMO_BEARER_TOKENS`.
- The ten tokens in `code/docker-compose.yml` (`demo-token-*`) are published demo values for the
  local stack, not credentials. There is no sign-in flow; a deployment would put an identity
  provider in front. A production start (`NODE_ENV=production`) refuses to boot with any
  `demo-token-*` token, with the all-zero keys, or with the dev routes enabled.
- Tokens travel only in the Authorization header, never in a URL. The three event streams
  (`/risk/stream`, `/portfolio/sim-stream` and `/api/sim/:id/stream`) are read with a fetch reader
  that sends the header, because the browser's `EventSource` cannot.

**Who can read what**
- The cardholder routes (`/portfolio/*`) take the user id from the token, never from the request.
  The two that name an item, `POST /portfolio/refresh` and `DELETE /portfolio/items/:itemId`, check
  that the item belongs to the caller first and answer 404 otherwise, before the access token is
  read or Plaid is called.
- `GET /risk/:userId`: a cardholder reads only their own verdict (403 for anyone else's), without
  the reason codes; dev/ops reads any cardholder's, with them.
- `GET /risk/stream` and `GET /portfolio/sim-stream` send a cardholder only their own events;
  dev/ops receives every cardholder's verdict notices on `/risk/stream` (a user id, no data).
- Everything under `/api/*` (the monitor's simulation sessions, analytics, saved portfolios and
  ticker lookups) is dev/ops only, and a cardholder gets 403. An `:id` there is a simulation
  session or a saved portfolio that the dev/ops team shares, not a cardholder's resource.
- `/market/*` needs a token of either role.

**The routes without a bearer token**

| Route | Why | What protects it |
|---|---|---|
| `GET /health` | Container health checks | Returns status only |
| `POST /webhooks/plaid` | Plaid calls it, not a user | An ES256 JWT in the `Plaid-Verification` header, verified with Plaid's key for its `kid` (a key Plaid marks expired is refused), at most five minutes old, whose signed SHA-256 must match the raw request body. Any failure is a 401 |
| `/dev/*` | The seed step, the walkthrough, the end-to-end tests and the monitor's live-simulation controls call them | Local only, see below |

**The dev routes are unauthenticated on purpose, and local only.** They seed and reset the demo
data and drive the live simulation. Four gates keep them on the developer's machine:
1. `DevModule` is not loaded when `NODE_ENV=production`, and a production start refuses
   `DEV_ENDPOINTS_ENABLED=true`.
2. Each route answers only when `DEV_ENDPOINTS_ENABLED=true` (set in the compose file) or under the
   test runner.
3. The compose file publishes the API on `127.0.0.1:8080` only. Postgres is not published at all.
4. `DevRouteGuard` refuses a request whose `Origin` is not the card app or the monitor, so a web
   page open in the same browser cannot fire a `POST /dev/reset` at localhost, and a `Host` that is
   not a local name, so DNS rebinding cannot reach them either. curl and scripts send no Origin and
   pass.

While they are enabled, anyone who can reach the port can reset the data or read a demo
cardholder's portfolio through them. That is the trade-off of a local demo, and the reason they
never run anywhere else.

**Secrets and encryption**
- Plaid access tokens are encrypted with AES-256-GCM (a random 12-byte IV per value, the full
  16-byte tag, checked at that length on decrypt) in a local file store keyed by cardholder and
  item, standing in for a cloud secrets manager (`src/portfolio/secrets/`). They are not in
  Postgres, no route returns them, and nothing logs them. The stand-in's tokens are sample strings,
  but they go through the same encryption.
- ACATS account numbers are encrypted at the column level with the same scheme
  (`plaid_acats_auth.account_number_cipher`). The API never decrypts them and no route returns
  them. The Plaid stand-in has no ACATS data, so locally that table stays empty.
- The two keys in the compose file are 64 hex zeros, demo values. A production start refuses them.
- No response carries a token, key or account number. An unexpected failure is a generic 500, and
  a validation error names the field, never the value sent.
- pino redacts the Authorization and Cookie headers, the Plaid signature header, and token,
  password, email and account-number fields in every log line. The code logs ids, never token
  values.

**Input**
- Request bodies are DTO classes checked by class-validator before a handler runs; unknown fields
  are dropped, so a body cannot set a user id or any other field it does not declare. The monitor's
  analytics routes check their numeric inputs by hand.
- Queries are parameterised: Prisma for data, plus one `pg` client for LISTEN/NOTIFY. The only raw
  SQL is constant (`SELECT 1`, `LISTEN risk_updated`) or a `pg_notify` call with bound parameters.
- A ticker must look like one before it reaches the market-data feed, and it is URL-encoded there.

**The HTTP surface**
- Helmet's default headers, a CORS allowlist of the two local origins (`DEMO_CORS_ORIGINS`) without
  credentials mode, and a 256 KB JSON body cap (413 beyond it).
- The refresh cooldown is the only rate limit, and it is per cardholder. There is no general
  request limit: the API listens on localhost only, and a deployment would add one at its edge.
- The image runs as the unprivileged `node` user and has no secret baked in; every value comes from
  the compose file's environment.

**The stand-ins.** `PLAID_MODE=standin` needs no Plaid credentials and makes no network calls. Its
public tokens (`public-standin-1` to `-3`) are fixed sample values, so any cardholder can link a
sample brokerage, which is the point of the demo. `MARKET_DATA_MODE=fixture` serves deterministic
synthetic prices.

**Dependencies** (`npm audit`, as of 2026-12-23). No high or critical advisories: an override holds
`mysql2`, which Prisma pulls in, at a patched version (the API only talks to Postgres either way).
The three moderate ones are in the Nest CLI's file globbing, build tooling, not in the running API.

## What's in `code/`

| Path | What it is |
|---|---|
| `api/src/` | The API, by module: `auth`, `portfolio`, `eligibility`, `risk-engine`, `market-data`, `dev`, `health` |
| `api/src/standin/` | The stand-ins' sample data |
| `api/prisma/` | The schema and migrations |
| `api/test/` | End-to-end tests |
| `api/scripts/` | The seed step and the guided walkthrough |
| `api/Dockerfile` | The image, built from the repository root with risk-core |
| `docker-compose.yml` | The local stack |
| `start.cmd`, `start.sh` | `docker compose up --build` |

---

**Related:** [risk-core](../risk-core/README.md) (prerequisite) · [Card app](../card-app/README.md) and [Risk engine monitor](../risk-engine/README.md) (use it)

[Showcase](../README.md) › [Card API](README.md) › **How it's built**
