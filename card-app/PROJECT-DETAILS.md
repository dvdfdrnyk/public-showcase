[Showcase](../README.md) › [Card app](README.md) › **How it's built**

[Overview](README.md) · [Code](code/) · **How it's built** · [Planning: the agentic workflow's phase docs](PLANNING.md)

# Card app: how it's built

## Prerequisites

- **Sample-data mode:** none beyond Node.js. The app carries its own sample data.
- **Full-stack mode:** the [card API](../card-api/PROJECT-DETAILS.md), which builds on
  [risk-core](../risk-core/PROJECT-DETAILS.md). `code/docker-compose.yml` includes the card API's
  compose file (`../card-api/code/docker-compose.yml`) and adds the app, so one command starts all
  of it.

## Features

**Screens** (`src/pages/`)
- **Sign in:** a Face ID animation in four phases (corners, ring, face, checkmark) in sample mode;
  a demo account picker in full-stack mode.
- **Dashboard:** a time-of-day greeting, the portfolio value with a chart from 1D to ALL and the
  credit line drawn over it, the amount available to spend, the LTV, a utilization bar and recent
  activity.
- **Card:** the card render with tap-to-reveal details, card controls, balance, cashback, the
  credit-line history and a manual verdict refresh.
- **Portfolio:** linked accounts, positions sortable by size, gain, ticker or brokerage, an
  allocation view, and linking another brokerage.
- **Pay Card:** the card is the fixed payee, paid only from a linked checking or savings account,
  with the minimum due, the statement balance and the current balance as quick amounts; a payment
  is capped at the lower of the card balance and the account's balance.
- **Transfer** between linked accounts, following bank rules: the card is never a source or a
  destination, bank accounts send to each other, to a brokerage or to a Roth IRA, and a brokerage
  sends only to a bank account. The Roth IRA is linked for transfers only and never counts toward
  the credit line, since retirement accounts can't be pledged. Amounts are checked against the
  balance and limited to two decimal places.
- **Settings:** sign-out, and a Developer section with the sample data source and the card's
  utilization preset (Sample statement, or Low 10%, Moderate 30%, High 50%, Near limit 90% of the
  credit line).

**Working against the API** (`src/lib/`)
- `useVerdict` reads the cardholder's verdict and subscribes to the API's server-sent-events
  stream, so a new verdict (after a connect or a refresh) shows without a reload. It uses
  `fetch-event-source` because the browser's `EventSource` can't send an `Authorization` header,
  and the token must never ride in a URL.
- `SimStreamContext` keeps one poll and one SSE connection for the live market simulation, shared
  by the chart and the headline figures, so the credit line moves as simulated prices change.
- `usePortfolioData` derives every figure on screen (totals, credit line, LTV, utilization,
  positions, chart series) in one place. Live API values take precedence; sample data fills in
  where there is no API. An unconnected cardholder sees a clean slate, not sample numbers.
- `cardScenario` is one pure function that builds every card figure from the chosen preset and the
  current credit line: the balance, statements, pending and posted charges, the statement payment,
  minimum due, due date, the credit-line history, and this cycle's cashback (on the charges posted
  since the statement close). It works in whole cents, so the figures always reconcile.
  `usePortfolioData` reruns it whenever the line moves, so a percentage preset's utilization holds
  as brokerages are linked (the sample statement keeps its fixed balance). The API supplies the
  credit line, never the spending, so this applies in both modes. Its arithmetic is covered by 527
  Vitest unit tests (`npm test`).
- `PlaidConnect` (`src/components/`) runs the link flow: link token, the Plaid sheet, then the token exchange.

**Two modes, one codebase** (`src/lib/appMode.ts`): `VITE_DATA_MODE=live` builds against the API;
anything else builds sample mode, which never sets a token, so no data hook ever calls out. A build
without the variable can't reach an API by accident.

**Design system:** dark only, with seven neutrals as CSS variables (greys plus a warm ivory and stone) (`src/index.css`) and no
pure white or black; sharp corners; serif display type for numbers and brand moments and Inter for
labels. Numbers roll digit by digit when they change (`ScrollNumber`, GSAP), and pages move with
Framer Motion.

## Tech stack and how each piece is used

| Piece | Use |
|---|---|
| React 18, TypeScript, Vite 6 | The app and its build; Vite reads the data mode at build time |
| Tailwind CSS 3, CSS variables | Styling, driven by the brand palette in `src/index.css` |
| shadcn/ui (Radix primitives) | Accessible dialogs, toasts, tooltips and form controls |
| Recharts | The portfolio chart with the credit-line overlay |
| Framer Motion, GSAP | Page transitions, the Face ID sequence and the rolling numbers |
| TanStack Query | Verdict, holdings and simulation-state fetching with cache invalidation |
| fetch-event-source | SSE with an `Authorization` header |
| React Router 7 | Client-side routes |
| Fontsource | Self-hosted fonts, so the app makes no third-party requests |
| nginx (full-stack mode) | Serves the built app in its container |

## Sample data

- **v1:** about two years of daily closing prices for 15 stocks across three brokerages
  (`src/lib/portfolio-history.csv`).
- **v2:** the output of the risk engine's credit-line simulation, with collateral, credit and VaR per
  day (`src/lib/portfolio-history-v2.csv`).
- Card activity and statements come from `src/lib/cardScenario.ts`; the cardholder and the
  brokerage accounts are mock data in `src/lib/mockData.ts` and `src/lib/userProfile.ts`.

## What's different in this copy

- **Sample-data mode** is new. The original's later versions needed the API for any numbers; this
  copy restores the earlier pure-mock behavior behind a build flag, using the same code.
- **Plaid:** the original loaded Plaid Link from Plaid's servers. Here the mock Plaid sheet stands
  in for it in both modes and is labelled as a mockup. In full-stack mode the API's link and
  exchange calls still run, against the card API's local Plaid stand-in.
- **Fonts** are self-hosted (the original loaded two from Google Fonts), and pages are marked
  `noindex`.
- The cardholder shown is the author (David Fedornyak) on sample figures, and every screen carries an archived-copy notice.

## Security model

The app holds no secrets of its own. What it does with tokens, and why, by mode:

- **Sample-data mode** (the default build) never sets a token and makes no API calls. A token left
  in the browser by an earlier full-stack session is ignored. The sample build contains no token
  value at all; only the name of the browser-storage key the full-stack picker uses.
- **Full-stack mode** signs in with the card API's demo tokens (`demo-token-<cardholder>`). They
  are published local demo values, not credentials, and the API refuses them in production (see
  the card API's [Security model](../card-api/PROJECT-DETAILS.md#security-model)). The account
  picker derives the token from the demo user id and keeps it in `localStorage`, so a reload stays
  signed in; sign-out clears it. Keeping a bearer token in `localStorage` is a local-demo
  convenience: a real app would use a short-lived session from an identity provider instead.
- **The token only travels in the Authorization header**, never in a URL. The event stream uses
  `fetch-event-source` for that reason.
- **What a token can do is decided by the API, not the app.** A cardholder token reads only that
  cardholder's own data; the reason codes behind a denial never reach the app, which shows one
  generic message.
- **Rendering:** every API and sample value is rendered through React, which escapes it. The one
  `dangerouslySetInnerHTML` (the chart kit's color variables, `components/ui/chart.tsx`) is built
  from the app's own constants, never from data.
- **The container** (`frontend/nginx.conf`) sends a Content Security Policy that allows scripts
  from the app's own origin only and network calls only to the API on `localhost:8080`, plus
  `nosniff`, `DENY` framing and `no-referrer`. The compose file publishes it on `127.0.0.1` only,
  and the Vite dev server listens on localhost unless you pass `--host`.

## What's in `code/`

| Path | What it is |
|---|---|
| `frontend/src/pages/` | The screens |
| `frontend/src/components/` | The chart, the connect flow and the mock Plaid sheet, the status and tab bars, UI primitives |
| `frontend/src/lib/` | Data hooks, the API client config, the mode switch, the sample data, and the card scenario with its tests |
| `frontend/Dockerfile`, `frontend/nginx.conf` | The full-stack build of the app |
| `frontend/vercel.json` | Hosting config for the sample-data demo |
| `docker-compose.yml` | The full stack: the card API's stack plus the app |
| `start.cmd`, `start.sh` | `docker compose up --build` |

---

**Related:** [Card API](../card-api/README.md) (prerequisite for the full stack) · [risk-core](../risk-core/README.md) (the card API's prerequisite) · [Risk engine monitor](../risk-engine/README.md) (the dev/ops view of the same API)

[Showcase](../README.md) › [Card app](README.md) › **How it's built**
