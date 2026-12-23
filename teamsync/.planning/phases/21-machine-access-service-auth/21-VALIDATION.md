---
phase: 21
slug: machine-access-service-auth
status: draft
nyquist_compliant: false
wave_0_complete: false
created: 2026-07-24
---

# Phase 21 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.
> Detailed scenario→test mapping lives in `21-RESEARCH.md` § Validation Architecture
> (all 12 §5.4 adversarial scenarios mapped to test types/commands). The authoritative
> acceptance suite is the CISO spec §5.4.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | vitest |
| **Config file** | `code/vitest.config.ts` |
| **Quick run command** | `cd code && pnpm test:run <changed-path>` |
| **Full suite command** | `cd code && pnpm test:run` |
| **Type gate** | `cd code && pnpm exec tsc --noEmit` |
| **Lint gate** | `cd code && pnpm lint` (0 errors required) |
| **Estimated runtime** | ~full suite baseline was 1176 tests at v2.0.7 |

---

## Sampling Rate

- **After every task commit:** Run the quick command for the changed area.
- **After every plan wave:** Run the full suite + tsc + lint.
- **Before `/gsd:verify-work` / `/gsd:secure-phase`:** Full suite green + the §5.4 adversarial
  suite green.
- **Max feedback latency:** targeted test run (seconds); full suite (minutes).

---

## Per-Task Verification Map

> Populated during planning (planner emits task IDs) and filled/audited by the nyquist auditor.
> Each of SR-01…SR-18 carries a falsifiable Verify criterion in the spec; each T-01…T-12 threat
> maps to at least one §5.4 negative scenario.

| Task ID | Plan | Wave | Requirement | Threat Ref | Secure Behavior | Test Type | Automated Command | Status |
|---------|------|------|-------------|------------|-----------------|-----------|-------------------|--------|
| _tbd_ | _tbd_ | _tbd_ | SR-01…18 | T-01…12 | see spec §5.4 | unit/integration/negative | `pnpm test:run` | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

Per `21-RESEARCH.md`, no new test framework is needed (vitest is resident) and no new runtime
dependency is required (all crypto is Node built-ins). Wave-0 stubs to create during planning:

- [ ] Adversarial suite scaffold mirroring `code/src/app/api/auth/github/callback/route.test.ts`
      + `code/src/test-utils/auth.ts` (`makeAuthCookie` supplies the cookie-replay negative for T-01).
- [ ] Synthetic-account/data fixtures for the 12 §5.4 scenarios (no real accounts).

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Device-flow enrollment against real GitHub | SR-03 | Requires a real GitHub device-code grant + org membership | Operator runs the mint CLI enrollment against a test org member; automated tests use the injectable transport seam. |
| Settings opt-in toggle visual/UX | SR-10 | Single checkbox on the settings surface (no full UI-SPEC) | Operator toggles `machine_access_opt_in` and confirms a machine read returns email/handle only when true. |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Every T-01…T-12 has a covering §5.4 negative test
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
