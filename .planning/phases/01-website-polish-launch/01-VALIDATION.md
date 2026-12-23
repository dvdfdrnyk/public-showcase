---
phase: 1
slug: website-polish-launch
status: draft
nyquist_compliant: false
wave_0_complete: false
created: 2026-03-23
---

# Phase 1 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property               | Value                           |
| ---------------------- | ------------------------------- |
| **Framework**          | vitest (already in project)     |
| **Config file**        | vite.config.ts                  |
| **Quick run command**  | `npm run build`                 |
| **Full suite command** | `npm run build && npm run lint` |
| **Estimated runtime**  | ~30 seconds                     |

---

## Sampling Rate

- **After every task commit:** Run `npm run build`
- **After every plan wave:** Run `npm run build && npm run lint`
- **Before `/gsd:verify-work`:** Full suite must be green
- **Max feedback latency:** 30 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Test Type | Automated Command | File Exists | Status     |
| ------- | ---- | ---- | ----------- | --------- | ----------------- | ----------- | ---------- |
| 1-01-01 | 01   | 1    | WEB-05      | build     | `npm run build`   | ✅          | ⬜ pending |
| 1-01-02 | 01   | 1    | WEB-04      | build     | `npm run build`   | ✅          | ⬜ pending |
| 1-02-01 | 02   | 1    | WEB-01      | build     | `npm run build`   | ✅          | ⬜ pending |
| 1-02-02 | 02   | 1    | WEB-02      | build     | `npm run build`   | ✅          | ⬜ pending |
| 1-03-01 | 03   | 2    | WEB-03      | manual    | —                 | ❌ W0       | ⬜ pending |
| 1-03-02 | 03   | 2    | WEB-06      | build     | `npm run build`   | ✅          | ⬜ pending |
| 1-04-01 | 04   | 3    | WEB-07      | manual    | —                 | ❌ W0       | ⬜ pending |

_Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky_

---

## Wave 0 Requirements

- [ ] Verify GSAP Club SplitText license — if inactive, swap Philosophy.tsx to manual word-splitting

_Existing infrastructure covers all phase requirements otherwise._

---

## Manual-Only Verifications

| Behavior                                                   | Requirement | Why Manual                                              | Test Instructions                                                                                     |
| ---------------------------------------------------------- | ----------- | ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Waitlist form submission stores to DB + shows confirmation | WEB-03      | Requires live Lambda + Postgres endpoint                | Submit form on deployed preview, check DB row, verify success toast appears                           |
| Site renders correctly on mobile viewports                 | WEB-04      | Visual/layout — no automated layout regression in place | Open in Chrome DevTools at 375px and 768px; verify no red borders, broken layouts, placeholder images |
| Hero and Philosophy images load (no broken images)         | WEB-07      | Requires deployed build + CDN                           | Visit production URL, confirm no broken image icons in Network tab                                    |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 30s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
