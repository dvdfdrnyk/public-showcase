---
phase: 10
slug: mca-parser
status: verified
nyquist_compliant: true
wave_0_complete: false
created: 2026-06-12
---

> **Nyquist coverage is enforced INLINE** in each PLAN.md `<verify><automated>` command. gsd-plan-checker verified on 2026-06-12 that every task across all 19 plans (10-01..10-19) carries an automated verify, with no 3 consecutive implementation tasks lacking one and no watch-mode flags — so `nyquist_compliant: true` reflects the plan-level invariant. The per-task table below is a summary stub; the authoritative per-task verifies live in the plans and are filled into this table as waves execute.

# Phase 10 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.
> SUS is a multi-surface phase: a Python parse-worker (the novel-risk core), a NestJS API, and a Vite/React FE. Each surface carries its own test runner.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | Python worker: pytest 8.x · NestJS API: jest 29.x (mirrors b2b-api) · FE: vitest (mirrors standard-card) |
| **Config file** | Worker: `backend/pyproject.toml` (Wave 0 installs) · API: `backend/jest.config.*` · FE: `frontend/vitest.config.ts` |
| **Quick run command** | Worker: `pytest -q backend/tests/unit` · API: `pnpm --filter @sus/api test -- --testPathPattern <touched>` · FE: `pnpm --filter @sus/frontend test -- --run <touched>` |
| **Full suite command** | Worker: `pytest backend/tests` · API: `pnpm --filter @sus/api test` · FE: `pnpm --filter @sus/frontend test --run` |
| **Estimated runtime** | Worker unit ~10s (OCR/parse integration tests slower, isolate) · API ~30s · FE ~15s |

> Reconciliation is the parsing-pipeline correctness gate (opendataloader exposes no per-element confidence — RESEARCH D-09). Worker tests assert reconciliation math (`opening + credits − debits = closing`, $0.01 tolerance) and scrub-metric formulas against synthetic fixtures, never real PII (D-23).

---

## Sampling Rate

- **After every task commit:** Run the touched surface's **quick run command**.
- **After every plan wave:** Run the touched surface's **full suite command**.
- **Before `/gsd-verify-work`:** All three full suites green.
- **Max feedback latency:** 30 seconds (per-surface quick run).

---

## Per-Task Verification Map

> Filled during planning — one row per task as plans are written. Every task must map to an `<automated>` verify command or a Wave 0 dependency. Threat Ref ties each task to its PLAN.md `<threat_model>` entry (security gate, ASVS L1).

| Task ID | Plan | Wave | Requirement | Threat Ref | Secure Behavior | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|------------|-----------------|-----------|-------------------|-------------|--------|
| 10-01-01 | 01 | 0 | (Wave 0) | — | N/A | infra | `pytest -q backend/tests/unit` / `pnpm --filter @sus/api test` | ❌ W0 | ⬜ pending |

---

## Wave 0 Requirements

- [ ] Python worker test scaffold — `backend/tests/conftest.py` (synthetic statement fixtures: clean, scanned, recon-failure, fraud-flag, duplicate, multi-offer) + `pyproject.toml` with pytest.
- [ ] NestJS API test scaffold — jest config + tenancy/audit e2e harness mirroring `b2b-api` (dedicated test Postgres, never the live DB — project memory).
- [ ] FE test scaffold — vitest config mirroring `standard-card`.
- [ ] Synthetic fixtures only — no real bank-statement PII enters the repo (D-23); fixtures + starter funder signatures are test-only and do not carry into Phase 11.

*Wave 0 installs all three runners and the 5 selling-state fixtures (SPEC acceptance states).*

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| v1-mockup visual fidelity (pixel-faithful FE per D-01) | FE screens | Visual match cannot be asserted programmatically | Render each React screen beside `frontend/reference/standard-underwriting-system-v1.html`; eyeball-match layout/tokens/spacing |
| Fit-score formula correctness | D-14 | User reviews the agent-designed 0–100 weighted-similarity formula before lock | Walk through the per-criterion contribution breakdown on a sample deal; user signs off (gates the matching wave only) |

*Other behaviors (parse → reconcile → scrub, knockouts, simulated send, response tracking) have automated worker/API verification against synthetic fixtures.*

---

## Validation Sign-Off

- [x] All tasks have `<automated>` verify or Wave 0 dependencies (gsd-plan-checker verified 2026-06-12)
- [x] Sampling continuity: no 3 consecutive tasks without automated verify (verified)
- [x] Wave 0 covers all MISSING references (10-01..10-03 establish runners + fixtures)
- [x] No watch-mode flags (verified)
- [x] Feedback latency < 30s (per-surface quick run)
- [x] `nyquist_compliant: true` set in frontmatter

**Approval:** approved 2026-06-12 (gsd-plan-checker verified plan-level Nyquist coverage; per-task table populates during execution)
