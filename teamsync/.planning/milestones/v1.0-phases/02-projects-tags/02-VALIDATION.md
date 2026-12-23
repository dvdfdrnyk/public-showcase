---
phase: 2
slug: projects-tags
status: draft
nyquist_compliant: false
wave_0_complete: false
created: 2026-03-14
---

# Phase 2 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | Vitest ^4.1.0 |
| **Config file** | `code/vitest.config.ts` (exists from Phase 1) |
| **Quick run command** | `npm run test:run -- src/lib/tags.test.ts src/lib/projects.test.ts` |
| **Full suite command** | `npm run test:run` |
| **Estimated runtime** | ~15 seconds |

---

## Sampling Rate

- **After every task commit:** Run `npm run test:run -- src/lib/tags.test.ts src/lib/projects.test.ts` (from `code/`)
- **After every plan wave:** Run `npm run test:run` (full suite, from `code/`)
- **Before `/gsd:verify-work`:** Full suite must be green
- **Max feedback latency:** ~15 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|-----------|-------------------|-------------|--------|
| 02-01-01 | 01 | 0 | TAGS-02, TAGS-03, TAGS-05 | unit | `npm run test:run -- src/lib/tags.test.ts` | ❌ W0 | ⬜ pending |
| 02-01-02 | 01 | 0 | PROJ-07, PROJ-08 | unit | `npm run test:run -- src/lib/projects.test.ts` | ❌ W0 | ⬜ pending |
| 02-01-03 | 01 | 0 | PROJ-01–04, PROJ-07 | integration | `npm run test:run -- src/app/api/projects/route.test.ts` | ❌ W0 | ⬜ pending |
| 02-01-04 | 01 | 0 | PROJ-05, PROJ-06 | integration | `npm run test:run -- src/app/api/projects/[id]/route.test.ts` | ❌ W0 | ⬜ pending |
| 02-01-05 | 01 | 0 | TAGS-01, TAGS-04 | integration | `npm run test:run -- src/app/api/projects/[id]/tags/route.test.ts src/app/api/projects/[id]/tags/[slug]/route.test.ts src/app/api/tags/route.test.ts` | ❌ W0 | ⬜ pending |
| 02-01-06 | 01 | 0 | ACCT-01, ACCT-02, ACCT-03 | integration | `npm run test:run -- src/app/api/accounts/route.test.ts src/app/api/accounts/[id]/route.test.ts src/app/api/accounts/[id]/today/route.test.ts` | ❌ W0 | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `src/lib/tags.test.ts` — stubs for TAGS-02, TAGS-03, TAGS-05 (normalizeTagSlug, addTagToProject, label reuse)
- [ ] `src/lib/projects.test.ts` — stubs for PROJ-07, PROJ-08 (activity sort, tracking_mode derivation)
- [ ] `src/app/api/projects/route.test.ts` — stubs for PROJ-01, PROJ-02, PROJ-03, PROJ-04, PROJ-07
- [ ] `src/app/api/projects/[id]/route.test.ts` — stubs for PROJ-05, PROJ-06
- [ ] `src/app/api/projects/[id]/tags/route.test.ts` — stubs for TAGS-01 (add tag)
- [ ] `src/app/api/projects/[id]/tags/[slug]/route.test.ts` — stubs for TAGS-04 (remove tag)
- [ ] `src/app/api/tags/route.test.ts` — stubs for TAGS-01 (GET all tags)
- [ ] `src/app/api/accounts/route.test.ts` — stubs for ACCT-01
- [ ] `src/app/api/accounts/[id]/route.test.ts` — stubs for ACCT-03
- [ ] `src/app/api/accounts/[id]/today/route.test.ts` — stubs for ACCT-02

*Framework already installed — no install step needed.*

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| View selector (grid/table/list) switches layout | PROJ-01 | React render interaction | Open /projects, click each view mode button, confirm layout changes |
| Search bar expands filter panel on click | PROJ-02 | DOM focus/blur interaction | Click search input, confirm tag pills and filters appear; click outside, confirm collapse |
| Tag combobox shows "Create 'x' tag" for new slugs | TAGS-02 | Dropdown UI interaction | Open project form, type new tag name, confirm "Create 'x' tag" appears |
| Sparkline bar renders in project cards | PROJ-01 | Visual rendering | View project list, confirm inline 7-day bars appear per project |
| /team page shows all members with today status | ACCT-01 | Page render | Navigate to /team, confirm all team members visible with working_on_today projects |
| Today focus toggle works from project list | ACCT-02 | UI interaction | Click today toggle on project card, confirm active_workers updates for current user |
| Archive confirmation dialog appears | PROJ-06 | Modal interaction | Click archive on a project, confirm dialog appears before archiving |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 15s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
