[Showcase](../README.md) › **Underwriting system**

Overview · [Code](code/) · [How it's built: the technical deep dive](PROJECT-DETAILS.md) · [Planning: the agentic workflow's phase docs](PLANNING.md)

# 23 Street underwriting system

A web app for merchant cash advance (MCA) brokers, called the Standard Underwriting System (SUS in the
planning docs). I built it at 23 Street in June and July 2026: the broker frontend, the API and the statement-parsing
worker.

A broker uploads a merchant's application and three months of bank statements. The system parses
the statements, reconciles each one to the penny, works out the figures a funder looks at, checks
the merchant against every lender's own criteria, and lines up ranked submissions for the broker to
review and send. It never touches funds.

This is an **archived portfolio copy**. 23 Street is no longer operating. The system was built and
tested locally to an internal-testing standard and never went into production. It was built with an
AI-assisted workflow. More detail on the features and the stack is in
[How it's built: the technical deep dive](PROJECT-DETAILS.md).

## Live demo

**Live:** <https://davidfedornyak-underwriting-demo.vercel.app>

The live demo is the frontend on its own, running on built-in sample data. Every merchant, lender
and person in it is fictional. **What it leaves out:** PDF parsing, matching runs and sending need
the full local stack (below). In the demo, an upload only says "Demo copy: nothing was sent", a
send marks the lenders as sent for that session only, and the Re-run matching button is hidden, so
the lender matches shown come from the sample data. The pages are marked `noindex`.

## At a glance

![Diagram of the full local stack: the React frontend uploads statement PDFs to the NestJS API, which queues a parse job in Postgres; the Python worker parses each statement by word geometry, reconciles it to the penny and finds fraud signals, positions and metrics; the API ranks lenders by fit for review and send; the live demo is the frontend alone on sample data](docs/architecture.svg)

## Screenshots

From the full local stack, on sample data:

![A new deal with statements staged for upload](docs/screenshots/01-new-deal-upload.png)

*A new deal for the sample merchant Summit Ridge Cafe LLC, with its three synthetic bank statements and the signed application staged for upload.*

![The parsed deal's headline metrics](docs/screenshots/02-parsed-deal.png)

*The same deal after the worker parsed the statements: true monthly revenue, average daily balance, negative days and NSF count, on sample data.*

![Reconciliation, detected positions and the fraud signal](docs/screenshots/03-reconciliation-and-fraud-signal.png)

*The penny reconciliation for each month (variance 0.00), detected positions, and the fraud signal panel for the sample deal.*

![Lender matching with a per-criterion breakdown](docs/screenshots/04-lender-matching.png)

*Lender matching for the sample deal: sample lenders ranked by fit, with the top lender's per-criterion breakdown (required against actual) and the reasons others don't fit.*

![Review and send with the pre-send gates](docs/screenshots/05-review-and-send-gates.png)

*Review and send with no discrepancies to review: all three pre-send gates pass (signed authorization, no duplicate submission, every discrepancy resolved), and the deal is ready to send to two sample lenders.*

![The offers on a funded deal](docs/screenshots/06-lender-offers.png)

*The Submissions tab of a sample funded deal: the offers that came back from sample lenders, with the lowest-cost offer highlighted and the response timeline.*

## How to demo

Use the sidebar on the left. With the sample data:

1. **Dashboard:** headline stats, the deal status breakdown and recent activity.
2. **Deals:** 12 sample deals covering every status. Filter by status, search by name, sort and
   resize the columns.
3. **Open Northgate Provisions LLC**, the one full sample deal file. It opens as a tab with five
   sections:
   - **Underwriting:** five headline metrics, each with a note on how it is calculated; the monthly
     cash flow chart; the reconciliation table (March and April reconcile, May is off by $1,250.00);
     detected positions; and the fraud signal panel.
   - **Merchant profile:** the editable business and owner record. SSN, date of birth and home
     address stay empty because they are never stored.
   - **Review and send:** lender matching, qualified lenders ranked by fit score and disqualified
     lenders with their reasons. Expand a lender for its per-criterion breakdown (required against
     actual). Then the discrepancy review (approve or disqualify a group), the three pre-send gates,
     and Send.
   - **Submissions:** the offers that came back, with the best offer highlighted, the stipulations
     and the response timeline.
   - **Closing:** the four steps from accepted offer to funded, the stipulation checklist and the
     funding breakdown.

   Other deals open this same sample file, and the deal header says so.
4. **Lenders:** open a lender to see its criteria editor, a sectioned questionnaire that saves a
   new version each time. **New lender** shows the blank form.
5. **Commissions:** the desk ledger of funded deals.
6. **Settings:** team, sending identity, plan and usage, and auto-send.
7. Press **Ctrl+P** (**Cmd+P** on a Mac) on any screen for the quick switcher across deals and
   lenders.

## Tests

594 tests: Vitest for the frontend, Jest unit and end-to-end tests for the API, and pytest for the
worker. The repo's GitHub Actions smoke test runs the frontend tests on Windows, macOS and Linux,
and all three suites on Linux against Postgres. To run them:

- **Frontend**, from `code/frontend`: `npx --yes pnpm@10.7.1 install`, then
  `npx --yes pnpm@10.7.1 exec vitest run`.
- **API unit tests**, from `code/api`: `npx --yes pnpm@10.7.1 install`, then
  `npx --yes pnpm@10.7.1 test` (it generates the Prisma client first).
- **Worker**, from `code/backend` with uv: `uv run pytest`.
- **With the database** (the API's end-to-end tests and the worker's database tests): the steps are
  in the [technical deep dive](PROJECT-DETAILS.md#tech-stack-and-how-each-piece-is-used), under
  "Tests".

## Run it

**Requires** [Node.js](https://nodejs.org) 20 or newer. You don't need to install pnpm: the scripts
fetch a pinned version through `npx`.

From this project's `code/` folder:

| Your system | Run |
|---|---|
| **Windows** | `.\start.cmd` (PowerShell), `start.cmd`, or double-click |
| **macOS / Linux** | `./start.sh` (on "permission denied": `chmod +x start.sh` once, or `sh start.sh`) |

**What the script does:**
- Both scripts go into `code/frontend` and run the same two commands:
  `npx --yes pnpm@10.7.1 install` then `npx --yes pnpm@10.7.1 dev`. You can also type those
  yourself.
- The first run takes a minute or two to install dependencies.
- The app is then served at <http://localhost:5190>, with the same sample data as the live demo.
- Press `Ctrl+C` in the terminal to stop it.

Tested on Windows, macOS and Linux by the repo's GitHub Actions smoke test.

### Optional: the full stack

The full stack adds the database, the API and the parsing worker, so you can upload statements and
watch them parse. It needs [Docker](https://www.docker.com) and is not covered by the start scripts
or the smoke test. The worker image is large (a Java runtime, plus OCR models downloaded at build
time) and needs at least 4 GB of memory.

From `code/`:

```bash
docker compose up --build
```

This starts Postgres on port 5434, the API on 4010, the parse worker, and the frontend on 5190
reading the API, all reachable from this machine only. Once the API is up, create the two sample
sign-in orgs from a second terminal (on Windows PowerShell, type `curl.exe`):

```bash
curl -X POST http://localhost:4010/dev/seed-two-orgs
```

Then open <http://localhost:5190>, pick a sample Admin account on the sign-in screen, and use
**Settings > Populate demo data**: the worker parses the bundled synthetic statements. More
synthetic statements and applications to upload yourself are in `code/backend/tools/demo-statements/`.
The stack runs on its built-in defaults; `code/.env.example` lists the settings you can override
in a `.env` file.

## What's in `code/`

| Path | What it is |
|---|---|
| `frontend/` | The broker app: React, Vite, TypeScript, Tailwind. `src/seed/seedData.ts` holds the sample data |
| `api/` | The NestJS API with Prisma: auth, org tenancy, deals, matching, review and send, tracking |
| `backend/` | The Python parse worker, its tests, and `tools/` (a local PDF-parser dev tool and synthetic statements) |
| `docker-compose.yml` | The full local stack |
| `start.cmd`, `start.sh` | Run the sample-data frontend |
| `frontend/vercel.json` | Hosting config for the live demo: SPA routing, `noindex` header |

Code comments cite decision and plan IDs (such as `D-15` or `Plan 10-08`). They come from the
planning records in [Planning](../.planning/README.md#underwriting-system), phases 10, 10.5 and 11.

[Showcase](../README.md) › **Underwriting system**
