---
phase: 08-markdown-project-import
plan: 01
subsystem: api
tags: [vitest, typescript, parsing, markdown, slugify]

# Dependency graph
requires: []
provides:
  - "code/src/lib/slugify.ts — single source of truth for normalizeSlug"
  - "code/src/lib/parseMarkdown.ts — pure parseMarkdown(text): ParsedFields function"
  - "code/src/lib/parseMarkdown.test.ts — 38 Vitest unit tests covering MIMP-02/03/04"
affects: [08-02, 08-03, 08-04]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Single-source-of-truth slug normalisation via lib/slugify.ts — all callers import from this file"
    - "Pure function pattern for markdown parsing — no side effects, no DOM, no imports from React"

key-files:
  created:
    - code/src/lib/slugify.ts
    - code/src/lib/parseMarkdown.ts
    - code/src/lib/parseMarkdown.test.ts
  modified:
    - code/src/components/TagCombobox.tsx
    - code/src/lib/tags.ts

key-decisions:
  - "slugify.ts exports normalizeSlug as both named and default export for maximum import flexibility"
  - "tags.ts re-exports normalizeSlug as normalizeTagSlug to preserve backward compatibility with tags.test.ts"
  - "parseMarkdown positional fallback: unrecognised headings 1st→description, 2nd+→body; tags/paths never filled positionally"
  - "### and deeper headings pass through as plain content lines to the current section's buffer"

patterns-established:
  - "Heading alias lookup uses Set<string> for O(1) case-insensitive matching after .toLowerCase()"
  - "flushSection() pattern: accumulate lines in buffer, flush on next ## or end-of-file"

requirements-completed: [MIMP-02, MIMP-03, MIMP-04]

# Metrics
duration: 10min
completed: 2026-03-18
---

# Phase 8 Plan 01: Foundation — slugify utility + parseMarkdown + tests Summary

**Pure markdown-to-project-fields parser with shared slugify utility, 38 Vitest tests all passing, zero regressions across full suite**

## Performance

- **Duration:** ~10 min
- **Started:** 2026-03-18T21:19:00Z
- **Completed:** 2026-03-18T21:29:41Z
- **Tasks:** 3
- **Files modified:** 5

## Accomplishments

- Extracted duplicate slug normalisation logic to `code/src/lib/slugify.ts` as single source of truth; both `TagCombobox.tsx` and `lib/tags.ts` now import from it
- Implemented `parseMarkdown(text): ParsedFields` pure function with full heading-hierarchy mapping: named aliases for description/body/tags/paths, positional fallback for unrecognised `##` headings, `###` pass-through, CRLF support
- Created 38 Vitest unit tests covering all MIMP-02/03/04 requirements — all green, full suite 164 passed with 0 failures

## Task Commits

Each task was committed atomically:

1. **Task 1: Create slugify.ts and update callers** - `468dbcb` (feat)
2. **Task 2: Create parseMarkdown.ts** - `5adea79` (feat)
3. **Task 3: Create parseMarkdown.test.ts** - `51746f6` (test)

## Files Created/Modified

- `code/src/lib/slugify.ts` — normalizeSlug as named + default export; single source of truth
- `code/src/lib/parseMarkdown.ts` — parseMarkdown(text): ParsedFields with full alias/positional/tag/path logic
- `code/src/lib/parseMarkdown.test.ts` — 38 Vitest tests: title, description, body, tags, paths, full-doc, edge cases
- `code/src/components/TagCombobox.tsx` — removed local normalizeSlug definition; imports from @/lib/slugify
- `code/src/lib/tags.ts` — removed local normalizeTagSlug definition; imports + re-exports from ./slugify

## Decisions Made

- `tags.ts` re-exports `normalizeSlug as normalizeTagSlug` to preserve backward compatibility with `tags.test.ts` which imports `normalizeTagSlug` as a named export. This is a Rule 2 auto-fix (missing critical — breaking the existing test was prevented).
- `parseMarkdown` positional fallback increments `unrecognisedCount` before checking `descFilled`, so named-description followed by an unrecognised section correctly routes to body (not another description slot).

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing Critical] Re-exported normalizeTagSlug from tags.ts to preserve test compatibility**

- **Found during:** Task 1 (update callers)
- **Issue:** `tags.test.ts` imports `normalizeTagSlug` as a named export from `tags.ts`. After removing the local function definition and importing privately as `import { normalizeSlug as normalizeTagSlug }`, the export was lost, causing 3 TypeScript errors in `tags.test.ts`.
- **Fix:** Changed import to `import { normalizeSlug }` and added `export { normalizeSlug as normalizeTagSlug }` plus a local `const normalizeTagSlug = normalizeSlug` binding for internal use.
- **Files modified:** `code/src/lib/tags.ts`
- **Verification:** `npx tsc --noEmit` — no errors on tags.ts or tags.test.ts; full test suite 164 passed.
- **Committed in:** `468dbcb` (Task 1 commit)

---

**Total deviations:** 1 auto-fixed (Rule 2 - missing critical backward compatibility)
**Impact on plan:** Auto-fix required to avoid breaking existing test coverage. No scope creep.

## Issues Encountered

None beyond the deviation above.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- `parseMarkdown` and `ParsedFields` type are ready for Plan 08-02 (import API route) and 08-03 (UI component)
- `normalizeSlug` is importable by any new file via `import { normalizeSlug } from '@/lib/slugify'`
- All 38 parser tests act as regression guard for any future changes to the heading-mapping logic

---
*Phase: 08-markdown-project-import*
*Completed: 2026-03-18*

## Self-Check: PASSED

- FOUND: code/src/lib/slugify.ts
- FOUND: code/src/lib/parseMarkdown.ts
- FOUND: code/src/lib/parseMarkdown.test.ts
- FOUND commit: 468dbcb (feat: slugify extraction)
- FOUND commit: 5adea79 (feat: parseMarkdown implementation)
- FOUND commit: 51746f6 (test: parseMarkdown tests)
