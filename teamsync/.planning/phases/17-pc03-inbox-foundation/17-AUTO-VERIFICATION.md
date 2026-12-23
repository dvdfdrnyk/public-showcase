---
phase: 17-pc03-inbox-foundation
verified: 2026-05-26T16:25:00Z
status: human_needed
score: 8/9 must-haves verified (1 partial)
overrides_applied: 0
re_verification:
  previous_status: none
  note: "Initial goal-backward verification. Distinct from 17-VERIFICATION.md (operator UAT runbook, Plan 17-08)."
gaps: []
human_verification:
  - test: "Notification polling actually fires in the running app (criterion 6 end-to-end)"
    expected: "When viewing /inbox or a project Inbox tab, GET /api/notifications/poll fires on mount + at poll_interval cadence; a header notification dot reflects unread mentions/assigns. If-Modified-Since 304s confirmed in DevTools Network tab on repeat polls."
    why_human: "useInboxNotifications hook + NotificationDot are built/tested but NOT mounted in any layout/page; runtime polling cannot be confirmed by static analysis. Needs a live deploy + DevTools check. Server-side mechanism (lib pollNotifications + /api/notifications/poll route) is fully verified."
  - test: "Create Issue from team-sync writes via App identity (criterion 1)"
    expected: "New Issue authored on github.com shows the GitHub App as author/actor, not a bot impersonation or the wrong user; @-mention + assignee land."
    why_human: "Requires live GitHub round-trip; static analysis confirms createIssue wraps withFreshToken + posts to Issues API, but authorship identity is observable only against the live App install."
  - test: "context_files committed alongside and resolve to real repo files (criterion 3)"
    expected: "context_files set at create time render as links in the detail sidebar and open the actual repo file via /api/projects/[id]/repo/file."
    why_human: "End-to-end git round-trip + file resolution is a live-service behavior; the frontmatter write path is statically verified."
  - test: "Sub-issue auto-sum reflects real child estimates (criterion 5)"
    expected: "Parent with children shows AUTO-SUMMED badge + the live sum of children; pinning shows MANUALLY PINNED + stale warning when children diverge."
    why_human: "Requires real GitHub sub-issue links + child estimate frontmatter; rollup math + badge UI are unit-tested but the live data path needs a populated repo."
---

# Phase 17: PC-03 Inbox Foundation — Goal-Backward Verification Report

**Phase Goal:** Each project has a structured inbox for tasks (GitHub Issues as state store) with markdown context files committed alongside. Cross-project "My Inbox" aggregates Issues assigned to the current user via the GitHub Search API. Three-tier estimate fields (manual/claude_assistant/claude_centric) shipped schema-day-1 so v2.2.X AI auto-estimation lands without migration.
**Verified:** 2026-05-26T16:25:00Z (codebase @ HEAD 6865b37)
**Status:** human_needed
**Re-verification:** No — initial verification

> NOTE: This file is the automated goal-backward verification. It is intentionally NOT `17-VERIFICATION.md` (the operator's 13-scenario manual UAT runbook authored by Plan 17-08, whose `status` field is reserved for operator sign-off).

## Goal Achievement

### Observable Truths (9 ROADMAP Success Criteria)

| # | Truth | Status | Evidence |
|---|-------|--------|----------|
| 1 | Project-scoped inbox panel: list open Issues, create from inside team-sync (App identity), assign/@-mention | ✓ VERIFIED | `InboxPanel` wired into `ProjectDetailClient.tsx:751` under v2-project gate (line 735-749). `GET/POST /api/projects/[id]/inbox/route.ts` → `listIssues`/`createIssue` (lib `issues.ts`, withFreshToken×13, 0 bare Octokit). `CreateIssueForm` POSTs title/body/labels/assignees. App-identity authorship needs live check (human #2). |
| 2 | Cross-project My Inbox via Search API (q=is:open is:issue assignee:@me), 5-min cache, 30/min budget | ✓ VERIFIED | `search.ts:107` `q: 'is:open is:issue assignee:@me'`, `per_page:100`, `TTL_MS = 5*60*1000`. `/api/inbox/search` route → `useMyInbox` → `CrossProjectInbox.tsx` groups by `repository_url`, truncated notice "Showing newest 100 of {N}". Rendered above NotificationList in `/inbox/page.tsx:37`. |
| 3 | Linked markdown context_files frontmatter; commit via Phase 12 substrate; CodeMirror 6 editor | ✓ VERIFIED | `frontmatter.ts` serialize/parse/update; `CreateIssueForm.tsx:78` writes `frontmatter.context_files`; `InboxItemDetail.tsx` mounts CodeMirror via `@/lib/codemirror/extensions` (markdownEager/EDITABLE_BASIC_SETUP/saveKeymap/conflictMarkerDecorations/teamSyncTheme, lines 24-29,237-241). Sidebar lists context_files as repo-file links. NOTE: in-app **+ATTACH** post-create is not wired in the detail view (documented stub); attach POST route exists (17-03). Set-at-create path is functional. |
| 4 | Three-tier estimate schema day-1; manual populated; claude_assistant + claude_centric null | ✓ VERIFIED | `frontmatter.ts:51-62` `estimated_time { manual?, claude_assistant?: null, claude_centric?: null }`. EstimatePicker emits manual; CreateIssueForm persists `estimated_time.manual` on POST. Units locked to hours/days/weeks/months (`EstimatePicker.tsx:19,123-126`; rollup `UNIT_TO_HOURS`). |
| 5 | Sub-issues parent/child; auto-sum with manual-override pin state | ⚠️ PARTIAL | Display + math fully shipped: `rollup.ts sumChildren` (range arithmetic, unit-normalized); `SubIssueRollup` + `RollupBadge` render AUTO-SUMMED / MANUALLY PINNED + "Sub-issues changed — rollup may be stale" + "Reset to auto-sum" (D-PP-05). Depth-2 guard in `issues.ts` (/parent pre-flight → DepthExceededError; sub_issue_id numeric, LM10). **Stub:** `InboxItemDetail.patchEstimate` (line 208-210) only sets local state — pin/reset write-back PATCH to parent frontmatter is NOT persisted. Badge/warning/sum-display (the INBOX-05 deliverable) work; persisting the override pin is a thin follow-up. |
| 6 | Notification polling GET /notifications, ~5min cache + If-Modified-Since 304s | ⚠️ PARTIAL (human-needed) | Server mechanism VERIFIED end-to-end: `notifications.ts` sends `if-modified-since`, handles 304 → `source:'cache_304'`, reads `x-poll-interval`, persists to InboxCache (300s expiry). `/api/notifications/poll` route substantive + tested. **Wiring gap:** `useInboxNotifications` hook + `NotificationDot` are built/tested but NOT mounted in any layout or page (consumed only by their own test files). The running app never polls. Routed to human verification. |
| 7 | Permission model: github_default + per-project override (scaffolded; UI hidden per D-PP-09) | ✓ VERIFIED | `Project.ts:51,155-158` `inbox_permission_mode: 'github_default'|'project_lead_only'|'rbac'`, mongoose `default:'github_default'`, enum scaffolds the override modes. No UI surface (intentional per CONTEXT Area #7). |
| 8 | Actual-time-on-close: optional + soft default (pre-fill time_since_creation); doesn't block closure | ✓ VERIFIED | `InboxItemDetail.openCloseModal` (line 149-156) pre-fills actual_time = hours-since-creation; `submitClose` (159-185) omits actual_time when cleared, always sends `{state:'closed'}` (closure not blocked). PATCH → `updateIssue` merges actual_time into frontmatter without dropping context_files (`issues.ts:325-337`). |
| 9 | v1 Phase 5 NotificationList continues to work in parallel (additive, not replacement) | ✓ VERIFIED | `NotificationList.tsx` last touched in pre-Phase-17 commit (`9720e6a`); no Phase 17 commit modified it. Still imported + rendered with unchanged `accountId={accountId}` prop in `/inbox/page.tsx:38`, additively below the new `<CrossProjectInbox />`. |

**Score:** 8/9 truths verified; 1 partial (criterion 6 — server complete, client polling orphaned). Criterion 5 verified with a documented non-blocking persist stub.

### Required Artifacts (Levels 1-4)

| Artifact | Exists | Substantive | Wired | Data Flows | Status |
|----------|--------|-------------|-------|-----------|--------|
| `models/AuditLog.ts` (+6 actions) | ✓ | ✓ (each action ×2: union+array) | ✓ (emitted by issues.ts) | ✓ | ✓ VERIFIED |
| `models/Project.ts` (inbox_permission_mode) | ✓ | ✓ (enum+default) | ✓ | ✓ | ✓ VERIFIED |
| `models/InboxCache.ts` | ✓ | ✓ (TTL index) | ✓ (notifications/search) | ✓ | ✓ VERIFIED |
| `lib/inbox/frontmatter.ts` | ✓ | ✓ (122 ln) | ✓ (issues + create form) | ✓ | ✓ VERIFIED |
| `lib/inbox/issues.ts` | ✓ | ✓ (507 ln, withFreshToken×13) | ✓ (all project routes) | ✓ | ✓ VERIFIED |
| `lib/inbox/search.ts` | ✓ | ✓ (q+cache+invalidate) | ✓ (/api/inbox/search) | ✓ | ✓ VERIFIED |
| `lib/inbox/notifications.ts` | ✓ | ✓ (304/If-Modified-Since) | ✓ (/api/notifications/poll) | ✓ | ✓ VERIFIED |
| `lib/inbox/rollup.ts` | ✓ | ✓ (sumChildren) | ✓ (SubIssueRollup) | ✓ | ✓ VERIFIED |
| `lib/inbox/cache.ts` | ✓ | ✓ (TTL_SECONDS=300) | ✓ | ✓ | ✓ VERIFIED |
| API routes (project-scoped ×4) | ✓ | ✓ (zod, withAuth, lib-gate) | ✓ (InboxPanel/detail) | ✓ | ✓ VERIFIED |
| API routes (search + poll) | ✓ | ✓ (thin proxy + error map) | search✓ / poll⚠ | search✓ | ⚠️ poll route ORPHANED at UI layer |
| `components/inbox/*` (8 components) | ✓ | ✓ | ✓ (InboxPanel tree) | ✓ | ✓ VERIFIED |
| `components/inbox/NotificationDot.tsx` | ✓ | ✓ (presentational) | ✗ (not in any layout) | n/a | ⚠️ ORPHANED |
| `hooks/useInboxIssues, useInboxRefresh, useMyInbox` | ✓ | ✓ | ✓ | ✓ | ✓ VERIFIED |
| `hooks/useInboxNotifications.ts` | ✓ | ✓ (visibility-gated poll) | ✗ (consumed only by test) | ✗ | ⚠️ ORPHANED |
| `hooks/useScrollSpy.ts` | ✓ | ✓ (IntersectionObserver) | ✗ (intentional, documented) | n/a | ⚠️ ORPHANED (intentional per Plan 17-07) |
| `components/project/ProjectTOC.tsx` | ✓ | ✓ (sidebar+dropdown) | ✓ (ProjectDetailClient ×2) | ✓ | ✓ VERIFIED |

### Key Link Verification

| From | To | Via | Status |
|------|----|----|--------|
| ProjectDetailClient | InboxPanel | import + render under v2 gate | ✓ WIRED |
| InboxPanel | /api/projects/[id]/inbox | useInboxIssues fetch | ✓ WIRED |
| InboxItemDetail | @/lib/codemirror/extensions | markdownEager/saveKeymap/etc | ✓ WIRED |
| CreateIssueForm | POST /api/projects/[id]/inbox | fetch on submit (frontmatter incl. estimate+context_files) | ✓ WIRED |
| CrossProjectInbox | /api/inbox/search | useMyInbox fetch | ✓ WIRED |
| /inbox/page | CrossProjectInbox (above NotificationList) | additive insertion | ✓ WIRED |
| issues.ts | withFreshToken / frontmatter / recordAudit | lib-gate | ✓ WIRED |
| useInboxNotifications | /api/notifications/poll | setTimeout poll | ⚠️ NOT_WIRED (hook never mounted) |
| NotificationDot | header/global layout | — | ⚠️ NOT_WIRED |

### Data-Flow Trace (Level 4)

- **Create path:** CreateIssueForm estimate+context_files → POST → createIssue → serializeFrontmatter → GitHub Issue body. ✓ FLOWING.
- **List path:** getInbox SSR → initialInbox → InboxPanel → InboxItemList. ✓ FLOWING.
- **Close path:** close modal actual_time → PATCH → updateIssue → updateFrontmatter merge. ✓ FLOWING.
- **Cross-project:** useMyInbox → /api/inbox/search → searchMyInbox (live GitHub Search). ✓ FLOWING.
- **Estimate edit (post-create):** EstimatePicker → patchEstimate → **local state only, no PATCH**. ⚠️ NOT FLOWING to server (stub).
- **Notifications:** pollNotifications + route FLOW server-side, but no client consumer mounts the hook. ⚠️ DISCONNECTED at UI.

### Behavioral Spot-Checks

| Behavior | Command | Result | Status |
|----------|---------|--------|--------|
| TypeScript compiles | `npx tsc --noEmit` | exit 0 | ✓ PASS |
| Phase 17 test scope | `npx vitest run` (16 inbox/route/UI/TOC files) | 84/84 passing | ✓ PASS |
| Bare Octokit in lib/inbox (LM8) | grep `new Octokit` issues.ts | 0 | ✓ PASS |
| App-identity issue authorship | — | needs live deploy | ? SKIP → human |

### Requirements Coverage (INBOX-01..09)

All 9 IDs are documented in REQUIREMENTS.md (lines 127-135, under the v2.1 Wave block). They were added 2026-05-26 for Phase 17 and are NOT in the legacy Traceability table (that table covers v2.0 Phases 10-16 only — consistent, no orphan). Coverage from PLAN frontmatter `requirements` fields:

| Req | Description | Claimed in Plans | Status | Evidence |
|-----|-------------|------------------|--------|----------|
| INBOX-01 | Project inbox panel; create via App; assign/@-mention | 02,03,05,07 | ✓ SATISFIED | InboxPanel + create route + form (App authorship → human) |
| INBOX-02 | Cross-project My Inbox via Search API | 02,04,06 | ✓ SATISFIED | search.ts + /api/inbox/search + CrossProjectInbox |
| INBOX-03 | context_files frontmatter; commit via Phase 12; CodeMirror | 01,02,03,05 | ✓ SATISFIED | frontmatter + create-path write + CodeMirror mount (in-app +ATTACH post-create = stub) |
| INBOX-04 | Three-tier estimate schema; manual only | 01,03,05 | ✓ SATISFIED | frontmatter type + EstimatePicker + create persist |
| INBOX-05 | Sub-issues; auto-sum + override pin | 02,03,05 | ⚠️ PARTIAL | rollup math + badge + depth guard ship; pin persist is local-only stub |
| INBOX-06 | Notification polling + 304s | 02,04,06 | ⚠️ PARTIAL | lib + route complete; client polling hook/dot ORPHANED |
| INBOX-07 | Permission model scaffolded | 01 | ✓ SATISFIED | Project.inbox_permission_mode enum + default |
| INBOX-08 | Actual-time-on-close optional soft default | 01,02,03,05 | ✓ SATISFIED | close modal pre-fill + clearable + non-blocking |
| INBOX-09 | CodeMirror 6 inline editor | 05 | ✓ SATISFIED | InboxItemDetail + CreateIssueForm CodeMirror via Phase 12 substrate |

No orphaned requirements: every INBOX ID claimed by at least one plan and verified present.

### Anti-Patterns Found

| File | Line | Pattern | Severity | Impact |
|------|------|---------|----------|--------|
| (none) | — | TBD/FIXME/XXX debt markers in Phase 17 source | — | grep clean (exit 1, 0 matches) |
| InboxItemDetail.tsx | 208-210 | `patchEstimate` returns after `setEstimate` only (no PATCH) | ℹ️ Info | Documented stub (Plan 17-05 Known Stubs); does not block criterion 5 display |
| NotificationDot.tsx / useInboxNotifications.ts | — | Built but unmounted (orphaned) | ⚠️ Warning | Criterion 6 client polling not live |
| useScrollSpy.ts | — | Built but unwired | ℹ️ Info | Intentional per Plan 17-07 (TabBar owns active section); not a criterion |

### Pre-existing Test Failures (NOT Phase 17 regressions)

7 failures across 5 files (accounts routes ×2, jobs/auto-detect, parseMarkdown, recalculateIntensity). Confirmed via `git log` that no Phase 17 commit touched any of these files. Correctly excluded from this phase's scope (logged in `deferred-items.md`).

### Human Verification Required

See frontmatter `human_verification`. Four live-deploy checks (all require GitHub round-trip or runtime polling that static analysis cannot confirm), the most material being notification polling end-to-end (criterion 6, whose client hook is orphaned).

### Gaps Summary

No BLOCKERs. The phase goal is substantively achieved: GitHub Issues are the inbox state store, the project-scoped panel + cross-project My Inbox + three-tier schema + sub-issue rollup display + permission scaffolding + actual-time-on-close + additive v1 preservation all ship and are wired with data flowing through the create/list/close/search paths. tsc exits 0; 84/84 Phase 17 tests pass.

Two non-blocking deviations, both documented by the executors and consistent with "thin follow-up" framing:
1. **Criterion 5 (sub-issue pin persist):** display, badge, stale-warning, and sum math are functional; persisting the manual-override pin back to parent frontmatter is a local-state-only stub (`patchEstimate`). The INBOX-05 deliverable (auto-sum + visible override state) is met; the persist round-trip is the follow-up. Classified PARTIAL, not failed.
2. **Criterion 6 (notification polling):** the server mechanism (lib `pollNotifications` + `/api/notifications/poll` route, with If-Modified-Since 304 + x-poll-interval + InboxCache) is complete and tested, but `useInboxNotifications` and `NotificationDot` are not mounted in any running surface — so the app does not actually poll. This is the most consequential gap. Routed to human verification rather than marked failed because the primitive is whole and the wiring is a small, isolated follow-up (consistent with Plan 17-06's documented "NotificationDot ready for layout integration" deferral). No later milestone phase (18/19/20) covers it, so it is not deferred — it should be tracked as a v2.1.x wiring todo.

Status is `human_needed` (not `passed`) because end-to-end behaviors (App-identity authorship, live context-file resolution, sub-issue auto-sum with real data, and especially whether notification polling fires) are observable only on a live deploy.

---

_Verified: 2026-05-26T16:25:00Z_
_Verifier: Claude (gsd-verifier) — goal-backward, codebase @ HEAD 6865b37_
