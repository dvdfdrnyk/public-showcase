---
phase: 3
slug: authentication-user-management
status: draft
nyquist_compliant: false
wave_0_complete: false
created: 2026-04-01
---

# Phase 3 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | Jest (NestJS default) |
| **Config file** | None — Wave 0 must create `apps/api/jest.config.ts` |
| **Quick run command** | `npx jest --testPathPattern=auth --no-coverage` |
| **Full suite command** | `npx jest --coverage` |
| **Estimated runtime** | ~30 seconds |

---

## Sampling Rate

- **After every task commit:** Run `npx jest --testPathPattern=auth --no-coverage`
- **After every plan wave:** Run `npx jest --coverage`
- **Before `/gsd:verify-work`:** Full suite must be green
- **Max feedback latency:** 30 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|-----------|-------------------|-------------|--------|
| 3-??-01 | 01 | 0 | AUTH-01 | unit | `npx jest auth.service.spec.ts -t "signup"` | ❌ W0 | ⬜ pending |
| 3-??-02 | 01 | 0 | AUTH-02 | unit | `npx jest jwt.strategy.spec.ts` | ❌ W0 | ⬜ pending |
| 3-??-03 | 01 | 0 | AUTH-03 | manual | Manual — verify in browser | N/A | ⬜ pending |
| 3-??-04 | 01 | 0 | AUTH-04 | unit | `npx jest auth.service.spec.ts -t "logout"` | ❌ W0 | ⬜ pending |
| 3-??-05 | 01 | 0 | AUTH-05 | unit | `npx jest users.service.spec.ts` | ❌ W0 | ⬜ pending |
| 3-??-06 | 01 | 0 | FOUND-04 | unit | `npx jest jwt-auth.guard.spec.ts` | ❌ W0 | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `apps/api/jest.config.ts` — Jest configuration for NestJS
- [ ] `apps/api/src/auth/__tests__/jwt.strategy.spec.ts` — JWT strategy unit tests with mocked JWKS
- [ ] `apps/api/src/auth/__tests__/jwt-auth.guard.spec.ts` — Guard unit tests with mocked Redis
- [ ] `apps/api/src/auth/__tests__/auth.service.spec.ts` — Logout service tests (Cognito mock + Redis mock)
- [ ] `apps/api/src/users/__tests__/users.service.spec.ts` — User CRUD + onboarding state transition tests
- [ ] `apps/api/src/users/__tests__/users.controller.spec.ts` — Controller endpoint tests
- [ ] `apps/api/test/jest-e2e.config.ts` — E2E test configuration
- [ ] Framework install: `npm install -D jest @types/jest ts-jest @nestjs/testing`

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Session persists via refresh token | AUTH-03 | Client-side Amplify behavior; requires browser interaction | Sign in via UI, close/reopen tab, verify token refresh keeps session alive without re-login |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 30s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
