---
phase: 5
slug: ibkr-custodial-accounts
status: draft
nyquist_compliant: true
wave_0_complete: false
created: 2026-03-31
---

# Phase 5 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | jest 29.x + ts-jest |
| **Config file** | `apps/api/jest.config.ts` |
| **Quick run command** | `npx jest --testPathPattern=ibkr --no-coverage` |
| **Full suite command** | `npx jest --coverage` |
| **Integration tests** | `IBKR_PAPER_CREDENTIALS_AVAILABLE=true npx jest --testPathPattern=ibkr-integration` |
| **Estimated runtime** | ~30 seconds (unit), ~5 min (integration) |

---

## Sampling Rate

- **After every task commit:** Run `npx jest --testPathPattern=ibkr --no-coverage`
- **After every plan wave:** Run `npx jest --coverage`
- **Before `/gsd:verify-work`:** Full suite with `--coverage` must be green and meet D-24 thresholds
- **Max feedback latency:** 30 seconds (unit tests)

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Test Type | Automated Command | Test File | Status |
|---------|------|------|-------------|-----------|-------------------|-----------|--------|
| 5-01-01 | 01 | 1 | PORT-05 | unit | `npx jest --testPathPattern=kyc-info --no-coverage` | `apps/api/src/user/__tests__/kyc-info.spec.ts` | W0 pending |
| 5-01-02 | 01 | 1 | PORT-05 | unit | `npx jest --testPathPattern="ibkr-(auth\|web-api)" --no-coverage` | `apps/api/src/ibkr/__tests__/ibkr-auth.service.spec.ts`, `apps/api/src/ibkr/__tests__/ibkr-web-api.service.spec.ts` | W0 pending |
| 5-01-03 | 01 | 1 | PORT-05 | unit | `npx jest --testPathPattern="(kyc-info\|user.controller)" --no-coverage` | `apps/api/src/user/__tests__/user.controller.spec.ts` | W0 pending |
| 5-02-01 | 02 | 2 | PORT-05 | unit | `npx jest --testPathPattern="ibkr\\.(service\|controller)" --no-coverage` | `apps/api/src/ibkr/__tests__/ibkr.service.spec.ts`, `apps/api/src/ibkr/__tests__/ibkr.controller.spec.ts` | pending |
| 5-02-02 | 02 | 2 | PORT-06 | unit | `cd infra/sam/ibkr-polling && npx jest --no-coverage` | `infra/sam/ibkr-polling/src/__tests__/handler.spec.ts` | pending |
| 5-03-01 | 03 | 2 | PORT-05 | synth | `cd infra/cdk && npx cdk synth --no-staging` | N/A (CDK synthesis) | pending |
| 5-03-02 | 03 | 2 | PORT-05 | unit | `npx jest --testPathPattern=ibkr-tws --no-coverage` | `apps/api/src/ibkr/__tests__/ibkr-tws.service.spec.ts` | pending |
| 5-04-01 | 04 | 3 | PORT-05, PORT-06 | integration + config | `npx jest --testPathPattern=ibkr --coverage` | `apps/api/src/ibkr/__tests__/ibkr-integration.spec.ts` | pending |

*Status: pending / W0 pending / green / red / flaky*

---

## Wave 0 Requirements

Plan 01 Task 1 creates all Wave 0 test stubs:

- [ ] `apps/api/src/ibkr/__tests__/ibkr-auth.service.spec.ts` — stubs for OAuth JWT token management
- [ ] `apps/api/src/ibkr/__tests__/ibkr-web-api.service.spec.ts` — stubs for account creation and status polling
- [ ] `apps/api/src/user/__tests__/kyc-info.spec.ts` — full tests for Zod KYC validation
- [ ] `apps/api/src/ibkr/__tests__/fixtures/ibkr.ts` — shared fixtures (mock IBKR API responses, status codes, user data)

---

## Coverage Thresholds (D-24)

| Metric | Threshold |
|--------|-----------|
| Lines | 80% |
| Branches | 70% |
| Functions | 70% |
| Statements | 80% |

Configured in `apps/api/jest.config.ts` and `infra/sam/ibkr-polling/jest.config.ts` by Plan 04.

---

## Integration Test Scenarios (D-23)

Gated by `IBKR_PAPER_CREDENTIALS_AVAILABLE=true`. Created by Plan 04.

| Scenario | Description | Timeout |
|----------|-------------|---------|
| Happy path | KYC -> account created -> status polled -> active | 120s |
| Rejection | Invalid data -> rejected -> ibkr_failed | 120s |
| OAuth refresh | Token expiry -> auto-refresh -> subsequent call succeeds | 60s |
| TWS connectivity | Connect -> health check -> disconnect -> heartbeat reconnect | 60s |

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| IBKR sub-account creation succeeds in sandbox | PORT-05 | Requires live IBKR sandbox credentials | POST account creation endpoint, verify IBKR returns account ID |
| OAuth `private_key_jwt` token accepted by IBKR | PORT-05 | Requires live IBKR sandbox | Inspect network traffic for 200 on token exchange |
| Base64 encoding accepted by IBKR POST endpoint | PORT-05 | Sandbox only | Submit account with and without base64 encoding, observe response |
| Account status transitions visible in UI | PORT-06 | Requires IBKR side state changes | Set DB status to each value (pending/active/failed), verify UI updates |
| IBKR API error surfaces in UI as user-readable message | PORT-06 | Requires triggering real IBKR error | Submit invalid data, confirm error shown in profile UI |

---

## Validation Sign-Off

- [x] All tasks have `<automated>` verify or Wave 0 dependencies
- [x] Sampling continuity: no 3 consecutive tasks without automated verify
- [x] Wave 0 covers all MISSING references
- [x] No watch-mode flags
- [x] Feedback latency < 30s
- [x] `nyquist_compliant: true` set in frontmatter
- [x] D-24 coverage thresholds planned (Plan 04)
- [x] D-23 integration test scenarios planned (Plan 04)

**Approval:** pending execution
