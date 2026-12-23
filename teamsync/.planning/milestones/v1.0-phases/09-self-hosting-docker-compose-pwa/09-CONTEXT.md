# Phase 9: Self-hosting — Docker Compose + PWA — Context

**Gathered:** 2026-03-24
**Status:** Ready for planning

<domain>
## Phase Boundary

Package team-sync for local self-hosting: each team member runs the Next.js app and cron jobs locally via Docker Compose. A shared Atlas MongoDB instance is the single source of truth for all team members. A PWA layer gives an installable desktop-icon experience with a custom offline page.

Electron packaging is explicitly out of scope — deferred to a future phase.

</domain>

<decisions>
## Implementation Decisions

### Deployment model
- Each team member runs their own local Docker app container (Next.js + cron jobs)
- All team members connect to ONE shared MongoDB Atlas instance via MONGODB_URI
- There is no local MongoDB container — docker-compose.yml is app-only
- This is NOT a "each person runs their own isolated team-sync instance" model — all members share the same DB and see the same data

### Docker Compose
- docker-compose.yml contains a single service: the Next.js app container
- No `mongo` service — Atlas is the DB for the foreseeable future
- Container exposes port 3000, reads all config from .env.local (passed as env_file)

### Production build
- Dockerfile uses multi-stage build: install deps → `next build` → runtime image
- `output: 'standalone'` added to next.config.ts (one line) — produces `.next/standalone/` with all deps bundled; results in ~150-250MB image vs ~600MB-1GB for standard build
- `server.ts` compiled to JS via `tsc` (not run via `tsx` in production)
- Container entrypoint runs the compiled server, which starts Next.js + registers cron jobs
- `output: 'standalone'` also serves as the foundation for a future Electron build

### First-run setup — DB host (empty Atlas DB)
- On startup, `server.ts` checks `system_config` collection for `{ key: 'bootstrapped', value: true }`
- If not found (empty or new DB): auto-runs the migrate:auth bootstrap using `HOST_EMAIL` + `SEED_PASSWORD` from .env.local, then writes `{ key: 'bootstrapped', value: true }` to `system_config`
- All subsequent startups: reads `system_config`, finds the flag, skips bootstrap entirely — no account count query
- HOST_EMAIL + SEED_PASSWORD are required in .env.local ONLY for the DB host on first boot; all other team members omit them

### First-run setup — team member joining
- Team member receives the shared MONGODB_URI from the DB host
- Runs docker-compose up — app starts and connects to the existing Atlas DB
- No bootstrap runs (system_config already has `bootstrapped: true`)
- Team member visits localhost:3000, registers via the app UI, waits for host approval

### PWA — offline state
- Service worker intercepts failed navigation requests when the Docker container isn't running
- Serves a cached `public/offline.html` — a self-contained styled page
- Offline page matches app visual style (uses app color tokens and font, not bare HTML)
- Content: team-sync logo + "App is offline" heading + "Run docker-compose up in your terminal to start the server"
- No auto-retry or polling — static message only

### PWA — install prompt
- Subtle "Install app" link in the nav bar, shown on first visit using the `beforeinstallprompt` event
- User clicks to install or dismisses — dismissal state saved to localStorage; banner does not reappear after dismissal
- Settings page has an "Install app" section that re-surfaces the install prompt for users who dismissed the nav banner
- Falls back to native browser install icon if `beforeinstallprompt` is not supported (Firefox, Safari)

### .env.local distribution
- `.env.example` rewritten with three explicit tiered sections:
  1. **Required for everyone** — MONGODB_URI, ANTHROPIC_API_KEY, JWT_SECRET, JWT_EXPIRY, NEXT_PUBLIC_APP_URL
  2. **DB host — first-run only** — HOST_EMAIL, SEED_PASSWORD (only needed when Atlas DB has zero accounts; can be removed after first successful boot)
  3. **Optional** — CRON_AUTO_DETECT_TIME, CRON_DIGEST_TIME, SMTP vars, EMAIL_FROM
- MONGODB_URI points to the shared Atlas instance (format: `mongodb+srv://...`)
- SEED_ACCOUNTS and AUTH_TOKEN removed from .env.example (deprecated by Phase 6 auth overhaul)

### Claude's Discretion
- Dockerfile base image selection (node:20-alpine recommended)
- .dockerignore contents
- Multi-stage layer ordering and caching strategy
- Service worker caching strategy for static assets (cache-first for fonts/icons, network-first for pages)
- Exact color tokens and layout for offline.html
- Settings page "Install app" section placement and copy

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Scoping decisions
- `.planning/SELF-HOSTING-PLAN.md` — Original scoping document. **Note: MongoDB hosting decision overridden** — the plan says "MongoDB in container", but discussion resolved to Atlas-only. All other sections remain valid.

### Auth and account model
- `TEAM-SYNC.md` — Authoritative spec; review Account schema, auth routes, and HOST_EMAIL/SEED_PASSWORD bootstrap behavior referenced in Phase 6

### Existing app entry points
- `code/server.ts` — Custom Next.js server; bootstrap logic goes here (startup hook before `app.prepare()`)
- `code/src/jobs/scheduler.ts` — Cron job registration; called from server.ts after server binds
- `code/next.config.ts` — Currently bare; `output: 'standalone'` must be added here
- `code/package.json` — Current scripts; needs `build:server` (tsc compile) and updated `start` script for production

### Environment variables
- `code/.env.example` — Current env var reference; will be rewritten with tiered sections in this phase

### Auth overhaul (Phase 6)
- `.planning/phases/06-auth-overhaul/` — Source of truth for JWT auth, account status gating, and the migrate:auth bootstrap script that this phase's auto-bootstrap will call

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `code/server.ts`: Server entry point — bootstrap check and migrate:auth call slots in before `app.prepare()`. File already imports `startScheduler` from jobs; same pattern for bootstrap.
- `code/src/scripts/migrate-auth.ts`: Existing bootstrap script — the auto-bootstrap in server.ts will call this directly (or extract the logic into a shared lib function) rather than re-implementing it
- `code/.env.example`: Comprehensive variable list already exists — rewrite with tiered sections, don't start from scratch. Remove deprecated `AUTH_TOKEN` and `SEED_ACCOUNTS`.
- `code/public/`: Static assets directory — `offline.html`, `manifest.json`, and PWA icons go here

### Established Patterns
- `tsx server.ts` for dev, compiled JS for production — Dockerfile will use `npm run build` + `node .next/standalone/server.js`
- All cron jobs registered via `startScheduler()` called from server.ts — no change needed to job registration
- App reads config from `process.env` at call time — Docker env_file injection is compatible with this pattern
- `connectDB()` checks `MONGODB_URI` at call time — compatible with Atlas URI from env

### Integration Points
- `next.config.ts`: Add `output: 'standalone'` — this is the only Next.js config change; no other config options currently set
- `server.ts`: Add DB bootstrap check at startup — runs before `app.prepare()` so the DB is in a valid state before any requests are served
- `code/src/app/settings/page.tsx` (or layout): Add "Install app" section to settings page
- App shell nav: Add "Install app" link using `beforeinstallprompt` event
- `public/manifest.json`: New file — web app manifest for PWA installability
- Service worker: `next-pwa` package wraps `next.config.ts` to register SW automatically; offline fallback page configured there

</code_context>

<specifics>
## Specific Ideas

- "The DB is cloud-hosted (Atlas) for the foreseeable future — the data size won't justify moving off Atlas any time soon"
- "Each team member self-hosts the app backend locally; the shared Atlas DB is what connects them"
- "HOST_EMAIL + SEED_PASSWORD are a security risk if distributed to all team members — these are strictly DB host first-boot only"
- "system_config collection flag avoids re-querying accounts on every startup — cheap single-document read"
- "Settings page must have a way to re-surface the PWA install prompt for users who dismissed the nav banner — it shouldn't be lost forever"
- "output: 'standalone' is one line and cuts the image by 60-75% — use it"

</specifics>

<deferred>
## Deferred Ideas

- **Electron packaging** — explicitly out of scope for this phase; `output: 'standalone'` in this phase is the foundation for it. Future phase.
- **Local MongoDB container option** — not needed while Atlas is the host; reconsider if the team ever needs fully offline capability
- **LAN/network access to the app** — team members currently access their own localhost:3000; sharing one team member's app container over LAN is a future consideration
- **Auto-update mechanism for Docker image** — out of scope; users re-pull and rebuild manually

</deferred>

---

*Phase: 09-self-hosting-docker-compose-pwa*
*Context gathered: 2026-03-24*
