[Showcase](../README.md) › [Risk engine monitor](README.md) › **How it's built**

[Overview](README.md) · [Code](code/) · **How it's built** · [Planning: the agentic workflow's phase docs](PLANNING.md)

# Risk engine monitor: how it's built

## Prerequisites

- **[Card API](../card-api/PROJECT-DETAILS.md):** the monitor's only backend. It runs the
  simulation sessions (`/api/sim`), the analytics (`/api/analytics`), the saved portfolios, the
  verdict reads (`/risk`) and the cardholder roster. `code/docker-compose.yml` includes the card
  API's compose file and adds the monitor.
- **[risk-core](../risk-core/PROJECT-DETAILS.md):** the card API's risk and credit math, shared
  with the B2B API.

## How it got here

1. **Beta 6:** a non-technical teammate's prototype, a 9,945-line single HTML file: the whole engine, charts and UI in one page,
   loading its libraries from CDNs and fetching prices through public CORS proxies.
2. **Refactor:** a Vite and React app with a Zustand store split into slices (replacing one global
   state object), each module ported with its original line references kept in a header comment.
   A small Express backend took over the price fetches and saved portfolios.
3. **Server-side engine:** the simulation and risk math then moved onto that Express server,
   streaming to the dashboard over server-sent events.
4. **Into the card API:** that server-side engine was ported into the card API's NestJS service,
   keeping the `/api/sim` and `/api/analytics` paths the monitor calls unchanged, so pointing the
   monitor at it was a base-URL change; verdict reads use `/risk`. The monitor became the dev/ops view next to the
   cardholder app, behind a dev/ops-only role.

## Features

**Cross-portfolio overview** (`PortfolioOverview.jsx`, `PipelineHealth.jsx`): every cardholder's
verdict (eligible, unconnected or denied), credit limit, LTV, APR and connection, plus an activity
feed of the verdict stream. Denial reason codes are visible here; the cardholder app never shows them.

**Portfolio setup** (`components/setup/`): a position table with per-ticker drift and volatility,
26 sample portfolios across sectors, a portfolio generator (sector pool, randomized allocation,
editable preview), JSON and CSV import and export, saved portfolios, cash, a correlation heatmap,
and the model parameters: geometric Brownian motion with optional Merton jump diffusion, forward
simulation or backtest.

**Live dashboard** (`components/dashboard/`):
- A per-tick portfolio chart in line or OHLC mode, with a benchmark overlay.
- Value at Risk three ways (parametric, Monte Carlo, historical) with expected shortfall, and a
  sticky VaR bar.
- The credit dashboard: the available credit limit with its blended, ceiling-capped and adjusted
  LTV, effective collateral after the 10-day haircut, and a utilization gauge.
- Position monitor and price paths, a capital account, closed-trade and portfolio logs.
- Order entry: buy or sell, market or limit, with limit orders matched each tick.
- Risk alerts: a VaR alert pop-up when a threshold is crossed, then trim or close the risky
  positions from the alert.

**Analytics** (`components/analytics/`): drawdown, rolling Sharpe and volatility, a performance
dashboard, a sensitivity table, concentration (Herfindahl, effective N, component VaR), the VaR
term structure and credit-line utilization.

**Export:** a ZIP of three CSVs (lazy-loaded JSZip) and a paginated PDF report with every chart
rendered by Plotly.

**Performance work:** per-tick charts subscribe to the store outside React and redraw at most once
per animation frame, so a 100x simulation speed stays smooth; a built-in profiler (off by default)
attributes React render time per component.

## Tech stack and how each piece is used

| Piece | Use |
|---|---|
| React 18, Vite 6 | The app and its build; the API origin is set at build time |
| Zustand with immer | The store: simulation, positions, parameters, cache and UI slices |
| Plotly | Every chart, including the per-tick portfolio chart and the PDF export images |
| jStat | Statistical distributions for the risk figures |
| JSZip | The CSV bundle export |
| Vitest | 270 tests |
| nginx | Serves the built monitor in its container |
| Fontsource | Self-hosted Lora |

## Tests

270 Vitest tests in 19 files, run with `npm test` in `code/monitor/`:

| Area | What's tested |
|---|---|
| Store | Chart line-path and position-path persistence across remounts, the tick registry |
| Simulation | The simulation hook's lifecycle and session bootstrap from the URL |
| API clients | Simulation, live-simulation and ticker clients, and the dev/ops sign-in probe |
| Dashboard and analytics | The credit dashboard and the VaR term-structure card |
| Rendering | The animation-frame and rate-capped store subscriptions, trace decimation, imperative row writes, portfolio volatility |
| Input and profiling | CSV upload parsing, the Quick Load preview value (presets and saved portfolios) and the render-time profiler |

## Security model

The monitor is a dev/ops tool for the local stack. What is deliberate here:

- **The baked-in token.** The local Docker build passes the card API's demo dev/ops token,
  `demo-token-devops`, as `VITE_DEVOPS_BEARER_TOKEN`, so the monitor opens without a prompt. It is
  a published local demo value, not a credential, and the card API refuses it in production (see
  the card API's [Security model](../card-api/PROJECT-DETAILS.md#security-model)). Built without
  that variable, the monitor asks for a token instead, and keeps the one typed in `localStorage` so
  a reload stays signed in; that too is a local convenience.
- **The sign-in gate checks the role for real.** `RoleGate` probes `GET /api/portfolios`, a route
  the API restricts to dev/ops, and shows the monitor only on success: a cardholder token gets 403
  and stays on the prompt. The gate is a convenience; the boundary is the API's role check on every
  `/api/*` route and its own-scope rule on `/risk/*`.
- **The dev routes.** The live-simulation controls and the roster use the card API's `/dev/*`
  routes, which are unauthenticated on purpose and local only. The API accepts them from the
  monitor's origin, `http://localhost:8000`, and from scripts, but not from other web pages.
- **Tokens only travel in the Authorization header.** The simulation stream is read with a fetch
  reader (`lib/sim/headerEventSource.js`) because the browser's `EventSource` cannot send headers,
  and there is no token query parameter.
- **Rendering:** values are rendered through React, and the PDF report, the one place that builds
  HTML by hand (`lib/export/pdfReport.js`), escapes every value it inserts.
- **The container** (`monitor/nginx.conf`) sends a Content Security Policy that allows scripts from
  the monitor's own origin only and network calls only to the API on `localhost:8080`, plus
  `nosniff`, `DENY` framing and `no-referrer`. The compose file publishes it on `127.0.0.1` only.
- **Dependencies:** `npm audit` is clean (Vite 6, Vitest 4), as of 2026-12-23.

## What's in `code/`

| Path | What it is |
|---|---|
| `monitor/src/components/` | The overview, setup, dashboard and analytics tabs, modals and layout |
| `monitor/src/store/` | The Zustand slices |
| `monitor/src/lib/` | The API clients, simulation helpers, calendar and profiler |
| `monitor/src/styles/` | Design tokens and per-area stylesheets |
| `monitor/Dockerfile`, `monitor/nginx.conf` | The monitor's container |
| `docker-compose.yml` | The card API's stack plus the monitor |
| `start.cmd`, `start.sh` | `docker compose up --build` |

---

**Related:** [Card API](../card-api/README.md) (prerequisite) · [risk-core](../risk-core/README.md) (the card API's prerequisite) · [Card app](../card-app/README.md) (the cardholder's view of the same API)

[Showcase](../README.md) › [Risk engine monitor](README.md) › **How it's built**
