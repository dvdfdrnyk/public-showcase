[Showcase](../README.md) › **Planning**

# Planning

The planning documents behind the projects, laid out as they were in the original monorepo: one
folder per phase in `phases/`. I ran each phase through an agentic, AI-assisted workflow (built on
GSD): it gathers decisions, researches, writes executable plans, has agents carry them out with
atomic commits, then reviews and verifies the result against the phase's goal. These folders are
that workflow's real output. The workflow's own configuration isn't included.

Copies are scrubbed like the code: no people's names, emails, URLs to private systems, account ids
or secrets, and machine-local paths are made repo-relative. Meeting notes, cost and account
records, the separate CISO reviews and session logs are left out. Each phase folder has its own
README with a table of what every file in it is.

## How to read a phase

[Phase 08](phases/08-mobile-app-live-integration/) (the card app's live integration) is the fullest example. Files are named
`<phase>-<plan>-<TYPE>.md`:

| File | What it records |
|---|---|
| `CONTEXT.md`, `DISCUSSION-LOG.md` | The decisions taken before planning, and the questions that settled them |
| `SPEC.md`, `RESEARCH.md`, `PATTERNS.md` | What the phase must deliver, the technical research, and the code patterns to follow |
| `NN-PLAN.md` | One executable plan: tasks, files, acceptance criteria and threat notes |
| `NN-SUMMARY.md` | What executing that plan actually did: commits, deviations, decisions |
| `REVIEW.md`, `REVIEW-FIX.md` | A code review of the phase, and the fixes applied for it |
| `VALIDATION.md`, `VERIFICATION.md` | The test strategy, and a goal-backward check that the phase delivered what it promised |

### Codes you'll see

The workflow names things the same way in every phase, so a plan can point at a decision or a
requirement by its code:

| Code | What it means |
|---|---|
| Phase `06.5`, `5.1`, `5.1a` | A decimal phase was inserted later between two existing ones; a letter is a follow-up to it |
| `D-12` | Decision 12 of the phase, locked in its `CONTEXT.md` before planning; plans cite the decisions they follow |
| `REQ-4`, `SC-2`, `PORT-01` | A requirement or success criterion from the phase's spec or the roadmap; each plan lists the ones it covers, and each summary the ones it completed |
| Wave 1, Wave 2 | Plans in the same wave don't depend on each other and run in parallel. Wave 0 writes the failing ("RED") tests first, before the feature exists |
| `[BLOCKING]`, parity gate | A task the rest of the plan waits on; a parity gate checks that new code gives the same results as the code it replaces |
| Checkpoint, `autonomous: false`, UAT | A step where the workflow stopped for me to verify or decide; UAT is my hands-on acceptance test of the built feature |
| `T-03`, `AR-01` | A threat in the phase's threat model, which mitigations map back to; an accepted risk, a threat knowingly left open with its reason |
| `SR-11`, `G-04`, `GATE-…` | In a security advisory: a security requirement, a guardrail (something never to do), and a decision that must be made before building |

## Card product

The [card app](../card-app/README.md), [card API](../card-api/README.md),
[risk engine monitor](../risk-engine/README.md) and [risk-core](../risk-core/README.md).

Planning pages: [Card app](../card-app/PLANNING.md) · [Card API](../card-api/PLANNING.md) · [Risk engine monitor](../risk-engine/PLANNING.md) · [risk-core](../risk-core/PLANNING.md)

| Phase | Goal |
|---|---|
| [03 Authentication and user management](phases/03-authentication-user-management/) | Accounts, log-in and sessions: the identity layer every later feature depends on |
| [04 Plaid portfolio linking](phases/04-plaid-portfolio-linking/) | Link brokerage accounts and see aggregated holdings: the first proof the product can read a portfolio |
| [05 IBKR custodial accounts](phases/05-ibkr-custodial-accounts/) | Create and track custodial sub-accounts per user, proving the collateral custody path |
| [5.1a Security schema extension](phases/5.1a-security-schema-extension/) | Store the six security fields the eligibility classifier needs |
| [5.1 Collateral eligibility filter](phases/5.1-collateral-eligibility-filter/) | Disqualify ineligible portfolios (multi-leg short options, fixed income, crypto and more) before the risk engine runs |
| [06 Risk engine and credit modeling](phases/06-risk-engine-credit-modeling/) | Assess creditworthiness from portfolio data alone |
| [06.5 LendAPI lending-side integration](phases/06.5-lendapi-lending-side-integration/) | Connect the risk engine to the lending platform, bank of record and card processor |
| [07 Mobile app demo experience](phases/07-mobile-app-demo-experience/) | A convincing phone demo of the full card experience on pre-seeded data |
| [08 Mobile app live integration](phases/08-mobile-app-live-integration/) | Wire the risk engine, Plaid Link and the app into one live vertical slice: connecting a brokerage produces a live verdict |

## B2B API

The [B2B API](../b2b-api/README.md) and its developer dashboard, built on
[risk-core](../risk-core/README.md).

Planning page: [B2B API](../b2b-api/PLANNING.md)

| Phase | Goal |
|---|---|
| [09 Risk engine B2B API](phases/09-risk-engine-b2b-api/) | Sell the risk engine to lenders as a multi-tenant API: three ways in (raw holdings, Plaid Hosted Link, a delegated Plaid token), reports trimmed by tier, API keys, rate limits, a developer dashboard and a WAF gateway. 14 plans, UAT signed off |
| [09.1 B2B report expansion](phases/09.1-b2b-report-expansion/) | Specified, never built: more analytics in the report across free and paid tiers, such as performance ratios, stress tests and liquidity |

## Underwriting system

The [underwriting system](../underwriting-system/README.md).

Planning page: [Underwriting system](../underwriting-system/PLANNING.md)

| Phase | Goal |
|---|---|
| [10 MCA parser](phases/10-mca-parser/) | The functional build of the broker desk: the project skeletons and Postgres schema, the Python parse worker with penny reconciliation, the merchant scrub and fraud signals, lender criteria and matching with the fit score, review and send, offer tracking and the 10 React screens (18 of 19 plans done; the hosting plan stopped at the account sign-in) |
| [10.5 Deterministic scrub completion](phases/10.5-deterministic-scrub-completion/) | Finish the scrub on synthetic data: statement identity fields, obligations and a DSCR proxy, four statistical fraud signals, identity and consistency checks with a discrepancy review that blocks send, and per-lender funding capacity |
| [11 Security and compliance hardening](phases/11-sus-security-compliance-hardening/) | A second AI agent, 23 Street's virtual CISO, reviewed the architecture: 20 security requirements, guardrails and blocking gates for the hardening phase. Scoped, not built |

## Cloud platform

The [cloud platform](../cloud-platform/README.md): the AWS infrastructure as code and the Kubernetes
manifests.

Planning page: [Cloud platform](../cloud-platform/PLANNING.md)

| Phase | Goal |
|---|---|
| [02 Monorepo and infrastructure](phases/02-monorepo-infrastructure/) | The backend skeleton and the AWS platform: the monorepo, the CDK stacks for staging and production, and the AWS Organization's IAM posture (Identity Center with MFA, CDK bootstrap across three accounts, service control policies flipped from audit to enforce, the organization-wide CloudTrail with 7-year Object Lock, code-managed IAM), ending with the first deploy |
| [02.5 Tools OU and TeamSync account](phases/02.5-tools-ou-and-teamsync-account/) | A Tools OU in the organization and a new AWS account inside it for TeamSync's hosting, with Identity Center access |

Phase 01.5 (moving the marketing website onto AWS) left no phase documents beyond a session note,
which stays out.

## Marketing website

The [marketing website](../marketing-website/README.md).

Planning page: [Marketing website](../marketing-website/PLANNING.md)

| Phase | Goal |
|---|---|
| [01 Website polish and launch](phases/01-website-polish-launch/) | Ready the site for launch: the production preset, the waitlist form in the hero and a closing section, a Lambda and Postgres waitlist endpoint (not included in this copy), CSS gradients in place of placeholder images, and the production build with SPA routing |

## TeamSync

[TeamSync](../teamsync/README.md) was its own repository, so its 21 phases live next to its code in
[teamsync/.planning](../teamsync/.planning/README.md), which lists every phase.

| Milestone | What it delivered |
|---|---|
| [v1.0](../teamsync/.planning/README.md#v10-the-self-hostable-team-tracker) (phases 01 to 09) | The self-hostable team tracker: projects and tags, threads, the activity heartbeat, notifications, multi-user auth, nightly automation, markdown import, Docker and an installable app |
| [v2.0](../teamsync/.planning/README.md#v20-github-backed-projects-and-aws-hosting) (phases 10 to 16) | GitHub-backed projects (sign-in, read and write paths, import from a repo) and the AWS hosting: App Runner, SES, secrets and observability |
| [v2.1](../teamsync/.planning/README.md#v21-inbox-modules-wikilinks-and-timeline) (phases 17 to 20) | A GitHub Issues inbox, a module framework, wikilinks with backlinks, and a timeline view |
| [Machine access](../teamsync/.planning/README.md#machine-access) (phase 21) | A read-only machine API with delegated credentials, audit logging and rate limits |


---

[Showcase](../README.md) › **Planning**
