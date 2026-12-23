# Phase 20: PC-05 Timeline List View — Pattern Map

**Mapped:** 2026-05-26
**Files:** 3 new + 4 modified = 7 files
**Analogs found:** 7 / 7 (every file maps to a Phase 17 inbox analog — this phase is assembly over the PC-03 substrate)

---

## File Classification

### NEW files

| New File | Role | Data Flow | Closest Analog | Match Quality |
|---|---|---|---|---|
| `code/src/components/timeline/TimelineView.tsx` | Chronological, date-bucketed list renderer over enriched inbox items | display (props) + click-out | `code/src/components/inbox/InboxItemList.tsx` (row cards) + `code/src/components/repo/InteractionsTimeline.tsx` (date-sorted/bucketed sections) | exact (combine both: card row from InboxItemList + date grouping from InteractionsTimeline) |
| `code/src/components/timeline/ViewToggle.tsx` | Segmented LIST/GANTT/CALENDAR control; future views disabled | event-driven (onChange) | `code/src/components/inbox/TabBar.tsx` (segmented control styling/palette) | role-match (simpler — no render-prop; buttons with disabled future segments) |
| `code/src/hooks/useTimelineItems.ts` | List+enrich hook (`?include=frontmatter`) with SSR seed + refresh | request-response w/ SSR seed | `code/src/hooks/useInboxIssues.ts` | exact (same SSR-seed-then-refresh shape; adds `include=frontmatter` to the query + estimate fields on items) |

### MODIFIED files

| Modified File | Modification Type | Current Extension Point |
|---|---|---|
| `code/src/components/inbox/EstimatePicker.tsx` | EXTEND: add C-32 range auto-fill (`high=low+1`, clamp) + per-unit `UNIT_BOUNDS` validation | `switchMode` (lines 53-57) emits range with current low/high (0..0) — change to auto-fill; numeric inputs (lines 84-110) have only `min={0}` — add per-unit min/max + commit clamp. Keep the 4-`<option>` unit dropdown (lines 123-126) unchanged. |
| `code/src/lib/inbox/issues.ts` | ADD: `listIssuesWithFrontmatter` helper (sibling to `listIssues`) | `listIssues` (lines 271-297) discards `body`; new helper keeps body + runs `parseFrontmatter` to attach `estimated_time`/`rollup`. Reuse `withFreshToken`/`makeGitHubClient`/`summarize`. |
| `code/src/app/api/projects/[id]/inbox/route.ts` | EXTEND: `GET` honors `?include=frontmatter` → call `listIssuesWithFrontmatter` | `GET` handler (lines 47-75): after parsing `state`/`per_page`/`page`, read `include` param; branch to the new lib helper when `include === 'frontmatter'`; response shape stays `{ items, total }` (items carry optional estimate fields). Backward-compatible default. |
| `code/src/components/ProjectDetailClient.tsx` | AUGMENT (LM5): add 6th `TIMELINE` tab + `tocEntries` entry + render branch + SSR `initialTimeline` prop wiring | TabBar `tabs` array (lines 580-587) — insert `{ value:'timeline', label:'TIMELINE' }` AFTER inbox; `activeTab` union (lines 108-109 + every cast) — add `'timeline'`; `tocEntries` (lines 450-456) — add `{ id:'timeline', label:'TIMELINE' }`; render-prop (lines 595-779) — add `if (active === 'timeline') {...}` branch (non-v2 empty state mirrors INBOX lines 735-749). |

> **SSR fetcher:** `code/src/app/projects/[id]/page.tsx` MAY also gain a `getTimeline(id)` SSR fetcher (analog: the `getInbox` fetcher added in Plan 17-05, which hits the inbox route with the cookie header and falls back to `{items:[],total:0}`). If the timeline reuses the inbox SSR data (`initialInbox`) plus a client-side `include=frontmatter` refresh, a separate SSR fetcher is OPTIONAL — the plan decides based on whether first-paint estimates are required. Listed as a candidate `files_modified` in the relevant plan with collision noted (shared with Phase 17's existing edits to this file — Phase 17 is already merged, so no concurrent-collision; just same-file ownership within Phase 20's own waves).

---

## Pattern Assignments

### `code/src/components/timeline/TimelineView.tsx`
**Analogs:** `inbox/InboxItemList.tsx` + `repo/InteractionsTimeline.tsx`
**Why:** InboxItemList already renders the exact row vocabulary the timeline needs (status badge open `#70AD47` / closed `#A39C8F`, ≤3 assignee avatars, label chips, relative date). InteractionsTimeline already does date-sorted rendering with per-bucket grouping. Combine: bucket items by date (D-PP-20-01 `created_at` desc) into section headers, render each item as an InboxItemList-style card augmented with an estimate cell (`4h` / `4h..5h`) and, for parents, `RollupBadge`. Compute the scope aggregate by normalizing every visible estimate to hours via `UNIT_TO_HOURS` (imported from `lib/inbox/rollup`) and summing (D-PP-20-02). Click → `onSelectIssue(issue_number)`.
**Conventions:** PATTERNS S10 (dark palette, `uppercase tracking-widest`, inline-style hybrid). Reuse the `RollupBadge` + estimate-formatting helpers rather than re-implementing.

### `code/src/components/timeline/ViewToggle.tsx`
**Analog:** `inbox/TabBar.tsx`
**Why:** Same segmented-button visual language (active `#EFECE7` + underline, inactive `#A39C8F`). Differences: it is NOT a render-prop container (it just emits `onChange`), and `GANTT`/`CALENDAR` segments are `disabled` with a "v2.2.2" affordance. Keep it tiny so a future view = un-disable + a `TimelineView` render branch (TIMELINE-04).

### `code/src/hooks/useTimelineItems.ts`
**Analog:** `hooks/useInboxIssues.ts`
**Why:** Identical SSR-seed-then-refresh structure (seed from `initial`, skip first fetch when seeded, refetch on state change / explicit `refresh()`). Only deltas: the query adds `&include=frontmatter`, and the item type carries optional `estimated_time`/`rollup`. Reuse the `InboxIssue`/`InboxListResponse` types from `useInboxIssues` (extend with the estimate fields rather than declaring a parallel type).

### `code/src/components/inbox/EstimatePicker.tsx` (EXTEND)
**Analog:** itself (Plan 17-05) — extend, do not fork.
**Why:** C-32 is "a reusable component consumed by PC-03 + PC-05." Forking would create drift between the create-issue picker and the timeline picker. Add `UNIT_BOUNDS` + auto-fill to the single component; the existing Phase 17 consumers (`CreateIssueForm`, `InboxItemDetail`) inherit the improvement. Backward-compat is contracted: the existing `value`/`onChange` shape + 4-unit allowlist must not change (the Plan 17-05 unit-allowlist greps must still pass).

### `code/src/lib/inbox/issues.ts` → `listIssuesWithFrontmatter` (ADD)
**Analog:** `listIssues` (same file, lines 271-297) + `getIssue` frontmatter parse (lines 234-260).
**Why:** Sibling to `listIssues` — same `withFreshToken`/`makeGitHubClient`/`summarize` plumbing, but keeps the list payload's `body` and runs `parseFrontmatter` per item to attach `estimated_time`/`rollup`. Single Octokit call (the list endpoint returns bodies). This keeps ALL GitHub access inside the lib-gate (LM8). The fallback (per-item `getIssue` over the page) reuses the existing single-issue path if the list payload omits `body`.

### `code/src/app/api/projects/[id]/inbox/route.ts` (EXTEND)
**Analog:** itself — the existing `GET` handler (lines 47-75).
**Why:** Add a single `include` param read + a branch to `listIssuesWithFrontmatter`. `validateProjectAndRepo`, error mapping, and the `{ items, total }` shape are unchanged. Backward-compatible: Phase 17 callers (no `include`) get identical behavior.

### `code/src/components/ProjectDetailClient.tsx` (AUGMENT — LM5)
**Analog:** the Plan 17-05 INBOX tab addition + the Plan 17-07 `tocEntries` addition (same file).
**Why:** This is the exact augment pattern Phase 17 used twice. Add `'timeline'` to the `activeTab` union (and every `as` cast that enumerates it), insert the TIMELINE tab into the `tabs` array (after INBOX), add the matching `tocEntries` entry, and add an `if (active === 'timeline')` render branch that mounts `TimelineView` (or the non-v2 empty state). The chrome above and TASKS below stay untouched. Acceptance greps assert the existing 5 tab values + the chrome tokens remain present (only TIMELINE is added).

---

## Shared patterns (inherited from Phase 17 — apply unchanged)

- **S1 lib-gate:** timeline data flows route → `lib/inbox/issues` → Octokit. Browser never calls Octokit.
- **S2 withFreshToken:** every GitHub call in `listIssuesWithFrontmatter` wraps `withFreshToken` (inherited via `makeGitHubClient` inside the same `withFreshToken` closure as `listIssues`).
- **S3 withAuth:** the route already wraps `withAuth`; the `?include` branch adds no new auth surface.
- **S8 BroadcastChannel:** if the timeline should live-refresh when an estimate changes in the INBOX tab, reuse the `useInboxRefresh` channel (`inbox:{project_id}`) — `useTimelineItems` can subscribe and re-fetch. OPTIONAL for v2.1.4 (a manual refresh / tab re-entry suffices); flag if cut.
- **S10 visual chrome:** dark palette (`#EFECE7` fg / `#A39C8F` muted / `#121212` bg / `#2E2E2E` border), `uppercase tracking-widest`, Tailwind layout + inline-style for dynamic palette.

---

## No analog gaps

None. Every Phase 20 file derives from a Phase 17 inbox analog. The only genuinely-novel logic (date bucketing + scope aggregate) is a thin composition of `InteractionsTimeline` grouping + `UNIT_TO_HOURS` summation — both already in the codebase.

---

## Metadata

**Analog search scope:** `code/src/components/inbox/**`, `code/src/components/repo/**`, `code/src/lib/inbox/**`, `code/src/app/api/projects/[id]/inbox/**`, `code/src/hooks/**`, `code/src/components/ProjectDetailClient.tsx`.

**Files read in full on `main` (2026-05-26):** `EstimatePicker.tsx`, `rollup.ts`, `issues.ts`, `frontmatter.ts`, `inbox/route.ts`, `useInboxIssues.ts`, `TabBar.tsx`, `InboxPanel.tsx`, `ProjectDetailClient.tsx` (tabs/tocEntries/render branches, lines 440-805).

**Key library confirmations:** `@testing-library/react ^16.1.0` present; `yaml` v2 present; `@octokit/rest` v22 present; NO `npm run typecheck` script (use `npx tsc --noEmit`); `package.json` has NO `type` field (LM1 safe).

**Pattern extraction date:** 2026-05-26
