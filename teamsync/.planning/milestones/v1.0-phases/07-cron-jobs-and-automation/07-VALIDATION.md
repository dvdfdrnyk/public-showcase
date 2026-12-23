---
phase: 7
slug: cron-jobs-and-automation
status: draft
nyquist_compliant: false
wave_0_complete: false
created: 2026-03-18
---

# Phase 7 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | Vitest 4.x |
| **Config file** | `code/vitest.config.ts` |
| **Quick run command** | `cd code && npx vitest run src/jobs` |
| **Full suite command** | `cd code && npx vitest run` |
| **Estimated runtime** | ~15 seconds |

---

## Sampling Rate

- **After every task commit:** Run `cd code && npx vitest run src/jobs`
- **After every plan wave:** Run `cd code && npx vitest run`
- **Before `/gsd:verify-work`:** Full suite must be green
- **Max feedback latency:** 15 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|-----------|-------------------|-------------|--------|
| 7-W0-01 | 01 | 0 | CRON-01 | unit | `npx vitest run src/jobs/utils/git-detection.test.ts -x` | ❌ W0 | ⬜ pending |
| 7-W0-02 | 01 | 0 | CRON-01 | unit | `npx vitest run src/jobs/utils/local-detection.test.ts -x` | ❌ W0 | ⬜ pending |
| 7-W0-03 | 01 | 0 | CRON-02 | unit | `npx vitest run src/jobs/utils/synopsis.test.ts -x` | ❌ W0 | ⬜ pending |
| 7-W0-04 | 01 | 0 | CRON-01,02,03,NOTF-09 | unit | `npx vitest run src/jobs/auto-detect.test.ts -x` | ❌ W0 | ⬜ pending |
| 7-W0-05 | 01 | 0 | CRON-04,05 | unit | `npx vitest run src/jobs/digest.test.ts -x` | ❌ W0 | ⬜ pending |
| 7-W0-06 | 01 | 0 | CRON-06 | unit | `npx vitest run src/jobs/reset-today-status.test.ts -x` | ❌ W0 | ⬜ pending |
| 7-W0-07 | 01 | 0 | CRON-02 rate limit | unit | `npx vitest run src/app/api/updates/[threadId]/regenerate-synopsis/route.test.ts -x` | ❌ W0 | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `code/src/jobs/utils/git-detection.test.ts` — stubs for CRON-01 (git log parsing, author extraction)
- [ ] `code/src/jobs/utils/local-detection.test.ts` — stubs for CRON-01 (local snapshot comparison)
- [ ] `code/src/jobs/utils/synopsis.test.ts` — stubs for CRON-02 (Anthropic API call, null-on-failure)
- [ ] `code/src/jobs/auto-detect.test.ts` — stubs for CRON-01, CRON-02, CRON-03, NOTF-09
- [ ] `code/src/jobs/digest.test.ts` — stubs for CRON-04, CRON-05
- [ ] `code/src/jobs/reset-today-status.test.ts` — stubs for CRON-06
- [ ] `code/src/app/api/updates/[threadId]/regenerate-synopsis/route.test.ts` — stubs for 30s rate limit
- [ ] Install new deps: `npm install node-cron @anthropic-ai/sdk nodemailer && npm install --save-dev @types/nodemailer @types/node-cron` (in `code/`)

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| node-cron fires at correct configured time | CRON-01, CRON-04, CRON-06 | Requires waiting for real clock tick; no mock scheduler in unit tests | Set `CRON_AUTO_DETECT_TIME` to 1-2 min in future, start `server.ts`, confirm log output when time is reached |
| git log actually scans a real local repo path | CRON-01 | Requires a live git repo on disk with recent commits | Configure a test project with `tracking_mode: "auto"` and a local git `paths[]` entry; trigger `runAutoDetect()` manually via REPL and verify thread created |
| Nodemailer sends email to configured SMTP | CRON-04 | Requires live SMTP server (e.g. Mailtrap) | Set `SMTP_*` env vars to Mailtrap, trigger digest job, confirm email arrives in Mailtrap inbox |
| Retry button appears only on `synopsis_fallback: true` threads | CRON-02 | Visual UI check | Create a thread with `synopsis_fallback: true` in DB directly; load thread modal, confirm button visible; load normal thread, confirm button absent |
| 30s rate limit blocks second retry request | CRON-02 | Timing-dependent; hard to unit test reliably | Click retry on a fallback thread, click again within 30s, confirm 429 toast; wait 31s, confirm retry succeeds |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 15s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
