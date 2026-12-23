# Phase 9: Self-hosting — Docker Compose + PWA — Research

**Researched:** 2026-03-24
**Domain:** Docker multi-stage builds, Next.js standalone output, PWA service workers, bootstrap patterns
**Confidence:** HIGH (core stack verified against official docs and Next.js 16.1.6 in use)

---

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions
- Each team member runs their own local Docker app container (Next.js + cron jobs)
- All team members connect to ONE shared MongoDB Atlas instance via MONGODB_URI
- There is no local MongoDB container — docker-compose.yml is app-only
- This is NOT a "each person runs their own isolated team-sync instance" model — all members share the same DB and see the same data
- docker-compose.yml contains a single service: the Next.js app container
- No `mongo` service — Atlas is the DB for the foreseeable future
- Container exposes port 3000, reads all config from .env.local (passed as env_file)
- Dockerfile uses multi-stage build: install deps → `next build` → runtime image
- `output: 'standalone'` added to next.config.ts (one line)
- `server.ts` compiled to JS via `tsc` (not run via `tsx` in production)
- Container entrypoint runs the compiled server, which starts Next.js + registers cron jobs
- On startup, `server.ts` checks `system_config` collection for `{ key: 'bootstrapped', value: true }`
- If not found: auto-runs the migrate:auth bootstrap using `HOST_EMAIL` + `SEED_PASSWORD`, then writes flag
- All subsequent startups: reads flag, skips bootstrap entirely
- HOST_EMAIL + SEED_PASSWORD required in .env.local ONLY for DB host on first boot
- Service worker intercepts failed navigation requests when Docker container isn't running
- Serves a cached `public/offline.html` — a self-contained styled page
- Offline page matches app visual style; no auto-retry or polling
- Subtle "Install app" link in nav bar using `beforeinstallprompt` event
- Dismissal state saved to localStorage; banner does not reappear after dismissal
- Settings page has "Install app" section to re-surface install prompt
- Falls back to native browser install icon if `beforeinstallprompt` not supported
- `.env.example` rewritten with three explicit tiered sections
- SEED_ACCOUNTS and AUTH_TOKEN removed from .env.example (deprecated)

### Claude's Discretion
- Dockerfile base image selection (node:20-alpine recommended)
- .dockerignore contents
- Multi-stage layer ordering and caching strategy
- Service worker caching strategy for static assets (cache-first for fonts/icons, network-first for pages)
- Exact color tokens and layout for offline.html
- Settings page "Install app" section placement and copy

### Deferred Ideas (OUT OF SCOPE)
- Electron packaging
- Local MongoDB container option
- LAN/network access to the app
- Auto-update mechanism for Docker image
</user_constraints>

---

## Summary

Phase 9 packages team-sync for local self-hosting via Docker Compose with a PWA layer for desktop installation. The architecture is app-container-only (Atlas MongoDB via URI), requiring three parallel tracks: (1) Docker multi-stage build using Next.js `output: 'standalone'`, (2) PWA manifest + service worker with offline fallback, and (3) first-run bootstrap automation in server.ts.

The biggest implementation complexity is the server.ts compilation for production. The main `tsconfig.json` has `noEmit: true` and `module: esnext` — it cannot produce JS output. A separate `tsconfig.server.json` with `noEmit: false`, `module: commonjs`, and `outDir` pointing to a build directory is required. esbuild is the recommended alternative to tsc because it produces a single bundled file, but tsc with a separate config also works and is simpler given the project already has TypeScript.

For PWA, the official Next.js docs (verified 2026-03-20) recommend `@serwist/next` for offline fallback support. The built-in Next.js PWA approach (manifest.ts + manual sw.js) handles the manifest and install prompt but requires custom service worker code for offline fallback. Given the critical offline requirement (showing the "run docker-compose up" page), `@serwist/next` with a precached `/~offline` route is the most reliable pattern. Note: serwist requires webpack (not turbopack) — add `--webpack` to the build script or configure it in next.config.ts.

**Primary recommendation:** Use `@serwist/next` + `app/manifest.ts` for PWA. Use a separate `tsconfig.server.json` + esbuild for server.ts compilation. Multi-stage Dockerfile following the Vercel pattern with node:20-alpine base.

---

## Standard Stack

### Core
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| @serwist/next | latest (~9.x) | Service worker + offline fallback | Official next-pwa successor; verified with Next.js 16 App Router; handles webpack integration |
| serwist | latest (~9.x) | Service worker runtime (peer dep of @serwist/next) | Required peer dependency |
| next (existing) | 16.1.6 | App framework | Already installed; `output: 'standalone'` is one config line |
| esbuild | latest (~0.25.x) | Bundle server.ts for production | Faster than tsc, produces single-file output with no node_modules dependency |

### Supporting
| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| node:20-alpine | Docker base | Minimal Node.js runtime image | All stages: small, official, LTS |
| docker-compose (CLI) | v2 | Orchestrates single app service | End-user runs `docker-compose up` |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| @serwist/next | @ducanh2912/next-pwa | ducanh2912 is also maintained, simpler config; but serwist is recommended by Next.js official docs for offline fallback |
| @serwist/next | Manual sw.js in public/ | Full control, no build plugin; harder offline fallback setup with standalone build |
| esbuild for server.ts | tsc with tsconfig.server.json | tsc is simpler (already installed); esbuild produces single bundled JS, no module resolution issues in Docker |

**Installation (new packages only):**
```bash
# From code/ directory
npm install @serwist/next
npm install -D serwist esbuild
```

---

## Architecture Patterns

### Recommended Project Structure (new files only)
```
code/
├── app/
│   ├── manifest.ts          # Web app manifest (App Router convention)
│   └── sw.ts                # Service worker source (compiled by serwist to public/sw.js)
├── public/
│   ├── offline.html         # Cached offline fallback page (self-contained, styled)
│   ├── icon-192x192.png     # PWA icon — required for Chrome installability
│   └── icon-512x512.png     # PWA icon — required for Chrome installability
├── tsconfig.server.json     # Separate tsconfig for server.ts → JS compilation
├── Dockerfile               # Multi-stage: deps → builder → runner
├── docker-compose.yml       # Single app service, reads .env.local
└── .dockerignore            # Excludes node_modules, .git, .planning, etc.

# Root (project root, not code/)
└── SETUP.md                 # User-facing setup documentation
```

### Pattern 1: Next.js `output: 'standalone'` Configuration

**What:** Single config line that enables static analysis of imports to produce a minimal `.next/standalone/` directory containing only necessary files (150-250MB vs 600MB-1GB).

**When to use:** Any Docker deployment. One-line addition.

```typescript
// code/next.config.ts
import type { NextConfig } from "next";
import withSerwistInit from "@serwist/next";

const withSerwist = withSerwistInit({
  swSrc: "app/sw.ts",
  swDest: "public/sw.js",
  disable: process.env.NODE_ENV === "development",
});

const nextConfig: NextConfig = {
  output: "standalone",
};

export default withSerwist(nextConfig);
```

**Important:** `output: 'standalone'` produces `.next/standalone/server.js` (Next.js's own minimal server). The project's custom `server.ts` replaces this — it must be compiled separately and copied into the standalone output.

### Pattern 2: server.ts Compilation for Production

**Critical finding:** The existing `code/tsconfig.json` has `"noEmit": true` and `"module": "esnext"`. These settings are correct for Next.js but CANNOT produce JS output for the Docker runtime. A separate compilation config is required.

**Two valid approaches:**

**Option A — Separate tsconfig.server.json (tsc):**
```json
// code/tsconfig.server.json
{
  "extends": "./tsconfig.json",
  "compilerOptions": {
    "module": "commonjs",
    "moduleResolution": "node",
    "noEmit": false,
    "outDir": "dist-server",
    "target": "ES2020",
    "esModuleInterop": true
  },
  "include": ["server.ts"]
}
```
Build command: `tsc -p tsconfig.server.json`
Docker CMD: `node dist-server/server.js`

**Option B — esbuild bundle (recommended for Docker):**
```bash
# Build script in package.json
"build:server": "esbuild server.ts --bundle --platform=node --target=node20 --outfile=dist-server/server.js --external:next"
```
Docker CMD: `node dist-server/server.js`

esbuild is preferred because it bundles all dependencies into one file, eliminating node_modules resolution issues inside the Docker runner stage. The `--external:next` flag leaves the Next.js module unresolved (it's already in `.next/standalone/`).

### Pattern 3: Multi-Stage Dockerfile

**What:** Three stages — deps (install), builder (next build + server compile), runner (minimal runtime).

**Standalone output COPY requirements** (verified against Next.js official docs):
- `.next/standalone` → copied as-is
- `.next/static` → must be manually copied to `standalone/.next/static`
- `public/` → must be manually copied to `standalone/public/`

The standalone `server.js` (Next.js's own) is inside `.next/standalone/server.js`. The custom `server.ts` compiled output replaces it as the entrypoint.

```dockerfile
# Source: Next.js official Docker pattern (verified 2026-03-24)
FROM node:20-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

FROM node:20-alpine AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build
# Compile server.ts separately (esbuild approach)
RUN npm run build:server

FROM node:20-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production

# Non-root user for security
RUN addgroup --system --gid 1001 nodejs
RUN adduser --system --uid 1001 nextjs

# Copy standalone output
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
COPY --from=builder /app/public ./public

# Copy compiled custom server (replaces standalone/server.js)
COPY --from=builder /app/dist-server/server.js ./server.js

USER nextjs
EXPOSE 3000
ENV PORT=3000
ENV HOSTNAME=0.0.0.0

CMD ["node", "server.js"]
```

**Note on the runner working directory:** `WORKDIR /app` with standalone output copied to `./` means the runner directory is the standalone root. `server.js` (compiled server.ts) runs from there and resolves Next.js internals correctly.

### Pattern 4: docker-compose.yml (App-Only, No Mongo)

```yaml
# docker-compose.yml (project root, alongside .env.local)
services:
  app:
    build:
      context: ./code
      dockerfile: Dockerfile
    ports:
      - "3000:3000"
    env_file:
      - .env.local
    restart: unless-stopped
    healthcheck:
      test: ["CMD-SHELL", "wget -qO- http://localhost:3000/api/health || exit 1"]
      interval: 30s
      timeout: 10s
      retries: 3
      start_period: 40s
```

**Key details:**
- `env_file: .env.local` — Docker Compose reads this file and injects all vars into the container. The file lives at project root (next to docker-compose.yml), not inside `code/`.
- No `depends_on` needed (no mongo service).
- `restart: unless-stopped` — restarts automatically after machine reboots, stops only on explicit `docker-compose down`.
- Healthcheck hits the existing `/api/health` route (already exists from Phase 1/6).

### Pattern 5: First-Run Bootstrap in server.ts

**What:** Before `app.prepare()`, check `system_config` collection for bootstrap flag. If absent and HOST_EMAIL + SEED_PASSWORD are present, run migrate-auth logic inline, then write flag.

**Critical constraint from migrate-auth.ts review:** The existing `migrate-auth.ts` calls `process.exit(0)` at the end. The bootstrap logic in server.ts CANNOT import and run the script file directly — it would exit the server process. Extract the core migration logic into a shared function or replicate the essential steps inline.

```typescript
// server.ts additions (before app.prepare())
// Source: pattern derived from migrate-auth.ts analysis

import { connectDB } from './src/lib/db';
import mongoose from 'mongoose';

async function runBootstrapIfNeeded(): Promise<void> {
  await connectDB();
  const db = mongoose.connection.db!;
  const systemConfig = db.collection('system_config');

  const bootstrapped = await systemConfig.findOne({ key: 'bootstrapped' });
  if (bootstrapped) {
    console.log('> Bootstrap already complete — skipping');
    return;
  }

  const hostEmail = process.env.HOST_EMAIL;
  const seedPassword = process.env.SEED_PASSWORD;

  if (!hostEmail || !seedPassword) {
    console.log('> No HOST_EMAIL/SEED_PASSWORD — skipping bootstrap (non-host member or already bootstrapped)');
    return;
  }

  console.log('> Running first-boot bootstrap...');
  // ... core migration logic (extracted from migrate-auth.ts, WITHOUT process.exit) ...

  await systemConfig.insertOne({ key: 'bootstrapped', value: true, createdAt: new Date() });
  console.log('> Bootstrap complete');
}

// In main flow:
runBootstrapIfNeeded()
  .then(() => app.prepare())
  .then(() => { /* server listen + startScheduler */ })
  .catch(err => { console.error(err); process.exit(1); });
```

### Pattern 6: PWA Manifest (App Router Convention)

**What:** Create `app/manifest.ts` (not `public/manifest.json`) — Next.js App Router serves this at `/manifest.webmanifest` and auto-adds the `<link rel="manifest">` tag. No manual `<link>` in layout.tsx needed.

```typescript
// app/manifest.ts
// Source: Next.js official docs (verified 2026-03-24)
import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'team-sync',
    short_name: 'team-sync',
    description: 'Team activity tracking — see what everyone shipped yesterday',
    start_url: '/',
    display: 'standalone',
    background_color: '#0f172a',   // match app dark background
    theme_color: '#0f172a',
    icons: [
      {
        src: '/icon-192x192.png',
        sizes: '192x192',
        type: 'image/png',
        purpose: 'maskable',
      },
      {
        src: '/icon-512x512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  };
}
```

**Chrome/Edge installability requirements (HIGH confidence — MDN + web.dev):**
- Valid manifest with `name`, `short_name`, `start_url`, `display: 'standalone'`
- At least one icon 192x192 or larger
- Served over HTTPS (localhost is exempt for local development)
- Service worker registered with a fetch event handler

### Pattern 7: Serwist Service Worker + Offline Fallback

```typescript
// app/sw.ts — service worker source
import { defaultCache } from "@serwist/next/worker";
import type { PrecacheEntry, SerwistGlobalConfig } from "serwist";
import { Serwist } from "serwist";

declare global {
  interface WorkerGlobalScope extends SerwistGlobalConfig {
    __SW_MANIFEST: (PrecacheEntry | string)[] | undefined;
  }
}
declare const self: ServiceWorkerGlobalScope;

const serwist = new Serwist({
  precacheEntries: self.__SW_MANIFEST,
  skipWaiting: true,
  clientsClaim: true,
  navigationPreload: true,
  runtimeCaching: defaultCache,
  fallbacks: {
    entries: [
      {
        url: "/offline.html",   // served from public/offline.html
        matcher({ request }) {
          return request.destination === "document";
        },
      },
    ],
  },
});

serwist.addEventListeners();
```

**Critical:** Serwist requires webpack (not turbopack). The build script must use `next build` without `--turbopack`, or explicitly add `--webpack` flag.

### Pattern 8: beforeinstallprompt Deferred Prompt

**Browser support (HIGH confidence — MDN, verified 2026-03-24):**
- Chrome/Edge desktop and Android: full support
- Firefox: no support (falls back to native browser install UI if it exists)
- Safari iOS: no support (user must use Share → Add to Home Screen manually)

**Pattern:**
```typescript
// 'use client' component in nav or layout
useEffect(() => {
  const dismissed = localStorage.getItem('pwa-install-dismissed');
  if (dismissed) return;

  const handler = (e: Event) => {
    e.preventDefault();
    setDeferredPrompt(e as BeforeInstallPromptEvent);
    setShowBanner(true);
  };
  window.addEventListener('beforeinstallprompt', handler);
  return () => window.removeEventListener('beforeinstallprompt', handler);
}, []);

async function handleInstall() {
  if (!deferredPrompt) return;
  deferredPrompt.prompt();
  const { outcome } = await deferredPrompt.userChoice;
  if (outcome === 'accepted' || outcome === 'dismissed') {
    setShowBanner(false);
    localStorage.setItem('pwa-install-dismissed', 'true');
    setDeferredPrompt(null);
  }
}
```

**Note:** `prompt()` can only be called once on a deferred event. If dismissed, the `beforeinstallprompt` event fires again on a future visit (browser-controlled timing). The Settings page re-surface pattern should check if a new `deferredPrompt` is available (context/state lifted to app level).

### Anti-Patterns to Avoid

- **Running tsx in Docker production:** `tsx` is a dev tool; it loads TypeScript source at runtime, is much slower, and requires devDependencies in the image. Always compile server.ts to JS for production.
- **Using migrate-auth.ts directly from server.ts:** It calls `process.exit(0)` — this would terminate the server on first boot. Extract or replicate the migration logic without exit calls.
- **Importing server.ts path aliases (@/) in the compiled server:** The `@/*` path alias is resolved by Next.js's bundler, not by the compiled server.js. Use relative imports in server.ts for any direct imports (currently `./src/jobs/scheduler` — this is a relative path, acceptable).
- **Forgetting to copy public/ and .next/static/ in Dockerfile:** Standalone output does NOT include these automatically. Missing this = broken CSS, JS, and icons in Docker.
- **Using `module: esnext` in tsconfig.server.json:** Node.js requires CommonJS or ESM with `.mjs` extension. Use `module: commonjs` for tsc compilation, or esbuild handles this automatically.
- **Building next.config.ts with withSerwist wrapping AND turbopack:** Serwist docs explicitly state it requires webpack. Remove `--turbopack` from dev script if present, or accept that offline SW only works in production builds.

---

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Service worker with offline fallback | Custom fetch event listeners + cache API calls | `@serwist/next` | Precaching, cache versioning, update lifecycle — dozens of edge cases |
| Web app manifest | `public/manifest.json` + manual `<link>` | `app/manifest.ts` | App Router auto-serves at correct URL, auto-injects `<link>` in `<head>` |
| PWA icon maskable generation | Manual Photoshop/Figma work | realfavicongenerator.net | Generates correct safe-zone maskable PNG at all sizes |
| Next.js file tracing for Docker | Manual node_modules copying | `output: 'standalone'` | @vercel/nft handles thousands of transitive deps correctly |

**Key insight:** Service worker offline behavior has many edge cases: cache versioning, update throttling, navigation preload race conditions. Don't implement from scratch — serwist handles all of this.

---

## Common Pitfalls

### Pitfall 1: tsconfig.json noEmit Blocks server.ts Compilation
**What goes wrong:** Running `tsc -p tsconfig.json` produces no JS output. Server.ts cannot be run in Docker.
**Why it happens:** Next.js's tsconfig sets `noEmit: true` intentionally — type checking only, Next.js handles bundling.
**How to avoid:** Create `tsconfig.server.json` that extends main config but overrides `noEmit: false`, `module: commonjs`, `outDir: dist-server`. Or use esbuild.
**Warning signs:** `tsc` runs with no output files, only type errors reported.

### Pitfall 2: process.exit() in migrate-auth.ts Kills the Server
**What goes wrong:** `runBootstrapIfNeeded()` calls `migrate()` from `migrate-auth.ts`, which ends with `process.exit(0)` — the server process exits before starting to serve requests.
**Why it happens:** migrate-auth.ts was designed as a standalone CLI script.
**How to avoid:** Do NOT import and call the migrate file directly. Extract the migration DB operations into a separate `src/lib/bootstrap.ts` that exports an async function returning void (no process.exit).
**Warning signs:** Server starts, prints "Bootstrap complete", then exits with code 0.

### Pitfall 3: public/ and .next/static/ Not in Standalone Output
**What goes wrong:** Docker container starts, app loads blank page with no styles or JS.
**Why it happens:** `output: 'standalone'` only bundles server-side files. Static assets must be explicitly copied.
**How to avoid:** Add to Dockerfile: `COPY --from=builder /app/.next/static ./.next/static` and `COPY --from=builder /app/public ./public`.
**Warning signs:** 404s on `/\_next/static/` and `/icon-*.png` requests.

### Pitfall 4: env_file Path Relative to docker-compose.yml
**What goes wrong:** `env_file: .env.local` in docker-compose.yml but user runs `docker-compose up` from `code/` — Docker Compose looks for `.env.local` in `code/` but the file is at project root.
**Why it happens:** env_file path is relative to the docker-compose.yml location.
**How to avoid:** Place docker-compose.yml at project root (next to `.env.local`). `context: ./code` in the build section points Docker's build context into the code/ subdirectory.
**Warning signs:** Container starts but `MONGODB_URI` is undefined; connection error on boot.

### Pitfall 5: Serwist Breaks with Turbopack
**What goes wrong:** `npm run dev` works, `npm run build` fails with serwist-related webpack errors.
**Why it happens:** Serwist uses webpack plugins internally; turbopack is incompatible.
**How to avoid:** Do not add `--turbopack` to the build script. Dev script can use turbopack (serwist is disabled in development anyway via `disable: process.env.NODE_ENV === 'development'`).
**Warning signs:** Build error mentioning "webpack" or "serwist" with turbopack flag present.

### Pitfall 6: system_config Bootstrap Check Fails on Empty DB
**What goes wrong:** `findOne({ key: 'bootstrapped' })` throws instead of returning null when `system_config` collection doesn't exist.
**Why it happens:** MongoDB returns null for missing documents in existing collections, but the collection may not exist on a brand-new Atlas DB.
**How to avoid:** MongoDB's `findOne` returns null (not throws) even when the collection doesn't exist — the collection is implicitly created on first insert. No defensive collection creation needed. But wrap in try/catch for network errors.
**Warning signs:** Server crashes on first boot with "collection not found" error (rare — only if using older MongoDB driver behavior).

### Pitfall 7: .dockerignore Missing Causes Huge Build Context
**What goes wrong:** `docker-compose up --build` sends 500MB+ of files to Docker daemon (node_modules, .planning, .git, etc.) — build takes minutes before any layer runs.
**Why it happens:** Docker sends entire build context unless .dockerignore excludes items.
**How to avoid:** Create `code/.dockerignore` excluding: `node_modules`, `.next`, `.git`, `.planning`, `.claude`, `*.md`, `data/`, `dist-server/`.
**Warning signs:** `docker build` output shows "Sending build context to Docker daemon 500MB".

---

## Code Examples

Verified patterns from official and inspected sources:

### .env.example — Tiered Structure
```bash
# ============================================================
# team-sync — Environment Variables
# Copy this file to .env.local and fill in your values.
# NEVER commit .env.local to version control.
# ============================================================

# ============================================================
# REQUIRED — Every team member must set these
# ============================================================

# MongoDB Atlas connection string (shared by all team members)
# Get from: Atlas Dashboard → Connect → Drivers
# Format: mongodb+srv://<user>:<password>@<cluster>.mongodb.net/team-sync?retryWrites=true&w=majority
MONGODB_URI=

# Anthropic API key (required for AI-generated thread synopses)
# If absent, auto-threads are still created with a fallback synopsis
# Get from: https://console.anthropic.com/settings/keys
ANTHROPIC_API_KEY=

# JWT signing secret — minimum 32 characters, never share
# Generate with: openssl rand -hex 32
JWT_SECRET=

# JWT expiry — jose format string (e.g. '24h', '7d', '1h')
JWT_EXPIRY=24h

# Base URL for notification links
NEXT_PUBLIC_APP_URL=http://localhost:3000

# ============================================================
# DB HOST — First boot only (remove after initial setup)
# Only the person who owns the Atlas DB needs these.
# Team members joining an existing DB: leave these blank.
# ============================================================

# Host account email — sets the host role on first boot
HOST_EMAIL=

# One-time bootstrap password for the host account
# Change your password immediately after first login
SEED_PASSWORD=

# ============================================================
# OPTIONAL — Customize schedules and email delivery
# ============================================================

# Nightly auto-detect job time (HH:MM 24-hour, default: 23:00)
CRON_AUTO_DETECT_TIME=23:00

# Morning digest job time (HH:MM 24-hour, default: 09:00)
CRON_DIGEST_TIME=09:00

# SMTP — required only for digest email delivery
# In-app digest notifications always work regardless of these settings
EMAIL_FROM=digest@yourteam.local
SMTP_HOST=
SMTP_PORT=587
SMTP_USER=
SMTP_PASS=
```

### package.json — New Production Scripts
```json
{
  "scripts": {
    "dev": "tsx server.ts",
    "build": "next build",
    "build:server": "esbuild server.ts --bundle --platform=node --target=node20 --outfile=dist-server/server.js --external:next --external:mongoose --external:mongodb",
    "start": "tsx server.ts",
    "start:prod": "node dist-server/server.js"
  }
}
```

Note: `--external:mongoose` and `--external:mongodb` are required because these have native bindings that don't bundle cleanly. The Dockerfile must ensure these are available in the standalone output (they will be, as Next.js's trace includes them via the API routes).

**Alternative if native module bundling causes issues:** Use tsc approach instead:
```json
"build:server": "tsc -p tsconfig.server.json"
```

### tsconfig.server.json
```json
{
  "extends": "./tsconfig.json",
  "compilerOptions": {
    "module": "commonjs",
    "moduleResolution": "node",
    "noEmit": false,
    "outDir": "dist-server",
    "target": "ES2020"
  },
  "include": ["server.ts"]
}
```

### serwist — next.config.ts final shape
```typescript
import type { NextConfig } from "next";
import withSerwistInit from "@serwist/next";

const withSerwist = withSerwistInit({
  swSrc: "app/sw.ts",
  swDest: "public/sw.js",
  additionalPrecacheEntries: [{ url: "/offline.html", revision: "1" }],
  disable: process.env.NODE_ENV === "development",
});

const nextConfig: NextConfig = {
  output: "standalone",
};

export default withSerwist(nextConfig);
```

### .dockerignore (lives in code/ directory)
```
node_modules
.next
dist-server
.git
.env.local
.env
*.md
```

---

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| shadowwalker/next-pwa | @serwist/next | 2023-2024 | Original next-pwa unmaintained; serwist is the community successor |
| `public/manifest.json` + manual `<link>` | `app/manifest.ts` (App Router convention) | Next.js 13+ | Auto-served at `/manifest.webmanifest`, auto-linked in `<head>` |
| `output: 'serverless'` (deprecated) | `output: 'standalone'` | Next.js 12 | Standalone is the correct production output; serverless removed |
| Running tsx in Docker | Compile server.ts to JS | Always | tsx is dev-only; compiled JS required for production Docker |
| MongoDB in Docker container | MongoDB Atlas URI | Overridden in discuss-phase | Eliminates local data management; shared DB for all team members |

**Deprecated/outdated (from current .env.example):**
- `AUTH_TOKEN`: Deprecated by Phase 6 auth overhaul — remove from .env.example
- `SEED_ACCOUNTS`: Deprecated by Phase 6 auth overhaul — remove from .env.example

---

## Open Questions

1. **esbuild vs tsc for server.ts: native module handling**
   - What we know: `mongoose` and `mongodb` have native bindings; esbuild may have trouble bundling them without `--external` flags
   - What's unclear: Whether the `--external:mongoose --external:mongodb` approach correctly resolves these from the `.next/standalone/node_modules/` directory at runtime
   - Recommendation: Implement with esbuild + externals first; if runtime resolution fails, fall back to tsc approach with tsconfig.server.json

2. **serwist offline fallback with `/offline.html` vs `/~offline` route**
   - What we know: Serwist docs show `/~offline` as a Next.js App Router page; the CONTEXT.md specifies a `public/offline.html` self-contained file
   - What's unclear: Whether precaching a static `public/offline.html` file (not an App Router page) works identically
   - Recommendation: Use `public/offline.html` as specified in CONTEXT.md with serwist's `additionalPrecacheEntries`. This caches the static file directly — no Next.js rendering needed when offline, which is correct (server may be down).

3. **system_config collection — driver behavior on truly empty Atlas DB**
   - What we know: MongoDB Node.js driver v7 returns null for `findOne` on nonexistent collection (no throw)
   - What's unclear: Atlas M0 behavior specifically when the DB doesn't exist yet (no collections at all)
   - Recommendation: Wrap bootstrap check in try/catch with a log; if collection read fails, proceed as if not bootstrapped (safer failure mode)

---

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Framework | Vitest ^4.1.0 |
| Config file | vitest.config.ts (inferred from package.json test script) |
| Quick run command | `npm run test:run` (from code/ directory) |
| Full suite command | `npm run test:run` (from code/ directory) |

### Phase Requirements → Test Map

| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| DOCK-01 | Dockerfile builds without error | smoke | `docker build -t team-sync-test ./code` (exit 0) | ❌ Wave 0 |
| DOCK-02 | docker-compose up starts app, port 3000 responds | smoke | `docker-compose up -d && sleep 5 && curl -f http://localhost:3000/api/health && docker-compose down` | ❌ Wave 0 |
| PWA-01 | manifest.webmanifest served with correct fields | unit | `npm run test:run -- --testPathPattern=manifest` | ❌ Wave 0 |
| PWA-02 | Service worker registers (sw.js exists in public/) | smoke | Check `public/sw.js` exists after `npm run build` | ❌ Wave 0 |
| PWA-03 | offline.html is well-formed HTML with required content | unit | `npm run test:run -- --testPathPattern=offline` | ❌ Wave 0 |
| BOOT-01 | Bootstrap runs on empty system_config, writes flag | unit | `npm run test:run -- --testPathPattern=bootstrap` | ❌ Wave 0 |
| BOOT-02 | Bootstrap skips when system_config flag present | unit | `npm run test:run -- --testPathPattern=bootstrap` | ❌ Wave 0 |
| BOOT-03 | Bootstrap skips gracefully when HOST_EMAIL absent | unit | `npm run test:run -- --testPathPattern=bootstrap` | ❌ Wave 0 |
| ENV-01 | .env.example contains all three tiered sections | smoke | `grep "REQUIRED\|DB HOST\|OPTIONAL" code/.env.example` | ❌ Wave 0 |

**Non-automated validations (manual gate before phase complete):**
- Lighthouse PWA audit passes (installable + service worker) — run via Chrome DevTools after `docker-compose up`
- Install prompt appears in Chrome nav bar on first visit
- Dismissal persists in localStorage; banner does not reappear
- Settings page re-surfaces install prompt
- Offline page served when Docker is stopped (kill container, navigate to localhost:3000)
- Host first-boot: empty Atlas DB bootstraps automatically with HOST_EMAIL + SEED_PASSWORD
- Non-host second boot: system_config flag found, bootstrap skipped (check logs)

### Sampling Rate
- **Per task commit:** `npm run test:run` from code/ directory
- **Per wave merge:** `npm run test:run` + manual Docker smoke test
- **Phase gate:** Full suite green + Lighthouse PWA audit pass + manual offline verification

### Wave 0 Gaps
- [ ] `code/src/tests/bootstrap.test.ts` — covers BOOT-01, BOOT-02, BOOT-03 (mock mongoose, test runBootstrapIfNeeded)
- [ ] `code/src/tests/manifest.test.ts` — covers PWA-01 (import and call manifest(), assert required fields)
- [ ] Docker smoke tests are shell commands, not Vitest files — document in SETUP.md and verify checklist

---

## Sources

### Primary (HIGH confidence)
- Next.js official docs, `output: 'standalone'` — https://nextjs.org/docs/pages/api-reference/config/next-config-js/output (verified 2026-03-24, version 16.2.1)
- Next.js official PWA guide — https://nextjs.org/docs/app/guides/progressive-web-apps (verified 2026-03-24, lastUpdated 2026-03-20)
- Serwist next.js getting-started — https://serwist.pages.dev/docs/next/getting-started
- MDN: beforeinstallprompt event — https://developer.mozilla.org/en-US/docs/Web/API/Window/beforeinstallprompt_event
- web.dev: Installation prompt — https://web.dev/learn/pwa/installation-prompt
- code/tsconfig.json — inspected directly (noEmit: true, module: esnext — confirms need for separate server tsconfig)
- code/src/scripts/migrate-auth.ts — inspected directly (process.exit(0) — confirms cannot import directly)

### Secondary (MEDIUM confidence)
- hmos.dev: Next.js with Docker, Standalone, and Custom Server — https://hmos.dev/en/nextjs-docker-standalone-and-custom-server (esbuild + tsconfig.server.json pattern; verified against official standalone docs)
- LogRocket: Build a Next.js 16 PWA with true offline support — https://blog.logrocket.com/nextjs-16-pwa-offline-support/ (serwist configuration, webpack requirement)

### Tertiary (LOW confidence — verify if issues arise)
- WebSearch: esbuild external flags for mongoose/mongodb in Docker context (single source, needs validation during implementation)
- WebSearch: system_config MongoDB collection read behavior on empty Atlas DB (no official source found; based on general MongoDB driver behavior)

---

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH — next.config.ts output:standalone verified in official docs; @serwist/next verified in Next.js official guide
- Architecture: HIGH — Dockerfile pattern verified against official Next.js standalone documentation; tsconfig.server.json issue verified by reading actual file
- Pitfalls: HIGH for tsconfig/process.exit/Dockerfile pitfalls (found by direct code inspection); MEDIUM for esbuild native module pitfall (inferred from module type)
- Bootstrap pattern: HIGH — migrate-auth.ts directly inspected; system_config pattern is standard MongoDB single-document flag pattern

**Research date:** 2026-03-24
**Valid until:** 2026-04-24 (30 days — serwist and Docker patterns are stable; Next.js standalone is production-stable)
