[Showcase](../../../README.md) › [Card API](../../../card-api/README.md) › [Planning](../../../card-api/PLANNING.md) › **Phase 04: Plaid portfolio linking**

# Phase 04: Plaid portfolio linking

**Goal:** Link brokerage accounts and see aggregated holdings: the first proof the product can read a portfolio.

**Back to planning for:** [Card API](../../../card-api/PLANNING.md)

**In this folder:** 4 plans, 0 with execution summaries. See [how to read a phase](../../README.md#how-to-read-a-phase) for what each file type records.

## Plans

| # | What it covers | Plan | Summary |
|---|---|---|---|
| 01 | Create the data foundation for Portfolio Linking: Prisma schema with 4 new models, PlaidClientFactory for SDK initialization, PlaidSecretsService for access ... | [Plan](04-01-PLAN.md) | - |
| 02 | Implement PortfolioService and PortfolioController -- the core application logic for Plaid Link token creation, public token exchange, holdings retrieval, ac... | [Plan](04-02-PLAN.md) | - |
| 03 | Implement the Plaid webhook pipeline: signature verification guard, webhook controller (excluded from JWT auth), and handlers for INVESTMENTS_DEFAULT_UPDATE,... | [Plan](04-03-PLAN.md) | - |
| 04 | Complete the Phase 4 delivery: scheduled refresh Lambda, CDK infrastructure stack, Plaid Link test harness, and D-37 integration tests. | [Plan](04-04-PLAN.md) | - |

## Phase documents

| File | What it is |
|---|---|
| [04-CONTEXT.md](04-CONTEXT.md) | The decisions locked in before planning |
| [04-RESEARCH.md](04-RESEARCH.md) | Technical research for the phase |
| [04-VALIDATION.md](04-VALIDATION.md) | The test strategy: how each requirement gets checked |

---

[Showcase](../../../README.md) › [Card API](../../../card-api/README.md) › [Planning](../../../card-api/PLANNING.md) › **Phase 04: Plaid portfolio linking**
