# Phase 20: PC-05 Timeline List View — Context

**Drafted:** 2026-05-26
**Status:** PRE-FILL from V2-SCOPING-REGISTRY.md (C-32, C-34, C-35, C-37, OQ-11, OQ-12, OQ-13). Phase 17 (PC-03 Inbox) is CODE-COMPLETE on `main` — this phase REUSES its estimate/rollup/data primitives. A small set of OPEN DECISIONS surface to the operator below for confirmation before execution.
**Depends on:** Phase 17 (PC-03 Inbox Foundation) — estimate schema (`InboxFrontmatter.estimated_time`), sub-issue parent/child (GitHub native + `lib/inbox/rollup.sumChildren`), `EstimatePicker.tsx`, `SubIssueRollup.tsx` / `RollupBadge.tsx`, `lib/inbox/issues.listIssues`, the `/api/projects/[id]/inbox` route, and the `ProjectDetailClient` TabBar (Plan 17-05) + ProjectTOC (Plan 17-07).

---

<domain>

## Phase Boundary

Phase 20 adds the **first PC-05 layer**: a project-scoped **chronological list view** of inbox items (GitHub Issues), rendered as a sortable, filterable timeline. It is **additive to the Phase 17 inbox** — it adds a new `TIMELINE` tab on the Project detail page and reuses the inbox's data source, estimate primitives, and rollup logic. It does NOT replace the INBOX tab; both surfaces continue to work in parallel.

The phase also lands two locked-but-not-yet-shipped pieces of the estimate UX that Phase 17 deferred:

1. **C-32 EstimatePicker EXTENSIONS** — Phase 17 shipped `EstimatePicker.tsx` with the point/range toggle and the hours/days/weeks/months unit allowlist, but it does NOT yet implement the C-32 "range upgrade auto-fills `high = low + 1` (same unit)" behavior, nor the per-unit realistic-range validation (1-24h, 1-31d, 1-52w, 1-12mo). Phase 20 **EXTENDS the existing component in place** — it does NOT create a parallel picker.
2. **View-toggle UI hooks** (C-35 / OQ-12) — the timeline surface ships a view-toggle control with `LIST` active and `GANTT` + `CALENDAR` rendered as disabled "coming in v2.2.2" placeholders, so the future views drop in without rewriting the surrounding chrome.

**In scope:**

- **TimelineView component** — a chronological list of the linked repo's inbox items (Issues), one row per item: title, status badge (open/closed), assignee avatars, labels, created/updated date, the item's `estimated_time.manual` (rendered as `4h` / `4h..5h` etc.), and a per-project scope-at-a-glance aggregate (total estimated hours across visible items — the C-35 "scope at a glance" metric).
- **Chronological ordering + grouping** — items grouped by a date axis (default: `created_at`, descending by recency; operator may pick `updated_at` — see OPEN DECISIONS). Date-bucketed section headers (e.g. "May 26", "May 25") with sticky-ish headers consistent with the dark palette.
- **Timeline filters** — filter by status (open/closed/all) and by assignee (reuse the inbox list's filter ergonomics). Filters operate client-side over the fetched item set (same model as the inbox `assigned-to-me` client-side filter).
- **View-toggle control** (`ViewToggle.tsx`) — segmented control: `LIST` (active) | `GANTT` (disabled, "v2.2.2") | `CALENDAR` (disabled, "v2.2.2"). The control is pre-positioned so v2.2.2 Gantt/calendar components slot in by enabling a tab and adding a render branch — no chrome rewrite.
- **EstimatePicker C-32 extension (in place)** — add range auto-fill (`high = low + 1`, same unit, when toggling point→range or when `high <= low`) + per-unit min/max validation (hours 1-24, days 1-31, weeks 1-52, months 1-12) with inline out-of-range feedback. This benefits BOTH the Phase 17 create/detail surfaces AND the timeline (no duplicate component).
- **Subtask rollup reuse in the timeline** — parent rows show their rolled-up estimate via the existing `lib/inbox/rollup.sumChildren` + the `AUTO-SUMMED` / `MANUALLY PINNED` badge (`RollupBadge.tsx`). No new rollup math.
- **Timeline data source** — reuse `lib/inbox/issues.listIssues` + the existing `GET /api/projects/[id]/inbox` route, EXTENDED with an opt-in `?include=frontmatter` parameter so the list response carries each item's parsed `estimated_time` (needed for the per-row estimate + the scope aggregate). This is a query-SHAPE augmentation of the existing route, NOT a new endpoint (justified in RESEARCH § Data Source).
- **Project detail TabBar augment** — add a 6th tab `TIMELINE` to the existing `ProjectDetailClient` TabBar (Plan 17-05), expand the `activeTab` union + the `tocEntries` array (Plan 17-07 ProjectTOC). Non-v2 (no linked repo) projects show a graceful "Link a GitHub repo to enable Timeline" empty state, identical to the INBOX/REPO tabs.
- **Manual UAT runbook** (`20-VERIFICATION.md`, `autonomous: false`): scenarios cover timeline render + chronological order, estimate-per-row display, scope-aggregate correctness, range auto-fill, per-unit validation rejection, rollup badge in the timeline, view-toggle disabled-state, non-v2 empty state, and the build/typecheck/test gate.

**Out of scope (Phase 20 specifically):**

- **Gantt view** — v2.2.2 trigger (C-35). Ships only as a disabled view-toggle placeholder.
- **Calendar view** — v2.2.2 trigger (C-35). Ships only as a disabled view-toggle placeholder.
- **AI auto-estimation** populating `claude_assistant` / `claude_centric` — v2.2.1 (C-33 + C-36); fields stay null and are NOT surfaced in the timeline.
- **"Time Saved with Claude" derived metric** — depends on AI auto-estimation + actual-time; v2.2.X (C-36). NOT in this phase.
- **`minutes` / `years` units** — excluded per OQ-11 / C-37; the C-32 extension keeps the 4-unit allowlist.
- **Due-date scheduling** — Issues have no native `due_date`; the C-35 "due date" column is satisfied by `created_at`/`updated_at` as the date axis for v2.1.4. A first-class due-date field is a v2.2.X trigger (see DEFERRED).
- **Cross-project timeline** — Phase 20 timeline is project-scoped (one linked repo). A cross-project "all my work on a timeline" view is a v2.2.X trigger (parallels the cross-project My Inbox already shipped in Plan 17-06).
- **New npm packages** — LM4; the list view is pure React + existing primitives. Any genuine need is flagged in OPEN DECISIONS.
- **Drag-to-reorder / drag-to-reschedule** — interaction polish; v2.2.X (belongs with Gantt).
- **Progress bars driven by `actual_time` vs estimate** — the C-35 spec mentions a "progress bar"; v2.1.4 shows estimate + status only. A progress/burn-down treatment is a v2.2.X trigger (gated on richer actual-time capture cadence).

</domain>

<decisions>

## Implementation Decisions

### Default view (Area #1)

**🔒 LOCKED — LIST view ships in v2.1.4; Gantt + calendar deferred to v2.2.2** (C-35 / OQ-12):
- v2.1.4 ships the LIST view only.
- A view-toggle control is added now with `LIST` active and `GANTT` / `CALENDAR` as disabled placeholders labeled "v2.2.2", so future views drop in without rewriting the timeline chrome.

**Rationale:** Gantt + calendar are significantly more UI work (time-axis layout, bar positioning, event grids). Discipline lean from scoping: ship list, hook the toggle, defer the heavy views.

### Estimate input UX (Area #2)

**🔒 LOCKED — two-field nested-dropdown picker, range auto-fill, per-unit validation** (C-32 / OQ-11):
- Two fields: numeric value + unit dropdown (`hours | days | weeks | months`).
- Range upgrade: toggling to range mode (or when `high <= low`) auto-fills `high = low + 1` in the same unit (e.g. 4h → range 4h..5h).
- Realistic-range validation per unit: hours 1-24, days 1-31, weeks 1-52, months 1-12. Out-of-range values get inline feedback and are clamped/blocked on commit.
- Single-value display: `4h`, `2d`. Range display: `4h..5h`, `2d..3d`.

**🔒 LOCKED 2026-05-26 — Phase 17 already shipped the picker scaffold; Phase 20 EXTENDS it in place:**
- `code/src/components/inbox/EstimatePicker.tsx` already exists with the point/range toggle and the 4-unit allowlist (Plan 17-05). It LACKS the auto-fill + validation.
- Phase 20 adds the auto-fill + per-unit validation to the SAME component. It does NOT create a second picker. Both the Phase 17 create/detail surfaces and the new timeline benefit (C-32 "reusable component, consumed by PC-03 + PC-05").

### Subtask rollup (Area #3)

**🔒 LOCKED — auto-sum-with-override; range arithmetic low-sum + high-sum; visible override state** (C-34):
- Already shipped in Phase 17: `code/src/lib/inbox/rollup.ts` (`sumChildren`, unit normalization to hours, range arithmetic) + `SubIssueRollup.tsx` + `RollupBadge.tsx` (AUTO-SUMMED / MANUALLY PINNED).
- Phase 20 REUSES these verbatim for parent-row rollup display in the timeline. No new rollup math, no new badge.

### Units (Area #4)

**🔒 LOCKED — hours / days / weeks / months only** (OQ-11 / C-37):
- No minutes, no years. The C-32 extension preserves the existing 4-unit allowlist.

### Actual-time capture (Area #5)

**🔒 LOCKED — optional + soft default (pre-fill time-since-creation)** (OQ-13):
- Already shipped in Phase 17's close-issue flow (`InboxItemDetail` + `updateIssue` actual_time merge). Phase 20 does NOT re-implement close-issue capture. The timeline MAY display `actual_time` read-only when present, but the capture surface stays in the inbox detail view.

### Timeline surface in UI (Area #6)

**🔒 LOCKED 2026-05-26 — new `TIMELINE` tab on the Project detail page (augment-not-replace, LM5):**
- The timeline sits as a 6th sibling tab in the existing TabBar: `OVERVIEW | REPO | THREADS | INBOX | TIMELINE | ACTIVITY`.
- This matches the Phase 17 pattern (INBOX was added the same way) and reuses the TabBar primitive + ProjectTOC navigator with zero chrome rewrite.
- Tab order: TIMELINE is placed AFTER INBOX (its data source) and BEFORE ACTIVITY, keeping inbox-related surfaces adjacent.

**Rationale:** A separate top-level route would fragment the project-scoped experience; the TabBar is the established augment surface and already carries INBOX. The ProjectTOC mirrors the tabs, so adding one entry keeps the navigator in lockstep.

### Data source (Area #7)

**🔒 LOCKED 2026-05-26 — reuse `listIssues` + the existing inbox list route, extended with `?include=frontmatter`:**
- The timeline's data source is the Phase 17 `GET /api/projects/[id]/inbox` route (which calls `lib/inbox/issues.listIssues`).
- `listIssues` / the route return `IssueSummary` only (NO body, NO frontmatter) — so per-row estimates + the scope aggregate are not available from the current response shape.
- Phase 20 adds an opt-in `?include=frontmatter` query param to the SAME route. When set, the route enriches each summary with its parsed `estimated_time` (and `rollup` state) by parsing each item's body frontmatter. This is a query-shape augmentation of the existing route, NOT a new endpoint. See RESEARCH § Data Source for the cost/justification and the N-fetch mitigation.

**Rationale:** The reuse mandate explicitly permits a different query shape "if the timeline genuinely needs it — justify in RESEARCH." The timeline genuinely needs frontmatter (estimates) that the list response omits. Augmenting the existing route (rather than writing a parallel `/timeline` route) keeps the lib-gate + auth + cache plumbing single-sourced.

</decisions>

<requirements>

## Requirement IDs (TIMELINE-01 .. TIMELINE-07)

> These are DEFINED here for reference + per-plan `requirements:` tagging. The orchestrator merges them into `.planning/REQUIREMENTS.md` at the checkpoint — this phase does NOT edit REQUIREMENTS.md directly.

| ID | Description | Source |
|---|---|---|
| TIMELINE-01 | A signed-in user viewing a v2 (linked-repo) project sees a `TIMELINE` tab rendering the project's inbox items (Issues) as a chronological list, ordered by date (newest first), grouped by date buckets. | C-35, OQ-12, ROADMAP goal |
| TIMELINE-02 | Each timeline row displays: title, status badge (open/closed), assignees, labels, date, and the item's `estimated_time.manual` rendered in `4h` / `4h..5h` form. The timeline shows a per-project scope-at-a-glance aggregate (total estimated hours across visible items). | C-35 |
| TIMELINE-03 | The timeline can be filtered by status (open/closed/all) and assignee; filters operate over the fetched item set without a full page reload. | C-35 |
| TIMELINE-04 | A view-toggle control is present with `LIST` active and `GANTT` + `CALENDAR` as disabled placeholders labeled for v2.2.2, positioned so future views drop in without rewriting the timeline chrome. | C-35, OQ-12 |
| TIMELINE-05 | The estimate picker (shared with Phase 17) auto-fills `high = low + 1` (same unit) on point→range upgrade, and enforces per-unit realistic-range validation (hours 1-24, days 1-31, weeks 1-52, months 1-12), keeping the hours/days/weeks/months allowlist (no minutes, no years). | C-32, C-37, OQ-11 |
| TIMELINE-06 | Parent (sub-issue) rows in the timeline show their rolled-up estimate via the existing `sumChildren` logic and the `AUTO-SUMMED` / `MANUALLY PINNED` badge. | C-34 |
| TIMELINE-07 | The timeline data source reuses the existing inbox list route (via `?include=frontmatter`) — no parallel fetch endpoint; non-v2 projects show a graceful "Link a GitHub repo to enable Timeline" empty state; the build gate (`npm run build:server` + `npx tsc --noEmit`) stays green and no new npm packages are added. | Reuse mandate, LM1, LM4 |

</requirements>

<carry_forward_landmines>

## Carry-Forward Landmines (verified against current `main`)

- **LM1 — NEVER add `"type": "module"` to `code/package.json`.** Confirmed: `package.json` has no `type` field today. The build gate `npm run build:server` (esbuild CJS bundle) is the regression detector.
- **LM4 — Prefer NO new npm packages.** The list view is pure React + existing primitives. If a genuine need appears, it is flagged in OPEN DECISIONS — not added silently.
- **LM5 — Timeline view / view-toggle AUGMENTS the project detail chrome + the Phase 17 TabBar; it does NOT replace.** The chrome (back breadcrumb, header, EDIT/DELETE/FOLLOW/TODAY, contributor count, description) stays ABOVE the TabBar; TASKS (TodoSection) stays mounted BELOW it (its nav guard must survive tab switches). The TIMELINE tab is a 6th entry in the SAME TabBar; the ProjectTOC `tocEntries` array gains one matching entry. No existing tab/render branch is removed.
- **LM8 — Octokit calls wrap `withFreshToken`.** The timeline data path goes route → `lib/inbox/issues.listIssues` (already `withFreshToken`-wrapped) → Octokit. The browser NEVER calls Octokit; timeline components only `fetch` the inbox route. The `?include=frontmatter` enrichment happens server-side inside the lib-gate / route.
- **Build gate:** keep `npm run build:server` (esbuild) + `npx tsc --noEmit` green. (Note: there is no `npm run typecheck` script — the typecheck command is `npx tsc --noEmit`.)

</carry_forward_landmines>

---

## OPEN DECISIONS FOR OPERATOR

> The following are NOT locked by the scoping registry. Each has a recommended default the planner has assumed; confirm or override before/at execution. None block planning — plans encode the recommended defaults and reference the D-PP-NN id.

### D-PP-20-01 — Date axis for chronological ordering
**Question:** The C-35 list spec says "tasks sorted by due date," but GitHub Issues have no native due-date and Phase 20 does NOT add one (deferred). Which timestamp drives the chronological order + date buckets?
- **Option A (recommended):** `created_at`, newest-first. Matches the inbox list's mental model and is always present.
- **Option B:** `updated_at`, newest-first. Surfaces recently-touched work first; noisier (label/assignee edits bump position).
- **Option C:** operator-selectable toggle (created vs updated) on the timeline.
**Planner default:** Option A. (Plan encodes `created_at` newest-first; a sort toggle is a cheap v2.2.X add.)

### D-PP-20-02 — Scope aggregate unit + treatment of range/unestimated items
**Question:** The "scope at a glance" aggregate sums estimates across visible rows. How to present it and handle edge cases?
- **Recommended:** Sum via `sumChildren`-style hours normalization, display the total in hours with a human rollup (e.g. "≈ 37h (~4.6d)"); ranges contribute `low..high`; items with no `estimated_time.manual` are counted as 0 and surfaced as a "N unestimated" footnote.
**Planner default:** the recommended treatment. Reuses `UNIT_TO_HOURS` from `lib/inbox/rollup.ts` for normalization (no new math).

### D-PP-20-03 — `?include=frontmatter` enrichment cost ceiling
**Question:** Enriching the list with per-item frontmatter requires reading each Issue's body. `listIssues` returns summaries (no body); per-item `getIssue` calls are N round-trips. What is the cap?
- **Recommended:** Cap the timeline's initial fetch at `per_page=100` (the route's existing max) and enrich frontmatter for that page only, with a short in-process cache keyed on `(repo, state, page)` mirroring the Phase 17 cache TTL (~5 min). If the body-list cost is unacceptable, fall back to listing without estimates (rows still render; estimate column shows "—").
**Planner default:** the recommended cap + graceful degradation. RESEARCH § Data Source details the implementation (single list call + bounded body parse, or a list-with-bodies variant — researcher picks the cheapest path that stays within the lib-gate).

### D-PP-20-04 — Range auto-fill clamp at unit ceiling
**Question:** C-32 says range upgrade auto-fills `high = low + 1`. What if `low` is already at the unit ceiling (e.g. `low = 24 hours`)?
- **Recommended:** Clamp `high` to the unit max and, if `low === max`, set `low = max - 1, high = max` so the range stays valid (e.g. 24h → 23h..24h). Never produce an invalid `high > max` or `high <= low`.
**Planner default:** the recommended clamp. (Encoded in the EstimatePicker extension behavior tests.)

### D-PP-20-05 — Does the timeline link rows into the inbox detail view?
**Question:** Clicking a timeline row — open the Phase 17 `InboxItemDetail`, deep-link to the INBOX tab, or open the Issue on github.com?
- **Recommended:** Clicking a row switches to the INBOX tab and opens that item's `InboxItemDetail` (reuses the shipped detail surface; no duplicate detail view). Requires a lightweight cross-tab selection signal (lift `selectedIssueNumber` to `ProjectDetailClient`, or a callback prop). A secondary "open on GitHub" affordance uses the item's `html_url`.
**Planner default:** the recommended in-app deep-link. If the cross-tab wiring proves heavier than budgeted, the fallback (open `html_url` in a new tab) ships and the in-app deep-link becomes a v2.2.X polish todo — flagged, not silently dropped.

### D-PP-20-06 — Any genuine new-package need? (LM4 gate)
**Assessment:** The list view, date bucketing, view-toggle, and estimate extension are all achievable with React + existing date formatting already used in the repo (the inbox uses relative-time rendering today). **No new package is required.** Recorded here per LM4 so the absence is an explicit decision, not an omission.
**Planner default:** zero new packages. If execution surfaces a real need (e.g. a date library), it stops and surfaces a checkpoint rather than installing.

---

## References

- V2-SCOPING-REGISTRY.md: C-32 (estimate input UX), C-34 (subtask rollup), C-35 (multi-view; list-only v2.1.4), C-36 (Time-Saved metric — deferred), C-37 (units); OQ-11 (units), OQ-12 (default view), OQ-13 (actual-time)
- ROADMAP.md: Phase 20 entry (v2.1.4, depends on Phase 17)
- Phase 17 artifacts (REUSE template): `17-05-PLAN.md` / `17-05-SUMMARY.md` (UI primitives + TabBar + EstimatePicker + rollup), `17-CONTEXT.md` (estimate schema), `17-PATTERNS.md` (analog map)
- Shipped reuse targets on `main`: `code/src/components/inbox/EstimatePicker.tsx`, `code/src/lib/inbox/rollup.ts`, `code/src/components/inbox/SubIssueRollup.tsx`, `code/src/components/inbox/RollupBadge.tsx`, `code/src/lib/inbox/issues.ts` (`listIssues`), `code/src/app/api/projects/[id]/inbox/route.ts`, `code/src/components/ProjectDetailClient.tsx` (TabBar + tocEntries), `code/src/components/inbox/TabBar.tsx`, `code/src/hooks/useInboxIssues.ts`
