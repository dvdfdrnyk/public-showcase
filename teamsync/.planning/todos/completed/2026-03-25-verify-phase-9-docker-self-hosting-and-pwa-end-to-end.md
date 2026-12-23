---
created: 2026-03-25T03:55:36.634Z
title: Verify Phase 9 Docker self-hosting and PWA end-to-end
area: general
resolves_phase: 15
files: []
---

## Problem

Phase 9 (self-hosting Docker Compose + PWA) was built but the final plan (09-05) requires human verification of the complete implementation. Docker build, bootstrap flow, PWA installability, and offline fallback all require manual testing in a browser and running Docker.

## Solution

Complete the following 7 verification steps and then mark plan 09-05 as approved:

**Step 1: Next.js build**
```bash
cd code && npm run build
```
Expected: Build completes without errors. `.next/standalone/` directory exists.

**Step 2: Server compilation**
```bash
cd code && npm run build:server
```
Expected: `dist-server/server.js` created with no errors.

**Step 3: Docker Compose** (requires Docker Desktop running)
```bash
cp code/.env.example .env.local
# Fill in: MONGODB_URI, JWT_SECRET (openssl rand -hex 32), NEXT_PUBLIC_APP_URL=http://localhost:3000
# First-time DB host: also set HOST_EMAIL and SEED_PASSWORD
docker-compose up --build
```
Expected: Container builds and starts. Logs show `> Server ready on http://0.0.0.0:3000`. App loads at http://localhost:3000.

**Step 4: Offline fallback**
```bash
docker-compose down
```
Navigate to http://localhost:3000 in Chrome or Edge.
Expected: Styled offline page with "Run `docker-compose up`" instruction — NOT a browser "can't be reached" error.

**Step 5: No deprecated env vars**
```bash
grep "AUTH_TOKEN\|SEED_ACCOUNTS" code/.env.example
```
Expected: No matches.

**Step 6: PWA install prompt**
Visit http://localhost:3000 in Chrome. Look for "Install app" link in nav bar or install icon in the address bar.

**Step 7: Settings install section**
Navigate to http://localhost:3000/settings. Confirm "Install app" collapsible section is present.

Once all pass, resume the checkpoint in plan 09-05 with "approved".
