[Showcase](../README.md) › **Card API**

Overview · [Code](code/) · [How it's built: the technical deep dive](PROJECT-DETAILS.md) · [Planning: the agentic workflow's phase docs](PLANNING.md)

# Card API

The backend of the Standard Card, 23 Street's portfolio-backed credit card. A cardholder links a
brokerage account, the API pulls the holdings, checks that they can back a credit line, runs the
risk engine and pushes a verdict to the app: the APR tier, the credit line and the loan-to-value
ratio. It also runs the market simulation and analytics behind the dev/ops risk monitor.

NestJS and TypeScript on Postgres, with 245 tests. This copy runs fully offline: Plaid and the
market-data feed are replaced by local stand-ins (see [What's different in this copy](#whats-different-in-this-copy)).

**Prerequisite:** [risk-core](../risk-core/README.md), the shared risk and eligibility engine, in
this repo's top-level `risk-core/` folder. The Docker build compiles it for you, so there's nothing
to install separately. **Used by:** the [card app](../card-app/README.md) and the
[risk engine monitor](../risk-engine/README.md) (each one's local stack runs this API).

There's no live link: the API needs a database and runs locally in Docker.

## At a glance

![Diagram of the card API's request path: the card app or the daily refresh job pulls holdings through PortfolioService and the Plaid stand-in, EligibilityService runs risk-core's gate, RiskEngineService computes and stores the verdict in Postgres, and RiskBusService pushes it to the app over server-sent events](docs/architecture.svg)

## Screenshots

From the local stack, on sample data:

![The guided tour's output in a terminal](docs/screenshots/01-guided-tour.png)

*The guided tour's output: health, a cardholder reading their own verdict, the access scope, a brokerage link that moves a cardholder from 30% to 12% APR, a denied portfolio and the market simulation moving the credit line.*

## How to demo

1. Start the stack (below). The seed step prints the nine demo cardholders and their starting
   verdicts: four eligible portfolio sizes at 12% APR, three unconnected cardholders on the
   $1,500, 30% APR starting line, one denied portfolio and one with two brokerages.
2. In a second terminal, from this project's `code/` folder, run the guided tour:

   ```
   docker compose exec api node scripts/walkthrough.mjs
   ```

   It shows a cardholder reading their verdict, the access rules (a cardholder can't read another
   cardholder; dev/ops can), a brokerage connect moving a cardholder from 30% to 12% APR, a denial
   with its reason codes shown to dev/ops (the cardholder app never shows them), and the live market simulation moving a credit
   line.
3. Or call it yourself. Every route except the health check, the signed Plaid webhook and the
   local-only seeding routes needs a demo bearer token, `demo-token-<cardholder>`, for example:

   ```
   curl -H "Authorization: Bearer demo-token-eligible-med" http://localhost:8080/portfolio/summary
   ```

   On Windows PowerShell, type `curl.exe` instead of `curl`. Other cardholders: `eligible-low`,
   `eligible-high`, `eligible-critical`, `unconnected`, `unconnected-eligible-1`,
   `unconnected-eligible-2`, `ineligible`, `multi-account`; dev/ops: `demo-token-devops`.
   These tokens are published local demo values, not credentials; the
   [Security model](PROJECT-DETAILS.md#security-model) explains what is deliberate in this copy.

To see it from the cardholder's side, run the [card app](../card-app/README.md)'s stack instead,
which includes this one.

## Tests

245 Jest tests in 41 files, next to the code they cover (`*.spec.ts`) plus end-to-end tests in
`code/api/test/`. What they cover is in [How it's built](PROJECT-DETAILS.md#tests).

To run them all against a real Postgres, with the stack running, from `code/`:

```
docker compose run --rm api sh -c "npx prisma migrate deploy && npx jest --forceExit"
```

The unit tests also run without Docker: from `code/api/`, `npm install` then `npm test` (the
database tests then fail with "DATABASE_URL environment variable is required"). The repo's GitHub
Actions smoke test runs the full suite against Postgres on every push.

## Run it

**Requires** [Docker Desktop](https://www.docker.com/products/docker-desktop/) (or Docker Engine
with Compose 2.20 or newer), running.

From this project's `code/` folder:

| Your system | Run |
|---|---|
| **Windows** | `.\start.cmd` in PowerShell, `start.cmd` in Command Prompt, or double-click `start.cmd` |
| **macOS / Linux** | `./start.sh` (if you see "permission denied", run `chmod +x start.sh` once, or use `sh start.sh`) |

**What the script does:**
- Both scripts run `docker compose up --build`. You can also type that yourself.
- The first run builds the image (a few minutes). Later runs start in seconds.
- It starts Postgres, applies the database migrations, starts the API and seeds the demo data.
  The API is at <http://localhost:8080> once the seed step prints "Demo data ready".
- Press `Ctrl+C` to stop it, then `docker compose down` to remove the containers. The database is
  kept in memory, so every start begins from the same seeded state.

Tested on Linux by the repo's GitHub Actions smoke test, which also runs the full test suite
against Postgres. GitHub's macOS runners have no Docker, so macOS isn't tested there; Docker Desktop
for Mac runs the same images.

## What's different in this copy

| Original | This copy |
|---|---|
| Plaid sandbox, through Plaid Link | A local Plaid stand-in (`PLAID_MODE=standin`) answering the same calls with sample brokerages. The real Plaid client is still there and is used when the mode is unset |
| Live market data (Yahoo, with a paid feed as fallback) | A fixture feed (`MARKET_DATA_MODE=fixture`) with stable synthetic prices. The live feeds are still in the code |
| Demo tokens and keys in a local `.env` file | Demo values in `code/docker-compose.yml`, none of them a credential |
| Test harness scripts that called Plaid's sandbox | Left out |

---

**Related:** [risk-core](../risk-core/README.md) (prerequisite) · [Card app](../card-app/README.md) and [Risk engine monitor](../risk-engine/README.md) (use it)

[Showcase](../README.md) › **Card API**
