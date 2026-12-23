[Showcase](../README.md) › [TeamSync](README.md) › **How it's built**

[Overview](README.md) · [Code](code/) · **How it's built** · [Planning: the agentic workflow's phase docs](.planning/README.md)

# TeamSync: how it's built

TeamSync is a Next.js and MongoDB app I built at 23 Street to give a small team one place to see
what everyone was working on. This page lists what it does and how each piece is used. Paths are
relative to `code/`.

## The problem

Two of us worked mostly in GitHub repositories and documents. The two teammates who didn't write
code had no easy way to see that work, review it, or add their own tasks to it. TeamSync was the
bridge: progress shows up as activity, threads and a daily digest, and anyone can keep todos and
deliverables per project. It was deployed and used internally for a short time.

## Features

**Projects list** (`src/app/projects/`, `src/lib/projects.ts`)
- Grid, table and list views; search; tag filters.
- A seven-day activity sparkline on each card, with 90-day and one-year windows.
- Sorting by recent activity: one MongoDB aggregation scores each project (changes, written updates
  and replies, weighted), and the list shows your projects for today first, then pinned ones, then
  active ones by score, then quiet ones, or sorts them alphabetically.
- A completion bar computed on the server from the todo tree, so the list never ships the full
  todo lists.

**Project page** (`src/app/projects/[id]/`, `src/components/ProjectDetailClient.tsx`)
- **Activity heartbeat:** a 90-day intensity graph. Each day is scored and bucketed 0 to 4 against
  the project's own recent history (`src/lib/recalculateIntensity.ts`).
- **Tasks:** todos with subtodos and nested groups, edited in place.
- **Overview:** a markdown project brief, rendered with sanitized HTML.
- **Threads:** written updates and automatic activity summaries, with replies, image attachments,
  @mentions, pinning and an edit history for summaries.
- **Changelogs:** release notes read from a `.teamsync/changelog/` folder in the project's checkout
  or GitHub repository. A separate command-line companion (not part of this copy) wrote those files.
- **Tags**, contributors, "working on today", follow and per-project notification settings.
- **GitHub-backed projects** add a repository tab (file tree, a CodeMirror editor that commits back
  to GitHub, a server-side three-way merge with `node-diff3` when the remote has moved, Obsidian-style
  wikilinks with backlinks), an issue inbox with due dates and sub-issues, and a timeline.

**Team, digest and notifications**
- **Team page** (`src/app/team/`): every member and the projects they are working on today.
- **Digest** (`src/app/digest/`, `src/jobs/digest.ts`): yesterday's threads across the projects you
  follow, built each morning as an in-app notification and an email.
- **Notifications** (`src/lib/notifications.ts`): replies, mentions, new threads and the digest, with
  an unread badge, a drawer and per-project preferences. The digest also goes out by email through
  Amazon SES or SMTP with Handlebars templates (`src/lib/email/`).

**Background jobs** (`src/jobs/`, started by `server.ts`)
- **Auto-detect** (nightly): finds file changes in each project and writes an activity summary
  thread. It prefers the developer's committed changelog notes and falls back to an AI summary
  (Anthropic API) when there are none.
- **Morning digest**, **digest-to-git** (commits the digest to the project's repository as the
  GitHub App) and a daily reset of "working on today".
- A lease in MongoDB (`src/jobs/lease.ts`) makes sure only one server instance runs each job.

**Also:** installable as a desktop or phone app (PWA, with a Serwist service worker); a settings
page; team admin screens for approving, denying, suspending and reactivating members, demo access codes, job status and email delivery problems; a markdown
import for new projects; a library page for browsing and assembling the team's shared AI-assistant
memory files, kept in a GitHub repository.

## Security model

What each control covers, and the choices that are deliberate.

**Access: one clear rule per mode.**

In the demo (this copy), an access code signs a visitor in to their own copy of a fictional team
([The demo](#the-demo)).

Sign-in to the team app is GitHub OAuth only, through the GitHub App, and only members of the team's
GitHub organization get in. A new account waits for a team admin's approval; the first account
becomes the team admin. A team admin approves or denies a new account, can suspend an account
(it's signed out at once, over server-sent events) and can reactivate it. Leaving the organization
ends access at the next sign-in, and a session lasts at most 24 hours. There are no longer
passwords: v1 used them, and v2 replaced them with GitHub sign-in.

**An internal tool for one trusted team.** TeamSync was built for a single company team, and that
shapes what members can do once they are in:
- Visibility inside the team is universal by design. Every member sees every project, thread, todo
  and changelog, the team roster (names, emails, roles) and who is working on what today. Any
  member can edit a project's details, tasks and thread bodies, and archive a project, as the
  interface offers. Thread edits record who made them and when.
- Deleting a project is permanent and removes its threads, files and notifications, so only the
  project's creator or a team admin can do it: anyone else gets 403, and the interface hides the control
  (`src/lib/project-permissions.ts`).
- Private to an account: its notification settings, follows, preload and machine-access choices,
  unread count and email suppression (the owner and a team admin only), and its secrets (no one).

**Secrets are stored encrypted and never sent.**
- GitHub access and refresh tokens are encrypted at rest with AES-256-GCM: a fresh random 96-bit IV
  for each value, and the authentication tag is checked on every decrypt (`src/lib/encryption.ts`).
  The 256-bit key comes from `GITHUB_OAUTH_ENC_KEY` in the environment only; it is separate from
  the session secret, and no key is in the repository.
- In MongoDB every secret field (the v1 password hash, the two encrypted tokens and the old pre-JWT session token) is
  `select: false` on the Account schema, so no query returns it unless it names it. A hook drops
  them from every aggregation on accounts, and a loaded document never serializes them
  (`src/models/Account.ts`). The one module that reads them is
  `src/lib/github-tokens.ts`, which loads a token pair by account id for a GitHub call or a refresh
  and keeps it off the account object. Machine credentials are stored only as a SHA-256 hash of a
  random verifier, also `select: false`, and read only by the two credential checks.
- There is no password sign-in any more: v1 used passwords, and v2 retired them in favor of GitHub
  sign-in. The old login route answers 410 Gone (`src/app/api/auth/login/route.ts`). The v1
  `password_hash` field is still declared, `select: false` like the other secrets, and nothing
  reads it; only the legacy first-boot step (`src/lib/bootstrap.ts`) writes one, once, and only if
  `HOST_EMAIL` and `SEED_PASSWORD` are set, which `.env.example` says to leave unset.
- So no route, page, server action or log line carries a secret. `src/app/api/secrets-sweep.test.ts`
  calls every API route as a team admin and as the owner (and the machine API by Bearer), renders the
  pages that read the signed-in account and calls both server actions, with the v1 password hash
  also seeded on every account, and fails on any secret field name or value, a decrypted
  token, the session secret or the encryption key.
- The server refuses to start with a session secret (`JWT_SECRET`) shorter than 32 characters.

**The demo can't reach the team app.** Described in [The demo](#the-demo): the demo copy runs as
its own system user, with its own database and session key, holds none of the team app's secrets,
and has every outside service turned off in code.

**Sessions and requests.**
- The session is an HS256 JWT in an HttpOnly, SameSite=Lax cookie (Secure in production), accepted
  only as HS256 and checked three times: at the edge (`src/proxy.ts`), on every API route
  (`withAuth` in `src/lib/auth.ts`) and on every server-rendered page. The route and page checks
  also read a revoked-token list and the account's live status: only an active account passes.
- Changes come only from TeamSync's own pages. A change from a signed-in browser must come from the
  app's own address, as JSON. Anything else is refused with one general message, and the reason goes
  only to the server log.
- The GitHub sign-in state is signed by the server, and after signing in you can only be returned to
  a page on this site.
- Per-person data is marked so browsers and proxies don't keep a copy. Responses don't name the
  framework the app runs on, and the server closes WebSocket requests, since the app uses none.
- Cross-site requests: the same-origin rule above, the Lax cookie, no state change on a GET, Next.js's origin check on server
  actions, and no CORS headers, so other sites can neither act as a member nor read a response.
- Headers (`src/lib/security-headers.ts`): a Content Security Policy on pages (scripts and styles
  from this origin plus inline, fonts from this origin or `data:` URLs, connections from this origin
  only, images from this origin, `data:`, `blob:` or https, no plugins, no framing), a deny-all policy on API responses, `nosniff`, `X-Frame-Options: DENY`, a strict
  Referrer-Policy and HSTS.

**What members send.**
- Project create and edit accept only the fields the project form edits (`src/lib/project-input.ts`).
  Contributors, workers, the creator and linked repositories are set only by the server paths that
  own them.
- Project paths (the folders on the server that the nightly job scans) are off unless
  `TRACKED_PATHS_ROOT` names the one folder TeamSync may scan; then each path must sit inside it,
  be absolute with no `..`, and have a plain branch name, and git runs without a shell
  (`src/lib/tracked-paths.ts`). A link or junction that leads out of that folder is never followed.
  The job and both changelog readers check every stored path again
  before reading it, so a path saved earlier, or outside a root set later, is never read. A GitHub
  import adds no server paths: the repository's folders are recorded in its `.team-sync.yml`.
- Uploads are accepted as PNG, JPEG, GIF or WebP by their bytes, never by the declared type, and
  served with `nosniff` and a sandboxed policy; anything else downloads as a file. An attachment is
  served only to its uploader or to members who can see the reply or profile picture it belongs to
  (`src/lib/file-access.ts`).
- Markdown is sanitized: no scripts, event handlers, `javascript:` links or inline styles. Request
  values are type-checked before they reach a query, and search text is matched literally.
- Member names must be unique and can't contain control or invisible characters, and mentions reach
  the right member.

**GitHub.** The App's installation token writes four kinds of commit, each to the default branch:
the profile's own files (linking) and `.team-sync.yml` (import), both only when the member can push
to the repository; the merge commit that follows a member's editor save when the remote has moved
(the member's own content commit goes first, with their own token, so GitHub checks their push
access); and the morning digest file (`src/jobs/digest-to-git.ts`).
Cached repository content is served only after the member's own access check.

**Limits, errors and the record.**
- Per-account limits on uploads, GitHub import previews and imports (`src/lib/rate-limit.ts`); an
  AI summary retry once per thread every 30 seconds, claimed atomically; per-IP limits on every
  request ([Abuse protection](#abuse-protection)).
- Error responses carry an error code and at most the upstream status, never raw error text
  (`src/lib/http-errors.ts`). The public health check says only that start-up failed, and when.
- The audit log records sign-ins and refused sign-ins, token refreshes, GitHub commits and merges,
  job runs, email bounces and inbox changes (`src/lib/audit.ts`).

**Machine API** (`src/app/api/machine/`): a read-only door for an internal automation client.
Bearer credentials are hashed at rest and checked against a deny-by-default route list, with no
writes of any kind, a rate limit, an audit row written before each response goes out, and a
per-member opt-in before any personal detail is returned.

**Deliberate limits, stated plainly.**
- Organization membership is checked at sign-in. Someone who leaves the organization keeps an
  open session until it expires (at most 24 hours), and a machine credential they hold works
  until it expires, because its refresh checks the owner's TeamSync status, not GitHub. A team admin who
  suspends the account ends both at once.
- Inside `TRACKED_PATHS_ROOT`, a member can point a project at any folder the server can read.
  The job records file names, sizes and dates, and reads only the changelog files under a folder's
  `.teamsync/changelog/`.
- Markdown images may come from any https host, as in most chat tools.
- Dependencies: pnpm with a seven-day minimum release age and an allowlist of packages that may run
  install scripts, plus a same-major override for one vulnerable transitive package, `semver`
  (`pnpm-workspace.yaml`). `pnpm audit --prod` reports no known vulnerabilities (as of 2026-12-23).
  The findings left are in development-only tools (the test database's driver, the linter's
  dependencies and Vite's esbuild), which never ship.

### Abuse protection

The demo treats every visitor as an anonymous script. The team app limits signed-in traffic per
account, and limits sign-in and machine access per address.

- **Per-address limits**, checked in `server.ts` before Next.js sees it
  (`src/lib/request-guard.ts`, `src/lib/ip-rate-limit.ts`). Over a limit the answer is 429 with
  `Retry-After`. Static files are not counted.

  | Requests | Per address |
  |---|---|
  | The access-code form | 10 a minute, 100 a day; failed codes: 5 a minute and 30 a day, plus 300 an hour and 2,000 a day across all addresses |
  | GitHub sign-in start and callback (the team app) | 20 a minute, 200 a day |
  | The machine token exchange | 30 a minute, 1,000 a day |
  | The machine API, and any request carrying a Bearer credential | 600 a minute, 100,000 a day |
  | In the demo, every other API route, reads included | 300 a minute, 20,000 a day |
  | In the demo, pages and server actions | 300 a minute, 20,000 a day |

- **Where the counts live.** In MongoDB, so every instance shares them and a restart doesn't reset
  them: one row per address and window, which expires a couple of minutes after its window ends,
  so the counters can't grow the database. The same counts are kept in memory: an address already
  over its limit is refused without a database write, and the limits still hold if the database is
  unreachable.
- **Which address.** The socket address. Behind a proxy or load balancer, `TRUST_PROXY` (the number
  of proxies in front of the app, or `true` for one) makes the app read `X-Forwarded-For`, and it
  takes the entry the nearest trusted proxy added, so a client can't choose its own address. Without
  the setting the header is ignored. An IPv6 address counts as its /64.
- **What the demo stores.** Only each code's own copy, with a daily save limit and a size cap per
  code. Nothing reaches the team app's database, and outside services are turned off in code.
- **Size and cost caps.** Request bodies of at most 4 MB (an upload: one 5 MB image plus the form),
  and a body with no declared length is refused; request headers must arrive within 20 seconds and
  the whole request within 2 minutes. List routes return at most 500 projects, 500 threads or 200
  notifications, and a tag filter takes at most 20 tags. An account holds at most 5 live-update
  streams; with more tabs open, the oldest stops listening. Every GitHub call has a 15-second deadline, an AI summary 30 seconds with one retry, and
  email connections 10 to 20 seconds (`src/lib/outbound.ts`).
- **Email in team mode.** Only the morning digest sends mail, to members' verified GitHub
  addresses. Running a job by hand needs a team admin session and counts against a cap of 10 a day per
  team admin, and no address receives more than 3 emails a day, whatever sends them.
- **What it doesn't do.** Each address gets its own allowance, so a script spread over many
  addresses gets many allowances; a CDN or firewall in front of the hosted demo is the layer for
  that.

## The demo

The demo runs beside the team app, in the same container, and the code in this copy runs it
(`src/lib/demo*.ts`, `src/lib/front-door.ts`, `src/lib/container/`):
- **Access codes.** Team admins create codes in Settings → Demo access, with a label, up to a limit
  on active codes, and can suspend, reactivate or swap them. A visitor enters a code on the sign-in
  page and confirms. Each code gets its own copy of a fictional team, built the first time someone
  signs in with it.
- **Saves stay in the copy.** Visitors' changes are saved in their copy and nowhere else, up to a
  daily limit per code. Anything that would reach outside the copy is turned off, and the screens
  that need it say so: GitHub, email, AI, uploads, the machine API, and account and admin actions.
  Visitors start as "Demo Visitor", can rename themselves, and keep everything they made.
- **Two copies, one container.** The team app passes demo sessions to the demo copy, which can't be
  reached any other way. The demo copy runs as its own system user, with its own database and its
  own session key, and holds none of the team app's secrets; a check run inside the container
  confirms it. If the demo copy stops, its visitors see a "demo is not available" page while the
  team app keeps serving, and the demo copy starts again on its own. Without the demo's settings,
  the container runs the team app alone.
- **Marked as a demo.** A DEMO label beside the TEAM-SYNC name, `noindex` on every page, and
  self-hosted fonts.
- `src/demo/` holds the fictional team, the sample repos and the memory library. The seed refuses to
  run against a database that holds any non-demo account.

The local demo (the start scripts) runs the demo copy alone, on an in-memory MongoDB, with one
access code it prints at start.

Two bugs in the original turned up while building the demo, and both are fixed here: the activity
lookup on the projects list read a collection name that never existed, so sparklines were always
empty, and the active/dormant split read a field computed in the same aggregation stage, so every
project counted as dormant (`src/lib/projects.ts`).

## Tests

3,061 Vitest tests pass in 325 files, with no failures. Another 453 are `it.todo`
placeholders from the original phase plans; 26 more files hold only those. Route tests run on a real in-memory MongoDB
(`mongodb-memory-server`), and outside calls to GitHub, email and the Anthropic API are stubbed.

| Area | What's tested |
|---|---|
| Secrets | The sweep over every route, method, account-reading page and server action, with the v1 password hash seeded on every account (no secret field name or value, decrypted token, session secret or encryption key in any body, header, prop or log line); the schema keeps them out of every query shape and only the three credential paths name them; token refresh stores the rotated pair |
| Access | Sign-in: a new organization member waits for a team admin's approval (the first account is the team admin), a non-member or a suspended account is refused with no session; a team admin approves, denies, suspends and reactivates, and can't change their own status; the old password route answers 410 |
| Sessions and the edge | HS256 only, revoked tokens, live account status (only active passes), the demo's front door, its isolation and the actions it turns off, the machine API's deny-by-default list and rate limit, the security headers |
| Authorization | Per-file reads; account changes by the owner or a team admin; project delete by its creator or a team admin; self-only settings; the GitHub link and import need the member's own push access; cached repository reads need the member's own access |
| Abuse | Per-address limits on the access-code form, sign-in, the API and pages, with 429 and `Retry-After`; counts shared through MongoDB, rows that expire, refusal from memory without a database write and when the database is down; `X-Forwarded-For` read only with `TRUST_PROXY`, IPv6 by /64; body size limits; the demo's saves stay in the code's copy and send nothing out; at most 3 emails a day per address and 10 manual job runs a day per team admin; at most 5 live streams per account; the demo build rebuilds after an upgrade or a code change |
| Input | Project fields limited to what the form edits; path and branch checks, and git run without a shell; uploads checked by their bytes; markdown sanitizing; literal search; upload, preview and import limits; one AI retry at a time |
| Features | The projects list and its activity sort, todos, threads and replies, notifications and the digest, the issue inbox, wikilinks, the repository editor and three-way merge, the background jobs |

Run them from `code/` with `npx --yes pnpm@11.4.0 run test:run`. The repo's GitHub Actions smoke test runs
them on Linux on every push, then the start script on Linux, macOS and Windows. On Windows a test
worker that starts the in-memory MongoDB occasionally crashes natively (about one full run in four
to eight, exit code 0xC0000409), which is why CI runs the tests on Linux: on Windows, run them in
WSL or run them again.

## Tech stack and how each piece is used

| Piece | Used for |
|---|---|
| Next.js 16 (App Router) with a custom Node server | Pages, 91 API routes, the edge auth check and security headers; `server.ts` adds startup checks, body size and per-IP rate limits, and the job scheduler |
| React 19, TypeScript, Tailwind CSS 4 | The interface |
| MongoDB with Mongoose 9 | 21 models in `src/models` (plus three rate-limit counters): accounts, projects, threads, activity, notifications, GitHub caches, audit and request logs, machine credentials, demo access codes and archives |
| `jose` | Session tokens (HS256) |
| Octokit (`@octokit/rest`, `@octokit/app`, throttling plugin) | GitHub reads; content commits with the member's own token and merge commits with the App's installation token; conditional (ETag) requests and a short-lived cache, with automatic retries off, serving cached data when GitHub says to slow down |
| AWS CDK, App Runner, GitHub Actions | Not in this copy: the live app deploys from a version tag through GitHub Actions, which reaches AWS through OIDC with no stored keys, and App Runner serves it; the CDK stacks stay private |
| `node-cron` | The nightly and morning jobs |
| Amazon SES, `nodemailer`, Handlebars | Digest email |
| Anthropic SDK | AI summaries of file changes, used only when a project has no changelog notes |
| CodeMirror 6, `node-diff3` | The repository editor and three-way merge |
| `react-markdown` with `rehype-sanitize` | Markdown bodies and threads, sanitized |
| Serwist | The service worker for the installable app |
| Vitest, Testing Library, `mongodb-memory-server` | 351 test files (see [Tests](#tests)), with a real in-memory MongoDB for route tests |
| Docker (`node:22-alpine`) | The production image, running the team app and the demo copy as separate users |
| AWS App Runner, MongoDB Atlas | The original hosting |

[Showcase](../README.md) › [TeamSync](README.md) › **How it's built**
