[Showcase](../README.md) › [Underwriting system](README.md) › **How it's built**

[Overview](README.md) · [Code](code/) · **How it's built** · [Planning: the agentic workflow's phase docs](PLANNING.md)

# Underwriting system: how it's built

The Standard Underwriting System is an underwriting and placement desk for merchant cash advance
(MCA) brokers. I built all three parts: the broker frontend, the API and the parse worker. This page
lists what it does and how the pieces fit together.

## Features

**Deals and the deal file**
- A deal list with status filters, search, and sortable, resizable columns.
- Open deals sit in a tab strip. Each deal file has five sections: merchant profile, underwriting,
  review and send, submissions, and closing. Every deal and section has its own URL, so links can
  be bookmarked and the browser's back button works.
- A quick switcher (Ctrl+P or Cmd+P) opens any deal or lender from any screen.

**Statement parsing and underwriting**
- Each bank statement PDF is classified (digital or scanned), parsed locally, normalized into a
  validated statement, reconciled, and scored. No cloud service or external model is involved.
- **Reconciliation to the penny.** A month passes only when opening balance plus credits minus
  debits equals the stated closing balance within $0.01. The parser exposes no confidence score, so
  this arithmetic check is the trust gate. Every result carries its inputs, so a reviewer can see
  how the closing figure was reached.
- **Tables rebuilt from word geometry.** Statement layouts differ by bank, so the parser doesn't
  hardcode columns: it learns each statement's column bands from where its words sit on the page
  (`code/backend/app/parsing/normalize.py`). The per-word path is what made reconciliation hold: on
  a sanitized 20-page test statement, the table-extraction path came out 25% off, and the per-word
  path reconciled to $0.00 (the note at `normalize.py:1818`).
- **Tested against degraded scans.** For the scanned-statement (OCR) path, the original corpus also
  held each synthetic statement degraded to scans from 50 to 150 dpi, checked against that
  statement's transaction-level ground truth. A script generated those scans, degraded with
  rotation, blur, speckle and JPEG artifacts. Neither the scans nor the script is in this copy;
  the scans were left out to keep it small (`code/backend/tools/README.md`).
- **Underwriting metrics:** true monthly revenue (qualifying deposits only), average daily balance,
  negative days, NSF count and deposits per month, each with its calculation shown.
- **Existing MCA positions** are detected by fingerprint, never by amount: first the ACH Company ID
  on the debit, then a fuzzy match on the funder's name. The debit cadence (daily or weekly) is then
  read from the matched debits, and amount is used only to estimate the payment.
- **Fraud signals** are named flags, not a score: PDF metadata showing an edit after the statement
  date, font inconsistencies, a missing month, a reconciliation break, Benford's-law deviation,
  template reuse across statements, rounding anomalies and impossible balance sequences.

**Application parsing and PII**
- Uploading the signed application fills in the merchant record: business identity and owners.
- SSN, date of birth and home address are shown for the upload session only and never stored.

**Lender matching**
- A two-stage engine runs each active lender's current criteria against one consolidated merchant
  profile.
- **Knockouts** are hard gates, each with a plain-English reason: minimum revenue, time in business,
  FICO floor, restricted industries and states, maximum existing positions, negative days, NSF
  tolerance, minimum average daily balance and advance size.
- **Fit score:** lenders that pass get a deterministic 0 to 100 score across five axes, plus a bonus
  for the broker's relationship tier with that lender. The same inputs always give the same score.
- Every lender, qualified or not, gets a per-criterion breakdown of required against actual.
- A per-lender supportable advance, and a duplicate guard that locks a lender the merchant was
  already sent to within the resubmission window.

**Review, send and tracking**
- Discrepancy review: the application is cross-checked against the statements (holder name and
  address, EIN, bank account, period coverage, application freshness) and the fraud flags are added.
  Findings are grouped by severity and can be approved or disqualified as a group.
- Three pre-send gates (signed consent, duplicate guard, every discrepancy resolved), checked again
  on the server at send time.
- Send records the submission. No real lender is contacted: in the demo build, sending generates
  sample offers so the deal flows on to tracking.
- Offer tracking with the best offer highlighted (lowest factor rate), stipulations and a response
  timeline, then closing and funding steps.

**Lenders, team and tenancy**
- Lender criteria are a sectioned questionnaire. Each save writes a new version; earlier versions
  are kept and never changed.
- Admin and rep roles. Each brokerage is its own org, and an account in one org sees none of
  another org's data.

**Stubs, stated plainly:** closing and funding run in the browser only (there is no closing
endpoint), commission amounts read "Pending" (there is no commission-rate model), and uploading a
lender's criteria sheet does not fill in the criteria.

## Tech stack and how each piece is used

| Piece | Stack | What it does |
|---|---|---|
| **Frontend** (`code/frontend`) | React 18, TypeScript, Vite 6, Tailwind CSS, shadcn/ui on Radix, TanStack Query, React Router, React Hook Form with Zod, Sonner (charts drawn by hand) | The broker app. One switch, `VITE_SUS_DATA_SOURCE`, picks the data source: `live` reads the API; anything else reads the sample data in `src/seed/seedData.ts`, which has the same shapes as the API responses. Live updates arrive over server-sent events. Fonts are self-hosted. Two lint scripts enforce the copy rules and the design tokens. |
| **API** (`code/api`) | NestJS 11, Prisma 7 with the Postgres adapter, JWT auth with bcrypt, class-validator, Helmet, Pino | Auth and roles, org tenancy, deal intake and file uploads, the matching engine, discrepancy review, review and send (it assembles the submission package, with a hand-written PDF cover sheet), offer tracking, analytics and usage metering. Prisma owns the database schema and migrations. |
| **Parse worker** (`code/backend`) | Python 3.11, uv, opendataloader-pdf (Java core), pdfplumber, Pydantic, SQLAlchemy 2 with psycopg, rapidfuzz, ReportLab | Claims parse jobs from the database, then classifies, parses, normalizes, reconciles and scores each statement: metrics, obligations, positions, fraud flags and capacity, plus an underwriting summary sheet PDF. Each parse runs in a fresh subprocess, and a failure ladder routes a file that won't parse or reconcile to Needs Attention, with manual entry offered. OCR for scanned files (docling and EasyOCR) is off by default. |
| **Database** | PostgreSQL 16 | The system's data, and also the channel between the API and the worker: the API writes parse jobs, the worker claims them. No message queue is needed. |
| **Local stack** (`code/docker-compose.yml`) | Docker Compose, nginx | Brings up the database, API, worker and frontend together. |
| **Dev tools** (`code/backend/tools`) | Python | A local web tool that runs the full parse and scoring pipeline on one PDF with no database or API, plus generators for the synthetic demo statements and applications. |

**Tests:** Vitest for the frontend; Jest unit and end-to-end tests for the API (the end-to-end tests
need the database); pytest for the worker. The repo's GitHub Actions smoke test runs the frontend
tests on Windows, macOS and Linux, and all three suites on Linux against Postgres. To run them:

- **Frontend**, from `code/frontend`: `npx --yes pnpm@10.7.1 install`, then
  `npx --yes pnpm@10.7.1 exec vitest run`.
- **API unit tests**, from `code/api`: `npx --yes pnpm@10.7.1 install`, then
  `npx --yes pnpm@10.7.1 test` (it generates the Prisma client first).
- **Worker**, from `code/backend` with uv: `uv run pytest`.
- **With the database:** start it with `docker compose up -d sus-db` from `code/`, set
  `SUS_DATABASE_URL` to `postgresql://sus:sus@localhost:5434/sus`, apply the migrations from
  `code/api` with `npx --yes pnpm@10.7.1 exec prisma migrate deploy`, then run
  `npx --yes pnpm@10.7.1 test:e2e` there and `uv run pytest` in `code/backend` again (without the
  variable, the worker's database tests are skipped). One API test runs the worker's application
  parser, so run the worker's tests once before the API's end-to-end tests. The real-parser tests
  need Java and the OCR server, so they are opt-in with `-m integration`.

**Sample data:** everything in this copy is synthetic. The sample merchants, lenders and people are
fictional, the demo statements are generated by code in `backend/tools/` (the corpus statements
came from a generator not in this copy), and the numbers reconcile.

## Security model

**What runs where.** The live demo is the frontend alone in seed mode: it reads the sample data
bundled into the page, makes no network calls, and has no account, server or database behind it.
Everything below applies to the full local stack (`docker compose`), which was built to an
internal-testing standard and never ran in production. All data in this copy is synthetic, and
statements are generated by code (the corpus statements by a generator not in this copy): the synthetic-data rule (SR-11) from the phase 11 security
requirements was followed from the start.

**Deliberate choices**
- **Local only.** Compose publishes the database, the API and the frontend on 127.0.0.1, so
  nothing is reachable from the local network. The database keeps a local default password
  (override it with `SUS_DB_PASSWORD`), and the API's seed and demo routes (`/dev/*`, `/demo/*`,
  `/worker/*`) are on for the local demo. Those routes do not exist in a production build.
- **Auth.** Email and password with bcrypt, then a 12-hour HS256 JWT sent in the Authorization
  header, never a cookie, so there is no CSRF surface and CORS stays a strict allowlist without
  credentials. The token is kept in `localStorage`; the strict Content-Security-Policy on the
  frontend is the guard against script injection. Without `SUS_JWT_SECRET` the API signs with a
  random secret per start; production refuses a missing, short or placeholder secret.
- **Tenancy.** Every query carries the caller's org in its WHERE clause; another org's id gets the
  same 403 as an id that does not exist. Roles are admin and rep.
- **Limits are per process.** The request limiter and the sign-in throttle keep their counts in
  memory, which fits the single-process stack; a multi-instance deployment would move them to a
  shared store.
- **Live events.** The event stream carries only "this deal changed" signals with no data; a user
  who is deactivated mid-stream receives nothing more than that, because every re-read is refused.
- **Known and accepted.** Emails are unique across orgs, so an admin inviting an address that is
  already used elsewhere gets a conflict.

**What this review closed** (a full security review of this copy before publishing, in December 2026, each fix with tests)
- **Network exposure:** the compose ports were open to the local network, together with a default
  database password, a published default JWT secret (anyone could forge an admin token) and the
  unauthenticated seed routes. All ports are now local only and there is no default secret.
- **Sessions:** a deactivated user or a demoted admin kept their rights until the token expired.
  Every request now re-checks the account, so both apply at once.
- **Abuse limits:** a per-client request limit (429 with Retry-After) and a sign-in throttle that
  counts failures per IP address and email pair, and per IP address. An unknown email now costs the same
  bcrypt work as a wrong password, so timing does not reveal which emails exist.
- **Uploads:** each stored file must start with a real PDF header (the declared type is not
  trusted); any refused upload, including a cross-tenant one, deletes what was stored; a permanent
  delete removes the PDF from disk, as does a demo reset; multipart fields are bounded.
- **Untrusted parser output:** what the application parser reads from a PDF is validated with the
  same rules as a manual edit before it is saved, so a crafted form cannot store an oversized or
  malformed value.
- **No internals in responses:** parse failures, parse-job reads and package assembly no longer
  return server paths, the worker id or parser output; malformed or oversized JSON now gets a
  clean 400 or 413 instead of a 500.
- **The worker:** the parser subprocesses and the OCR backend get an environment without the
  database URL or any secret; a file that is not a PDF, is over 25 MB or has more than 100 pages is
  refused before any text is read; a file that crashes or stalls the worker three times is retired
  as failed instead of being retried forever. The worker has no pickle or YAML loading, no shell,
  and only parameterized SQL.
- **Smaller fixes:** a deal can only be assigned to an active member of its own org; restarting the
  shared worker and resetting the demo book are admin-only; the JWT algorithm is pinned; request
  ids from clients are length- and charset-checked before they reach the logs; the local parser
  dev tool answers only a loopback Host and reads only the synthetic corpus.
- **Hosting:** the live demo and the local frontend send a strict Content-Security-Policy and the
  standard security headers, and the dev server listens on this machine only. The API and worker
  containers run as an unprivileged user.
- **Dependencies** (`pnpm audit`, as of 2026-12-23): the API has no high or critical findings (an
  override holds `mysql2`, which Prisma pulls in, at a patched version; the API only talks to
  Postgres either way), and its four moderate ones are in the Nest CLI's build tooling. The
  frontend's production dependencies are clean; its one high advisory is in jsdom's HTML parser,
  the test environment, which never ships. The worker's core packages were upgraded.

**What phase 11 scoped and this copy does not build.** The review touched part of phase 11's 20
requirements. Met: SR-15, object-level authorization, now with the per-request account check.
Partly met: SR-01 (non-root containers and a secret-free parser environment, but no network
sandbox or read-only file system), SR-05 (size, page and retry limits), SR-06 (stored files are
deleted, but there is no retention job or verified wipe), SR-07 (no parser output in the API's
logs), SR-08 (audited and pinned, with no CI gate) and SR-14 (trimmed responses). SR-09 (static
extraction logic) already held. Not built: malware screening and content disarm (SR-03, SR-04),
active-content controls in the parser (SR-02), encryption at rest (SR-10), the PII
detect-and-drop and field minimization (SR-12, SR-13), export controls (SR-16) and the remaining
parsing-integrity gates (SR-17 to SR-20). The OCR stack (docling, torch, transformers,
with Pillow capped below the version that fixes its newest advisories), pulled in by the parser's
hybrid extra, is installed with the worker but switched off by default; CI prunes it from its
install, and it still carries known advisories; upgrading it means rebuilding and re-validating
the worker image, which belongs with that phase.

[Showcase](../README.md) › [Underwriting system](README.md) › **How it's built**
