[Showcase](../../../../README.md) › [TeamSync](../../../README.md) › [Planning](../../README.md) › **Phase 12: Repo write path and markdown editor**

# Phase 12: Repo write path and markdown editor

**Goal:** A CodeMirror editor that commits back to GitHub, with merge handling when the remote has moved.

**Projects:** [TeamSync](../../../README.md)

**In this folder:** 6 plans, 2 with execution summaries. See [how to read a phase](../../../../.planning/README.md#how-to-read-a-phase) for what each file type records.

## Plans

| # | What it covers | Plan | Summary |
|---|---|---|---|
| 01 | Plan 12-01 Summary: Schema + write lib | [Plan](12-01-PLAN.md) | [Summary](12-01-SUMMARY.md) |
| 02 | Plan 12-02 Summary: Write-path API routes | [Plan](12-02-PLAN.md) | [Summary](12-02-SUMMARY.md) |
| 03 | Ship the client-side CodeMirror 6 extension factories + lazy language loader + custom theme + the useFilePermissions hook that gates the editor on permissions-API response | [Plan](12-03-PLAN.md) | None |
| 04 | Ship the React client components that render the write-path UX: writable editor, conflict-divergence modal, new-file + rename modals, context menu, saved toast, and conflict-marker decoration component | [Plan](12-04-PLAN.md) | None |
| 05 | Build the per-project git-digest cron path in a NEW file `code/src/jobs/digest-to-git.ts`, consuming Phase 14's locked helpers (`renderTemplate` from Plan 14-02 + `getYesterdayActivity` from Plan 14-05) WITHOUT inlining into Phase 14's `digest.ts` | [Plan](12-05-PLAN.md) | None |
| 06 | Mount the write-path UX into the existing v2-mode project page (Phase 11's ProjectRepoView), extend Phase 11's cross-tab BroadcastChannel handler with the new self_pushed event, and exercise the full write path end-to-end on a real linked repo via a manual UAT checkpoint | [Plan](12-06-PLAN.md) | None |

## Phase documents

| File | What it is |
|---|---|
| [12-03-FINDINGS.md](12-03-FINDINGS.md) | Phase 12 Plan 12-03: FINDINGS (CodeMirror extensions + useFilePermissions) |
| [12-04-FINDINGS.md](12-04-FINDINGS.md) | Plan 12-04 Findings |
| [12-05-FINDINGS.md](12-05-FINDINGS.md) | Plan 12-05 Findings: Digest-to-git cron |
| [12-06-FINDINGS.md](12-06-FINDINGS.md) | Phase 12 Plan 12-06: FINDINGS |
| [12-CONTEXT.md](12-CONTEXT.md) | The decisions locked in before planning |
| [12-DISCUSSION-LOG.md](12-DISCUSSION-LOG.md) | The questions asked, and the answers that settled each decision |
| [12-PATTERNS.md](12-PATTERNS.md) | Existing code patterns the plans follow |
| [12-RESEARCH.md](12-RESEARCH.md) | Technical research for the phase |
| [12-VERIFICATION.md](12-VERIFICATION.md) | A goal-backward check that the phase delivered what it promised |
| [PLAN-CHECK-2026-05-21-round2.md](PLAN-CHECK-2026-05-21-round2.md) | Phase 12 Plan-Check Round 2: Revision Verification |
| [PLAN-CHECK-2026-05-21.md](PLAN-CHECK-2026-05-21.md) | Phase 12 Plan-Check: Independent Review |

---

[Showcase](../../../../README.md) › [TeamSync](../../../README.md) › [Planning](../../README.md) › **Phase 12: Repo write path and markdown editor**
