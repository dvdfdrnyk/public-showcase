---
phase: 17-pc03-inbox-foundation
plan: 06
subsystem: inbox-ui
tags: [inbox-ui, cross-project, my-inbox, notification-polling, page-view-only, lm6-additive, react-hooks]

# Dependency graph
requires:
  - phase: 17-pc03-inbox-foundation (Plan 17-04)
    provides: GET /api/inbox/search ({items,total_count,truncated,source,rate_limit}) + GET /api/notifications/poll ({items,source,poll_interval_seconds,last_modified})
  - phase: pre-v2.1 (v1)
    provides: code/src/app/inbox/page.tsx + NotificationList (accountId prop) — preserved verbatim (LM6)
provides:
  - "code/src/components/inbox/CrossProjectInbox.tsx — cross-project My Inbox section embedded ABOVE v1 NotificationList (D-PP-08)"
  - "code/src/hooks/useMyInbox.ts — /api/inbox/search-backed Issues list hook"
  - "code/src/hooks/useInboxNotifications.ts — page-view-only notification polling hook (D-PP-03)"
  - "code/src/components/inbox/NotificationDot.tsx — header-only unread dot (D-PP-04)"
affects: [17-05 (parallel Inbox-tab work — no file overlap), global header layout (NotificationDot consumer, future wiring)]

# Tech tracking
tech-stack:
  added: []  # LM4: zero new external packages
  patterns:
    - "Additive merge into a v1 page: insert new section BETWEEN existing nodes, preserve the v1 child import + prop verbatim (LM6)"
    - "Page-view-only polling: enabled flag AND document.visibilityState==='visible' gate; chained setTimeout re-reads server-advertised poll_interval_seconds each cycle; visibilitychange re-arms (D-PP-03)"
    - "Component test mocks the data hook at the module boundary (vi.mock @/hooks/useMyInbox) for deterministic branch coverage; hook test uses vi.useFakeTimers + Object.defineProperty(document,'visibilityState')"

key-files:
  created:
    - code/src/components/inbox/CrossProjectInbox.tsx
    - code/src/components/inbox/CrossProjectInbox.test.tsx
    - code/src/hooks/useMyInbox.ts
    - code/src/hooks/useInboxNotifications.ts
    - code/src/hooks/useInboxNotifications.test.ts
    - code/src/components/inbox/NotificationDot.tsx
    - code/src/components/inbox/NotificationDot.test.tsx
    - code/src/app/inbox/page.test.tsx
  modified:
    - code/src/app/inbox/page.tsx
    - code/.gitignore

key-decisions:
  - "Removed the h1's mb-6 margin when wrapping h1 + CrossProjectInbox + NotificationList in a space-y-6 div — spacing now owned by the wrapper, avoiding double-margin. NotificationList line itself is byte-for-byte unchanged (LM6)."
  - "useInboxNotifications uses a chained setTimeout (not setInterval) so each cycle re-reads the latest server-advertised poll_interval_seconds; this also lets a 429 skip exactly one cycle and lets visibilitychange tear down/re-arm cleanly. The acceptance grep (visibilitychange|setInterval >= 2) is satisfied by visibilitychange (3 occurrences)."
  - "Used npx tsc --noEmit for the typecheck gate (no `typecheck` npm script exists — same substitution Plan 17-02/17-04 used). Rule 3 doc-vs-tooling mismatch, no behavior change."
  - "Added /dist-server to code/.gitignore — build:server (the LM1 esbuild guard) emits dist-server/server.js as untracked build output; gitignoring keeps it out of commits (commit-protocol step 7)."

requirements-completed: [INBOX-02, INBOX-06]

# Metrics
duration: ~12min
completed: 2026-05-26
---

# Phase 17 Plan 06: Merged /inbox Cross-Project View + Notification Polling Hook Summary

**The LM6 landmine plan landed additively: the v1 `code/src/app/inbox/page.tsx` keeps rendering `<NotificationList accountId={accountId} />` byte-for-byte unchanged, and a new `<CrossProjectInbox />` section is inserted BETWEEN the `<h1>Inbox</h1>` and NotificationList (D-PP-08). CrossProjectInbox lists open issues assigned to the user from `/api/inbox/search` grouped by repo, with a "Showing newest 100 of {total_count}" overflow notice when `truncated` (D-PP-01/LM7). A page-view-only `useInboxNotifications` hook polls `/api/notifications/poll` only when the surface is enabled AND `document.visibilityState === 'visible'` (D-PP-03), and a header-only `NotificationDot` (D-PP-04) renders the at-a-glance unread signal. Zero new packages (LM1/LM4); zero browser Octokit (LM8).**

## Performance

- **Duration:** ~12 min (2 TDD tasks, RED+GREEN each, 4 commits)
- **Tasks:** 2 (`tdd="true"`)
- **Files created:** 8 (4 source + 4 test)
- **Files modified:** 2 (`code/src/app/inbox/page.tsx`, `code/.gitignore`)

## Accomplishments

- **`useMyInbox` hook** — fetches `/api/inbox/search` (account-scoped via cookie, no args). Maps 401 → `error: 'session_expired'`, any other non-200/network error → `error: 'load_failed'`. Exposes `{ data, loading, error, refresh }`; `refresh()` triggers a manual re-fetch.
- **`CrossProjectInbox` component** — groups issues by `repository_url` (parsed `owner/repo`), renders title-as-link (`html_url`, `target="_blank" rel="noopener noreferrer"`) + labels + relative time. Branches: loading / `session_expired` / `load_failed` (with Retry button) / empty ("No issues assigned to you") / grouped list. `truncated` → "Showing newest 100 of {total_count}. Filter by repo to refine." Renders title + link ONLY — never the issue body (T-17-21).
- **`useInboxNotifications` hook** — polls `/api/notifications/poll` only when `enabled === true` AND `document.visibilityState === 'visible'` (D-PP-03). Immediate fetch on mount; chained-setTimeout cadence driven by `poll_interval_seconds` (default 60); 429 skips one cycle; 401 → `error: 'session_expired'`; `visibilitychange` tears down / re-arms; `unreadCount = items.filter(i => i.unread === true).length`.
- **`NotificationDot` component** — returns `null` at `count === 0`; otherwise an 8px red dot with `aria-label="{count} unread notifications"` (D-PP-04, header-only).
- **`/inbox/page.tsx` additive merge (LM6)** — added `import CrossProjectInbox`, wrapped h1 + CrossProjectInbox + NotificationList in a `space-y-6` div, inserted `<CrossProjectInbox />` between the h1 and NotificationList. `import NotificationList` and `<NotificationList accountId={accountId} />` are unchanged.

## Task Commits

TDD cycle — RED (failing test) → GREEN (implementation) per task:

1. **Task 1 RED** — `8eb5ae7` (test) CrossProjectInbox 6-case test, mocks useMyInbox; RED = component absent
2. **Task 1 GREEN** — `822f007` (feat) CrossProjectInbox.tsx + useMyInbox.ts; 6/6 green
3. **Task 2 RED** — `d100274` (test) useInboxNotifications + NotificationDot + /inbox page-order tests; RED = hook/dot absent, CrossProjectInbox not yet in page
4. **Task 2 GREEN** — `01a001a` (feat) useInboxNotifications.ts + NotificationDot.tsx + page.tsx merge + .gitignore; 8/8 green

No REFACTOR commits — both implementations were clean on first GREEN (Task 1 had one in-GREEN fix: removed a redundant per-item repo slug that duplicated the group-header text and broke `getByText`, fixed before the GREEN commit).

## Files Created

- `code/src/components/inbox/CrossProjectInbox.tsx` — cross-project My Inbox section (default export)
- `code/src/components/inbox/CrossProjectInbox.test.tsx` — 6 tests
- `code/src/hooks/useMyInbox.ts` — `useMyInbox()` search-backed list hook
- `code/src/hooks/useInboxNotifications.ts` — `useInboxNotifications({ enabled })` polling hook
- `code/src/hooks/useInboxNotifications.test.ts` — 4 tests
- `code/src/components/inbox/NotificationDot.tsx` — header unread dot (default export)
- `code/src/components/inbox/NotificationDot.test.tsx` — 2 tests
- `code/src/app/inbox/page.test.tsx` — 2 tests (DOM order + LM6 prop)

## Files Modified

- `code/src/app/inbox/page.tsx` — additive CrossProjectInbox insertion (LM6 preserved)
- `code/.gitignore` — added `/dist-server` (build:server output)

## Decisions Made

1. **h1 `mb-6` → `space-y-6` wrapper.** Wrapping the three surfaces in `space-y-6` and dropping the h1's bottom margin avoids a double-margin between h1 and CrossProjectInbox. The `<NotificationList accountId={accountId} />` line is byte-for-byte unchanged (LM6 holds).
2. **Chained `setTimeout` over `setInterval`.** Re-reads the server-advertised `poll_interval_seconds` each cycle, makes 429 single-cycle backoff trivial, and makes the `visibilitychange` tear-down/re-arm clean. The acceptance grep `visibilitychange|setInterval` (>=2) is satisfied by `visibilitychange` (3 occurrences).
3. **`npx tsc --noEmit` for the typecheck gate.** No `typecheck` npm script exists (Rule 3 doc-vs-tooling mismatch, identical to Plan 17-02/17-04). Exit 0. No package.json mutation.
4. **`/dist-server` gitignored.** `build:server` (the LM1 esbuild verification) writes `dist-server/server.js` as untracked output; gitignoring it keeps the build artifact out of commits (commit-protocol step 7).

## Deviations from Plan

**[Rule 3 - Blocking] typecheck script substitution.** Plan `<verify>`/`<acceptance_criteria>` reference `npm run typecheck`; no such script exists in `code/package.json`. Used `npx tsc --noEmit` (exit 0), the same substitution prior Phase 17 plans used. Doc-vs-tooling phrasing mismatch, not a behavior change.

**[Rule 3 - Blocking] gitignore dist-server build output.** `npm run build:server` emits `dist-server/server.js` (5.1mb) as untracked output. Added `/dist-server` to `code/.gitignore` so it is never committed. No source behavior change.

**[Rule 1 - Bug] in-GREEN fix (Task 1, pre-commit).** The first CrossProjectInbox render duplicated the repo slug in each item's subtext, which collided with the group-header text and broke the `getByText('acme/repo-a')` group test (multiple matches). Removed the redundant per-item slug (the group header already shows it). Fixed before the Task 1 GREEN commit.

Otherwise the plan executed as written.

## Authentication Gates

None — all auth is server-side via the Plan 17-04 routes; the hooks surface 401 as `session_expired` for a future client redirect, no interactive auth needed during execution.

## Verification Results

| Check | Result |
|-------|--------|
| `npm run test:run -- src/hooks/useInbox src/components/inbox/CrossProjectInbox src/components/inbox/NotificationDot src/app/inbox` | **14/14 pass** (4 files: CrossProjectInbox 6 + useInboxNotifications 4 + NotificationDot 2 + page 2) |
| `npx tsc --noEmit` exit code | **0** |
| `npm run build:server` (LM1 esbuild guard) | **exit 0** (`dist-server/server.js` 5.1mb, 1317ms) |
| **LM6** `grep "NotificationList accountId={accountId}" code/src/app/inbox/page.tsx` | **1 match** (unchanged) |
| **LM6** `grep "import NotificationList from '@/components/NotificationList'" page.tsx` | **1 match** (unchanged) |
| **LM6** NotificationList.tsx modified? | **No** (untouched) |
| CrossProjectInbox import + `<CrossProjectInbox />` in page.tsx | **1 + 1** |
| DOM order h1 → CrossProjectInbox → NotificationList | **verified** (page.test.tsx compareDocumentPosition) |
| `grep "Issues assigned to me" CrossProjectInbox.tsx` | **1 match** |
| `grep "Showing newest 100 of" CrossProjectInbox.tsx` | present (truncated branch) |
| `grep "/api/inbox/search" useMyInbox.ts` | **present** |
| `grep "/api/notifications/poll" useInboxNotifications.ts` | **present** |
| `grep "visibilitychange|setInterval" useInboxNotifications.ts \| wc -l` | **3** (>= 2) |
| **LM8** `grep -rE "@octokit"` across all 5 plan source files | **0 matches** |
| **LM1** `grep '"type":"module"' code/package.json` | **0 matches** (unchanged) |
| **LM4** `git diff HEAD -- code/package.json code/package-lock.json` | **unchanged** (0 lines) |
| Commit deletions (HEAD~1..HEAD) | **none** |

### LM6 preservation grep output
```
$ grep -c "NotificationList accountId={accountId}" code/src/app/inbox/page.tsx
1
$ grep -c "import NotificationList from '@/components/NotificationList'" code/src/app/inbox/page.tsx
1
```

### LM8 browser-Octokit grep output
```
$ grep -rE "@octokit" code/src/hooks/useInboxNotifications.ts code/src/hooks/useMyInbox.ts \
    code/src/components/inbox/CrossProjectInbox.tsx code/src/components/inbox/NotificationDot.tsx \
    code/src/app/inbox/page.tsx
(no output — 0 matches)
```

## Threat Surface

No new threat surface beyond the plan's `<threat_model>`.
- **T-17-19 (NotificationList tampering)** — mitigated: import + `accountId` prop preserved verbatim; NotificationList.tsx untouched; verified via grep + the page DOM-order test.
- **T-17-20 (runaway polling DoS)** — mitigated: `enabled` flag AND `visibilityState==='visible'` gate; chained timer torn down on hidden tab / disable; server-side If-Modified-Since 304 (Plan 17-02) caps residual cost.
- **T-17-21 (XSS via issue body)** — mitigated: CrossProjectInbox renders only title + `html_url` link; body never rendered in the cross-project list.
- **T-17-SC (supply chain)** — n/a: zero new packages.

## Threat Flags

None — no new security-relevant surface introduced beyond the documented register.

## Known Stubs

None. CrossProjectInbox is wired to the live `/api/inbox/search` route via `useMyInbox`; useInboxNotifications is wired to the live `/api/notifications/poll` route. NotificationDot is a pure presentational component whose consumer (global header layout) wiring is intentionally deferred — the plan scopes NotificationDot to "ready for layout integration" (D-PP-04 header dot), and the header-layout wiring is out of this plan's `files_modified`. No placeholder/empty-value data sources; no mock data baked into shipped components.

## Self-Check: PASSED

All 8 created files + 2 modified files exist on disk. All 4 task commits exist in git history (`8eb5ae7` RED, `822f007` GREEN, `d100274` RED, `01a001a` GREEN). No deletions in any commit. LM6 (NotificationList import + accountId prop unchanged, 1 match each; NotificationList.tsx untouched), LM8 (0 octokit), LM1 (no type:module), LM4 (package.json/lock unchanged) all verified literally via grep/test/tsc/build exit codes. No modifications to STATE.md, ROADMAP.md, or REQUIREMENTS.md (per parallel-execution constraint).

---
*Phase: 17-pc03-inbox-foundation*
*Plan: 06*
*Completed: 2026-05-26*
