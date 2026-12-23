---
phase: 03-threads-and-replies
plan: 10
subsystem: ui
tags: [react-markdown, rehype-sanitize, hast-util-sanitize, markdown, attachments]

requires:
  - phase: 03-threads-and-replies
    provides: MarkdownRenderer component with custom img resolver for attachment: protocol

provides:
  - Custom rehype-sanitize schema that extends defaultSchema to allow attachment: in img src protocols
  - attachment: image tokens survive sanitization and reach the custom img resolver unchanged

affects:
  - threads-and-replies (THRD-06 markdown rendering, THRD-08 attachment image rendering)

tech-stack:
  added: []
  patterns:
    - "rehype-sanitize custom schema: spread defaultSchema, extend protocols.src with 'attachment' to allow custom URL protocols"
    - "react-markdown plugin tuple syntax: [[rehypeSanitize, schema]] passes options to plugin"

key-files:
  created: []
  modified:
    - code/src/components/MarkdownRenderer.tsx

key-decisions:
  - "Import defaultSchema from hast-util-sanitize (already a transitive dep of rehype-sanitize) and spread-extend it rather than writing a schema from scratch — preserves all default safe-HTML rules while adding only the attachment: protocol"
  - "Guard src as typeof string before calling startsWith — react-markdown types src as string | Blob, causing a TypeScript error on the existing code"

patterns-established:
  - "Plugin-with-options in react-markdown uses [[plugin, options]] array-of-array syntax"

requirements-completed: [THRD-06, THRD-08]

duration: 5min
completed: 2026-03-16
---

# Phase 3 Plan 10: MarkdownRenderer attachment: Protocol Fix Summary

**Custom rehype-sanitize schema extends defaultSchema to allow `attachment:` in img src, enabling GFM markdown and inline attachment images to render correctly in reply and thread bodies**

## Performance

- **Duration:** 5 min
- **Started:** 2026-03-16T17:10:00Z
- **Completed:** 2026-03-16T17:15:00Z
- **Tasks:** 1
- **Files modified:** 1

## Accomplishments

- Added `import { defaultSchema } from 'hast-util-sanitize'` and defined a `sanitizeSchema` const that extends `protocols.src` with `'attachment'`
- Changed `rehypePlugins={[rehypeSanitize]}` to `rehypePlugins={[[rehypeSanitize, sanitizeSchema]]}` so the custom schema is applied
- Fixed pre-existing TypeScript type error on `src?.startsWith` by guarding `typeof src === 'string'` first

## Task Commits

Each task was committed atomically:

1. **Task 1: Extend rehype-sanitize schema to allow attachment: protocol in img src** - `17b3bc7` (fix)

## Files Created/Modified

- `code/src/components/MarkdownRenderer.tsx` - Added defaultSchema import, sanitizeSchema definition, changed rehypePlugins to use custom schema, fixed src type guard

## Decisions Made

- Import `defaultSchema` from `hast-util-sanitize` (transitive dep of `rehype-sanitize` — already installed) and spread-extend it to preserve all default safe-HTML rules while adding only `attachment:` to src protocols
- Guard `src` as `typeof string` before calling `startsWith` — react-markdown's ComponentProps types `src` as `string | Blob`, so the pre-existing code produced a TypeScript error

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Fixed TypeScript type error on src.startsWith in img component**
- **Found during:** Task 1 (after running `npx tsc --noEmit`)
- **Issue:** react-markdown types `src` prop as `string | Blob`; calling `src?.startsWith('attachment:')` causes TS2339 since `Blob` has no `startsWith` method
- **Fix:** Added `const srcStr = typeof src === 'string' ? src : undefined;` and switched calls to use `srcStr` — semantically equivalent since `Blob` src values are not `attachment:` tokens
- **Files modified:** `code/src/components/MarkdownRenderer.tsx`
- **Verification:** `npx tsc --noEmit` produces no errors from MarkdownRenderer.tsx
- **Committed in:** `17b3bc7` (Task 1 commit)

---

**Total deviations:** 1 auto-fixed (Rule 1 - bug/type error)
**Impact on plan:** Auto-fix required for TypeScript correctness. No scope creep; behavior unchanged.

## Issues Encountered

None beyond the TypeScript type guard fix documented above.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- THRD-06 and THRD-08 gaps are now closed
- MarkdownRenderer correctly renders GFM bold/italic/code/lists in thread and reply bodies
- attachment:<file_id> tokens now survive sanitization and are resolved to /api/files/<file_id> by the custom img component
- Remaining gap-closure plans (THRD-02 toast, THRD-07 pin improvements) can proceed

---
*Phase: 03-threads-and-replies*
*Completed: 2026-03-16*
