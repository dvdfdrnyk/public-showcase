# Phase 8: Markdown Project Import — Context

**Gathered:** 2026-03-18
**Status:** Ready for research

<domain>
## Phase Boundary

A user can upload a `.md` context file in the New Project modal. A client-side parser maps the file's heading hierarchy to project fields and pre-fills the form. The user reviews and edits all values before submitting — no project is created until they click "Create project."

Out of scope: edit-mode import, importing from URL, auto-detecting existing markdown files, downloadable guide (noted as future), merging imports with existing data without warning.

</domain>

<decisions>
## Implementation Decisions

### A. Heading-to-Field Mapping Convention

- **Strategy**: Name-match first (case-insensitive), then positional fallback for unrecognised sections.
- **`#` heading** → project title (always; only the first `#` is used)
- **`##` sections — named matches** (case-insensitive):
  - `## Tags` / `## Labels` / `## Categories` → tags
  - `## Paths` / `## Files` / `## Directories` / `## Locations` → paths
  - `## Description` / `## Overview` / `## About` / `## Summary` → description
  - `## Body` / `## Details` / `## Notes` / `## Context` / `## Background` → project body
- **Positional fallback** for unrecognised section names:
  - 1st unrecognised `##` → description (if not already filled by a name match)
  - 2nd unrecognised `##` → project body (if not already filled)
  - Any further unrecognised sections → appended to project body (separated by `\n\n`)
- **Tags and Paths always match by name** — they are never positionally inferred (too easy to misfire).
- Content before the first `#` heading is ignored.
- `###` and deeper headings are treated as body content (not field triggers).
- A `project-import-guide.md` in the project root documents the expected format for the team. Claude authors the initial guide; the team edits it freely. It is loaded from disk at runtime like `progress-report-guide.md`. A future TODO notes that it may need to be made downloadable from the app.

### B. Tag Format Parsing

- Parser accepts **both** formats under a recognised Tags section:
  - Comma-separated line: `backend, typescript, internal-tools`
  - Bullet or plain lines: `- backend` / `* typescript` / `backend` (one per line)
- Mixed formats in the same section are handled (each line is checked for commas first, then treated as a single tag).
- Tags extracted from the file are **treated as new/unvalidated tags** — no resolution against existing slugs at parse time. The TagCombobox will handle deduplication and slug normalisation as normal when the user edits the pre-filled form. This avoids complex existing-tag lookup logic in the parser.
- If no tags section is found or it is empty, the Tags field is left blank; the user creates them manually.

### C. Path Format Parsing

- Each non-empty line under a recognised Paths section becomes one path entry.
- Leading/trailing whitespace is trimmed. Blank lines are skipped.
- Bullet prefixes (`- `, `* `) are stripped before storing.

### D. Import UX in the New Project Modal

- **Entry point**: A small `↑ Import from Markdown` button appears above the form fields (below the modal title, above the Title field), separated by a divider. Clicking it opens the OS file picker filtered to `.md` files.
- **Drag-and-drop**: The user can also drag a `.md` file directly onto the New Project modal anywhere — the modal acts as a drop target.
- **After import**: The button area changes to show `✓ filename.md  ×` — clicking `×` clears the import and resets all fields to empty.
- **Re-import**: The user can click the filename area (or drag a new file) to replace the current import; conflict-handling rules apply as with first import.
- **Parse errors**: If the file has no `#` heading, show an inline error: `"No title found — file must contain a # heading."` Fields are not modified. All other field-parse failures are silent (field stays empty).
- Only `mode='create'` shows the import control — edit mode never shows it.

### E. Conflict / Overwrite Behaviour

- If **all form fields are empty** (fresh open): import immediately fills all fields with no warning.
- If **any field has content** (user has typed something): show an inline warning below the import button:
  `"Importing will replace current values."` with `[Import anyway]` and `[Cancel]` buttons.
- On confirm: all fields are replaced wholesale with parsed values (fields not found in the file are cleared to empty).
- On cancel: nothing changes; the file is not imported.

### F. Parser Location

- **Client-side only** — `parseMarkdown(text: string): ParsedFields` is a pure function in the browser.
- `FileReader.readAsText()` reads the file; the result is passed directly to `parseMarkdown`.
- No new API route is created for parsing.
- The function is unit-testable in isolation (pure input → output, no DOM dependency).

### G. Claude's Discretion

- Exact canonical alias list beyond the examples above (e.g. whether `## Overview` also maps to description)
- Visual styling of the import button and drag-overlay state (must match existing dark theme: `#121212` bg, `#EFECE7` / `#A39C8F` text, `#2E2E2E` border)
- Exact wording of the format guide (`project-import-guide.md`)
- Whether `###` sub-headings inside a field section are stripped from the extracted text or preserved

</decisions>

<specifics>
## Specific Ideas

- `parseMarkdown(text: string): ParsedFields` — pure browser function; `ParsedFields = { title, description, body, tags: string[], paths: string[] }`
- Tags returned as raw string array from the parser — TagCombobox handles slug normalisation as usual
- Drag-drop: `onDragOver` + `onDrop` handlers on the modal wrapper; `e.preventDefault()` to allow drop; filter `e.dataTransfer.files` to `.md` extension
- Import button uses a hidden `<input type="file" accept=".md" />` triggered by `ref.current.click()`
- Inline conflict warning replaces the import button area temporarily (not a modal/dialog — keep it lightweight)
- `project-import-guide.md`: Claude authors the initial file in the project root as part of Phase 8 plans; format mirrors the heading conventions defined above with examples for each field

</specifics>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Existing form to extend
- `code/src/components/ProjectForm.tsx` — add import button + drag handlers + `parseMarkdown` logic; only when `mode === 'create'`
- `code/src/types/project.ts` — `ProjectListItem` type; verify `project_body` field is present

### Design system baseline
- `.planning/phases/02-projects-tags/02-UI-SPEC.md` — Phase 2 UI-SPEC is the current design baseline for colors, spacing, and component patterns

### Requirements
- `.planning/REQUIREMENTS.md` MIMP-01 through MIMP-05

### Related Phase 2 decisions (no re-asking needed)
- Tags use `{ slug, label }` pairs; the `TagCombobox` handles normalisation — the parser just produces `string[]` raw labels
- Path validation: `PATH_PATTERN` regex already defined in `ProjectForm.tsx`

</canonical_refs>

<code_context>
## Existing Code Insights

### ProjectForm.tsx state to pre-fill
- `setTitle(parsed.title)` — string
- `setDescription(parsed.description)` — string
- `setProjectBody(parsed.body)` — string
- `setPathInputs(parsed.paths.length ? parsed.paths : [''])` — string[]
- `setSelectedTags(parsed.tags.map(label => ({ slug: slugify(label), label })))` — use the same slugify logic as the existing tag creation flow

### Tracking mode after import
- If imported paths are non-empty → `setTrackingMode('auto')` and `setTrackingOverridden(false)` (same as normal path entry behaviour)
- If no paths → `setTrackingMode('manual')`

### isDirty after import
- Import counts as dirty (form is pre-filled and differs from empty state) — no change needed to existing `isDirty` logic once fields are set

### Drag-and-drop target
- The modal wrapper is rendered by `ProjectDetailClient.tsx` and/or the project list page; check where `<ProjectForm>` is mounted to decide where to attach drag handlers — may need to lift drop handling to the modal shell or keep it within `ProjectForm` itself

### No new API routes
- Phase 8 adds zero new API routes. All logic is client-side.

</code_context>

<deferred>
## Deferred Ideas

- **Downloadable guide from the app** — `project-import-guide.md` is a file in the project root; making it downloadable via a static route or link in the UI is future scope
- **Edit-mode import** — importing a file to overwrite an existing project's fields; out of scope for Phase 8
- **Import from URL** — paste a GitHub raw URL to a `.md` file; out of scope
- **Validation feedback per field** — showing which fields were and weren't populated after import (e.g. a brief summary panel); out of scope, keep the form as the feedback mechanism
- **`###` sub-heading field triggers** — mapping `###` headings to sub-fields; not needed for v1

</deferred>

---

*Phase: 08-markdown-project-import*
*Context gathered: 2026-03-18*
