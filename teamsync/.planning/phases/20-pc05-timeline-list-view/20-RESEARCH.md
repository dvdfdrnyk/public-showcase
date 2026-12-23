# Phase 20: PC-05 Timeline List View — Research

**Researched:** 2026-05-26
**Discovery level:** Level 1 (Quick Verification) — single known stack (React/Next 15 + the Phase 17 inbox subsystem), no new external dependencies, confirming reuse surfaces. No DISCOVERY.md required; findings captured here.
**Depends on:** Phase 17 (PC-03 Inbox Foundation), CODE-COMPLETE on `main`.

---

## TL;DR — Phase 20 is mostly assembly, not invention

Phase 17 already shipped the hard parts (estimate schema, rollup arithmetic, the picker scaffold, the data lib-gate, the TabBar, the ProjectTOC). Phase 20's genuinely-NEW surface is small:

1. **`TimelineView.tsx`** — a chronological, date-bucketed list renderer over inbox items (NEW component, analog = `InboxItemList.tsx` + `InteractionsTimeline.tsx`).
2. **`ViewToggle.tsx`** — a segmented LIST/GANTT/CALENDAR control with the future views disabled (NEW, small; analog = `TabBar.tsx`).
3. **`useTimelineItems.ts`** — a list+enrich hook (NEW, thin variant of `useInboxIssues.ts`).
4. **EstimatePicker EXTENSION** — add C-32 range auto-fill + per-unit validation to the EXISTING `EstimatePicker.tsx` (MODIFY, not create).
5. **Route enrichment** — add `?include=frontmatter` to the EXISTING `GET /api/projects/[id]/inbox` route + a `listIssuesWithFrontmatter` helper in the EXISTING `lib/inbox/issues.ts` (MODIFY, not create).
6. **TabBar augment** — add a 6th `TIMELINE` tab + matching `tocEntries` entry in `ProjectDetailClient.tsx` (MODIFY, LM5 augment-not-replace).

Everything else is REUSE. Zero new npm packages.

---

## REUSE MANDATE — what Phase 17 already shipped (verified by reading `main`)

### ✅ REUSE AS-IS (no modification)

| Artifact (on `main`) | What it provides | How Phase 20 uses it |
|---|---|---|
| `code/src/lib/inbox/rollup.ts` | `sumChildren(children)` → range arithmetic (low-sum + high-sum), unit normalization via `UNIT_TO_HOURS` (hours/days/weeks/months → hours), collapse-to-point when `low===high`. Pure function. | Parent-row rollup in the timeline + the scope-at-a-glance aggregate (normalize every visible estimate to hours, sum). NO new math. |
| `code/src/components/inbox/SubIssueRollup.tsx` | Sub-issue list + rollup display (consumes `sumChildren`). | Reuse for parent-row rollup display where the timeline shows hierarchy. |
| `code/src/components/inbox/RollupBadge.tsx` | `AUTO-SUMMED` (muted `#A39C8F`) / `MANUALLY PINNED` (accent `#5B9BD5`) chip + D-PP-05 stale-warning. | Reuse verbatim for the rollup badge on parent rows (TIMELINE-06). |
| `code/src/lib/inbox/issues.ts` → `listIssues` | `withFreshToken`-wrapped Octokit `GET /repos/{owner}/{repo}/issues`, PR-filtered, normalized to `IssueSummary` (no body). | The timeline's base list. Enriched with frontmatter via a NEW sibling helper (below). |
| `code/src/lib/inbox/issues.ts` → `getIssue` | Single Issue + parsed frontmatter (`{ ...summary, body, frontmatter }`). | Used by the frontmatter-enrichment path to read per-item `estimated_time` / `rollup`. |
| `code/src/lib/inbox/frontmatter.ts` → `parseFrontmatter`, `InboxFrontmatter` | Frontmatter parse + the `estimated_time` / `rollup` type contract. | Type source for the timeline's per-row estimate; parse path for enrichment. |
| `code/src/app/api/projects/[id]/inbox/route.ts` → `GET` | Project list route: `validateProjectAndRepo` (v2-mode + access check) + `listIssues` + `{ items, total }`. | EXTENDED in place with `?include=frontmatter` (see § Data Source). NOT duplicated. |
| `code/src/components/inbox/TabBar.tsx` | Controlled render-prop tab primitive (`#EFECE7`/`#A39C8F`/`#2E2E2E` palette). | The TIMELINE tab is a new entry in the SAME TabBar instance in `ProjectDetailClient`. |
| `code/src/components/inbox/InboxItemDetail.tsx` | Issue detail view (CodeMirror body + sidebar + close flow). | Reused as the click-through target for timeline rows (D-PP-20-05). NOT re-implemented. |
| `code/src/components/inbox/InboxItemList.tsx` | List-of-cards (status badge, assignee avatars, labels, relative time). | Closest analog for `TimelineView` row rendering — copy the card/badge/avatar conventions. |
| `code/src/hooks/useInboxIssues.ts` | SSR-seed + state-keyed refresh list hook (returns `InboxIssue` / `InboxListResponse`). | Closest analog for `useTimelineItems`; the `InboxIssue` type is extended with optional `estimated_time`/`rollup` (already has optional `frontmatter`). |
| `code/src/components/ProjectDetailClient.tsx` (TabBar + `tocEntries`, Plan 17-05/17-07) | 5-tab TabBar + ProjectTOC navigator (mobile dropdown + desktop sidebar) mirroring the tabs. | Add a 6th `TIMELINE` tab + matching `tocEntries` entry + render branch. LM5 augment. |
| `code/src/components/inbox/EstimatePicker.tsx` (close-issue actual_time, Plan 17-05) | Point/range toggle + 4-unit allowlist. | EXTENDED in place (see below). |

### ⚠ EXTEND IN PLACE (Phase 17 shipped a scaffold that does NOT yet satisfy C-32)

**`code/src/components/inbox/EstimatePicker.tsx` — gap analysis (read the file; confirmed 2026-05-26):**

The shipped component (Plan 17-05) has:
- ✅ Point/range mode toggle.
- ✅ Unit dropdown locked to exactly `hours | days | weeks | months` (4 `<option>`s; no minutes/years).
- ✅ Controlled `value`/`onChange` emitting `{ value, unit }` or `{ low, high, unit }`.

But it is MISSING the two C-32 behaviors:
- ❌ **Range auto-fill** — `switchMode('range')` calls `emitRange(low, high, unit)` with the current `low`/`high` (both default `0`). C-32 requires `high = low + 1` (same unit) on point→range (e.g. 4h → 4h..5h). Today it just emits `0..0`.
- ❌ **Per-unit realistic-range validation** — inputs have only `min={0}`; there is NO per-unit max (hours 1-24, days 1-31, weeks 1-52, months 1-12) and no inline out-of-range feedback.

**Phase 20 mandate:** EXTEND this SAME component. Do NOT fork a `TimelinEstimatePicker`. Specifically:
1. On point→range toggle (and whenever `high <= low`), set `high = clamp(low + 1, ..., UNIT_MAX[unit])`. If `low === UNIT_MAX[unit]`, set `low = max - 1, high = max` (D-PP-20-04 clamp).
2. Add `UNIT_BOUNDS = { hours: [1,24], days: [1,31], weeks: [1,52], months: [1,12] }`. Apply as `min`/`max` on the numeric inputs + clamp/flag on commit (inline message when a typed value is out of range).
3. Keep the existing `value`/`onChange` contract + the existing 4-unit allowlist (regression-guard with the same greps Plan 17-05 used: 4 unit options present, zero `minutes|years|seconds`).

Because the existing Phase 17 create/detail surfaces already consume `EstimatePicker`, this extension benefits them too (C-32: "reusable component, consumed by PC-03 + PC-05"). The extension MUST stay backward-compatible — `EstimatePicker.test.tsx` / `InboxPanel.test.tsx` cases C and D (Plan 17-05) must still pass.

---

## Data Source — justifying the `?include=frontmatter` augmentation (RESOLVES D-PP-20-03)

**Problem:** The timeline needs each item's `estimated_time.manual` (for the per-row estimate column + the scope aggregate) and its `rollup` state (for the parent-row badge). But:
- `lib/inbox/issues.listIssues` returns `IssueSummary` — **no `body`, no `frontmatter`** (it deliberately skips body parse; see the lib comment "list views don't need bodies").
- The `GET /api/projects/[id]/inbox` route returns exactly that summary list.

So a timeline built only on the current list response would render rows with NO estimates — failing TIMELINE-02.

**Options considered:**

| Option | Cost | Verdict |
|---|---|---|
| A. New parallel `/api/projects/[id]/timeline` route | Duplicates `validateProjectAndRepo` + auth + lib-gate plumbing; two routes to keep in sync | ❌ Rejected — violates reuse mandate; no genuine new query, just a different projection |
| B. Client fetches the summary list, then N× `getIssue` from the browser | N browser round-trips; LM8 risk (must still go through routes); slow for 100 items | ❌ Rejected — N+1, and browser can't call the lib directly |
| C. **Extend the existing route with `?include=frontmatter`; enrich server-side** | One route, one auth path; server-side body parse bounded to the current page (≤100); cacheable | ✅ **CHOSEN** — minimal new surface, single source of truth |

**Chosen design (Option C):**
- Add a `listIssuesWithFrontmatter(args)` helper to `lib/inbox/issues.ts` that:
  - Calls `listIssues` for the page (one Octokit list call).
  - For each summary, parses frontmatter. The cheapest path: the GitHub list endpoint (`GET /repos/{owner}/{repo}/issues`) **already returns each issue's `body`** in the list payload — so frontmatter can be parsed from the SAME response with NO extra round-trips. (The existing `listIssues` discards `body`; the new helper keeps it and runs `parseFrontmatter` on it.) **This makes the enrichment effectively free — one API call total.**
  - Returns `IssueSummary & { estimated_time?: ...; rollup?: 'auto'|'manual' }` per item.
- Add `?include=frontmatter` to the route's `GET`: when present, call `listIssuesWithFrontmatter` instead of `listIssues`; otherwise behavior is unchanged (Phase 17 callers unaffected — backward-compatible).
- Cache: reuse the Phase 17 inbox cache TTL pattern if a cache layer exists for the list; otherwise the ~5-min in-process pattern (`lib/inbox/cache.ts` shape) keyed on `(repo, state, page, include)`.

> **Verification note for the researcher's claim:** the planner asserts GitHub's `GET /repos/{owner}/{repo}/issues` list payload includes `body`. The implementing plan's first task MUST confirm this against the actual Octokit response in this repo's `@octokit/rest` v22 (the field is part of the REST issues list schema). If `body` is NOT present/populated in the list response for this install, fall back to a bounded per-item `getIssue` enrichment over the page (≤100) with the cache — still one route, still server-side, still LM8-safe (D-PP-20-03 graceful path). Either way the route surface and the client contract are identical.

**LM8 compliance:** all GitHub access stays in `lib/inbox/issues.ts` (already `withFreshToken`-wrapped). The browser only `fetch`es the route. The timeline hook NEVER imports Octokit.

---

## NEW components — analog map + conventions

### `TimelineView.tsx` (NEW)
- **Analog:** `InboxItemList.tsx` (row cards, status/assignee/label rendering) + `repo/InteractionsTimeline.tsx` (date-sorted, date-bucketed sections).
- **Behavior:** receive enriched items; sort by `created_at` desc (D-PP-20-01); group into date buckets with section headers; render each row with title, status badge (open `#70AD47` / closed `#A39C8F`), assignees (≤3 avatars), labels (chips), date, estimate (`4h` / `4h..5h` via a small formatter), and — for parent rows — `RollupBadge`. Compute + display the scope aggregate (sum normalized to hours via `UNIT_TO_HOURS`, surface unestimated count — D-PP-20-02). Click row → `onSelectIssue(issue_number)` (D-PP-20-05).
- **Conventions:** dark palette + `uppercase tracking-widest` headers + inline-style hybrid (PATTERNS S10 from Phase 17). No `dangerouslySetInnerHTML`.

### `ViewToggle.tsx` (NEW)
- **Analog:** `TabBar.tsx` (segmented control styling) — but simpler (no render-prop; just buttons).
- **Behavior:** three segments `LIST` | `GANTT` | `CALENDAR`. `LIST` active + clickable; `GANTT`/`CALENDAR` rendered `disabled` with a "v2.2.2" hint (title attr or muted sublabel). `onChange` only ever emits `'list'` in v2.1.4. The component is shaped so enabling a future view = flipping a `disabled` flag + adding a render branch in `TimelineView` (TIMELINE-04, no chrome rewrite).

### `useTimelineItems.ts` (NEW)
- **Analog:** `useInboxIssues.ts` (SSR-seed + refresh).
- **Behavior:** `fetch('/api/projects/{id}/inbox?state={state}&include=frontmatter&per_page=100')`; seed from SSR `initial` when provided; expose `{ items, isLoading, error, refresh }`. Items carry optional `estimated_time`/`rollup`.

---

## Threat surface (security_enforcement)

| Boundary | Description |
|---|---|
| Browser → API | Timeline fetches go through the existing `GET /api/projects/[id]/inbox` route (withAuth + validateProjectAndRepo). No new mutation surface in this phase (read-only timeline). |
| Frontmatter parse | Server-side parse of Issue bodies (already done by `getIssue`); reuse `parseFrontmatter` (BOM/CRLF-safe, try/catch fallback). |

- **No new mutation routes** — the timeline is read-only; estimate edits flow through the existing Phase 17 detail surface. Smaller attack surface than Phase 17.
- **XSS:** timeline renders titles/labels/estimates as text + existing badge components; any markdown (e.g. body preview, if added) MUST reuse the existing `MarkdownRenderer` with `rehype-sanitize`. No raw-HTML render.
- **Package supply chain:** zero new packages → no `T-20-SC` install threat. (If D-PP-20-06 ever flips, a blocking legitimacy checkpoint is required.)

Full STRIDE register lives in each PLAN's `<threat_model>`.

---

## Carried-forward landmines (re-verified for Phase 20)

- **LM1** (`"type":"module"`): confirmed absent on `main`. `npm run build:server` is the esbuild CJS regression gate; every plan runs it.
- **LM4** (no new packages): the entire phase is achievable with React + existing primitives + existing date formatting. D-PP-20-06 records this as an explicit decision. No package installs planned → no legitimacy audit table required.
- **LM5** (augment-not-replace): the TIMELINE tab is added to the EXISTING TabBar; chrome above + TASKS below are untouched; `tocEntries` gains one entry. Plan acceptance greps assert the existing tab values + chrome tokens (`EditButton`, `DestructiveButton`, `TodayButton`, `Back to Projects`, `Follow`, `HeartbeatGraph`, `TodoSection`) remain present and the existing 5 tab values are unchanged (only TIMELINE is added).
- **LM8** (`withFreshToken` wrap): all GitHub access stays in the `lib/inbox/issues.ts` lib-gate; the `?include=frontmatter` enrichment is server-side; browser-side timeline files import zero `@octokit/*`. Plan acceptance greps `code/src/components/timeline/` + `code/src/hooks/useTimeline*` for `@octokit` → expect 0.

---

## Open questions — RESOLVED inline

| OQ / Decision | Resolution |
|---|---|
| OQ-11 (units) | **RESOLVED** — hours/days/weeks/months only; the C-32 extension preserves the 4-unit allowlist. |
| OQ-12 / C-35 (default view) | **RESOLVED** — LIST ships v2.1.4; Gantt + calendar are disabled view-toggle placeholders for v2.2.2. |
| OQ-13 (actual-time) | **RESOLVED** — already shipped in Phase 17 close-issue flow; timeline may display read-only, does not re-implement capture. |
| C-32 picker satisfaction | **RESOLVED** — shipped `EstimatePicker` lacks auto-fill + validation; Phase 20 EXTENDS it in place (gap analysis above). |
| Data source (D-PP-20-03) | **RESOLVED** — extend the existing inbox list route with `?include=frontmatter`; enrich server-side from the list payload's `body` (one API call); bounded per-item fallback if `body` absent. |
| Date axis (D-PP-20-01) | **RESOLVED (default)** — `created_at` newest-first; operator may override (sort toggle is a cheap future add). |
| Scope aggregate (D-PP-20-02) | **RESOLVED (default)** — hours-normalized sum via `UNIT_TO_HOURS`, ranges as `low..high`, unestimated counted 0 + footnoted. |
| Range clamp (D-PP-20-04) | **RESOLVED (default)** — clamp `high` to unit max; if `low===max`, use `max-1..max`. |
| Row click-through (D-PP-20-05) | **RESOLVED (default)** — deep-link to the INBOX tab + open the existing `InboxItemDetail`; fallback `html_url` if cross-tab wiring exceeds budget (flagged, not dropped). |
| New packages (D-PP-20-06 / LM4) | **RESOLVED** — none required; explicit zero-package decision. |

---

## References

- Phase 17 `17-RESEARCH.md`, `17-PATTERNS.md`, `17-05-SUMMARY.md` — reuse template + analog map + shipped-component inventory.
- Read on `main` (2026-05-26): `EstimatePicker.tsx`, `rollup.ts`, `issues.ts`, `frontmatter.ts`, `inbox/route.ts`, `useInboxIssues.ts`, `TabBar.tsx`, `InboxPanel.tsx`, `ProjectDetailClient.tsx` (tabs + tocEntries + render branches).
- V2-SCOPING-REGISTRY.md C-32 / C-34 / C-35 / C-37, OQ-11 / OQ-12 / OQ-13.
