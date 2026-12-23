[Showcase](../../../README.md) › [Card API](../../../card-api/README.md) › [Planning](../../../card-api/PLANNING.md) › **Phase 05: IBKR custodial accounts**

# Phase 05: IBKR custodial accounts

**Goal:** Create and track custodial sub-accounts per user, proving the collateral custody path.

**Back to planning for:** [Card API](../../../card-api/PLANNING.md)

**In this folder:** 4 plans, 0 with execution summaries. See [how to read a phase](../../README.md#how-to-read-a-phase) for what each file type records.

## Plans

| # | What it covers | Plan | Summary |
|---|---|---|---|
| 01 | Build the Prisma schema, IBKR authentication service, Web API service, and KYC data collection endpoint -- the foundational data layer and core IBKR integrat... | [Plan](05-01-PLAN.md) | - |
| 02 | Build the IbkrController REST endpoints (POST, GET, GET status-poll), the IbkrService facade with demo/real routing, and the EventBridge Scheduler + Lambda f... | [Plan](05-02-PLAN.md) | - |
| 03 | Provision the EC2 TWS Gateway via CDK and implement the IbkrTwsService for TWS socket connectivity validation (startup health check + hourly heartbeat). | [Plan](05-03-PLAN.md) | - |
| 04 | Add paper trading integration tests covering all 4 D-23 scenarios and enforce D-24 coverage thresholds (80% lines, 70% branches) in Jest configuration. | [Plan](05-04-PLAN.md) | - |

## Phase documents

| File | What it is |
|---|---|
| [05-CONTEXT.md](05-CONTEXT.md) | The decisions locked in before planning |
| [05-RESEARCH.md](05-RESEARCH.md) | Technical research for the phase |
| [05-UI-SPEC.md](05-UI-SPEC.md) | Phase 5: UI Design Contract |
| [05-VALIDATION.md](05-VALIDATION.md) | The test strategy: how each requirement gets checked |
| [EC2-TWS-PRIMER.md](EC2-TWS-PRIMER.md) | EC2 TWS Gateway: Decision Primer |

---

[Showcase](../../../README.md) › [Card API](../../../card-api/README.md) › [Planning](../../../card-api/PLANNING.md) › **Phase 05: IBKR custodial accounts**
