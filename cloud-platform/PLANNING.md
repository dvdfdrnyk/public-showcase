[Showcase](../README.md) › [Cloud platform](README.md) › **Planning**

[Overview](README.md) · [Code](code/) · [How it's built: the technical deep dive](PROJECT-DETAILS.md) · **Planning**

# Cloud platform: planning

The cloud platform was planned, built and verified with my agentic, AI-assisted workflow, one phase at a time. Each phase folder has its own README with the goal, every plan beside its execution summary, and the review and verification records. See [how to read a phase](../.planning/README.md#how-to-read-a-phase) for what each file records.

| Phase | What it planned, and what was built | In the folder |
|---|---|---|
| [02 Monorepo and infrastructure](../.planning/phases/02-monorepo-infrastructure/) | The backend skeleton and the AWS platform: the monorepo, the CDK stacks for staging and production, and the AWS Organization's IAM posture (Identity Center with MFA, CDK bootstrap across three accounts, service control policies flipped from audit to enforce, the organization-wide CloudTrail with 7-year Object Lock, code-managed IAM), ending with the first deploy. Built. | 10 plans, 10 with execution summaries |
| [02.5 Tools OU and TeamSync account](../.planning/phases/02.5-tools-ou-and-teamsync-account/) | A Tools OU in the organization and a new AWS account inside it for TeamSync's hosting, with Identity Center access. Built, from a phase intent file. | No numbered plans in this phase |

Phase 01.5, moving the [marketing website](../marketing-website/README.md) onto AWS (the website stack), left no phase documents: its only file was a session note, which isn't included here.

Every project's phases are in the [planning overview](../.planning/README.md).

---

[Showcase](../README.md) › [Cloud platform](README.md) › **Planning**
