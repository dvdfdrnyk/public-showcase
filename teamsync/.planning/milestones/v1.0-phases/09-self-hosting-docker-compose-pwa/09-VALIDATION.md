---
phase: 9
slug: 09-self-hosting-docker-compose-pwa
status: draft
nyquist_compliant: false
wave_0_complete: false
created: 2026-03-24
---

# Phase 9 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | vitest (existing) + docker CLI + manual browser checks |
| **Config file** | `code/vitest.config.ts` (existing) |
| **Quick run command** | `cd code && npm run test:run` |
| **Full suite command** | `cd code && npm run test:run` |
| **Estimated runtime** | ~30 seconds (unit tests) + manual Docker/browser steps |

---

## Sampling Rate

- **After every task commit:** Run `cd code && npm run test:run`
- **After every plan wave:** Run full suite + manual Docker healthcheck for infra waves
- **Before `/gsd:verify-work`:** Full suite must be green + Docker build must succeed
- **Max feedback latency:** ~60 seconds for unit tests; Docker build is slow (3-5 min), run per-wave only

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|-----------|-------------------|-------------|--------|
| 9-01-01 | 01 | 1 | DOCKER | file-check | `test -f code/tsconfig.server.json` | ❌ W0 | ⬜ pending |
| 9-01-02 | 01 | 1 | DOCKER | file-check | `test -f code/Dockerfile` | ❌ W0 | ⬜ pending |
| 9-01-03 | 01 | 1 | DOCKER | file-check | `test -f docker-compose.yml` | ❌ W0 | ⬜ pending |
| 9-02-01 | 02 | 2 | BOOTSTRAP | unit | `cd code && npm run test:run -- src/lib/bootstrap.test.ts` | ❌ W0 | ⬜ pending |
| 9-03-01 | 03 | 2 | PWA | file-check | `test -f code/app/manifest.ts` | ❌ W0 | ⬜ pending |
| 9-03-02 | 03 | 2 | PWA | file-check | `test -f code/app/sw.ts` | ❌ W0 | ⬜ pending |
| 9-04-01 | 04 | 3 | PWA-UI | file-check | `test -f code/public/offline.html` | ❌ W0 | ⬜ pending |
| 9-05-01 | 05 | 4 | MANUAL | manual | docker build + curl localhost:3000 | N/A | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `code/src/lib/bootstrap.test.ts` — unit test stubs for bootstrap logic (system_config check, skip on flag found, run migrate logic on empty DB)
- [ ] `code/tsconfig.server.json` — separate TypeScript config for server.ts compilation (must exist before builder stage runs)

*Existing vitest infrastructure covers test execution — no new framework needed.*

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Docker image builds successfully | DOCKER | Requires Docker daemon; cannot run in vitest | `docker build -t team-sync ./code` — must exit 0 |
| docker-compose up starts app | DOCKER | Requires Docker daemon | `docker-compose up -d && sleep 10 && curl -f http://localhost:3000/api/health` |
| PWA installable in Chrome/Edge | PWA | Browser UI action | Open localhost:3000 in Chrome → install prompt appears in nav or address bar |
| Offline page appears when container stopped | PWA | Service worker lifecycle | Install PWA → `docker-compose stop` → click PWA icon → verify offline.html renders |
| Bootstrap runs once on empty DB | BOOTSTRAP | Requires live Atlas connection | First boot with empty DB → host account created → system_config has bootstrapped flag |
| Bootstrap skipped on second boot | BOOTSTRAP | Requires live Atlas connection | Restart container → logs show "Bootstrap: already complete, skipping" |
| Settings page shows Install section | PWA-UI | Browser UI | Open /settings → verify "Install app" section is present |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 60s (unit) / per-wave (Docker)
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
