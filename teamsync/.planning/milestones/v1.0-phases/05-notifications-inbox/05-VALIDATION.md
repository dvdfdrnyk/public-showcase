---
phase: 5
slug: notifications-inbox
status: draft
nyquist_compliant: false
wave_0_complete: false
created: 2026-03-17
---

# Phase 5 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | Vitest |
| **Config file** | `code/vitest.config.ts` |
| **Quick run command** | `cd code && npm run test -- --run` |
| **Full suite command** | `cd code && npm run test -- --run --reporter=verbose` |
| **Estimated runtime** | ~20 seconds |

---

## Sampling Rate

- **After every task commit:** Run `cd code && npm run test -- --run`
- **After every plan wave:** Run `cd code && npm run test -- --run --reporter=verbose`
- **Before `/gsd:verify-work`:** Full suite must be green
- **Max feedback latency:** 20 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|-----------|-------------------|-------------|--------|
| 05-01-01 | 01 | 0 | ACCT-04 (schema) | unit | `cd code && npx tsc --noEmit` | ❌ W0 | ⬜ pending |
| 05-01-02 | 01 | 0 | NOTF-06 | unit | `cd code && npm run test -- --run notifications.test` | ❌ W0 | ⬜ pending |
| 05-01-03 | 01 | 0 | NOTF-03, NOTF-04, NOTF-05 | unit | `cd code && npm run test -- --run notifications` | ❌ W0 | ⬜ pending |
| 05-02-01 | 02 | 1 | NOTF-06 | unit | `cd code && npm run test -- --run notifications.test` | ✅ exists | ⬜ pending |
| 05-02-02 | 02 | 1 | NOTF-08 | unit | `cd code && npm run test -- --run mentions.test` | ❌ W0 | ⬜ pending |
| 05-03-01 | 03 | 1 | NOTF-07, NOTF-08 | unit | `cd code && npm run test -- --run replies` | ✅ exists | ⬜ pending |
| 05-03-02 | 03 | 1 | NOTF-10 | unit | `cd code && npm run test -- --run updates` | ✅ exists | ⬜ pending |
| 05-04-01 | 04 | 1 | NOTF-11 | unit | `cd code && npm run test -- --run projects` | ✅ exists | ⬜ pending |
| 05-04-02 | 04 | 1 | NOTF-01, NOTF-02 | unit | `cd code && npm run test -- --run notifications` | ❌ W0 | ⬜ pending |
| 05-05-01 | 05 | 1 | NOTF-12 | unit | `cd code && npx tsc --noEmit` | ❌ W0 | ⬜ pending |
| 05-05-02 | 05 | 1 | NOTF-03, NOTF-04 | unit | `cd code && npm run test -- --run notifications` | ❌ W0 | ⬜ pending |
| 05-05-03 | 05 | 1 | NOTF-05, ACCT-04 | unit | `cd code && npm run test -- --run preferences && npx tsc --noEmit` | ❌ W0 | ⬜ pending |
| 05-06-01 | 06 | 2 | NOTF-01, NOTF-03, NOTF-05 | unit | `cd code && npx tsc --noEmit` | — | ⬜ pending |
| 05-06-02 | 06 | 2 | NOTF-02, NOTF-04, ACCT-04 | unit | `cd code && npx tsc --noEmit` | — | ⬜ pending |
| 05-07-01 | 07 | 3 | NOTF-01, NOTF-02, ACCT-04 | manual | Browser: open /inbox, verify tabs, badge, /settings, /team read-only | — | ⬜ pending |
| 05-08-01 | 08 | 3 | NOTF-08 | unit | `cd code && npx tsc --noEmit` | — | ⬜ pending |
| 05-08-02 | 08 | 3 | ACCT-04 | manual | Browser: click follow on project, verify modal + toast | — | ⬜ pending |
| 05-09-01 | 09 | 4 | ALL | manual | Full browser verification per 05-09 checkpoint steps | — | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `code/src/models/Account.ts` — followed_projects field added (ACCT-04, drives all notification guards)
- [ ] `code/src/app/api/accounts/[id]/notifications/route.test.ts` — stubs for NOTF-01, NOTF-02
- [ ] `code/src/app/api/accounts/[id]/notifications/count/route.test.ts` — stub for unread count endpoint
- [ ] `code/src/app/api/notifications/[notificationId]/read/route.test.ts` — stub for NOTF-03
- [ ] `code/src/app/api/accounts/[id]/notifications/read-all/route.test.ts` — stub for NOTF-04
- [ ] `code/src/app/api/notifications/[notificationId]/dismiss/route.test.ts` — stub for NOTF-05
- [ ] `code/src/app/api/accounts/[id]/notifications/preferences/route.test.ts` — stub for ACCT-04
- [ ] `code/src/lib/notifications.test.ts` — stubs for `createNotification()`, `markAsRead()`, `markAllAsRead()` (NOTF-06)
- [ ] `code/src/lib/mentions.test.ts` — stubs for @mention parser (NOTF-08)

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Slide-out drawer animation from right | NOTF-01 | Visual/animation; not unit-testable | Open app, click bell icon, verify drawer slides from right |
| Bell icon hidden on /inbox page | NOTF-01 | DOM visibility / conditional render | Navigate to /inbox, verify bell icon absent from nav |
| Profile avatar dropdown routes to /inbox and /settings | ACCT-04 | Navigation flow | Click avatar icon in nav, verify dropdown shows /inbox and /settings links |
| Profile dropdown hidden on /settings | ACCT-04 | Conditional render | Navigate to /settings, verify avatar dropdown not present |
| Notification card hover reveals eye + trash icons | NOTF-03, NOTF-05 | Hover state / CSS | Hover over notification card, verify eye and trash icons appear stacked |
| Clicking notification navigates and auto-marks read | NOTF-03 | Multi-step navigation flow | Click a notification, verify navigation occurred and notification shows as read |
| @mention autocomplete dropdown appears on @ + letter | NOTF-08 | Browser interaction | Type `@a` in reply composer, verify dropdown appears; type `@ ` (space), verify no dropdown |
| Follow modal appears with per-project toggles | ACCT-04 | Modal flow | Click follow on project, verify modal shows with notification toggle options |
| Dismissed tab auto-clears after 24h | NOTF-05 | Time-based TTL (MongoDB) | Manual: check dismissed_at TTL index in Notification model, verify partial filter expression present |
| /settings page has all preference sections | ACCT-04 | Full page render | Navigate to /settings, verify profile section, notifications section, channel preferences |
| /team is read-only | ACCT-04 | UI affordances removed | Navigate to /team, verify no edit buttons/forms, link to /settings present |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 20s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
