[Showcase](../README.md) › **Card app**

Overview · [Code](code/) · [How it's built: the technical deep dive](PROJECT-DETAILS.md) · [Planning: the agentic workflow's phase docs](PLANNING.md)

# Card app

**Live demo:** <https://davidfedornyak-card-demo.vercel.app> (sample data; best on a phone or a
narrow window)

**Try the demo controls:** in the app, **Settings → Developer** lets you switch the data source
and set the card's utilization.

The cardholder app for the Standard Card, 23 Street's portfolio-backed credit card: a credit line
set by what you own, not what you owe. I built it as a mobile-first React app. It covers the
portfolio and credit-line dashboard, the card itself, positions and allocation, linking a
brokerage, and the live risk verdict from the card API.

It runs two ways, so you can look at whichever side interests you:

| Mode | What you get | Needs |
|---|---|---|
| **Sample data** | The design and front end: every screen on built-in sample data, with no backend and no network calls. This is the version used for the hosted demo | Node.js |
| **Full stack** (what the start scripts run) | The app on the real backend: the [card API](../card-api/README.md), Postgres and the risk engine in Docker, with nine demo cardholders to sign in as | Docker |

**Prerequisites for the full stack:** the [card API](../card-api/README.md), which in turn builds on
[risk-core](../risk-core/README.md). Both are folders in this repo, and the start scripts build and
run them for you.

This is an **archived portfolio copy**: 23 Street is no longer operating, every screen says so,
and it is not a real product or offer. The cardholder shown is me; every account figure is sample data. Plaid's sign-in screen is
replaced by a labelled mockup in both modes, so nothing is sent to Plaid.

## At a glance

![Diagram of the card app: one React app built either on sample data or on the live card API, where the verdict arrives over server-sent events, the market simulation streams in and brokerage linking goes through the API; one hook feeds every figure to the dashboard, card, portfolio and settings screens](docs/architecture.svg)

## Screenshots

These are from the hosted demo's build, on sample data: the same screens as the live demo link above.
The full local stack adds the cardholder picker and the live verdict from the API (see "Run it").
In sample mode the credit line uses a fixed LTV per brokerage (60% for Interactive Brokers, 35% for
Robinhood, 50% for Schwab), not risk-core; on the full stack the verdict comes from the risk engine.
Each shot carries the app's notice line ("Archived portfolio copy · sample data · not a real product
or offer" and "Demo controls: Settings → Developer") at the top.

![The sign-in screen with the Face ID button](docs/screenshots/01-sign-in.png)

*The sample-data sign-in screen: one tap on Face ID opens the dashboard.*

![The dashboard](docs/screenshots/02-dashboard.png)

*The dashboard on the default "Sample statement" preset: portfolio $35,862.78 with the credit line tracking it, $17,249.17 available to spend against a $21,517.67 credit line (60.00% LTV), balance $4,268.50, cashback $17.65 and 19.8% utilization.*

![The card screen](docs/screenshots/03-card.png)

*The card screen with the Standard card and the card actions. The Balance block reads: current balance $4,268.50, minimum due $40.00, remaining statement balance $1,250.00, autopay off. Cashback earned this cycle is $17.65.*

![The portfolio screen](docs/screenshots/04-positions.png)

*The portfolio screen with the accounts expanded: Total Portfolio Value of $35,862.78 across 1 pledged account (Interactive Brokers), plus a Schwab Roth IRA listed as "Not collateral" and not counted. Below are the sortable positions.*

![The mock Plaid linking sheet](docs/screenshots/05-linking-sheet-intro.png)

*The sheet that opens from Link Account → Connect a brokerage, over the portfolio screen: a labelled mockup of Plaid's screen, so nothing is sent to Plaid.*

![The linking sheet's institution list](docs/screenshots/06-linking-sheet-institutions.png)

*The sheet's next step, choosing the brokerage to link. Interactive Brokers is already linked, so Robinhood and Schwab are offered.*

![The dashboard after linking Robinhood](docs/screenshots/07-dashboard-after-linking.png)

*The dashboard after linking Robinhood in the mock sheet: portfolio $84,891.67, credit line $38,677.78 (45.56% LTV), $34,409.28 available to spend, and utilization down from 19.8% to 11.0% on the same $4,268.50 balance.*

## How to demo

**Sample data** ([the hosted demo](https://davidfedornyak-card-demo.vercel.app), or `npm run dev`, below):
1. **Sign in:** tap the Face ID button to see the authentication animation.
2. **Dashboard:** switch the chart between 1D and ALL. The dashed line is the credit line, which
   tracks the portfolio's value.
3. **Card:** tap the card to see its details.
4. **Portfolio:** sort the positions, then open **Link Account** and connect Robinhood or Schwab in
   the mock Plaid sheet. The portfolio, positions and credit line grow with each brokerage.
5. **Settings → Developer, data source:** switch between v1 (two years of daily prices) and v2
   (output of the risk simulation).
6. **Settings → Developer, card utilization:** pick a preset (Low 10%, Moderate 30%, High 50% or
   Near limit 90% of the credit line; the default is the sample statement). The balance,
   statements, pending and posted charges, minimum due and cashback are rebuilt to match on every
   screen. A percentage preset keeps its share of the credit line when you link another brokerage;
   the default sample statement keeps a fixed balance.

**Full stack** (the start scripts):
1. **Sign in** by choosing a demo cardholder. Each one shows its expected verdict.
2. **Unconnected (Primary):** the dashboard shows the $1,500 starting line at 30% APR. Choose
   **Connect a brokerage**, pick a brokerage in the mock sheet, and the API links it, runs the
   eligibility gate and the risk engine, and pushes the new verdict: 12% APR and a larger credit
   line.
3. **Eligible (any size):** the verdict, chart and positions come from the API. **Refresh** on the
   Card screen re-pulls the holdings and re-runs the verdict.
4. **Ineligible:** the portfolio holds a naked short call, so the cardholder sees one generic
   denial message.
5. **Multi-account:** two brokerages combined into one portfolio and one credit line.
6. **Settings → Developer, card utilization:** the presets work here too, against the credit line
   from the API's verdict.
7. **Settings → Sign out** returns to the picker.

## Run it

**Full stack. Requires** [Docker Desktop](https://www.docker.com/products/docker-desktop/) (or
Docker Engine with Compose 2.20 or newer), running.

From this project's `code/` folder:

| Your system | Run |
|---|---|
| **Windows** | `.\start.cmd` in PowerShell, `start.cmd` in Command Prompt, or double-click `start.cmd` |
| **macOS / Linux** | `./start.sh` (if you see "permission denied", run `chmod +x start.sh` once, or use `sh start.sh`) |

**What the script does:**
- Both scripts run `docker compose up --build`. You can also type that yourself.
- It builds and starts Postgres, the card API, a seed step and the app. The first run takes a few
  minutes; later runs start in seconds.
- Open <http://localhost:5173> once the seed step prints "Demo data ready". The API is at
  <http://localhost:8080>.
- Press `Ctrl+C` to stop it, then `docker compose down` to remove the containers. Every start
  begins from the same demo data.

**Sample data only.** Requires [Node.js](https://nodejs.org) 20 or newer. From `code/frontend/`:

```
npm install
npm run dev
```

Then open <http://localhost:5173>. `npm test` runs the 527 unit tests of the card figures' arithmetic.

Tested by the repo's GitHub Actions smoke test: the full stack on Linux (GitHub's macOS runners
have no Docker), and the sample-data type-check, lint, unit tests and build on Windows, macOS and
Linux.

---

**Related:** [Card API](../card-api/README.md) (prerequisite for the full stack) · [risk-core](../risk-core/README.md) (the card API's prerequisite) · [Risk engine monitor](../risk-engine/README.md) (the dev/ops view of the same API)

[Showcase](../README.md) › **Card app**
