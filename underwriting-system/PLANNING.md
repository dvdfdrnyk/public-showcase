[Showcase](../README.md) › [Underwriting system](README.md) › **Planning**

[Overview](README.md) · [Code](code/) · [How it's built: the technical deep dive](PROJECT-DETAILS.md) · **Planning**

# Underwriting system: planning

The underwriting system was planned, built and verified with my agentic, AI-assisted workflow, one phase at a time. Each phase folder has its own README with the goal, every plan beside its execution summary, and the review and verification records. See [how to read a phase](../.planning/README.md#how-to-read-a-phase) for what each file records.

| Phase | What it planned, and what was built | In the folder |
|---|---|---|
| [10 MCA parser](../.planning/phases/10-mca-parser/) | The functional build of the broker desk: the project skeletons and Postgres schema, the Python parse worker with penny reconciliation, the merchant scrub and fraud signals, lender criteria and matching with the fit score, review and send, offer tracking and the 10 React screens. Partly built (18 of 19 plans): the hosting plan stopped at the account sign-in. | 19 plans, 18 with execution summaries |
| [10.5 Deterministic scrub completion](../.planning/phases/10.5-deterministic-scrub-completion/) | Finish the scrub on synthetic data: statement identity fields, obligations and a DSCR proxy, four statistical fraud signals, identity and consistency checks with a discrepancy review that blocks send, and per-lender funding capacity. Built. | 9 plans, 9 with execution summaries |
| [11 Security and compliance hardening](../.planning/phases/11-sus-security-compliance-hardening/) | A second AI agent, 23 Street's virtual CISO, reviewed the architecture: 20 security requirements, guardrails and blocking gates for the hardening phase. Scoped, not built. | no plans |

Every project's phases are in the [planning overview](../.planning/README.md).

---

[Showcase](../README.md) › [Underwriting system](README.md) › **Planning**
