[Showcase](../README.md) › [risk-core](README.md) › **Planning**

[Overview](README.md) · [Code](code/) · [How it's built: the technical deep dive](PROJECT-DETAILS.md) · **Planning**

# risk-core: planning

risk-core was planned, built and verified with my agentic, AI-assisted workflow, one phase at a time. Each phase folder has its own README with the goal, every plan beside its execution summary, and the review and verification records. See [how to read a phase](../.planning/README.md#how-to-read-a-phase) for what each file records.

| Phase | What it planned, and what was built | In the folder |
|---|---|---|
| [5.1 Collateral eligibility filter](../.planning/phases/5.1-collateral-eligibility-filter/) | Disqualify ineligible portfolios (multi-leg short options, fixed income, crypto and more) before the risk engine runs. Its strategy classifier and eligibility gate now live in risk-core. Built. *Shared with Card API.* | 5 plans, 5 with execution summaries |
| [06 Risk engine and credit modeling](../.planning/phases/06-risk-engine-credit-modeling/) | Assess creditworthiness from portfolio data alone. The credit and VaR math that risk-core now holds. Planned, not built as a phase: the engine came from its own codebase and moved into the card API in phase 08. *Shared with Card API and Risk engine monitor.* | 5 plans, 0 with execution summaries |
| [09 Risk engine B2B API](../.planning/phases/09-risk-engine-b2b-api/) | Sell the risk engine to lenders as a multi-tenant API: three ways in (raw holdings, Plaid Hosted Link, a delegated Plaid token), reports trimmed by tier, API keys, rate limits, a developer dashboard and a WAF gateway. Built: 14 plans, UAT signed off. Plan 09-02 extracted risk-core from the card API. *Shared with B2B API.* | 14 plans, 14 with execution summaries |

Every project's phases are in the [planning overview](../.planning/README.md).

---

[Showcase](../README.md) › [risk-core](README.md) › **Planning**
