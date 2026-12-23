# Phase 8: Markdown Project Import — Research

**Researched:** 2026-03-18
**Domain:** Client-side file parsing, drag-and-drop, React form pre-filling
**Confidence:** HIGH

---

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions
- **Parser location:** Client-side only — `parseMarkdown(text: string): ParsedFields` pure function in the browser. `FileReader.readAsText()` reads the file. No new API route.
- **Heading mapping:** `#` → title (first only). Named `##` sections by case-insensitive alias list. Positional fallback for description (1st unrecognised `##`) and body (2nd). Tags and Paths never positionally inferred.
- **UX entry point:** `↑ Import from Markdown` button above the form, divider between it and the Title field. Drag-and-drop on the modal accepts `.md` files.
- **Post-import state:** Button area shows `✓ filename.md  ×`; `×` clears and resets fields. Re-import replaces current import.
- **Conflict handling:** If all fields empty — import immediately. If any field has content — inline warning with `[Import anyway]` / `[Cancel]`, no modal/dialog.
- **Parse error:** No `#` heading → inline error `"No title found — file must contain a # heading."` All other field failures are silent.
- **Tags format:** Parser returns `string[]` raw labels. TagCombobox handles slug normalisation as normal.
- **Only `mode='create'`** shows the import control. Edit mode never shows it.
- **`project-import-guide.md`** is created in the project root (beside `progress-report-guide.md`). It is a static file, not a route.

### Claude's Discretion
- Exact canonical alias list beyond named examples (e.g. whether `## Overview` also maps to description)
- Visual styling of import button and drag overlay (must match existing dark theme: `#121212` bg, `#EFECE7` / `#A39C8F` text, `#2E2E2E` border)
- Exact wording of `project-import-guide.md`
- Whether `###` sub-headings inside a field section are stripped from extracted text or preserved

### Deferred Ideas (OUT OF SCOPE)
- Downloadable guide from the app (static route or link)
- Edit-mode import
- Import from URL
- Validation feedback per field (summary panel after import)
- `###` sub-heading field triggers
</user_constraints>

---

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|-----------------|
| MIMP-01 | New Project modal has an "Import from Markdown" control that accepts a `.md` file upload | File input pattern confirmed; drag-and-drop integration documented |
| MIMP-02 | Parser extracts the first `#` heading as the project title | Regex approach documented; line-by-line scan is sufficient |
| MIMP-03 | Parser extracts content under the first `##` heading as the project description | Named-match alias list + positional fallback logic documented |
| MIMP-04 | Additional `##` sections mapped to body, tags, paths per hierarchy rules | Full mapping algorithm documented |
| MIMP-05 | All parsed values pre-fill the form for user review; project not created until explicit submit | State setter calls and isDirty implications confirmed from ProjectForm source |
</phase_requirements>

---

## Summary

Phase 8 is a pure client-side feature. No new API routes, no new npm packages, and no changes to the data model are required. The parser is a standalone pure function (`parseMarkdown`) that consumes a plain text string and returns a `ParsedFields` object. All state-setter calls needed to pre-fill the form exist already in `ProjectForm.tsx` (`setTitle`, `setDescription`, `setProjectBody`, `setPathInputs`, `setSelectedTags`).

The modal wrapper (`ProjectModal.tsx`) is the correct drag-and-drop target. The modal panel `div` already exists as a stable DOM boundary at `z-10`; drag handlers belong on that element. The hidden `<input type="file">` + `ref.current.click()` pattern is already used in `ReplyComposer.tsx` for image uploads and can be replicated exactly.

Tag slugification uses `normalizeSlug` from `TagCombobox.tsx` (identical logic to `normalizeTagSlug` in `lib/tags.ts`). The parser must apply the same function to each raw label string before calling `setSelectedTags`.

**Primary recommendation:** Implement `parseMarkdown` as a regex line-scanner (no library), attach drag handlers to the `ProjectModal` panel `div`, and copy `normalizeSlug` verbatim into the parser file or import it from `TagCombobox` (or extract it to a shared utility).

---

## Standard Stack

### Core
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| React (existing) | 19.2.3 | State management, file input, drag events | Already in project |
| Next.js (existing) | 16.1.6 | App Router — no changes | Already in project |
| Vitest (existing) | ^4.1.0 | Unit tests for `parseMarkdown` | Already in project |

### Supporting
| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| `remark-gfm` (existing) | ^4.0.1 | Already installed — see notes below | NOT needed for parsing |
| `react-markdown` (existing) | ^10.1.0 | Already installed — NOT needed for parsing | NOT needed for parsing |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| Regex line-scanner | `remark`/`unified` | remark-gfm + unified are in dependencies but as rendering libs (React components), not importable as pure parse utilities in this context without additional setup; regex scanner is simpler, faster, and directly testable |
| Regex line-scanner | `marked` or `micromark` | Would add a new dependency for a problem solvable with 50 lines of regex |

**Installation:** No new packages required.

### Dependency Note on `remark`/`unified`

`package.json` includes `react-markdown`, `remark-gfm`, `remark-breaks`, `rehype-sanitize`, and `rehype-raw` — these are Phase 3 rendering dependencies. They do NOT include `unified` or `remark` (the core parse library) as direct deps. `react-markdown` bundles unified internally but does not re-export a usable `unified()` API from its package entrypoint. Importing internal bundled modules is fragile and unsupported. **Confidence: HIGH** — confirmed from `package.json` — `unified` and `remark` core are not in `dependencies` or `devDependencies`.

Conclusion: use a regex line-scanner.

---

## Architecture Patterns

### Recommended File Structure

```
code/src/
├── lib/
│   └── parseMarkdown.ts          # pure function + ParsedFields type
├── lib/
│   └── parseMarkdown.test.ts     # Vitest unit tests
├── components/
│   └── ProjectForm.tsx           # extend with import UI (mode='create' only)
│   └── ProjectModal.tsx          # add onDragOver + onDrop to modal panel div
└── (project root)/
    └── project-import-guide.md  # static guide file (next to progress-report-guide.md)
```

### Pattern 1: The `parseMarkdown` Pure Function

**What:** A function that takes a raw UTF-8 string, splits on newlines, and scans line-by-line to extract fields.
**When to use:** Called immediately after `FileReader.readAsText()` resolves.

```typescript
// src/lib/parseMarkdown.ts

export interface ParsedFields {
  title: string;
  description: string;
  body: string;
  tags: string[];
  paths: string[];
}

// Mirrors normalizeSlug in TagCombobox.tsx — must stay in sync
export function slugifyLabel(input: string): string {
  return input.toLowerCase().trim().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '');
}

const TAGS_ALIASES   = new Set(['tags', 'labels', 'categories']);
const PATHS_ALIASES  = new Set(['paths', 'files', 'directories', 'locations']);
const DESC_ALIASES   = new Set(['description', 'overview', 'about', 'summary']);
const BODY_ALIASES   = new Set(['body', 'details', 'notes', 'context', 'background']);

export function parseMarkdown(text: string): ParsedFields {
  const lines = text.split(/\r?\n/);
  const result: ParsedFields = { title: '', description: '', body: '', tags: [], paths: [] };

  let currentSection: 'title' | 'description' | 'body' | 'tags' | 'paths' | 'ignore' | null = null;
  let currentLines: string[] = [];
  let titleFound = false;
  let descFilled = false;
  let bodyFilled = false;
  let unrecognisedCount = 0;

  function flushSection() {
    if (!currentSection || currentSection === 'ignore') return;
    const content = currentLines.join('\n').trim();
    if (currentSection === 'tags') {
      result.tags = parseTagLines(currentLines);
    } else if (currentSection === 'paths') {
      result.paths = parsePathLines(currentLines);
    } else if (currentSection === 'description') {
      result.description = content;
      descFilled = true;
    } else if (currentSection === 'body') {
      result.body = result.body ? result.body + '\n\n' + content : content;
      bodyFilled = true;
    }
    currentLines = [];
    currentSection = null;
  }

  for (const line of lines) {
    if (/^# /.test(line) && !titleFound) {
      flushSection();
      result.title = line.replace(/^# /, '').trim();
      titleFound = true;
      currentSection = null;
      continue;
    }
    if (/^## /.test(line)) {
      flushSection();
      const heading = line.replace(/^## /, '').trim().toLowerCase();
      if (TAGS_ALIASES.has(heading)) {
        currentSection = 'tags';
      } else if (PATHS_ALIASES.has(heading)) {
        currentSection = 'paths';
      } else if (DESC_ALIASES.has(heading)) {
        currentSection = descFilled ? 'body' : 'description';
      } else if (BODY_ALIASES.has(heading)) {
        currentSection = bodyFilled ? 'body' : 'body'; // always maps to body
        bodyFilled = true;
      } else {
        // Positional fallback
        unrecognisedCount++;
        if (unrecognisedCount === 1 && !descFilled) {
          currentSection = 'description';
        } else if (unrecognisedCount <= 2 && !bodyFilled) {
          currentSection = 'body';
        } else {
          currentSection = 'body'; // appended
        }
      }
      currentLines = [];
      continue;
    }
    if (/^### /.test(line) || /^#### /.test(line)) {
      // Treat sub-headings as body content (pass through as-is to current section)
      if (currentSection) currentLines.push(line);
      continue;
    }
    if (currentSection && titleFound) {
      currentLines.push(line);
    }
  }
  flushSection();
  return result;
}

function parseTagLines(lines: string[]): string[] {
  const tags: string[] = [];
  for (const line of lines) {
    const trimmed = line.replace(/^[-*]\s*/, '').trim();
    if (!trimmed) continue;
    if (trimmed.includes(',')) {
      trimmed.split(',').forEach((t) => {
        const label = t.trim();
        if (label) tags.push(label);
      });
    } else {
      tags.push(trimmed);
    }
  }
  return tags;
}

function parsePathLines(lines: string[]): string[] {
  return lines
    .map((l) => l.replace(/^[-*]\s*/, '').trim())
    .filter((l) => l.length > 0);
}
```

### Pattern 2: Hidden File Input (confirmed working approach)

**What:** Hidden `<input type="file">` triggered by a button's `ref.current.click()`.
**When to use:** Already used in `ReplyComposer.tsx` (lines 36, 366, 378–384). Exact same pattern applies.

```typescript
// Confirmed pattern from ReplyComposer.tsx
const fileInputRef = useRef<HTMLInputElement>(null);

// Trigger from button:
onClick={() => fileInputRef.current?.click()}

// Hidden input:
<input
  ref={fileInputRef}
  type="file"
  accept=".md"
  className="hidden"
  onChange={handleFileInputChange}
/>

// Handler:
function handleFileInputChange(e: React.ChangeEvent<HTMLInputElement>) {
  const file = e.target.files?.[0];
  if (file) handleFile(file);
  e.target.value = ''; // allow re-selection of same file
}
```

**Note:** `e.target.value = ''` after reading is critical — without it, selecting the same file a second time fires no `onChange` event.

### Pattern 3: FileReader Text Extraction

```typescript
function handleFile(file: File) {
  if (!file.name.endsWith('.md')) return; // guard for drag-drop
  const reader = new FileReader();
  reader.onload = (e) => {
    const text = e.target?.result as string;
    const parsed = parseMarkdown(text);
    if (!parsed.title) {
      setImportError('No title found — file must contain a # heading.');
      return;
    }
    applyParsedFields(parsed, file.name);
  };
  reader.readAsText(file, 'UTF-8');
}
```

`FileReader.readAsText()` is synchronous in the sense that it calls `onload` on the main thread. No async/await needed. Available in all modern browsers; confirmed safe in Next.js 'use client' components.

### Pattern 4: Drag-and-Drop on Modal Panel

**What:** `onDragOver` + `onDrop` handlers on the modal panel `div`.
**When to use:** See ProjectModal callsite analysis below.

```typescript
// On the modal panel div in ProjectModal.tsx (mode='create' only)
onDragOver={(e) => {
  e.preventDefault(); // required to enable drop
  e.stopPropagation();
  if (mode === 'create') setDragActive(true);
}}
onDragLeave={(e) => {
  e.preventDefault();
  setDragActive(false);
}}
onDrop={(e) => {
  e.preventDefault();
  e.stopPropagation();
  setDragActive(false);
  if (mode !== 'create') return;
  const file = e.dataTransfer.files[0];
  if (file) onFileDrop?.(file); // callback down to ProjectForm
}}
```

`e.preventDefault()` on `onDragOver` is mandatory — without it, the browser navigates to the dropped file instead of firing `onDrop`.

### Anti-Patterns to Avoid

- **Using `remark` internals from `react-markdown`'s bundle:** Not a public API; will break on minor version bumps.
- **Putting drag handlers on `ProjectForm` itself:** The form is inside a scrollable `div` inside the modal. If the user drags to the header or padding areas, the form element won't receive the event. Handlers belong on the modal panel `div`.
- **Not resetting `input.value`:** Without `e.target.value = ''`, selecting the same file twice only fires `onChange` once.
- **Treating `FileReader` as async (Promise-based):** It uses callbacks. Do not `await` it directly — wrap in a Promise if needed but callback style is simpler here.
- **Matching `##` headings case-sensitively:** The spec requires case-insensitive matching. Always `.toLowerCase()` before checking aliases.

---

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Tag slug generation | Custom slugify in parser | Copy `normalizeSlug` from `TagCombobox.tsx` verbatim OR extract to `lib/slugify.ts` | Must match exactly — divergence causes duplicate tags |
| File type validation | MIME type check | `.name.endsWith('.md')` check | `.md` files may report inconsistent MIME types across OS; extension check is reliable |
| Drag overlay state | Complex drag-enter/leave tracking | Single `dragActive` boolean + visual class | Drag-enter/leave fire on child elements too; use `onDragLeave` with `relatedTarget` check OR accept slight flicker on child hover |

**Key insight:** All complex logic is already handled by existing components. The parser is 50-80 lines. The file input pattern is a copy of what `ReplyComposer.tsx` already does.

---

## Common Pitfalls

### Pitfall 1: `dragLeave` fires on child elements
**What goes wrong:** The `onDragLeave` event fires when the cursor enters a child element inside the drop zone, causing the drag overlay to flicker on/off.
**Why it happens:** `dragLeave` does not have a `bubbles: false` equivalent that stops child-entry events.
**How to avoid:** Use `e.relatedTarget` — if `relatedTarget` is still inside the modal panel, ignore the leave. Alternatively, use `pointer-events: none` on the drag overlay layer so it doesn't create additional dragLeave firings.
**Warning signs:** Drag overlay flickers when hovering slowly.

### Pitfall 2: `normalizeSlug` divergence
**What goes wrong:** Parser produces `{ slug: 'my-tag', label: 'My Tag' }` but TagCombobox generates `{ slug: 'my-tag', label: 'My Tag' }` differently for edge cases (e.g. accented chars, consecutive hyphens).
**Why it happens:** Two separate implementations of the same logic.
**How to avoid:** Extract `normalizeSlug` from `TagCombobox.tsx` to `lib/slugify.ts` and import it in both places. If extraction is too invasive, copy the exact 1-liner verbatim and add a comment: `// Must match normalizeSlug in TagCombobox.tsx`.
**Warning signs:** Tags created via import show duplicate entries in the combobox after form submission.

### Pitfall 3: `isDirty` interaction after import
**What goes wrong:** The "Create project" button remains disabled after import because `isDirty` hasn't re-evaluated.
**Why it happens:** `isDirty` in `ProjectForm.tsx` is a `useMemo` that depends on `title`, `description`, `pathInputs`, `selectedTags`. Setting these via state setters triggers re-render and re-evaluation automatically — **no special handling needed**. This is confirmed safe.
**Warning signs:** Would only occur if state setters are called outside the React render cycle (they won't be here).

### Pitfall 4: `##` heading content before first `#`
**What goes wrong:** A file with `## Description` before any `#` heading causes the parser to populate description but leave title empty.
**Why it happens:** No guard on `titleFound` before processing section headings.
**How to avoid:** In the parser, ignore all content (including `##` headings) until the first `#` heading is encountered. The spec states "Content before the first `#` heading is ignored."
**Warning signs:** Description is pre-filled but no title is present.

### Pitfall 5: Conflict warning state during re-import
**What goes wrong:** User imports file A (fields filled), then drags file B. The conflict warning shows "Importing will replace current values" — user confirms. File B's values should fully replace file A's values, not merge.
**Why it happens:** On-confirm: clear ALL fields to empty first, then apply parsed values. Fields not found in file B should be empty (not retain file A's values).
**How to avoid:** On-confirm, call `applyParsedFields` which always sets all fields wholesale — fields absent in the parsed result are set to `''` / `[]` / `['']`.

### Pitfall 6: Drag event on backdrop vs. modal panel
**What goes wrong:** User drags a file and drops it on the backdrop (the `bg-black/70` div), not the modal panel. Drop fires on the backdrop, not captured.
**Why it happens:** Backdrop is a sibling of the modal panel `div`, not a child.
**How to avoid:** Attach drag handlers to the outer wrapper `div` (the `fixed inset-0 z-40 flex` div) in `ProjectModal` as a fallback, OR confirm the modal panel is large enough to cover the visible draggable area. The modal panel (`max-w-lg`, `max-h-[90vh]`) is the primary target; the outer wrapper can be the secondary target.

---

## Code Examples

### Full `applyParsedFields` Integration in ProjectForm

```typescript
// Called after successful parse + user confirmation

function applyParsedFields(parsed: ParsedFields) {
  setTitle(parsed.title);
  setDescription(parsed.description);
  setProjectBody(parsed.body);
  setPathInputs(parsed.paths.length ? parsed.paths : ['']);
  setSelectedTags(parsed.tags.map((label) => ({
    slug: slugifyLabel(label),
    label,
  })));
  // Tracking mode mirror of normal path-entry behaviour
  if (parsed.paths.length > 0) {
    setTrackingMode('auto');
    setTrackingOverridden(false);
  } else {
    setTrackingMode('manual');
  }
}
```

### Tag Format Parsing Examples

Input text under `## Tags`:
```
backend, typescript, internal-tools
- frontend
* react
plain-label
```

Expected output: `['backend', 'typescript', 'internal-tools', 'frontend', 'react', 'plain-label']`

After `slugifyLabel`: `['backend', 'typescript', 'internal-tools', 'frontend', 'react', 'plain-label']`

---

## ProjectForm Callsites

`ProjectForm` is rendered in exactly one place: **`ProjectModal.tsx`**.

`ProjectModal` is used in two parent components:

| Parent | File | Mode(s) used | Notes |
|--------|------|-------------|-------|
| `ProjectsPageClient` | `code/src/components/ProjectsPageClient.tsx` | `create` and `edit` | Main projects list page; "New Project" button opens `mode='create'`. Modal state controlled by `modalOpen` + `modalMode` booleans. |
| `ProjectDetailClient` | `code/src/components/ProjectDetailClient.tsx` | `edit` only | Project detail page; opens modal in `mode='edit'` only. The "New Project" create flow does not originate here. |

**Drag-and-drop target decision:**

The modal panel `div` in `ProjectModal.tsx` is the correct target:

```
ProjectModal renders:
  <div fixed inset-0 z-40>          ← outer wrapper (could be secondary drop target)
    <div absolute inset-0 bg-black/70>  ← backdrop (click-to-close)
    <div relative z-10 bg-[#232323] border ...>  ← MODAL PANEL — primary drop target
      <div px-6 py-4>
        <ProjectForm ... />
      </div>
    </div>
  </div>
```

The modal panel div is `z-10` within the portal, `max-w-lg mx-4`, `max-h-[90vh] overflow-y-auto`. Drag handlers on this div cover the entire visible modal area.

**Implementation approach:** Pass an `onFileDrop` callback prop from `ProjectModal` down to `ProjectForm`, OR handle the drag state entirely within `ProjectModal` and call a ref-exposed function on `ProjectForm`. The simpler approach: lift `handleFile` up to `ProjectModal` and pass a `importedFile` + `onFileImport` prop pair to `ProjectForm`. This keeps drag logic in the modal (where the drop target lives) and field-fill logic in the form (where the state lives).

**Alternative:** Keep everything in `ProjectForm` and attach drag handlers to the form's outermost `<form>` element. This is simpler but misses drops on the modal header/padding. Given that the modal header is a small area, this tradeoff is acceptable — the planner should decide.

---

## Tag Slugification

### Confirmed Function (HIGH confidence)

`TagCombobox.tsx` line 13–15 defines:

```typescript
function normalizeSlug(input: string): string {
  return input.toLowerCase().trim().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '');
}
```

`lib/tags.ts` line 3–8 defines the identical logic as `normalizeTagSlug` (server-side).

Both implementations are identical. The parser should use the same logic, either by:
1. Extracting both to `lib/slugify.ts` (cleanest — avoids drift)
2. Copying the 1-liner into `lib/parseMarkdown.ts` with a comment

**Edge cases to note:**
- Accented characters (e.g. `café`) → `caf` (stripped non-ASCII). Expected by the existing system.
- Consecutive spaces → single hyphen. `'my  tag'` → `'my-tag'`.
- Leading/trailing hyphens possible if input starts/ends with special chars (e.g. `'!backend'` → `'backend'`). The system currently allows this.
- Empty string input → `''` (empty slug). The TagCombobox `showCreateOption` guard (`normalizedInput.length > 0`) prevents creating empty-slug tags. The parser should filter out tags where `slugifyLabel(label) === ''`.

---

## `project-import-guide.md` Content Outline

The file should mirror the structure of `progress-report-guide.md` (instruction doc, not user-facing UI). Its purpose is to tell team members how to format a markdown context file so the importer picks it up correctly.

**Location:** `code/project-import-guide.md` (same directory as `progress-report-guide.md`)

**Recommended structure:**

```markdown
# Project Import Guide

Brief: what this feature does and why you'd use it.

## How to use

Steps: create a .md file, upload it in New Project modal, review fields.

## Format

Explain the heading convention:
- `#` heading → project title (required)
- `## Description` (or Overview / About / Summary) → short description
- `## Body` (or Details / Notes / Context / Background) → extended notes
- `## Tags` (or Labels / Categories) → tag list
- `## Paths` (or Files / Directories / Locations) → filesystem paths

## Tag format

Show both comma-separated and bullet formats.

## Path format

Show bullet and plain-line examples.

## Positional fallback

Explain that the first unrecognised section → description, second → body.
Warn that Tags and Paths are never auto-inferred — they require a named heading.

## Example file

Full worked example showing all sections populated.

## Notes

- Only the first `#` heading is used as the title
- Content before the first `#` heading is ignored
- Sub-headings (`###`) are treated as body content
- The form is pre-filled for review — nothing is saved until you click "Create project"
```

---

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Framework | Vitest 4.1.0 |
| Config file | `code/vitest.config.ts` |
| Quick run command | `npm run test:run -- src/lib/parseMarkdown.test.ts` |
| Full suite command | `npm run test:run` |

### Phase Requirements → Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| MIMP-02 | `#` heading → title | unit | `npm run test:run -- src/lib/parseMarkdown.test.ts` | ❌ Wave 0 |
| MIMP-03 | First `##` → description (named + positional) | unit | `npm run test:run -- src/lib/parseMarkdown.test.ts` | ❌ Wave 0 |
| MIMP-04 | Tags/Paths/Body mapping, aliases, positional fallback | unit | `npm run test:run -- src/lib/parseMarkdown.test.ts` | ❌ Wave 0 |
| MIMP-01 | Import button + drag-drop visible in create modal | manual | N/A — DOM interaction | manual-only |
| MIMP-05 | Form pre-fills; project not created until submit | manual | N/A — requires browser | manual-only |

**Manual-only justification for MIMP-01 and MIMP-05:** These require a real browser DOM with FileReader and drag events. Vitest runs in `node` environment (`vitest.config.ts` line 8: `environment: 'node'`). No `jsdom` is configured. The parsing logic is fully unit-testable in isolation; the UI integration is verified manually.

### Sampling Rate
- **Per task commit:** `npm run test:run -- src/lib/parseMarkdown.test.ts`
- **Per wave merge:** `npm run test:run`
- **Phase gate:** Full suite green before `/gsd:verify-work`

### Wave 0 Gaps
- [ ] `code/src/lib/parseMarkdown.ts` — the pure parser function (created in Wave 0 as stub)
- [ ] `code/src/lib/parseMarkdown.test.ts` — unit tests covering MIMP-02, MIMP-03, MIMP-04

*(No framework install needed — Vitest already configured. No conftest or fixture files needed.)*

---

## Open Questions

1. **Drag handler location: `ProjectModal` panel div vs. `ProjectForm` `<form>` element**
   - What we know: Handlers on the modal panel cover more surface area (header + padding). Handlers on the form are simpler to implement (no prop passing).
   - What's unclear: Whether users will realistically drag to the header area (unlikely but possible).
   - Recommendation: Attach to the modal panel `div` in `ProjectModal.tsx` with an `onFileDrop` callback prop to `ProjectForm`. Accept slight complexity for better UX. If the planner prefers simplicity, attaching to the `<form>` element is acceptable.

2. **`normalizeSlug` extraction vs. copy**
   - What we know: Two identical implementations exist in `TagCombobox.tsx` and `lib/tags.ts`.
   - What's unclear: Whether a Phase 8 refactor to extract to `lib/slugify.ts` is in scope.
   - Recommendation: Extract to `lib/slugify.ts` in Wave 0 as a small, low-risk refactor. Import in `TagCombobox`, `lib/tags.ts`, and `lib/parseMarkdown.ts`. If the planner considers this risky, copy with a comment.

3. **`###` headings inside body sections**
   - What we know: The spec says `###` are treated as body content (not field triggers). Claude's discretion covers whether they are stripped or preserved.
   - Recommendation: Preserve them as-is (pass through to the section content). The body field is a markdown textarea — `###` headings render correctly.

---

## Sources

### Primary (HIGH confidence)
- `code/src/components/ProjectModal.tsx` — modal DOM structure, drag target confirmed
- `code/src/components/ProjectForm.tsx` — all state setters, `isDirty` logic, PATH_PATTERN
- `code/src/components/TagCombobox.tsx` — `normalizeSlug` function (lines 13–15)
- `code/src/lib/tags.ts` — `normalizeTagSlug` function (identical to above)
- `code/src/components/ReplyComposer.tsx` — confirmed working hidden file input + ref.click() pattern
- `code/package.json` — confirmed `unified`/`remark` NOT in dependencies; `react-markdown` etc. ARE present as rendering libs only
- `code/vitest.config.ts` — `environment: 'node'`, explains why drag/FileReader tests are manual-only
- `.planning/phases/08-markdown-project-import/08-CONTEXT.md` — all locked decisions
- `.planning/REQUIREMENTS.md` — MIMP-01 through MIMP-05

### Secondary (MEDIUM confidence)
- `code/progress-report-guide.md` — structure reference for `project-import-guide.md`

### Tertiary (LOW confidence)
- None

---

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH — no new packages needed; confirmed from package.json
- Architecture: HIGH — all callsites read directly; drag target DOM structure confirmed
- Pitfalls: HIGH — sourced from direct code inspection and known browser event behaviors
- Parser algorithm: HIGH — regex line-scanner is well-understood; no library ambiguity

**Research date:** 2026-03-18
**Valid until:** 2026-04-18 (stable domain — no external dependencies to expire)
