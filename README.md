# public-showcase

Selected projects I built at **23 Street**, a New York fintech that has since wound down, published
with the company owner's permission. Each project folder holds an overview (README), a technical
deep dive on how it's built (PROJECT-DETAILS) and a `code/` folder with the source, sample data and
a one-command start. The **[planning documents](.planning/README.md)** show how each project was
planned, built and verified with my AI-assisted (agentic) workflow, phase by phase.

**David Fedornyak** · [LinkedIn](https://www.linkedin.com/in/davidfedornyak)

![Diagram of how the nine projects fit together: the card app and the risk engine monitor call the card API, the card API and the B2B Underwriting API both build on risk-core, the cloud platform was built to host the card API but the API was never deployed to it, and the marketing website, underwriting system and TeamSync stand alone](docs/overview.svg)

*How the projects connect: the card and the B2B API share one risk engine, and three projects stand alone.*

## Projects

| Project | What it is | Run | Deep dive and planning |
|---|---|---|---|
| [Marketing website](marketing-website/README.md) | The Standard Card site: a three.js card render, measured performance work, hand-written Vite plugins. [Live](https://davidfedornyak-23street-site.vercel.app) | Node | [Technical deep dive](marketing-website/PROJECT-DETAILS.md) · [Planning docs](marketing-website/PLANNING.md) |
| [Underwriting system](underwriting-system/README.md) | A broker desk for merchant cash advance underwriting: statement parsing with penny reconciliation, lender matching, review and send. React, NestJS, Python. [Live](https://davidfedornyak-underwriting-demo.vercel.app) | Node (full stack: Docker) | [Technical deep dive](underwriting-system/PROJECT-DETAILS.md) · [Planning docs](underwriting-system/PLANNING.md) |
| [Card app](card-app/README.md) | The cardholder app: portfolio and credit-line dashboard, card, positions, brokerage linking. Runs on sample data or on the full stack. [Live](https://davidfedornyak-card-demo.vercel.app) | Node or Docker | [Technical deep dive](card-app/PROJECT-DETAILS.md) · [Planning docs](card-app/PLANNING.md) |
| [Card API](card-api/README.md) | The card's backend: brokerage linking, the eligibility gate, the risk verdict pushed over SSE, market simulation. | Docker | [Technical deep dive](card-api/PROJECT-DETAILS.md) · [Planning docs](card-api/PLANNING.md) |
| [Risk engine monitor](risk-engine/README.md) | The dev/ops view: every cardholder's live verdict, plus a tick-by-tick market simulation with VaR three ways, the credit limit and risk alerts. | Docker | [Technical deep dive](risk-engine/PROJECT-DETAILS.md) · [Planning docs](risk-engine/PLANNING.md) |
| [risk-core](risk-core/README.md) | The shared risk and eligibility engine used by the card API and the B2B API: options-strategy classifier, VaR, credit limit. | Node | [Technical deep dive](risk-core/PROJECT-DETAILS.md) · [Planning docs](risk-core/PLANNING.md) |
| [B2B API](b2b-api/README.md) | The B2B Underwriting API for lenders, with a developer dashboard: tiered reports, API keys, rate limits, both Plaid modes and an optional WAF gateway. Finished and tested; never launched. | Docker | [Technical deep dive](b2b-api/PROJECT-DETAILS.md) · [Planning docs](b2b-api/PLANNING.md) |
| [TeamSync](teamsync/README.md) | 23 Street's team visibility dashboard: activity graphs, todos, update threads, a daily digest and GitHub-backed projects. Runs as an access-code demo on fictional data. [Live](https://teamsync.23street.com) | Node | [Technical deep dive](teamsync/PROJECT-DETAILS.md) · [Planning docs](teamsync/.planning/README.md) |
| [Cloud platform](cloud-platform/README.md) | The AWS infrastructure as code (CDK, TypeScript): 16 stacks across three accounts (the website stack served the company's marketing site for a time; the two pipeline stacks were never deployed), from organization guardrails and 7-year audit logs to the VPC, Aurora, EKS and the deploy pipeline, plus the Kubernetes manifests. Synthesizes offline, no AWS account needed. | Node | [Technical deep dive](cloud-platform/PROJECT-DETAILS.md) · [Planning docs](cloud-platform/PLANNING.md) |

## Running the projects

Every project's `code/` folder has two start scripts that run the same commands. Use the one for
your system, from inside that `code/` folder:

| Your system | Run | If it doesn't start |
|---|---|---|
| **Windows** | `.\start.cmd` in PowerShell, `start.cmd` in Command Prompt, or double-click it in File Explorer | Check that the project's requirements (below) are installed |
| **macOS / Linux** | `./start.sh` in Terminal | "Permission denied": run `chmod +x start.sh` once, or run `sh start.sh` instead |

- **Same steps, different shells.** The scripts differ only in shell syntax (`.cmd` for Windows,
  `.sh` for macOS and Linux). Both install the project's dependencies, then start it.
- **Tested on every push.** GitHub Actions runs each project's start script and checks that it
  actually serves: Node projects on Windows, macOS and Linux, Docker projects on Linux (GitHub's
  macOS runners have no Docker).
- **Tests included.** TeamSync ships 3,061 tests, the underwriting system 594, the risk engine
  monitor 270, the card app 527, the B2B API 264, the card API 245, risk-core 58 and the cloud platform 30. The smoke test
  runs them on every push, the API suites against a real Postgres. Each project README says how
  to run them.
- **Requirements are per project.** Each project README lists what to install first (Node.js,
  Docker or Python), the address it opens on, and the plain commands behind the script if you'd
  rather run them yourself.

## About this copy

Each project here is a cleaned copy of the original:
- **New history:** it carries a fresh git history.
- **Nothing private:** no credentials, keys, account identifiers or private service addresses.
- **Demo data:** demos run on sample data.
- **No live calls:** where the original called a service that no longer exists, the README says
  what was changed.
