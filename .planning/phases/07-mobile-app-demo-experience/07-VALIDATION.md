---
phase: 7
slug: mobile-app-demo-experience
status: draft
nyquist_compliant: false
wave_0_complete: false
created: 2026-03-31
---

# Phase 7 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | vitest (Wave 0 installs) |
| **Config file** | `vitest.config.ts` — Wave 0 creates |
| **Quick run command** | `npm run test -- --run` |
| **Full suite command** | `npm run test -- --run` |
| **Estimated runtime** | ~15 seconds |

---

## Sampling Rate

- **After every task commit:** Run `npm run test -- --run`
- **After every plan wave:** Run `npm run test -- --run`
- **Before `/gsd:verify-work`:** Full suite must be green
- **Max feedback latency:** 15 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|-----------|-------------------|-------------|--------|
| 07-01-01 | 01 | 0 | APP-01 | unit | `npm run test -- --run src/context/DemoContext.test.tsx` | ❌ W0 | ⬜ pending |
| 07-01-02 | 01 | 0 | APP-02 | unit | `npm run test -- --run src/lib/demoAccounts.test.ts` | ❌ W0 | ⬜ pending |
| 07-01-03 | 01 | 0 | APP-05 | unit | `npm run test -- --run src/components/CardRender.test.tsx` | ❌ W0 | ⬜ pending |
| 07-01-04 | 01 | 0 | APP-07 | unit | `npm run test -- --run src/pages/Transfer.test.tsx` | ❌ W0 | ⬜ pending |
| 07-01-05 | 01 | 0 | APP-07 | unit | `npm run test -- --run src/pages/Concierge.test.tsx` | ❌ W0 | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `npm install -D vitest @testing-library/react @testing-library/user-event jsdom @vitejs/plugin-react` — test framework
- [ ] `vitest.config.ts` or `vite.config.ts` test configuration — configure jsdom environment
- [ ] `src/context/DemoContext.test.tsx` — stubs for APP-01
- [ ] `src/lib/demoAccounts.test.ts` — stubs for APP-02
- [ ] `src/components/CardRender.test.tsx` — stubs for APP-05
- [ ] `src/pages/Transfer.test.tsx` — stubs for APP-07 (Transfer)
- [ ] `src/pages/Concierge.test.tsx` — stubs for APP-07 (Concierge)

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Face ID tap → Low Risk demo entry | APP-01 | Biometric simulation requires device interaction | Tap Face ID button on SignIn screen; verify Home loads with ~$512K portfolio and Low Risk credit state |
| Visual card freeze state (Critical account) | APP-05 | Visual greyed-out state and banner not automatable by unit test | Sign in as criticalrisk@demo.com; verify Card screen shows greyed card + "Your collateral transfer has been initiated" banner |
| Concierge new request session persistence | APP-07 | Session state (not DOM) persistence requires manual navigation | Submit new concierge request; navigate away and back; verify request appears in active list |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 15s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
