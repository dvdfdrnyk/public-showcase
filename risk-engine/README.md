[Showcase](../README.md) › **Risk engine monitor**

Overview · [Code](code/) · [How it's built: the technical deep dive](PROJECT-DETAILS.md) · [Planning: the agentic workflow's phase docs](PLANNING.md)

# Risk engine monitor

The dev/ops side of the Standard Card, 23 Street's portfolio-backed credit card. It shows every
cardholder's live credit verdict in one view, and it runs a market simulation on any portfolio:
prices move tick by tick while Value at Risk, the credit limit and risk alerts update with them.

It began as a non-technical teammate's 9,945-line single-file HTML risk engine. I refactored it into a React app with a
proper state store, then moved the simulation engine into the card API, so the monitor and the
cardholder app read the same numbers from one service.

**Prerequisites:** the [card API](../card-api/README.md), which runs the simulation and serves
the verdicts, and through it [risk-core](../risk-core/README.md). Both are folders in this repo,
and the start scripts build and run them for you.

There's no live link: the monitor needs the API and runs locally in Docker.

## At a glance

![Diagram of the monitor's history and views: a single HTML file became a React app, its simulation engine moved onto an Express server, then into the card API; today the cross-portfolio overview, portfolio setup, live dashboard and analytics all read from the card API, which builds on risk-core](docs/architecture.svg)

## Screenshots

From the local stack, on sample data:

![The cross-portfolio overview](docs/screenshots/01-cross-portfolio-overview.png)

*The risk monitor's cross-portfolio overview: the nine sample cardholders with their live verdicts, credit limits, LTV and APR.*

![Pipeline health with a denial's reason codes](docs/screenshots/02-denial-reason-codes.png)

*Pipeline health for the sample ineligible cardholder, with the hard reject and its reason codes (a naked short call), which the cardholder app never shows.*

![The live dashboard during a simulation](docs/screenshots/03-live-simulation.png)

*The live dashboard during a market simulation of a sample tech portfolio, with the week's portfolio chart, the position monitor and the risk signal log.*

![Value at Risk and the credit dashboard](docs/screenshots/04-var-and-credit-limit.png)

*One-day Value at Risk three ways (parametric, Monte Carlo, historical) beside the credit dashboard that turns the sample portfolio into a credit limit.*

![The analytics tab](docs/screenshots/05-analytics.png)

*The analytics tab for the same sample run: portfolio concentration and the VaR term structure at 1, 5 and 10 days.*

![Drawdown and performance metrics](docs/screenshots/06-drawdown-and-performance.png)

*The analytics tab in a longer sample run of the tech portfolio (44 trading days): the underwater drawdown chart, rolling Sharpe and volatility, and the performance metrics, where Max Drawdown (−13.36%) sits at the chart's low, a little deeper because it counts intraday lows.*

## How to demo

1. Start the stack (below) and open <http://localhost:8000>. The local stack signs the monitor in
   with the demo dev/ops token.
2. **Cross-portfolio overview** (top): the nine demo cardholders with their live verdicts, credit
   limits, LTV and APR, read from the card API. The activity feed below shows the verdict stream.
3. **Portfolio Setup:** under **Quick Load**, pick "1. Tech Mega-Cap" and choose **Overwrite
   Portfolio** (or **Generate Portfolio** for a random one). Change the model parameters if you
   like, then choose **Run Simulation**.
4. **Live Dashboard:** the portfolio chart ticks forward (line or OHLC). Watch one-day VaR three
   ways (parametric, Monte Carlo, historical) and the credit dashboard, where the credit limit
   moves with prices. Open **Trade / Order Entry** to buy or sell with market or limit orders. A
   VaR breach raises an alert you can act on (trim or close the risky position).
5. **Analytics:** drawdown, rolling Sharpe and volatility, the sensitivity table, concentration,
   correlation, the VaR term structure and credit utilization.
6. **Export** the run as a ZIP of CSVs, or as a PDF report.

## Tests

270 Vitest tests in 19 files, next to the code (`*.test.js`): the store and chart-path
persistence, the simulation hook and session bootstrap, the API clients and the dev/ops sign-in
probe, CSV upload, the Quick Load preview value (presets and saved portfolios), the
render-throttling utilities, and the credit and VaR term-structure cards.
They need no Docker: from `code/monitor/`, run `npm install` then `npm test`. The repo's GitHub
Actions smoke test runs them on Windows, macOS and Linux on every push.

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
- It builds and starts Postgres, the card API, its seed step and the monitor. The first run takes
  a few minutes; later runs start in seconds.
- Open <http://localhost:8000> once the seed step prints "Demo data ready".
- Press `Ctrl+C` to stop it, then `docker compose down`. The card app's stack uses the same API
  ports, so run one of the two at a time.

The stack is tested on Linux by the repo's GitHub Actions smoke test (GitHub's macOS runners have
no Docker); the unit tests run on all three systems.

## What's different in this copy

- **Market data** comes from the card API's fixture feed (stable synthetic prices), not Yahoo.
- **Sign-in:** the original prompted for a dev/ops token; the local build is given the demo token,
  a published local value rather than a credential (see the
  [Security model](PROJECT-DETAILS.md#security-model)).
- **Fonts** are self-hosted (the original loaded Lora from Google Fonts), and pages are marked
  `noindex`.
- **Left out:** the original single-file version, which loaded libraries from CDNs and called
  Yahoo through public CORS proxies, and the interim Express backend, which the card API replaced.

---

**Related:** [Card API](../card-api/README.md) (prerequisite) · [risk-core](../risk-core/README.md) (the card API's prerequisite) · [Card app](../card-app/README.md) (the cardholder's view of the same API)

[Showcase](../README.md) › **Risk engine monitor**
