[Showcase](../README.md) › **B2B API**

Overview · [Code](code/) · [How it's built: the technical deep dive](PROJECT-DETAILS.md) · [Planning: the agentic workflow's phase docs](PLANNING.md)

# B2B Underwriting API

Standard's B2B Underwriting API, for lenders. A lender sends a borrower's brokerage holdings, or
connects them through Plaid, and gets back an underwriting report: approved or denied, a credit
line, an APR tier, the loan-to-value ratio, Value at Risk three ways and concentration, trimmed to
what the lender's subscription tier includes. Each subscribing company gets a developer dashboard
to manage its API keys and tier, see its usage and simulated cost, and browse its reports.

**A finished, tested API whose commercial launch never happened.** I built it in about two weeks:
14 implementation plans executed and UAT signed off (June 2026); 264 tests pass today. It was to be
listed on LendAPI, a lending-platform marketplace. The LendAPI adapter, hosting and phase 9.1 (a
planned expansion of the report with more paid analytics, such as performance ratios and stress
tests) were never done.

NestJS and TypeScript on Postgres, a React dashboard, and an optional Traefik gateway with a web
application firewall. This copy runs fully offline: Plaid is replaced by a local stand-in (see
[What's different in this copy](#whats-different-in-this-copy)).

**Prerequisite:** [risk-core](../risk-core/README.md), the shared risk and eligibility engine, in
this repo's top-level `risk-core/` folder. The Docker build compiles it for you, so there's nothing
to install separately.

There's no live link: the API needs a database and runs locally in Docker.

## At a glance

![Diagram of the B2B Underwriting API: a lender's call passes the optional WAF gateway and the API key and rate-limit checks, comes in as raw holdings, a Plaid Hosted Link or a delegated Plaid token, runs through risk-core, and returns a report trimmed to the key's tier; Postgres keeps reports and key hashes, never the holdings](docs/architecture.svg)

## Screenshots

From the local stack, on sample data:

![The developer dashboard's keys and tier page](docs/screenshots/01-keys-and-tier.png)

*The developer dashboard for a sample full-tier company: the subscription tier and key cap, API keys with rotate and revoke, and the active set.*

![The usage and cost page](docs/screenshots/02-usage-and-cost.png)

*Usage and simulated cost for the sample company: the cost breakdown and every metered call, with nothing billed.*

![The reports list](docs/screenshots/03-reports.png)

*The sample company's reports, approved and denied, with masked subject references.*

![A full-tier report's JSON](docs/screenshots/04-report-full-tier.png)

*A full-tier report's JSON on sample data, with the fields the base tier leaves out (LTV, APR, reason codes, inputs, VaR).*

![A base-tier report's JSON](docs/screenshots/05-report-base-tier.png)

*A base-tier report's JSON, trimmed to the eight base fields, for comparison with the full-tier report.*

![The tiers and rate limits page](docs/screenshots/06-tiers-and-rate-limits.png)

*The tiers page: key caps, per-minute and per-day rate limits, and which report fields each tier returns.*

## How to demo

1. **Start the stack** (below). The seed step creates four subscriber companies, one per path
   (full tier, base tier at its key cap, standard tier with no keys, standard tier with a disabled
   key), runs five sample underwriting calls and prints "Demo data ready".
2. **Open the dashboard** at <http://localhost:5180> and sign in as **Full (23 keys)**, the
   full-tier company:
   - **Keys & tier:** generate a key (the whole key is shown once; only a hash is stored), rotate
     or revoke one, drag a disabled key into the active set, or change the tier and watch the key
     cap change.
   - **Usage & cost:** every metered call and its simulated cost. Nothing is billed.
   - **Reports:** the seeded reports, approved and denied; click one to see its JSON.
   - **Tiers:** which report fields each tier returns.
3. **Run the guided tour.** In a second terminal, from this project's `code/` folder:

   ```
   docker compose exec backend node scripts/walkthrough.mjs
   ```

   It makes its own keys through the dashboard's API, then shows a full-tier and a base-tier report
   side by side, a naked short call denied by the eligibility gate, both Plaid modes (a delegated
   access token, and a Hosted Link session finished by a signed webhook, while a forged webhook
   gets 401), tenant isolation (another company's key gets 403), the per-key rate limit (429), a
   25-position portfolio going to the async bulk queue, and the simulated cost. It revokes its keys
   at the end.
4. **Browse the API reference** at <http://localhost:5180/docs> (Swagger UI; "Authorize" with a
   key from the dashboard to try calls), or the **API console** at
   <http://localhost:5180/api-harness.html>: a button per endpoint showing the live request and
   response, plus downloads of the API reference as Markdown, HTML or PDF.
5. **Or call it yourself** with a key from the dashboard:

   ```
   curl -X POST http://localhost:8090/v1/underwrite -H "Authorization: Bearer sk_sandbox_<your key>" -H "Content-Type: application/json" -d "{\"subject_ref\":\"demo-1\",\"positions\":[{\"ticker\":\"AAPL\",\"quantity\":50,\"value\":9400,\"type\":\"equity\"}]}"
   ```

   On Windows PowerShell, type `curl.exe` instead of `curl`. For the Plaid paths, the stand-in
   accepts the access tokens `access-standin-diversified`, `access-standin-covered-call` and
   `access-standin-naked-call` (`POST /v1/underwrite/delegated`).

`code/backend/GETTING-STARTED.md` is the integrator's guide that shipped with the API, adjusted for
this copy.

## Tests

264 tests, all passing:
- **Backend:** 254 Jest tests in 39 files (7 more are skipped: they need live Plaid keys or a
  running gateway). Unit tests sit next to the code (`*.spec.ts`); the cross-tenant (BOLA),
  tenancy, dashboard-route and usage end-to-end tests are in `code/backend/test/` and run against
  Postgres.
- **Dashboard:** 10 Vitest tests in 2 files, for the keys page and the UI primitives.

What they cover is listed in the [technical deep dive](PROJECT-DETAILS.md#tests).

To run the backend suite, from `code/` (Docker running):

```
docker compose --profile test run --build --rm tests
```

It runs on its own in-memory database, never the demo one: the end-to-end tests reset and reseed
the subscriber roster. To run the dashboard tests (Node.js 20 or newer), from `code/frontend/`:
`npm install`, then `npm test`. The repo's GitHub Actions smoke test runs both on every push.

## Run it

**Requires** [Docker Desktop](https://www.docker.com/products/docker-desktop/) (or Docker Engine
with Compose v2), running.

From this project's `code/` folder:

| Your system | Run |
|---|---|
| **Windows** | `.\start.cmd` in PowerShell, `start.cmd` in Command Prompt, or double-click `start.cmd` |
| **macOS / Linux** | `./start.sh` (if you see "permission denied", run `chmod +x start.sh` once, or use `sh start.sh`) |

**What the script does:**
- Both scripts run `docker compose up --build`. You can also type that yourself.
- The first run builds the images (a few minutes). Later runs start in seconds.
- It starts Postgres, applies the database migrations, starts the API, seeds the demo data and
  serves the dashboard. Open <http://localhost:5180> once the seed step prints "Demo data ready".
  The API itself is at <http://localhost:8090>. Both are bound to this machine only.
- Press `Ctrl+C` to stop it, then `docker compose down` to remove the containers. The database is
  kept in memory, so every start begins from the same seeded state.

Tested on Linux by the repo's GitHub Actions smoke test, which also runs the guided tour and both
test suites. GitHub's macOS runners have no Docker, so macOS isn't tested there; Docker Desktop for
Mac runs the same images.

**The optional gateway.** `code/gateway/` holds the Traefik gateway with the Coraza web application
firewall (three hand-written rules in the style of the OWASP Core Rule Set) that ran locally in front of the API. It is
off by default; see
[its README](code/gateway/README.md) to run it next to the stack. Unlike the stack, its first start
needs internet to pull Traefik and the firewall plugin.

## What's different in this copy

| Original | This copy |
|---|---|
| Plaid sandbox for Hosted Link and delegated access tokens | A local Plaid stand-in (`PLAID_MODE=standin`) answering the same calls with three sample portfolios. A dev-only route plays Plaid's part in finishing a Hosted Link session: it signs the webhook with the stand-in's key, so the real signature check runs. The real Plaid client is still there and is used when the mode is unset |
| Fonts from Google Fonts | Self-hosted from npm packages, for the dashboard and the API reference page |
| Part of a pnpm workspace, with a shared TypeScript config package | npm, with the TypeScript config inlined; risk-core is an npm `file:` dependency |
| A dev database on the host, settings in a local `.env` file | A Docker stack with the settings in `code/docker-compose.yml` (none of them a credential), an in-memory database, and a separate one for the tests |
| Keyless calls (the dashboard's own, and the dev routes) held to the base key tier's limits: 6 a minute and 60 a day per IP | A fix: keyless calls get only the per-IP cap of 120 a minute, as the rate limiter's own documentation says, with a test |
| The dashboard's usage summary added up an in-memory meter over the company's current keys, so it left out calls its usage list showed (the Hosted Link report, a deleted key's calls) and reset when the API restarted | A fix: the summary adds up the same stored calls as the list, with tests |
| The Hosted Link report was metered under a made-up key id at the full tier, so the usage list showed its key as "(deleted)" and a base-tier key paid the full-tier premium for it | A fix: the link carries the id and tiers of the key that minted it (never the secret), and the report is metered under that key at its tier, with tests |
| Each key's output and rate tiers were set when the key was made, so a downgraded account kept full-tier rate limits, and rotating a revoked or disabled key, or rotating repeatedly, could mint an active key past the cap | A fix: the account's tier is the ceiling for every key on every request, and rotation is refused for a revoked, disabled or already-rotated key, with tests |
| A Plaid SDK error was logged as the raw object, which holds its request with the Plaid credentials and the token; webhook verification failures and a rejected Plaid token were 500s | A fix: errors are logged as a summary, request logs also censor the session and webhook-signature headers, every webhook failure is a 401 and each JWT is accepted once, a token Plaid rejects is a 400 and Plaid being unreachable is a 502, with tests |
| The bulk route queued any body unchecked; the dashboard's bodies weren't validated classes; its report detail returned every field whatever the account's tier; dashboard sessions never expired; the `/dev` routes took any origin; a bulk `Idempotency-Key` wasn't scoped; and a bulk request's positions stayed in the job queue for its default 7 days | A fix: validated bodies (422), the report detail trimmed to the account's tier, sessions that expire after 8 hours, `/dev` routes that refuse any origin but the dashboard's, a bulk key scoped to the account and environment for 24 hours, and the worker deleting each handled job, with a new database-backed test suite for the dashboard routes and the bulk lane |
| The dashboard and the API console kept keys and session tokens in localStorage; the dashboard sent no security headers; the API image ran as root; npm audit had high and critical advisories | A fix: keys and tokens in sessionStorage (this tab only), a Content Security Policy and frame, content-type and referrer headers on the dashboard, the API image running as the `node` user, and dependency updates that clear every high and critical advisory |
| The gateway reached a backend on the host; its TLS certificate was made by hand | The gateway joins the stack's network, makes its own certificate, and binds to this machine only |
| The partner integration research notes | Left out |

Code comments cite decision and plan IDs (such as `D-29` or `Plan 13`). They come from the
planning records in [Planning](PLANNING.md), phase 09.

---

**Related:** [risk-core](../risk-core/README.md) (prerequisite)

[Showcase](../README.md) › **B2B API**
