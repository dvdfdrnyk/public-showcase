[Showcase](../README.md) › [risk-core](README.md) › **How it's built**

[Overview](README.md) · [Code](code/) · **How it's built** · [Planning: the agentic workflow's phase docs](PLANNING.md)

# risk-core: how it's built

## What it does

risk-core answers three questions about a portfolio of securities:

1. **Can these holdings back a credit line?** The eligibility gate.
2. **How risky is the portfolio?** Value at Risk, volatility and concentration.
3. **How much credit does it support?** The blended loan-to-value (LTV) credit limit.

It is pure computation: no I/O, no database, no network, and no runtime dependencies. Its inputs
are Plaid-shaped holdings, securities and accounts, or plain positions with market values and
returns. That keeps it easy to test and lets each service that uses it bring its own data.

## Features

**Eligibility** (`src/eligibility/`)
- **Options-strategy classifier** (`strategy-classifier.ts`): groups a brokerage's option and stock
  legs into the strategies they form, matched within each account and underlying, longest pattern
  first. It has reason codes for 33 strategies and detects 9 of them today: long and short iron
  condors, long straddles, covered calls and covered puts, and single legs (long calls and puts,
  short puts, naked short calls). The other patterns, such as spreads, strangles, butterflies and
  boxes, have their codes and severities ready for the classifier to add.
- **Eligibility gate** (`eligibility-gate.ts`): turns the classified positions and strategies into
  an outcome. Each finding carries a reason code with a severity: `hard_reject` (the portfolio is
  denied), `soft_demote` (it falls back to the unsecured tier) or `position_drop` (that position
  is left out of the collateral). The most severe finding wins across every account.
- **Ineligible securities** (`strategy-classifier.ts`, `eligibility-gate.ts`): fixed income,
  crypto, foreign listings and derivatives other than options are dropped from the collateral,
  each with its own reason code: `fixed_income`, `crypto`, `foreign_iso_currency` (a non-USD
  currency) or `foreign_mic` (a non-US exchange), and `derivative_unknown_form`.
- **Reason codes** (`reason-codes.ts`): one registry of codes and severities, shared by the gate,
  the services' logs and the dev/ops monitor. The cardholder app never shows them: it shows one
  generic message.

**Risk compute** (`src/compute/`)
- **Value at Risk** (`var.ts`): parametric, Monte Carlo and historical VaR at 90% to 99.9%,
  expected shortfall, and a 10-day haircut derived from the parametric figure.
- **Concentration** (`concentration.ts`): the Herfindahl index, effective number of positions,
  largest weight and each position's component VaR.
- **Credit limit** (`credit.ts`): the blended LTV pipeline. Each position's LTV comes from its
  volatility tier minus a concentration penalty, weighted by its share of the portfolio. The blend
  is capped by a ceiling set by the portfolio's size (30% under $100,000, rising in steps to 65%),
  then scaled by the previous day's utilization. The limit is the effective collateral (haircut equity plus cash) times that LTV.
- **One entry point** (`run.ts`): `runRiskCompute` runs all of the above for a portfolio and
  returns every figure the services need.

**Math** (`src/math/`): correlation matrices from overlapping return series (with an
equicorrelation fallback), statistics, volatility, and a seedable random-number generator so that
Monte Carlo runs and tests are reproducible.

## Who uses it

| Consumer | How |
|---|---|
| [Card API](../card-api/PROJECT-DETAILS.md) | Imported in 16 files. A thin NestJS service wraps `runRiskCompute` for the verdict, the eligibility orchestrator runs the classifier and gate on every refresh, and the market simulation, backtests and monitor analytics reuse the math helpers |
| [B2B Underwriting API](../b2b-api/PROJECT-DETAILS.md) | Its eligibility adapter maps partner requests to Plaid-shaped holdings and runs the classifier and gate; its risk input adapter and report analytics run the compute |

The package is `@23-street/risk-core`. In the original monorepo it was linked into both services
through a pnpm workspace. In this copy each service depends on it with an npm `file:` dependency pointing at
this folder, and each service's Docker build compiles it first.

## Tech stack and how each piece is used

| Piece | Use |
|---|---|
| TypeScript 5 (strict) | All source; compiled to CommonJS with type declarations in `dist/` |
| Jest with ts-jest | 58 tests across the classifier, the gate, correlation and statistics |
| Plaid types (compile time only) | The classifier takes Plaid's `Holding`, `Security` and `AccountBase` shapes, so services pass Plaid data straight in |
| ts-node | Runs the sample-portfolio demo without a build step |

## Security model

risk-core has almost no attack surface by design, and its security rests on the services that call
it:

- **No I/O.** It reads no files, environment variables or network, holds no secrets or tokens, and
  logs nothing. It has no runtime dependencies; the Plaid package is used for its types at compile
  time only.
- **Inputs are trusted by contract.** It takes holdings, positions and parameters as plain data and
  does not authenticate or authorize anything. The card API and the B2B API decide whose data
  reaches it and validate request bodies before they do.
- **No code from data.** There is no `eval`, no dynamic `Function`, and no regular expression built
  from input, so a crafted ticker or position cannot run code or stall a pattern match.
- **The random-number generator is for simulation, not secrecy.** It is seedable so Monte Carlo
  runs and tests are reproducible; nothing uses it for keys, tokens or ids.
- **Dependencies:** `npm audit` reports no known vulnerabilities at any level (as of 2026-12-23).

## What's in `code/`

| Path | What it is |
|---|---|
| `src/index.ts` | The public API: compute, eligibility and their types |
| `src/compute/` | VaR, concentration, the credit limit and `runRiskCompute` |
| `src/eligibility/` | The strategy classifier, the gate, reason codes and the test fixtures |
| `src/math/` | Correlation, statistics, volatility and the seeded random-number generator |
| `examples/sample-portfolios.ts` | The demo the start scripts run |
| `start.cmd`, `start.sh` | Install, test and run the demo |

---

**Related:** [Card API](../card-api/README.md) (uses it) · [B2B API](../b2b-api/README.md) (uses it)

[Showcase](../README.md) › [risk-core](README.md) › **How it's built**
