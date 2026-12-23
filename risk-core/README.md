[Showcase](../README.md) › **risk-core**

Overview · [Code](code/) · [How it's built: the technical deep dive](PROJECT-DETAILS.md) · [Planning: the agentic workflow's phase docs](PLANNING.md)

# risk-core

The shared risk and eligibility engine behind the Standard Card, 23 Street's portfolio-backed credit
card. It is a pure TypeScript library with no runtime dependencies. Given a portfolio, it decides
whether the holdings can back a credit line, measures the portfolio's risk, and sets the credit
limit.

It was extracted from the card API so that two services could run the same engine:

| Used by | What it uses |
|---|---|
| [Card API](../card-api/README.md) | The full risk compute, the credit limit and the eligibility gate, behind every cardholder's verdict |
| [B2B Underwriting API](../b2b-api/README.md) | The eligibility gate, the risk compute and the report analytics |

Both build against this folder, so it is a prerequisite for them. It has no live demo: it is a
library, shown here by its tests and a sample-portfolio demo.

## At a glance

![Diagram of risk-core's four steps: holdings from the card API or the B2B API go through the strategy classifier, the eligibility gate (a portfolio that is not eligible stops there), the risk compute and the credit limit, and the figures go back to each caller](docs/architecture.svg)

## How to demo

Run the start script (below). It runs the 58 tests, then a demo on sample portfolios that prints:

- **Eligibility:** three portfolios through the options-strategy classifier and the eligibility
  gate. Plain shares pass, a covered call passes with the option leg dropped, and a naked short
  call is rejected.
- **Risk and credit:** a five-stock portfolio through the full compute: annual volatility,
  one-day 99% Value at Risk three ways (parametric, Monte Carlo, historical), the 10-day haircut,
  the blended loan-to-value ratio and the resulting credit limit.

To try your own numbers, edit the portfolio in `code/examples/sample-portfolios.ts` and run
`npm run demo` again.

## Tests

58 Jest tests in 4 files, next to the code (`*.spec.ts`):
- **Strategy classifier:** each options strategy it recognizes, account scoping, and adversarial
  leg combinations, on Plaid-shaped fixtures (`src/eligibility/test-fixtures.ts`).
- **Eligibility gate:** severities, precedence across accounts and the reason codes.
- **Correlation and statistics:** matrix construction, the equicorrelation fallback and the
  numerical helpers.

`npm test` runs them, and so does the start script. GitHub Actions runs them on Windows, macOS and
Linux on every push.

## Run it

**Requires** [Node.js](https://nodejs.org) 20 or newer.

From this project's `code/` folder:

| Your system | Run |
|---|---|
| **Windows** | `.\start.cmd` in PowerShell, `start.cmd` in Command Prompt, or double-click `start.cmd` |
| **macOS / Linux** | `./start.sh` (if you see "permission denied", run `chmod +x start.sh` once, or use `sh start.sh`) |

**What the script does:**
- Both scripts run `npm install`, then `npm start`, which runs the tests (`npm test`) and the demo
  (`npm run demo`). You can also type those yourself.
- `npm run build` compiles the library to `dist/`. The card API's and B2B API's Docker builds do
  this for you.

Tested on Windows, macOS and Linux by the repo's GitHub Actions smoke test.

---

**Related:** [Card API](../card-api/README.md) (uses it) · [B2B API](../b2b-api/README.md) (uses it)

[Showcase](../README.md) › **risk-core**
