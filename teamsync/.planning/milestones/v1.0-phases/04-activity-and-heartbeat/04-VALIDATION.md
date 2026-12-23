---
phase: 4
slug: activity-and-heartbeat
status: draft
nyquist_compliant: false
wave_0_complete: false
created: 2026-03-17
---

# Phase 4 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | Vitest |
| **Config file** | `code/vitest.config.ts` |
| **Quick run command** | `cd code && npx vitest run --reporter=verbose src/lib/recalculateIntensity.test.ts src/app/api/projects/\\[id\\]/activity/route.test.ts` |
| **Full suite command** | `cd code && npx vitest run` |
| **Estimated runtime** | ~15 seconds |

---

## Sampling Rate

- **After every task commit:** Run `cd code && npx vitest run --reporter=verbose src/lib/recalculateIntensity.test.ts src/app/api/projects/\[id\]/activity/route.test.ts`
- **After every plan wave:** Run `cd code && npx vitest run`
- **Before `/gsd:verify-work`:** Full suite must be green
- **Max feedback latency:** ~15 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|-----------|-------------------|-------------|--------|
| 4-01-01 | 01 | 0 | ACTV-02 | unit | `cd code && npx vitest run src/lib/recalculateIntensity.test.ts` | ❌ W0 | ⬜ pending |
| 4-01-02 | 01 | 0 | ACTV-01 | unit | `cd code && npx vitest run src/app/api/projects/\\[id\\]/activity/route.test.ts` | ❌ W0 | ⬜ pending |
| 4-02-01 | 02 | 1 | ACTV-02 | unit | `cd code && npx vitest run src/lib/recalculateIntensity.test.ts` | ❌ W0 | ⬜ pending |
| 4-02-02 | 02 | 1 | ACTV-03 | unit | `cd code && npx vitest run src/app/api/projects/\\[id\\]/updates/route.test.ts` | ✅ exists | ⬜ pending |
| 4-02-03 | 02 | 1 | ACTV-04 | unit | `cd code && npx vitest run src/app/api/updates/\\[threadId\\]/replies/route.test.ts` | ✅ exists | ⬜ pending |
| 4-03-01 | 03 | 1 | ACTV-01 | unit | `cd code && npx vitest run src/app/api/projects/\\[id\\]/activity/route.test.ts` | ❌ W0 | ⬜ pending |
| 4-04-01 | 04 | 2 | ACTV-01 | manual | Visual inspection — heartbeat grid renders correct cell count | N/A | ⬜ pending |
| 4-05-01 | 05 | 2 | ACTV-01 | manual | Visual inspection — sparkline line chart renders on project cards | N/A | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `code/src/lib/recalculateIntensity.test.ts` — stubs for ACTV-02: intensity calculation, first-entry edge case (history.length <= 1 → intensity 2), zero-score case (intensity 0)
- [ ] `code/src/app/api/projects/[id]/activity/route.test.ts` — stubs for ACTV-01: padded date array, ?days= param, empty project returns all-zero array

*Existing test files (updates/route.test.ts, replies/route.test.ts) need assertions updated — not new Wave 0 files.*

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Heartbeat grid renders 13 week-columns for 90d view, 52 for 1y | ACTV-01 | Visual grid layout | Open project detail, switch windows, count columns |
| "New" banner appears on project created <7 days with no activity | ACTV-01 | UI state | Create project, verify banner visible on card and detail |
| "Last active X days ago" label on dormant project | ACTV-01 | UI state | Check a project with no recent activity_logs |
| Sparkline color/opacity shifts for active vs dormant | ACTV-01 | Visual | Compare card sparklines across active and dormant projects |
| Working-on-today projects float to top with badge | ACTV-01 | UI sort | Mark project as today, verify position and badge |
| Pin toggle adds/removes project from pinned tier | ACTV-01 | UI + Account | Pin a project, verify it floats above activity-sorted projects |
| Activity score shown on sparkline hover | ACTV-02 | UI interaction | Hover sparkline on project card, verify score tooltip |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 15s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
