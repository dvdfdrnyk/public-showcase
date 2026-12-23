---
phase: 6
slug: auth-overhaul
status: draft
nyquist_compliant: false
wave_0_complete: false
created: 2026-03-18
---

# Phase 6 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | Vitest 4.1.0 |
| **Config file** | `code/vitest.config.ts` |
| **Quick run command** | `npm run test:run -- src/app/api/auth` (from `code/`) |
| **Full suite command** | `npm run test:run` (from `code/`) |
| **Estimated runtime** | ~15 seconds |

---

## Sampling Rate

- **After every task commit:** Run `npm run test:run -- src/app/api/auth`
- **After every plan wave:** Run `npm run test:run`
- **Before `/gsd:verify-work`:** Full suite must be green
- **Max feedback latency:** ~15 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|-----------|-------------------|-------------|--------|
| 6-01-01 | 01 | 0 | AUTH-01 | unit | `npm run test:run -- src/app/api/auth/register/route.test.ts` | ❌ W0 | ⬜ pending |
| 6-01-02 | 01 | 0 | AUTH-03 | unit | `npm run test:run -- src/app/api/auth/login/route.test.ts` | ❌ W0 | ⬜ pending |
| 6-01-03 | 01 | 0 | AUTH-04 | unit | `npm run test:run -- src/app/api/auth/logout/route.test.ts` | ❌ W0 | ⬜ pending |
| 6-01-04 | 01 | 0 | AUTH-02 | unit | `npm run test:run -- src/app/api/auth/accounts/[id]/status/route.test.ts` | ❌ W0 | ⬜ pending |
| 6-01-05 | 01 | 0 | AUTH-03,AUTH-04,AUTH-06 | unit | `npm run test:run -- src/lib/auth.test.ts` | ❌ W0 | ⬜ pending |
| 6-02-01 | 02 | 1 | AUTH-01,AUTH-02,AUTH-03,AUTH-04,AUTH-06 | unit | `npm run test:run -- src/lib/auth.test.ts` | ❌ W0 | ⬜ pending |
| 6-02-02 | 02 | 1 | AUTH-01 | unit | `npm run test:run -- src/app/api/auth/register/route.test.ts` | ❌ W0 | ⬜ pending |
| 6-02-03 | 02 | 1 | AUTH-03 | unit | `npm run test:run -- src/app/api/auth/login/route.test.ts` | ❌ W0 | ⬜ pending |
| 6-02-04 | 02 | 1 | AUTH-04 | unit | `npm run test:run -- src/app/api/auth/logout/route.test.ts` | ❌ W0 | ⬜ pending |
| 6-02-05 | 02 | 1 | AUTH-02 | unit | `npm run test:run -- src/app/api/auth/accounts/[id]/status/route.test.ts` | ❌ W0 | ⬜ pending |
| 6-03-01 | 03 | 1 | AUTH-05 | manual | N/A — code review audit | manual-only | ⬜ pending |
| 6-04-01 | 04 | 2 | AUTH-01,AUTH-02,AUTH-06 | unit | `npm run test:run` | ❌ W0 | ⬜ pending |
| 6-05-01 | 05 | 2 | AUTH-03,AUTH-06 | unit | `npm run test:run` | ❌ W0 | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `src/app/api/auth/register/route.test.ts` — stubs for AUTH-01 (register creates pending account, duplicate email 409)
- [ ] `src/app/api/auth/login/route.test.ts` — stubs for AUTH-03 (valid credentials → cookie set, invalid → 401)
- [ ] `src/app/api/auth/logout/route.test.ts` — stubs for AUTH-04 (jti added to revoked_tokens, cookie cleared)
- [ ] `src/app/api/auth/accounts/[id]/status/route.test.ts` — stubs for AUTH-02 (approve/deny/suspend; non-host 403)
- [ ] `src/lib/auth.test.ts` — replace existing token-based stubs with JWT-based stubs; cover AUTH-03 withAuth (missing cookie → 401), AUTH-04 (revoked jti → 401), AUTH-06 (status !== 'active' → 401)

*Note: Existing test files (accounts, projects, updates, notifications) mock `withAuth` — those mocks must be updated to return `AccountDocument` objects with `status: 'active'` and `role: 'member'` and omit `token`. This is a Wave 0 prerequisite.*

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| All route handlers use `user._id` from injected `user`, not `process.env` | AUTH-05 | Static code audit — no runtime test possible | Grep all files in `src/app/api/` for `process.env` references to identity; confirm none outside `/api/auth/` and `.env` loading |
| Middleware redirects unauthenticated browser navigation to `/login` | AUTH-03 | Next.js middleware runs in Edge Runtime — not easily unit-testable | Open browser, clear cookies, navigate to `/projects` — confirm redirect to `/login` |
| Approved user can log in after host approval | AUTH-02 | Multi-step flow requiring real DB state change | 1. Register → pending; 2. Host approves via `/settings`; 3. User logs in → `/projects` |
| Suspended account's existing session is rejected immediately | AUTH-06 | Requires active session + DB mutation | 1. Log in as user; 2. Host suspends via `/settings`; 3. Make any API call from the active session — confirm 401 |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 15s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
