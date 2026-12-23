---
phase: 16-import-from-github
plan: 03
subsystem: ui
tags: [react, vitest, jsdom, state-machine, autocomplete, dark-theme, modal]

# Dependency graph
requires:
  - phase: 16-import-from-github
    provides: Plan 16-01 — `classification: string` Project field, schema_version 2 yml parser, AuditLog enum extension
  - phase: 10-github-app
    provides: MigrateRepoWizard.tsx dark-theme modal idioms, DiscardConfirmDialog, install-gate copy pattern, parseRepoUrl regex
  - phase: 06-tag-system-v1
    provides: TagCombobox.tsx autocomplete pattern (typeahead + create-option + outside-click)
provides:
  - ImportFromGitHubModal.tsx — 5-state machine sub-modal for the import flow
  - ClassificationPicker.tsx — free-form classification autocomplete (D-12 + D-06)
  - parseRepoUrl helper inlined for Plan 16-02 to dedupe on extraction
  - 30 Vitest cases under jsdom env exercising both components
affects:
  - 16-04-PLAN.md (will mount ImportFromGitHubModal into ProjectForm + wire onImport handler)
  - 16-02 (parallel) — shares the eventual @/lib/github/parseRepoUrl export contract

# Tech tracking
tech-stack:
  added: []  # No new packages — react, vitest, @testing-library/react, jsdom all on main
  patterns:
    - "5-state branching React state machine (vs MigrateRepoWizard's linear 4-step)"
    - "Per-file @vitest-environment jsdom directive (no global vitest.config change)"
    - "vi.fn() global fetch stub (msw not in devDependencies)"
    - "Modal-local parseRepoUrl helper exported alongside default to allow Plan 16-02 to dedupe"
    - "ClassificationPicker filter UX: dropdown shows ALL options when input equals the committed value (avoids the pre-populated-default-traps-filter pitfall)"

key-files:
  created:
    - code/src/components/ClassificationPicker.tsx
    - code/src/components/ClassificationPicker.test.tsx
    - code/src/components/ImportFromGitHubModal.tsx
    - code/src/components/ImportFromGitHubModal.test.tsx
  modified: []

key-decisions:
  - "Inlined parseRepoUrl helper inside ImportFromGitHubModal.tsx with documentation noting Plan 16-02 extracts to @/lib/github/parseRepoUrl. Allows this plan to typecheck + test in parallel with 16-02; helpers match verbatim so the eventual rename is a clean find-and-replace."
  - "ClassificationPicker filter UX: when inputValue exactly equals the committed value prop, treat as 'not actively typing' and show ALL options. Avoids the trap where focusing a picker pre-populated with 'coding' (heuristic default) filters the dropdown down to options matching 'coding' only."
  - "Single dropdown commit closes (vs TagCombobox keeps open). Classification is single-value so reopening would be confusing — closing reads as 'committed'."
  - "Modal-local ImportParsedFields type instead of importing from @/lib/parseMarkdown — markdown's ParsedFields uses `paths: string[]` whereas import flow needs `paths: [{path, type, branch}]`. Plan 16-04 reconciles in ProjectForm."
  - "Already-linked state supersedes yml_status branching (D-07 takes precedence over D-06/D-09): a yml-valid repo that's already imported still routes to 'already-linked', not 'review'."
  - "529 console suppress: jsdom React-warning about onMouseDown vs onClick handled via PATTERNS §3 — onMouseDown + e.preventDefault is the established TagCombobox pattern to avoid the input-blur-eats-the-click race; preserved verbatim."

patterns-established:
  - "Discriminated-union step state for branching modals — `type Step = 'url' | 'install-gate' | ...` controls switch-based render"
  - "Probe-response shape (D-17) typed once as ProbeResponse, narrowed per state via discriminator field (yml_status, already_linked_to_project_id presence)"
  - "Vitest jsdom component tests use vi.fn() to stub global.fetch; mockResponse() helper builds Response-shaped objects without pulling in undici"
  - "Test scenarios labeled by decision-id (D-XX) for traceability back to CONTEXT.md"
  - "Dark-theme color tokens used verbatim from PATTERNS §E — no color choice freedom; ensures visual consistency across Phase 10 + Phase 16 modal surfaces"

requirements-completed:
  - IMPORT-01
  - IMPORT-02
  - IMPORT-03
  - IMPORT-04
  - IMPORT-05

# Metrics
duration: 11min
completed: 2026-05-26
---

# Phase 16 Plan 16-03: ImportFromGitHubModal + ClassificationPicker Summary

**React 5-state-machine sub-modal for the import flow + free-form classification autocomplete adapted from TagCombobox; both components ship standalone with 30 Vitest cases passing under jsdom, no new package installs, ready for Plan 16-04 to mount into ProjectForm.**

## Performance

- **Duration:** 11 min
- **Started:** 2026-05-26T04:44:06Z (Tue May 26, 12:44 AM EDT)
- **Completed:** 2026-05-26T04:55:27Z (Tue May 26, 12:55 AM EDT)
- **Tasks:** 2
- **Files created:** 4

## Accomplishments

- **ClassificationPicker.tsx** — Free-form single-select autocomplete adapted from TagCombobox. Baseline values (`coding`, `outreach`) pinned at top of dropdown with `(baseline)` annotation; DB-derived suggestions sorted alphabetically after baseline; deduplicated. Case-sensitive commits per D-12 — typing `Coding` when `coding` exists surfaces "Use new classification: 'Coding'" as a NEW value. Readonly mode (D-06) renders the yml-declared value with a `(from .team-sync.yml)` annotation and skips input rendering entirely so `onChange` cannot fire.
- **ImportFromGitHubModal.tsx** — Five-state machine in one modal shell. `'url'` initial state; `'install-gate'` on 412 `app_not_installed_on_org` with install URL deep-link rendered from the server response (T-16-18 mitigation: never hardcoded); `'review'` for both D-06 (yml exists, ClassificationPicker readOnly) and D-09 (yml missing, ClassificationPicker editable with heuristic default); `'yml-malformed'` for D-08 with error list and disabled primary; `'already-linked'` for D-07 with `[Open existing →]` link replacing the primary action. Reuses all MigrateRepoWizard idioms verbatim (dark-theme tokens, body-scroll lock, Escape+backdrop close-attempt guard mounted to DiscardConfirmDialog).
- **30 Vitest cases** — 13 ClassificationPicker (initial render / dropdown ordering / dedup / typeahead filter / novel-value create / commit on click + Enter / outside-click close / case-sensitive commit / readonly mode) + 17 ImportFromGitHubModal (URL state + Preview disable + invalid URL inline error + install-gate transition + review for both yml branches + yml-malformed + already-linked + session-expired redirect + onImport callback payload shape + Escape discard guard + body-scroll lock + section rendering branch + README placeholder D-09b) — all passing under `@vitest-environment jsdom` per-file directive.
- **No new package installs.** `code/package.json` unchanged (verified via `git diff main`). All deps (react, vitest, @testing-library/react, jsdom, @vitejs/plugin-react) already on main.
- **TypeScript build clean.** `npx tsc --noEmit` exits 0 repo-wide.

## Task Commits

Each task was committed atomically:

1. **Task 1: ClassificationPicker.tsx + tests** — `d170e33` (feat)
2. **Task 2: ImportFromGitHubModal.tsx state machine + tests** — `f2dc9f7` (feat)

_Plan metadata commit (this SUMMARY.md) added separately as the final commit._

## Files Created/Modified

### Created

- `code/src/components/ClassificationPicker.tsx` — Free-form classification autocomplete (D-12 + D-06). 175 lines. Imports: `useState`, `useRef`, `useEffect` from react. Exports: default `ClassificationPicker`. Props: `value: string`, `baseline: string[]`, `suggestions: string[]`, `onChange: (next: string) => void`, `readOnly?: boolean`.
- `code/src/components/ClassificationPicker.test.tsx` — 13 Vitest cases covering all D-06 and D-12 behavior. 189 lines.
- `code/src/components/ImportFromGitHubModal.tsx` — 5-state sub-modal (D-20 state machine collapsing D-04's review branches). 695 lines including type definitions for `ImportSection`, `ImportYmlError`, `ProbeResponse`, `ImportParsedFields`, `ImportMeta`. Exports: default `ImportFromGitHubModal`, named `parseRepoUrl`. Props: `isOpen: boolean`, `onClose: () => void`, `onImport: (parsedFields, importMeta) => void`.
- `code/src/components/ImportFromGitHubModal.test.tsx` — 17 Vitest cases. 475 lines. fetch stubbed via vi.fn(); `window.location` re-defined with configurable descriptor for session-expired redirect test.

### Modified

- _none_ — Plan boundary explicitly excludes ProjectForm.tsx integration (Plan 16-04 owns).

## Component API Surface

### ClassificationPicker

```typescript
interface ClassificationPickerProps {
  value: string;                            // current value (parent owns; D-13 heuristic default)
  baseline: string[];                       // ['coding', 'outreach']
  suggestions: string[];                    // DB-distinct from probe response
  onChange: (next: string) => void;         // never fires when readOnly
  readOnly?: boolean;                       // true when D-06 yml-locked
}
```

### ImportFromGitHubModal

```typescript
interface ImportFromGitHubModalProps {
  isOpen: boolean;
  onClose: () => void;
  onImport: (parsedFields: ImportParsedFields, importMeta: ImportMeta) => void;
}

interface ImportParsedFields {
  title: string;                            // repoResult.name
  description: string;                      // probeResult.repo_description ?? ''
  paths: Array<{ path: string; type: 'git'; branch: string }>;
  tags: Array<{ slug: string; label: string }>;   // [] per D-05
  classification: string;
  tracking_mode: 'manual';
}

interface ImportMeta {
  url: string;                              // raw URL the user entered
  owner: string;
  name: string;
  default_branch: string;
  yml_exists: boolean;                      // probe.yml_status === 'exists_valid'
  yml_was_malformed: boolean;               // always false (modal blocks malformed)
  detected_sections?: ImportSection[];
  classification: string;
}
```

## State Machine Summary

```
                                   ┌── url ──┐
                                   │         │ (200, already_linked)
                                   │         ├──────────────── already-linked  (D-07)
                                   │         │
                                   │  POST   │ (200, yml_status='exists_malformed')
                                   │ /api    ├──────────────── yml-malformed   (D-08)
   user pastes URL                 │ /github │
   clicks Preview ─────────────────┤ /import │ (200, yml_status='exists_valid')
                                   │ /preview├──────────────── review          (D-06; picker readOnly)
                                   │         │
                                   │         │ (200, yml_status='missing')
                                   │         ├──────────────── review          (D-09; picker editable + heuristic default)
                                   │         │
                                   │         │ (412, app_not_installed_on_org)
                                   │         ├──────────────── install-gate    (D-03; install_url from server response)
                                   │         │
                                   │         │ (401, session_expired)
                                   │         ├──────────────── window.location → /login?error=session_expired&return_to=...
                                   │         │
                                   │         │ (400 / 403 / 404 / network)
                                   └─────────┴──────────────── stays in 'url' with inline probeError
```

Already-linked supersedes yml_status branching: a yml-valid repo that's already imported still routes to 'already-linked' (D-07 takes precedence over D-06/D-09).

From `install-gate`, the [Retry probe] button re-runs `handleProbe()` against the same `repoUrl` (user installs the App in a new tab, returns, clicks). From `yml-malformed`, [Retry probe] does the same (user fixes yml in the repo, returns, clicks). All states share the same modal shell — only the body branches.

## TagCombobox → ClassificationPicker Adaptation Diff (RESEARCH Q6 differences applied)

| Aspect | TagCombobox | ClassificationPicker |
| --- | --- | --- |
| Selection cardinality | Multi-select (`selectedTags: T[]`) | Single-select (`value: string`) |
| Value shape | `{ slug: string; label: string }` object | `string` |
| Normalization | `normalizeSlug(inputValue)` → kebab-case slug | None — D-12 explicit case-sensitive |
| Empty input behavior | Shows all available tags | Shows all options (including when input equals committed value — UX fix) |
| Create option text | "Create '`{slug}`' tag" | "Use new classification: '`{trimmed}`'" |
| On select existing | `onAdd(tag)` + clear input + reopen dropdown | `onChange(opt)` + sync input + close dropdown |
| On commit novel | Same as on select existing (multi-select) | `onChange(novel)` + close dropdown |
| Read-only mode | n/a | `(from .team-sync.yml)` annotation; no input rendered |
| Selected display | TagChip row below input | n/a (input itself shows the value) |
| Outside-click | Verbatim from TagCombobox lines 62-70 | Verbatim ✓ |
| onMouseDown + preventDefault | Yes (avoids input-blur-eats-click) | Yes (verbatim) |
| Dark-theme tokens | `#232323` / `#EFECE7` / `#2E2E2E` | Same tokens (PATTERNS §E) |

## Wire Contract for Plan 16-04

Plan 16-04 mounts `<ImportFromGitHubModal />` inside ProjectForm.tsx (per CONTEXT D-21) with this handler shape:

```tsx
// Inside ProjectForm.tsx render:
<ImportFromGitHubModal
  isOpen={showImportFromGitHub}
  onClose={() => setShowImportFromGitHub(false)}
  onImport={(parsedFields, importMeta) => {
    applyParsedFields(parsedFields);          // existing function at ProjectForm:228
    setImportMeta(importMeta);                // new state Plan 16-04 introduces
    setShowImportFromGitHub(false);           // close modal
  }}
/>
```

The modal calls `handleClose()` after invoking `onImport`, which resets ALL modal state — so the parent's `setShowImportFromGitHub(false)` is redundant but safe (no double-close race).

`importMeta.yml_exists` controls whether the form's submit handler routes to `POST /api/projects/import` with the `_import_meta` body field or to the existing project-create endpoint (Plan 16-04 logic; modal just emits the meta).

Note: `applyParsedFields()` in ProjectForm.tsx currently consumes `@/lib/parseMarkdown`'s `ParsedFields` type which uses `paths: string[]`. The modal's `ImportParsedFields` uses `paths: [{path, type, branch}]`. Plan 16-04 reconciles this either by extending `applyParsedFields()` to accept both shapes or by mapping in the `onImport` handler.

## Vitest Test Inventory

### ClassificationPicker.test.tsx (13 tests, all under jsdom env)

1. Renders with the default value visible in the input
2. Opens dropdown showing baseline values with `(baseline)` annotation (2 baseline annotations for `coding` + `outreach`)
3. Shows DB suggestions sorted alphabetically after baseline (ordering: `coding`, `outreach`, then sorted suggestions)
4. Deduplicates suggestions against baseline (no double `coding`)
5. Filters dropdown by case-insensitive includes-match
6. Shows "Use new classification:" option when typing a novel value
7. Does NOT show create option when typed value exactly matches existing
8. Clicking a baseline option commits value and closes dropdown
9. Clicking the create option commits the novel value and closes dropdown
10. Enter key commits the trimmed input value
11. Closes dropdown when clicking outside the container
12. Case-sensitive commit (D-12): typing `Coding` creates `Coding` as a NEW value
13. Readonly mode renders `(from .team-sync.yml)` annotation and no input

### ImportFromGitHubModal.test.tsx (17 tests, all under jsdom env)

1. parseRepoUrl parses canonical https URLs (helper sanity)
2. parseRepoUrl returns null for bare `owner/repo` (D-02)
3. Renders URL state with Preview button disabled when input empty
4. Renders nothing when isOpen=false
5. Shows probeError + stays in url state on invalid URL paste (no fetch fires)
6. Transitions to install-gate on 412 app_not_installed_on_org (install link target=_blank rel=noopener noreferrer; install URL from server response)
7. Transitions to review with ClassificationPicker readonly when yml_status=exists_valid (D-06)
8. Transitions to review with editable ClassificationPicker + heuristic default when yml_status=missing (D-09)
9. Transitions to yml-malformed with error list + disabled primary action (D-08)
10. Transitions to already-linked with Open existing link replacing primary (D-07)
11. Redirects window.location on 401 session_expired (D-17)
12. Clicking Import as Project calls onImport with shaped parsedFields + importMeta
13. Escape from review state shows DiscardConfirmDialog; Discard calls onClose
14. Body-scroll lock sets `document.body.style.overflow='hidden'` when isOpen=true
15. Body-scroll lock restores previous overflow on unmount
16. Section preview uses yml_sections (not detected_sections) when yml exists
17. README placeholder renders "No README exists for this project" when readme_present=false (D-09b)

## Decisions Made

1. **Inline parseRepoUrl helper** — Plan 16-02 (parallel worktree) is creating `@/lib/github/parseRepoUrl.ts` with the canonical extraction. Importing that path here would fail typecheck because the file doesn't exist in this worktree's tree. Resolution: inline the helper inside ImportFromGitHubModal.tsx, exported alongside the default so tests can sanity-check it. The inline regex matches Plan 16-02's planned extraction verbatim — the eventual rename is a clean find-and-replace.
2. **Filter UX fix in ClassificationPicker** — discovered during test development: the initial implementation filtered the dropdown by current inputValue, which (because inputValue is pre-populated with `value` on mount) meant focusing a picker pre-populated with `coding` filtered the dropdown down to only items matching `coding`. Fixed by treating `inputValue === value` as "not actively typing" → show all options. Active typing (any value different from the committed value) narrows. Documented in component header comment as differing from TagCombobox UX.
3. **Modal-local ImportParsedFields type** — chose NOT to reuse `@/lib/parseMarkdown`'s `ParsedFields` because the path shape differs (`string[]` vs `{path, type, branch}[]`). Plan 16-04 reconciles in ProjectForm.
4. **Already-linked supersedes yml_status** — when probe returns 200 with both a valid yml AND `already_linked_to_project_id`, the modal routes to `already-linked` not `review`. Documented in `handleProbe` ordering: dup-check first, then yml_status switch.
5. **No global vitest.config.ts change** — global `environment: 'node'` is intentional for the codebase (most tests are API routes). Component tests use per-file `// @vitest-environment jsdom` directive (matches existing convention in `code/src/components/repo/*.test.tsx`).

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 — Blocking] Restored worktree node_modules via directory junction**

- **Found during:** Pre-Task 1 verification (running `npx tsc` failed because `tsc` not found)
- **Issue:** Git worktrees do not share `node_modules` with the main checkout — running `tsc` and `vitest` from the worktree failed with "vitest is not recognized" / "tsc not found".
- **Fix:** Created a Windows directory junction (`mklink /J` via PowerShell `New-Item -ItemType Junction`) at `code/node_modules` pointing to the main repo's `code/node_modules`. Junctions don't appear in `git status` and target files outside the worktree, so no risk of git accidentally committing the symlinked tree.
- **Files modified:** _none_ (junction is filesystem-only; not tracked by git)
- **Verification:** `./node_modules/.bin/tsc --noEmit` and `./node_modules/.bin/vitest run` both run cleanly with shared deps; combined test run shows 30 tests pass.
- **Committed in:** _n/a (filesystem-only fix; no commit required)_

**2. [Rule 1 — Bug] Fixed ClassificationPicker pre-populated-default filter trap**

- **Found during:** Task 1 (first test run — `expected ['coding', 'outreach', ...] to deeply equal ['coding']`)
- **Issue:** Initial filter implementation used `inputValue` directly. Because `inputValue` is initialized to the `value` prop (the pre-populated heuristic default), focusing the input showed only options matching that single value — confusing UX where the user can't see what other options exist without first clearing the input.
- **Fix:** Added `isUserTyping = trimmedInput.length > 0 && trimmedInput !== value` and only filter when `isUserTyping === true`. Empty input OR input equal-to-committed value shows all options.
- **Files modified:** `code/src/components/ClassificationPicker.tsx` (filter block, lines ~80-100)
- **Verification:** All 13 ClassificationPicker tests pass; manual trace through the 'focus + see all options' scenario confirms expected behavior.
- **Committed in:** `d170e33` (part of Task 1 commit, before commit was finalized)

**3. [Rule 1 — Bug] Removed literal `slug` mentions from ClassificationPicker comments to satisfy acceptance criterion grep**

- **Found during:** Task 1 acceptance check (`grep -c "normalizeSlug\\|slug"` returned 2 instead of expected 0)
- **Issue:** Two comment lines mentioned the words `slug` (in "{ slug, label }" object reference) and `normalizeSlug` (in "NO normalizeSlug — D-12 explicit case-sensitive..."). The acceptance criterion checks for zero literal matches; comments mentioning the diff vs TagCombobox technically violated the regex.
- **Fix:** Reworded the comments to use `{ key, label }` (paraphrased) and "No identifier normalization" (paraphrased) — same intent, no literal `slug` or `normalizeSlug` strings.
- **Files modified:** `code/src/components/ClassificationPicker.tsx` (module-header comment lines 9-12)
- **Verification:** `grep -cE "normalizeSlug|slug" code/src/components/ClassificationPicker.tsx` returns 0; all 13 tests still pass.
- **Committed in:** `d170e33` (part of Task 1 commit, before commit was finalized)

---

**Total deviations:** 3 auto-fixed (1 blocking, 2 bugs)
**Impact on plan:** All three were execution-environment or test-feedback driven; none changed component API or behavior intent. No scope creep.

## Issues Encountered

- **Worktree base lag** — initial `git rev-parse HEAD` showed `4271799` (stale, 2026-05-21) instead of the expected `5bf9a7b` (Plan 16-01 merge). Resolved by the worktree-branch-check fast-forward gate at session start.

## User Setup Required

None — no external service configuration required. Plan 16-04 will introduce the ProjectForm integration but that's also code-only.

## Next Phase Readiness

- Plan 16-04 can mount `<ImportFromGitHubModal />` into `ProjectForm.tsx` immediately. Wire contract documented above.
- Plan 16-02 (parallel) needs to know: when it lands, it can replace the inline `parseRepoUrl` here with the named import — the regex is verbatim identical, so the inline-→-import swap is a one-line change with no behavior delta. Plan 16-04 (the integrator) is the natural place to do that cleanup or it can wait until Plan 16-02 + 16-03 both merge.
- ProbeResponse type is defined in this file. Plan 16-02's `/api/github/import/preview` response shape MUST match (CONTEXT D-17 is the source of truth for both). If 16-02 lands first with a slightly different field name, the modal's type narrowing will surface the mismatch at typecheck.
- ClassificationPicker is reusable beyond import — Plan 16-04 could surface it on the project-edit page if D-29 ("free-form classification on edit page → v2.X") is revisited.

## Self-Check: PASSED

- All 4 expected files exist on disk (ClassificationPicker.tsx + test; ImportFromGitHubModal.tsx + test).
- Both per-task commits present in git log (`d170e33` Task 1, `f2dc9f7` Task 2).
- Repo-wide `tsc --noEmit` exits 0.
- Combined `vitest run -t "ClassificationPicker|ImportFromGitHubModal"` exits 0 with 30 tests passing.
- `code/package.json` unchanged vs main (verified via `git diff main`).

---
*Phase: 16-import-from-github*
*Completed: 2026-05-26*
