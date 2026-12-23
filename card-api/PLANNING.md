[Showcase](../README.md) › [Card API](README.md) › **Planning**

[Overview](README.md) · [Code](code/) · [How it's built: the technical deep dive](PROJECT-DETAILS.md) · **Planning**

# Card API: planning

The card API was planned, built and verified with my agentic, AI-assisted workflow, one phase at a time. Each phase folder has its own README with the goal, every plan beside its execution summary, and the review and verification records. See [how to read a phase](../.planning/README.md#how-to-read-a-phase) for what each file records.

| Phase | What it planned, and what was built | In the folder |
|---|---|---|
| [03 Authentication and user management](../.planning/phases/03-authentication-user-management/) | Accounts, log-in and sessions: the identity layer every later feature depends on. Planned, not built. | 3 plans, 0 with execution summaries |
| [04 Plaid portfolio linking](../.planning/phases/04-plaid-portfolio-linking/) | Link brokerage accounts and see aggregated holdings: the first proof the product can read a portfolio. Built outside its plans, with no execution summaries: the card API's portfolio module. | 4 plans, 0 with execution summaries |
| [05 IBKR custodial accounts](../.planning/phases/05-ibkr-custodial-accounts/) | Create and track custodial sub-accounts per user, proving the collateral custody path. Planned, not built. | 4 plans, 0 with execution summaries |
| [5.1a Security schema extension](../.planning/phases/5.1a-security-schema-extension/) | Store the six security fields the eligibility classifier needs. Built. | 1 plan, 1 with an execution summary |
| [5.1 Collateral eligibility filter](../.planning/phases/5.1-collateral-eligibility-filter/) | Disqualify ineligible portfolios (multi-leg short options, fixed income, crypto and more) before the risk engine runs. Built. *Shared with risk-core.* | 5 plans, 5 with execution summaries |
| [06 Risk engine and credit modeling](../.planning/phases/06-risk-engine-credit-modeling/) | Assess creditworthiness from portfolio data alone. Planned, not built as a phase: the engine came from its own codebase and moved into the card API in phase 08. *Shared with Risk engine monitor and risk-core.* | 5 plans, 0 with execution summaries |
| [06.5 LendAPI lending-side integration](../.planning/phases/06.5-lendapi-lending-side-integration/) | Connect the risk engine to the lending platform, bank of record and card processor. Planned, not built. | No numbered plans in this phase |
| [08 Mobile app live integration](../.planning/phases/08-mobile-app-live-integration/) | Wire the risk engine, Plaid Link and the app into one live vertical slice: connecting a brokerage produces a live verdict. Built. *Shared with Card app and Risk engine monitor.* | 12 plans, 12 with execution summaries |

Every project's phases are in the [planning overview](../.planning/README.md).

---

[Showcase](../README.md) › [Card API](README.md) › **Planning**
