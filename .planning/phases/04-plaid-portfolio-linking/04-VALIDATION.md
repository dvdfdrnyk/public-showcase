---
phase: 4
slug: plaid-portfolio-linking
status: draft
nyquist_compliant: false
wave_0_complete: false
created: 2026-03-26
---

# Phase 4 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | Jest 29.x (NestJS default) |
| **Config file** | `apps/api/jest.config.ts` (Wave 0 installs if missing) |
| **Quick run command** | `npm run test --workspace=apps/api -- --testPathPattern=portfolio` |
| **Full suite command** | `npm run test:cov --workspace=apps/api` |
| **Estimated runtime** | ~90 seconds |

---

## Sampling Rate

- **After every task commit:** Run `npm run test --workspace=apps/api -- --testPathPattern=portfolio`
- **After every plan wave:** Run `npm run test:cov --workspace=apps/api`
- **Before `/gsd:verify-work`:** Full suite must be green
- **Max feedback latency:** 90 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|-----------|-------------------|-------------|--------|
| 4-01-01 | 01 | 1 | PORT-01 | unit | `npm run test -- --testPathPattern=portfolio.service` | W0 | pending |
| 4-01-02 | 01 | 1 | PORT-01 | unit | `npm run test -- --testPathPattern=portfolio.controller` | W0 | pending |
| 4-01-03 | 01 | 1 | PORT-03 | unit | `npm run test -- --testPathPattern=plaid-webhook.guard` | W0 | pending |
| 4-02-01 | 02 | 2 | PORT-01, PORT-02 | unit | `npm run test -- --testPathPattern=portfolio.service.spec` | W0 | pending |
| 4-02-02 | 02 | 2 | PORT-01, PORT-02 | unit | `npm run test -- --testPathPattern=portfolio.controller.spec` | W0 | pending |
| 4-03-01 | 03 | 3 | PORT-03 | unit | `npm run test -- --testPathPattern=plaid-webhook-investments` | W0 | pending |
| 4-03-02 | 03 | 3 | PORT-04 | unit | `npm run test -- --testPathPattern=plaid-webhook-item` | W0 | pending |
| 4-04-01 | 04 | 4 | PORT-04 | unit | `npm run test -- --testPathPattern=scheduled-refresh` | W0 | pending |
| 4-04-02 | 04 | 4 | PORT-01-04 | integration | `npm run test -- --testPathPattern=portfolio.integration` | W0 | pending |

*Status: pending / green / red / flaky*

---

## Wave 0 Requirements

Wave 0 test stubs are created by Plan 01, Task 2. The following test files must exist as `.todo()` stubs before Plans 02-04 execute:

- [ ] `apps/api/src/portfolio/__tests__/portfolio.service.spec.ts` — stubs for PORT-01, PORT-02 (link, exchange, get holdings, refresh, unlink)
- [ ] `apps/api/src/portfolio/__tests__/portfolio.controller.spec.ts` — stubs for PORT-01 (API endpoints: link-token, exchange-token, holdings, refresh, accounts, delete account)
- [ ] `apps/api/src/portfolio/__tests__/plaid-webhook.guard.spec.ts` — stubs for PORT-03 (webhook signature verification guard)
- [ ] `apps/api/src/portfolio/__tests__/plaid-webhook-investments.spec.ts` — stubs for PORT-03 (INVESTMENTS_DEFAULT_UPDATE handler)
- [ ] `apps/api/src/portfolio/__tests__/plaid-webhook-item.spec.ts` — stubs for PORT-04 (ITEM_LOGIN_REQUIRED, PENDING_EXPIRATION, ERROR handlers)
- [ ] `apps/api/src/portfolio/__tests__/portfolio.integration.spec.ts` — stubs for D-37 scenarios (happyPath, tokenExpiry, rateLimitResponse, accountRemoval)
- [ ] `lambda/scheduled-refresh/handler.spec.ts` — stubs for scheduled refresh handler iteration and error handling
- [ ] `apps/api/src/portfolio/__tests__/fixtures/plaid-responses.ts` — shared Plaid API response fixtures (holdings, securities, accounts, webhooks)
- [ ] Jest coverage threshold enforcement in `apps/api/jest.config.ts` — 80% lines, 70% branches (per CONTEXT D-35)

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Plaid Link OAuth flow (Fidelity/Schwab OAuth redirect) | PORT-01 | Requires live browser + OAuth redirect to brokerage site | Use `tools/plaid-test-harness.html` against Sandbox; manually verify redirect completes and public_token exchanged |
| Plaid Sandbox happy path end-to-end | PORT-01 | Full browser flow with Plaid Link Web SDK | Open `tools/plaid-test-harness.html`, link a Sandbox institution, verify holdings appear via `GET /portfolio/holdings` |
| Webhook delivery from Plaid Sandbox | PORT-03, PORT-04 | Requires ngrok tunnel + Plaid Dashboard webhook config | Run ngrok, register URL in Plaid Dashboard, trigger webhook, verify DB state updates |
| AWS EventBridge Scheduler -> Lambda invocation | PORT-03 | Requires deployed staging environment | Deploy to staging, verify Lambda fires at 6:00 AM UTC and updates `portfolio_holdings.updated_at` |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 90s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
