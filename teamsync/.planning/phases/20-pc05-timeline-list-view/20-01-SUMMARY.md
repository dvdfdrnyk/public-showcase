---
phase: 20-pc05-timeline-list-view
plan: 01
subsystem: inbox/timeline-data + estimate-picker
tags: [data-enrichment, frontmatter, estimate-picker, c-32, reuse-extension, backward-compat]
dependency_graph:
  requires:
    - "Phase 17: lib/inbox/issues.ts (listIssues/getIssue/summarize), frontmatter.ts (parseFrontmatter/InboxFrontmatter), rollup.ts (EstimateValue/EstimateUnit), the /api/projects/[id]/inbox route, EstimatePicker.tsx scaffold"
  provides:
    - "listIssuesWithFrontmatter — frontmatter-enriched issue list in the lib-gate"
    - "IssueSummaryWithEstimate type (estimated_time + rollup)"
    - "GET /api/projects/[id]/inbox?include=frontmatter branch (backward-compatible)"
    - "EstimatePicker C-32 extension: range auto-fill + per-unit validation (shared by PC-03 + PC-05)"
  affects:
    - "Plan 20-02 TimelineView/useTimelineItems (consumes ?include=frontmatter)"
    - "Phase 17 inbox create/detail surfaces (inherit the C-32 picker improvement)"
tech_stack:
  added: []   # LM4: zero new packages
  patterns:
    - "lib-gate single Octokit call w/ body-bearing list payload → parse frontmatter inline (zero extra round-trips); bounded per-item getIssue fallback"
    - "per-unit clamp helper (clampToUnit) driving both <input> min/max attrs and commit-time clamping"
key_files:
  created:
    - code/src/components/inbox/EstimatePicker.test.tsx
  modified:
    - code/src/lib/inbox/issues.ts
    - code/src/app/api/projects/[id]/inbox/route.ts
    - code/src/lib/inbox/issues.test.ts
    - code/src/components/inbox/EstimatePicker.tsx
decisions:
  - "Data path: PRIMARY single-call (REST list payload carries body) — confirmed taken; bounded per-item getIssue only when body field absent on a list item (RESEARCH Option C / D-PP-20-03)"
  - "T-20-01 mitigation: only estimated_time + rollup keys surfaced from frontmatter; full body never added to the list response"
  - "D-PP-20-04 clamp: low === unit max produces (max-1)..max; high = low + 1 otherwise, clamped to ceiling"
metrics:
  duration: ~25m
  completed: 2026-05-26
  tasks: 2
  files: 5
requirements: [TIMELINE-02, TIMELINE-05, TIMELINE-07]
---

# Phase 20 Plan 01: PC-05 Timeline — Data Layer + EstimatePicker C-32 Extension Summary

Added `listIssuesWithFrontmatter` + an opt-in `?include=frontmatter` branch to the existing inbox list route (single Octokit list call, frontmatter parsed from the body-bearing REST payload, bounded per-item fallback), and extended the existing Phase 17 `EstimatePicker` in place with C-32 range auto-fill (`high = low + 1`, ceiling-clamped) plus per-unit realistic-range validation — both pure REUSE-extensions, zero new files except tests, zero new packages.

## What Was Built

### Task 1 — `listIssuesWithFrontmatter` + route `?include=frontmatter` (commit `4daf10e`)
- **`code/src/lib/inbox/issues.ts`** (additive only — `listIssues`/`getIssue`/`summarize` untouched):
  - New exported `IssueSummaryWithEstimate` (extends `IssueSummary` with `estimated_time?: EstimateValue; rollup?: 'auto'|'manual'`).
  - New exported `listIssuesWithFrontmatter(args)` — same args + same `withFreshToken`+`makeGitHubClient` wrap as `listIssues` (LM8). **PRIMARY PATH: one Octokit list call** — the REST `GET /repos/{owner}/{repo}/issues` payload carries each issue's `body`, so `parseFrontmatter` runs inline with zero extra round-trips. **FALLBACK PATH:** when a list item omits `body`, a bounded per-item `getIssue` (capped at the page) fetches frontmatter. Same PR filter as `listIssues`.
  - `extractEstimate` helper surfaces only `estimated_time.manual` + `rollup` (T-20-01 — never the full body).
- **`code/src/app/api/projects/[id]/inbox/route.ts`** — GET reads `include`; when `=== 'frontmatter'` calls `listIssuesWithFrontmatter`, else `listIssues` unchanged. Response shape `{ items, total }`, `mapInboxError`, and POST all untouched — Phase 17 default behavior byte-identical.

### Task 2 — EstimatePicker C-32 extension (commit `d964d44`)
- **`code/src/components/inbox/EstimatePicker.tsx`** (extended in place — single component shared by PC-03 inbox + PC-05 timeline):
  - `UNIT_BOUNDS` table (hours 1-24, days 1-31, weeks 1-52, months 1-12) + `clampToUnit` helper.
  - `switchMode('range')` auto-fills via `autoFillRange`: `high = low + 1` clamped to the unit ceiling; `low === max` → `(max-1)..max` (D-PP-20-04).
  - Numeric inputs get `min`/`max` attrs and clamp typed values via `clampToUnit` on every change (T-20-02 — out-of-range values are clamped, never emitted). Unit-change re-clamps both bounds into the new unit's range and preserves `high > low`.
  - Inline `min-max{abbrev}` hint shown when a displayed value sits at a bound.
  - PRESERVED: `value`/`onChange` contract, `{ value, unit }` / `{ low, high, unit }` emit shapes, and the exact 4-unit allowlist.
- **`code/src/components/inbox/EstimatePicker.test.tsx`** (NEW) — 6 cases A-F.

## Data-Path Decision Taken
**PRIMARY single-call path** (Option C primary). The REST list endpoint returns `body` per item, so frontmatter is parsed from the same response with no fan-out (test 3 asserts exactly one Octokit call). The bounded per-item fallback is implemented and tested (test 4) for the defensive case where `body` is absent on a list item.

## Verification Results
- `npx tsc --noEmit` → **exit 0**.
- `npm run build:server` (esbuild CJS, LM1 gate) → **exit 0** (`dist-server/server.js` 5.1mb).
- Plan tests: `issues.test.ts` (11) + `EstimatePicker.test.tsx` (6) + `InboxPanel.test.tsx` (11) → **28 passed**.
- Backward-compat: existing inbox route tests (`src/app/api/projects`) → **55 passed / 0 failed**; Phase 17 picker cases C/D in `InboxPanel.test.tsx` still green (no regression).
- LM4: **no `code/package.json` change** (verified). LM1: no `"type"` field. LM8: enrichment stays inside the `withFreshToken`-wrapped lib-gate.

## Deviations from Plan
None — plan executed as written. No Rule 1-4 deviations triggered.

## Acceptance-Criteria Grep Notes (informational)
Two literal-grep acceptance checks did not match on a single line, but the underlying substantive requirement holds in each case:
1. **Task 1** — `grep -c "list views don't need bodies"` returned 0 because that comment wraps across two source lines (it was never on one line on `main`; `listIssues`'s body/comment is fully unchanged — confirmed by reading the file; the phrase "don't need bodies" is present at line 282).
2. **Task 2** — `grep -cE "minutes|years|seconds"` returned 1, matching the pre-existing Phase 17 doc comment "Explicitly NO minutes (too granular) and NO years (out of scope)" — explanatory documentation, NOT a unit option. The actual `<option value="...">` allowlist is exactly the 4 permitted units (verified: `grep -oE 'value="(hours|days|weeks|months)"' | sort -u | wc -l` = 4) with no forbidden unit options.

Both are grep-pattern artifacts, not contract violations.

## Known Stubs
None. Both work items are fully wired: the route branch returns real frontmatter-enriched items, and the picker enforces real per-unit bounds.

## Self-Check: PASSED
- All 5 source/test files present (verified on disk).
- Both task commits present in git log: `4daf10e` (Task 1), `d964d44` (Task 2).
