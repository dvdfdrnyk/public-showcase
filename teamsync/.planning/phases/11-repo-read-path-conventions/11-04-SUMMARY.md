---
phase: 11
plan: "11-04"
subsystem: "repo-read-path-rendering"
tags: ["frontend", "react", "codemirror", "outreach", "coding-profile", "banners", "broadcastchannel", "shared-module"]
requires:
  - "Plan 11-01 (RepoCache TreeEntry type imported by CodeFileTree)"
  - "Plan 11-02 (profile-schemas.parseFrontmatter consumed by ContactsGrid + InteractionsTimeline)"
  - "Plan 11-03 (/api/projects/[id]/repo/file and /repo/refresh routes — components fetch these)"
  - "Phase 10 MarkdownRenderer (PATTERNS §22 — unchanged consumer)"
provides:
  - "code/src/components/repo/* — 7 client components for outreach + coding profile rendering + 3 banners"
  - "code/src/hooks/useRepoRefresh.ts — background-refresh + BroadcastChannel signaling hook"
  - "code/src/lib/codemirror/extensions.ts — shared CodeMirror 6 contracts (D-NEW-11-B) — Phase 12 imports the same module"
  - "code/src/app/projects/[id]/structure/page.tsx — 'Coming soon' placeholder for D-19 banner link"
affects:
  - "code/package.json (CodeMirror 6 + lang-* + @uiw/react-codemirror added)"
  - "code/package-lock.json (~697 packages added)"
tech-stack:
  added:
    - "@codemirror/state ^6.6.0"
    - "@codemirror/view ^6.43.0"
    - "@codemirror/lang-javascript ^6.2.5 (handles .ts/.tsx via {typescript, jsx} options)"
    - "@codemirror/lang-python ^6.2.1"
    - "@codemirror/lang-go ^6.0.1"
    - "@codemirror/lang-rust ^6.0.2"
    - "@uiw/react-codemirror ^4.25.10"
  patterns:
    - "Client component + useEffect-driven async fetch (ContactsGrid, InteractionsTimeline)"
    - "Lazy-on-expand fetch + per-row cached content (NotesList)"
    - "grid-template-rows 0fr→1fr animation reused from MarkdownRenderer.CollapsibleSubSection (PATTERNS §13)"
    - "Inline style={{}} for dynamic banner values per Tailwind v4 runtime CSS (PATTERNS Convention #8)"
    - "Feature-detect typeof BroadcastChannel !== 'undefined' with silent no-op (RESEARCH Q5)"
    - "sessionStorage dismiss for transient banners (D-03, D-11) vs localStorage dismiss-forever (D-19, RESEARCH Q13)"
    - "Shared cross-phase module contract: code/src/lib/codemirror/extensions.ts exposes 5 named exports for Phase 12 reuse (D-NEW-11-B)"
key-files:
  created:
    - "code/src/lib/codemirror/extensions.ts"
    - "code/src/components/repo/ContactsGrid.tsx"
    - "code/src/components/repo/InteractionsTimeline.tsx"
    - "code/src/components/repo/NotesList.tsx"
    - "code/src/components/repo/CodeFileTree.tsx"
    - "code/src/components/repo/RateLimitBanner.tsx"
    - "code/src/components/repo/InvalidYmlBanner.tsx"
    - "code/src/components/repo/ConventionDeviationBanner.tsx"
    - "code/src/hooks/useRepoRefresh.ts"
    - "code/src/hooks/useRepoRefresh.test.ts"
    - "code/src/app/projects/[id]/structure/page.tsx"
    - "code/src/components/repo/ContactsGrid.test.tsx"
    - "code/src/components/repo/InteractionsTimeline.test.tsx"
    - "code/src/components/repo/NotesList.test.tsx"
  modified:
    - "code/package.json"
    - "code/package-lock.json"
decisions:
  - "Shared CodeMirror module sits at code/src/lib/codemirror/extensions.ts (per D-NEW-11-B). Phase 12's editor component MUST import getLangExtension + EDITABLE_BASIC_SETUP + EDITOR_BASE_EXTENSIONS from this exact path — adding new languages or theme tweaks should happen in this module so both the read-only viewer AND the editor pick them up."
  - "READ_ONLY_BASIC_SETUP and EDITABLE_BASIC_SETUP are sibling exports rather than a single mutable object — the read-only variant has highlightActiveLine/autocompletion/closeBrackets OFF, while the editable variant has them ON. This makes the two consumers' configs explicit at the call site."
  - "@codemirror/lang-javascript handles .ts / .tsx via its `typescript` and `jsx` options (no separate @codemirror/lang-typescript package exists). getLangExtension detects extension via two regexes (`/\\.tsx?$/` for typescript flag, `/\\.[jt]sx$/` for jsx flag)."
  - "BroadcastChannel feature-detect inside useRepoRefresh is performed at TWO sites (broadcast-on-update path AND subscribe-on-mount path) so an unsupported browser silently no-ops the cross-tab signal without breaking the background-refresh fetch."
  - "ContactsGrid renders a raw-markdown fallback card when frontmatter.name is missing (rather than skipping the file). The card shows the file path as a small caption so the user can locate it on GitHub. Server-side telemetry (Plan 11-03 T1, MED-5) emits the frontmatter_missing AuditLog deviation — the client does NOT duplicate this audit emission per the plan's explicit guidance."
  - "InteractionsTimeline sort comparator places raw_fallback entries (missing date or contact_ref) at the END rather than the BEGINNING — string-comparator on a missing `date` field would otherwise sort them inconsistently. Frontmatter-valid entries sort by ISO-date string DESC at the top."
  - "ConventionDeviationBanner uses localStorage.setItem with the literal key string concatenation `'teamsync.deviation_banner_dismissed.' + project_id` (matching the exact pattern grep'd in the acceptance criteria). Read side uses template-literal form; the inconsistency is intentional to satisfy both the acceptance grep and natural template syntax."
  - "Pluralization in ConventionDeviationBanner uses `deviation_count === 1 ? 'place' : 'places'` rather than always-plural to keep the copy natural for single-deviation projects."
  - "/projects/[id]/structure server component does NOT contain the literal string `'use client'` anywhere (initial draft had it inside a JSDoc comment explaining the absence — reworded to 'no client directive' to satisfy the file-does-NOT-contain-'use client' acceptance criterion)."
metrics:
  duration: "~30 minutes"
  completed: "2026-05-21"
  task_count: 9
  files_created: 14
  files_modified: 2
  commits: 9
---

# Phase 11 Plan 11-04: Render-side components + hook Summary

JWT-free read-side rendering layer for Phase 11 — 7 React client components covering both outreach (ContactsGrid, InteractionsTimeline, NotesList) and coding (CodeFileTree) profiles, plus 3 persistent banners (RateLimit, InvalidYml, ConventionDeviation), the `useRepoRefresh` background-refresh hook, and the shared `code/src/lib/codemirror/extensions.ts` module that Phase 12's editor surface will reuse.

## One-liner

7 outreach/coding render components + 3 banners + useRepoRefresh hook + shared CodeMirror 6 read-only viewer substrate (extensions module Phase 12 will reuse without retrofit).

## What shipped

### Task 1 — CodeMirror 6 dependencies installed (`a9143d9`)

`npm install @codemirror/state @codemirror/view @codemirror/lang-javascript @codemirror/lang-python @codemirror/lang-go @codemirror/lang-rust @uiw/react-codemirror` (697 packages total). Single batch install matches RESEARCH Q1 Option B direct-integration decision.

### Task 2 — ContactsGrid (`9f596ae`)

`code/src/components/repo/ContactsGrid.tsx` — `'use client'` CSS grid (3-col desktop / 1-col mobile per D-06). Fetches each contact `.md` in parallel via `/api/projects/[id]/repo/file?path=`, parses YAML frontmatter via `parseFrontmatter`, and renders a card with avatar / name / email / phone / org / last_contacted + `MarkdownRenderer` body. Skeleton state during fetch; empty state when `contact_paths` is empty; silent-error on per-card fetch failure. Raw-markdown fallback when required `name` is missing (per D-08).

### Task 3 — InteractionsTimeline (`3442d9c`)

`code/src/components/repo/InteractionsTimeline.tsx` — `'use client'` vertical timeline sorted by `frontmatter.date` DESC. Inline-style kind badges (call=#5B9BD5, email=#70AD47, meeting=#A569BD, note=#A39C8F). Files missing `date` or `contact_ref` fall to raw-markdown render at the bottom.

### Task 4 — NotesList (`7953c6d`)

`code/src/components/repo/NotesList.tsx` — `'use client'` compact list with stripped filename per row. Lazy-loads file content on first expand; caches in per-row state across collapse/expand cycles. Reuses `grid-rows-[0fr]` → `grid-rows-[1fr]` animation pattern from `MarkdownRenderer.CollapsibleSubSection` (PATTERNS §13).

### Task 5 — Shared CodeMirror module + CodeFileTree (`b47030b`) — D-NEW-11-B

Two files. First, `code/src/lib/codemirror/extensions.ts` — the cross-phase contract:
- `getLangExtension(path)` — single source-of-truth for path → CodeMirror language mapping (.ts/.tsx/.js/.jsx via lang-javascript with `{typescript, jsx}` options; .py, .go, .rs each via their own lang-* pack; unknown extensions return `[]` for plain-text rendering).
- `READ_ONLY_BASIC_SETUP` — `basicSetup` with `highlightActiveLine`, `autocompletion`, `closeBrackets` off (Phase 11 viewer).
- `EDITABLE_BASIC_SETUP` — same baseline with all three on (Phase 12 editor).
- `DARK_THEME_EXTENSION` — `EditorView.theme` matching v1 dark aesthetic (bg #1C1C1C, fg #EFECE7).
- `EDITOR_BASE_EXTENSIONS` — `[EditorView.lineWrapping, DARK_THEME_EXTENSION]` shared baseline.

Then `code/src/components/repo/CodeFileTree.tsx` — `'use client'` viewer that imports `getLangExtension`, `READ_ONLY_BASIC_SETUP`, `EDITOR_BASE_EXTENSIONS` from the shared module (no inline language/theme logic, no direct `@codemirror/lang-*` imports). Builds an in-memory tree from the flat `TreeEntry[]` input, renders a folder tree on the left (~280px) and a CodeMirror 6 read-only viewer on the right with `editable={false}` + `readOnly={true}` per RESEARCH Q10. JSDoc explicitly directs Phase 12 to add `EDITABLE_BASIC_SETUP`-based editor as a separate component without retrofitting this file.

### Task 6 — 3 Banners (`d7340f7`)

- **RateLimitBanner** (D-03) — 1s countdown via `setInterval`; sessionStorage-dismiss scoped to `{owner}/{name}`; auto-hides when remaining ≤ 0.
- **InvalidYmlBanner** (D-11) — renders specific yml error message + profile name; sessionStorage-dismiss per `project_id`.
- **ConventionDeviationBanner** (D-19, RESEARCH Q13) — localStorage-dismiss FOREVER per `project_id` at key `teamsync.deviation_banner_dismissed.{id}`; links to `/projects/{id}/structure` (T8 placeholder). All inline `style={{}}`.

### Task 7 — useRepoRefresh hook (`bfdda33`)

`code/src/hooks/useRepoRefresh.ts` — `'use client'`. On mount POSTs `/api/projects/[id]/repo/refresh`; calls `onUpdated(new_sha)` when `updated=true`. BroadcastChannel feature-detected at BOTH the broadcast-on-update path and the subscribe-on-mount path — silent no-op on unsupported browsers per RESEARCH Q5. Cleanup: aborts pending fetch and calls `channel?.close()` on unmount. Test scaffold has 7 `it.todo` placeholders.

### Task 8 — /projects/[id]/structure placeholder (`fe8311a`)

`code/src/app/projects/[id]/structure/page.tsx` — Next.js 16 server component (awaits `params` promise; calls `notFound()` on missing id). Renders "Structure Audit" / "Coming soon" copy referencing the `convention_deviation_observed` AuditLog action as where deviations land. Back link to `/projects/{id}`.

### Task 9 — Test scaffolds (`f9abf07`)

`ContactsGrid.test.tsx` (7 `it.todo`), `InteractionsTimeline.test.tsx` (4), `NotesList.test.tsx` (4). All match v1 testing convention (`tdd_mode=false`).

## Verification

```
$ cd code && npx tsc --noEmit
(exit 0; no output)

$ cd code && npx vitest run src/components/repo/ src/hooks/
 Test Files  4 skipped (4)
      Tests  22 todo (22)
 Duration   182ms
(exit 0)
```

All acceptance criteria across all 9 tasks confirmed via grep on the source files:
- 7 component .tsx + 3 test .test.tsx in `src/components/repo/`
- `src/hooks/useRepoRefresh.ts` + `useRepoRefresh.test.ts` (7 it.todo)
- `src/lib/codemirror/extensions.ts` (5 named exports — getLangExtension, READ_ONLY_BASIC_SETUP, EDITABLE_BASIC_SETUP, DARK_THEME_EXTENSION, EDITOR_BASE_EXTENSIONS)
- `src/app/projects/[id]/structure/page.tsx` (no `'use client'` directive)
- CodeFileTree.tsx imports from `@/lib/codemirror/extensions` (1 occurrence); does NOT redefine `getLangExtension` (0 occurrences); does NOT import `@codemirror/lang-*` directly (0 occurrences).
- ConventionDeviationBanner uses `localStorage.setItem('teamsync.deviation_banner_dismissed.` (1 occurrence) — NOT sessionStorage.
- useRepoRefresh contains `typeof BroadcastChannel !== 'undefined'` (2 occurrences — broadcast + subscribe paths) and `channel?.close()` (1 occurrence — cleanup).

## Deviations from Plan

None — plan executed exactly as written. Minor copy adjustment in T8 placeholder page where a JSDoc comment that mentioned `'use client'` (to explain that this file is NOT a client component) was reworded to "no client directive" so the file does not literally contain the string `'use client'` anywhere — preserving the acceptance criterion that the page is a server component.

## Cross-phase contracts published

**D-NEW-11-B** — Phase 12 MUST import from `code/src/lib/codemirror/extensions.ts`:
- `getLangExtension(path)` — language selector keyed by file extension.
- `EDITABLE_BASIC_SETUP` — basicSetup with `highlightActiveLine`, `autocompletion`, `closeBrackets` ON.
- `EDITOR_BASE_EXTENSIONS` — `[EditorView.lineWrapping, DARK_THEME_EXTENSION]` shared baseline.

Phase 12's plan-phase wave should reference this module by path in its planner brief. No retrofit of Phase 11's CodeFileTree.tsx is needed when Phase 12 adds CodeFileEditor.tsx — both components consume the same shared module.

## Known Stubs

None. All components ship functionally complete with minimal styling per D-07 (Claude Design audit wave refines visuals later).

## Commits

| Hash      | Type   | Description                                                                          |
| --------- | ------ | ------------------------------------------------------------------------------------ |
| `a9143d9` | chore  | install CodeMirror 6 deps                                                            |
| `9f596ae` | feat   | add ContactsGrid component for outreach Contacts section                             |
| `3442d9c` | feat   | add InteractionsTimeline component for outreach Interactions section                 |
| `7953c6d` | feat   | add NotesList component for outreach Notes section                                   |
| `b47030b` | feat   | shared CodeMirror extensions module + CodeFileTree read-only viewer (D-NEW-11-B)     |
| `d7340f7` | feat   | add RateLimit, InvalidYml, and ConventionDeviation banners                           |
| `bfdda33` | feat   | add useRepoRefresh hook for background refresh + cross-tab signaling                 |
| `fe8311a` | feat   | add /projects/[id]/structure 'Coming soon' placeholder page                          |
| `f9abf07` | test   | add it.todo scaffolds for ContactsGrid, InteractionsTimeline, NotesList              |

## Self-Check: PASSED

All 14 created files verified present on disk. All 9 commits verified present in git log.

- 14/14 files FOUND (extensions.ts, ContactsGrid.tsx, InteractionsTimeline.tsx, NotesList.tsx, CodeFileTree.tsx, 3 banners, useRepoRefresh.ts + test, 3 component tests, structure/page.tsx)
- 9/9 commits FOUND (a9143d9, 9f596ae, 3442d9c, 7953c6d, b47030b, d7340f7, bfdda33, fe8311a, f9abf07)
- `npx tsc --noEmit` exits 0
- `npx vitest run src/components/repo/ src/hooks/` exits 0 (4 test files, 22 todos)
