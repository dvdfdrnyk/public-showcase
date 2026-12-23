# Self-Hosting Plan: Docker Compose + PWA

_Created: 2026-03-24_
_Status: Awaiting scheduling into roadmap_

---

## Goal

Make team-sync fully self-hostable: a user installs Docker, runs one command, and the entire
app (server + database + cron jobs) is running locally. A PWA layer gives an installable
desktop-icon experience on top.

A future Electron (or similar bundler) upgrade is explicitly noted as the path to a true
double-click installer for non-technical users — this plan intentionally defers that.

---

## Decision Log (from scoping conversation)

| Decision | Rationale |
|---|---|
| PWA over Electron (for now) | Electron wraps a server that still requires external dependencies; adds significant build complexity for minimal UX gain at this stage |
| Docker Compose over Electron | Docker handles MongoDB locally in a container — eliminates the Atlas dependency and makes setup truly self-contained |
| MongoDB in container (not Atlas) | Removes the only remaining external account requirement; data stays on the user's machine |
| Anthropic API key still required | Cannot be bundled; synopsis degrades gracefully if key absent |
| Electron noted as future upgrade | Non-technical users need a double-click experience; Docker is a barrier for them. Electron + Next.js standalone output is the correct future path |
| PWA via manifest + service worker | Gives desktop icon + standalone window (no browser chrome); works with Chrome/Edge on all platforms |

---

## Architecture After This Plan

```
User machine
├── Docker Desktop (prerequisite, one-time install)
├── docker-compose.yml
│   ├── mongo container        (MongoDB 7, data volume → ./data/db)
│   └── app container          (Node.js, runs Next.js + server.ts + cron jobs)
├── .env.local                 (user fills in from .env.example)
└── PWA installed in browser   (manifest.json + service worker)
```

**Startup flow (after first-time setup):**
```
docker-compose up
  → MongoDB container starts, binds :27017
  → App container starts, waits for Mongo to be healthy
  → Next.js + server.ts boots, cron jobs register
  → App ready at localhost:3000
User clicks PWA icon → standalone window opens → app loads instantly
```

**First-time setup flow:**
```
1. Install Docker Desktop
2. Copy .env.example → .env.local, fill in ANTHROPIC_API_KEY (only required external value)
3. docker-compose up --build
4. Open localhost:3000 in Chrome/Edge
5. Browser shows "Install app" banner → click to install PWA
Done. All subsequent launches: docker-compose up → click PWA icon.
```

---

## Prerequisites (user-facing)

| Prerequisite | Notes |
|---|---|
| Docker Desktop | One-time install. ~500MB. Requires virtualization enabled (usually default on modern machines) |
| Anthropic API key | Only external dependency. App works without it — synopsis feature disabled |
| Chrome or Edge | For PWA install. Firefox and Safari have limited/no PWA desktop support |
| Nothing else | Node.js, MongoDB, npm — all inside containers |

---

## Implementation Tasks

### Phase A — Docker Setup

**A1 — Dockerfile**
- Multi-stage build: `deps` → `builder` → `runner`
- Uses `output: 'standalone'` in `next.config.js` for minimal production image
- Copies compiled standalone output + public/ + static/
- Runs `node server.js` (compiled server.ts) as entrypoint
- Non-root user for security
- Exposes port 3000

**A2 — docker-compose.yml**
- `mongo` service: `mongo:7`, named volume `mongo_data`, healthcheck
- `app` service: builds from Dockerfile, depends_on mongo with `condition: service_healthy`
- Passes all env vars from `.env.local` into app container
- `MONGODB_URI` overridden to point at mongo service (`mongodb://mongo:27017/team-sync`)
- Port mapping: `3000:3000`

**A3 — .env.example**
- Documents every required and optional env var
- `MONGODB_URI` pre-filled with Docker Compose service address
- `ANTHROPIC_API_KEY` placeholder with note that it's optional
- `JWT_SECRET` placeholder with generation instructions (`openssl rand -hex 32`)
- `CRON_*` vars with defaults

**A4 — .dockerignore**
- Exclude: `.git`, `node_modules`, `.planning`, `.claude`, `*.md` (non-app docs), `data/`

**A5 — next.config.js update**
- Add `output: 'standalone'` (required for Docker multi-stage build)
- Verify no conflicts with existing config

### Phase B — PWA Layer

**B1 — Web App Manifest**
- `public/manifest.json`
- Fields: `name`, `short_name`, `start_url: "/"`, `display: "standalone"`, `theme_color`, `background_color`
- Icon set: 192×192 and 512×512 PNG (maskable)
- `<link rel="manifest">` added to `app/layout.tsx` head

**B2 — Service Worker**
- Use `next-pwa` package (handles registration, caching strategy, build integration)
- Config: cache app shell + static assets; network-first for API routes
- Provides offline splash page when server unreachable (important: server may not always be running)
- `skipWaiting: true`, `register: true`

**B3 — PWA Icons**
- Create or source team-sync icon at 192px and 512px
- Maskable variant for Android home screen

**B4 — Install prompt UX (optional)**
- Small "Install app" nudge in the nav bar for users who haven't installed yet
- Uses `beforeinstallprompt` event; dismissed state saved to localStorage

### Phase C — Documentation

**C1 — SETUP.md** (project root)
- Step-by-step first-time setup
- Docker Desktop download link
- `.env.example` walkthrough
- `docker-compose up --build` command
- PWA install instructions per browser
- Common issues (port conflicts, virtualization, Apple Silicon)

**C2 — Note on future Electron upgrade**
- Document in SETUP.md that a future version will offer a double-click installer
- Note that `output: 'standalone'` (added in A5) is the foundation that makes Electron packaging viable later

---

## Future: Electron Upgrade Path

When the team wants a true installer experience, the foundation laid here makes it straightforward:

```
Electron main process
  → reads .env from app data folder (or first-run wizard)
  → spawns: node .next/standalone/server.js  (already built by A1/A5)
  → spawns: mongod --dbpath ./data  (bundled mongod binary)
  → polls localhost:3000 until ready
  → opens BrowserWindow
```

Key enablers already in place from this plan:
- `output: 'standalone'` produces a self-contained Node.js server with no external `node_modules` dependency
- MongoDB data volume pattern → maps directly to a local `--dbpath` for bundled `mongod`
- `.env.local` config pattern → Electron can read the same file or provide a GUI wrapper

Estimated additional effort at that point: 1–2 days for Electron wrapper + `electron-builder` packaging config.

---

## Scope Boundaries

**In scope:**
- Docker Compose for local self-hosting
- PWA manifest + service worker
- Offline splash (app unreachable state)
- Setup documentation

**Out of scope (deferred):**
- Electron packaging
- Auto-update mechanism
- Multi-user Docker networking (LAN team sharing one instance)
- MongoDB backup/restore tooling
- CI/CD for Docker image publishing
