# Project Import Guide

You can upload a Markdown (`.md`) context file in the **New Project** modal to pre-fill the project form. The file is parsed client-side and its contents are mapped to the relevant fields for you to review before saving. Nothing is saved until you click "Create project".

---

## How to use

1. Open the **New Project** modal.
2. Click **↑ Import from Markdown** above the Title field.
3. Select a `.md` file from your filesystem (or drag the file onto the modal).
4. Review the pre-filled fields — edit anything that needs adjusting.
5. Click **Create project** when you're ready.

To clear an import and start fresh, click the **×** next to the filename that appears after a successful import.

---

## Format

Structure your file using standard Markdown headings:

- **`#` heading** — becomes the project title. Required. Only the first `#` is used.
- **`## Description`** (or `Overview`, `About`, `Summary`) — short project description.
- **`## Body`** (or `Details`, `Notes`, `Context`, `Background`) — extended notes, links, and context. Supports Markdown.
- **`## Tags`** (or `Labels`, `Categories`) — tags to attach to the project.
- **`## Paths`** (or `Files`, `Directories`, `Locations`) — filesystem paths for automatic activity tracking.

Heading names are matched **case-insensitively** — `## DESCRIPTION` and `## description` both work.

---

## Tag format

Tags can be written as a comma-separated list or as individual lines (with or without bullet prefixes):

```md
## Tags
backend, typescript, internal-tools
```

```md
## Tags
- backend
- typescript
- internal-tools
```

Mixed formats in the same section are fine.

**Note:** Tags and Paths sections are only recognised by name — they are never inferred from an unnamed section. If your tags section is called `## Tech Stack`, the parser will not recognise it as a tags section.

---

## Path format

One path per line. Bullet prefixes are stripped automatically:

```md
## Paths
- /home/user/projects/my-app
- /home/user/projects/my-app/src
```

```md
## Paths
/home/user/projects/my-app
/home/user/projects/my-app/src
```

---

## Positional fallback

If your `##` section heading doesn't match any of the recognised names above (and it's not Tags or Paths), the parser applies a positional fallback:

- The **first** unrecognised `##` section → mapped to **description** (if not already set by a named section).
- The **second** unrecognised `##` section → mapped to **body**.
- **Third and beyond** → appended to body.

This means a simple two-section file like the one below works without any canonical names:

```md
# My Project
## What it does
A short summary of the project.
## More details
Extended notes and context go here.
```

**Important:** Tags and Paths sections are **never** populated by positional fallback. If you want tags or paths to be imported, you must use one of the recognised heading names listed above.

---

## Example file

The following file uses all supported sections:

```md
# Dashboard Overhaul

## Description
Rebuild the main analytics dashboard to improve clarity and reduce load time.

## Body
The current dashboard loads three separate API calls on mount. The goal is to
consolidate to a single aggregated endpoint and replace the legacy chart library
with a lighter alternative.

### Milestones
- [ ] Audit existing API calls
- [ ] Design aggregated schema
- [ ] Replace chart library
- [ ] UAT with team

## Tags
frontend, typescript, performance

## Paths
- /home/user/projects/team-sync/code/src/app/dashboard
- /home/user/projects/team-sync/code/src/components/Dashboard.tsx
```

---

## Notes

- Only the **first** `#` heading is used as the title. Subsequent `#` headings are ignored.
- Content written **before** the first `#` heading (e.g. front-matter comments) is ignored.
- `###` and deeper sub-headings inside a section are treated as part of that section's body content — they are not field triggers.
- Tags that produce an empty slug after normalisation (e.g. `!!!`) are silently skipped.
- The form is always pre-filled for **review** — nothing is saved until you explicitly click "Create project".
- If you import a file when the form already has content, you'll be asked to confirm before the existing values are replaced.
- Tags can be left empty in the file and added manually in the form after import.
