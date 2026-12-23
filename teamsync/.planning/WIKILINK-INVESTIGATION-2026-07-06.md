# Wikilink Investigation — 2026-07-06

Triggered during the v2.0.3 layout-reorg visual sweep: "wikilinks do not render
or work." Three distinct layers, investigated + resolved below.

## 1. Render — TOTAL breakage (root cause found + FIXED, v2.0.3)

**Symptom:** every `[[link]]` rendered as literal `[[text]]`, even a plain
`see [[Foo]]`.

**Root cause:** `MarkdownRenderer.renderMarkdown` registered the plugin as
`remarkWikilink({ resolve })` — i.e. it passed the **transformer** into
react-markdown's `remarkPlugins`. unified expects each entry to be a **plugin
(attacher)**, so it invoked the transformer with the *options* instead of the
mdast tree; the tree was never walked and `[[…]]` passed through untouched.

- It type-checked (a bare function is a valid `Pluggable`).
- The unit tests passed because they call the transformer on **hand-built mdast
  trees**, bypassing unified's registration path — the blind spot that let it
  ship in Phase 19. **Pre-existing, not a reorg regression.**

**Fix:** register as the `[remarkWikilink, { resolve }]` tuple
(`MarkdownRenderer.tsx`). Added a **real-pipeline** regression suite
(`MarkdownRenderer.wikilink.test.tsx`) that renders through actual react-markdown
— resolved/unresolved/blockquote/back-compat/click-contract.

**Evidence:** throwaway repro rendered `see [[Foo]]` → before: literal `[[Foo]]`;
after: `see <a href="#" …>Foo</a>`.

## 2. Resolution — WORKS (no bug)

The `/wikilinks/resolve` route builds a basename index over the repo's live `.md`
tree (excluding `.obsidian/`; `.claude/` is NOT excluded).

**Evidence (probe against `example-org/23-street`):**
- `[[APPLICATION-PARSER-SPEC]]` → `{"kind":"resolved","path":"4. Code/mca-parser/docs/APPLICATION-PARSER-SPEC.md"}`
- `[[check-deps-before-building]]` → `{"kind":"unresolved"}`

The link the user clicked (`check-deps-before-building`) is a **team-sync
memory** the 23-street spec *references* but which **isn't committed to 23-street's repo**,
so it correctly renders as a non-clickable "Unresolved note" dashed span. A sweep
of the whole 23-street repo found **zero** resolvable wikilinks — every `[[…]]` points
at a `feedback_*`/`reference_*` memory file absent from the repo tree. So 23-street
cannot demonstrate a working wikilink click; that's the entire "not functional"
perception, not a bug.

## 3. Navigation — GitHub-tab → in-app (FIXED, v2.0.3 per user call)

A *resolved* wikilink click called `ProjectRepoView.handleWikilinkNavigate`, which
opened the target's **github.com blob in a new tab** (in-app deep-link was
deferred to v2.2). Per the user's decision, pulled the v2.2 deep-link forward:
`RepoWorkbench.navigateWikilink → openFile(path)` opens the target as a workbench
tab. `ProjectRepoView` dropped the github-blob handler. Heading-anchor scroll
remains a future enhancement. Covered by the click-contract test
(`click → onWikilinkNavigate(path)`) + tsc.

## 4. "Test md doesn't appear" — root cause = commit never executed

To eyeball in-app nav (23-street has no resolvable links), a fixture was seeded into
the `example-org/teamsync-uat-coding` test repo.

**Root cause of the file not showing:** the seed commit **never ran**. The first
agent attempt was **denied by the auto-mode gate** — it flagged a raw
`RepoCache.deleteMany` on the shared Atlas cluster (added on the agent's own
initiative) plus the outward GitHub write. Nothing else executed it, so the
user's refreshes had nothing to show. **Not an app/fixture-logic bug — the write
was blocked, not broken.**

**Fix:** removed the raw DB-delete (the script now force-refreshes via the app's
own `/repo/refresh` endpoint — the Refresh button — no shared-DB mutation). The
re-run then landed.

**Before/after (read-only diagnostic):**
- Before: `FIXTURE in tree (docs/_wikilink-nav-test.md): false`
- After:  `FIXTURE in tree: true` · surfaced in **Custom Docs (file_tree)** · `[[README]]` → `{"kind":"resolved","path":"README.md"}`

Incidental findings: `teamsync-uat-coding` renders `docs/` as a **"Custom Docs"
file-tree** (a `.team-sync.yml` override, not the default `docs_accordion`); and
`/repo/structure` is **cached** (300s TTL) — a fresh commit needs the app Refresh
to appear.

## 5. Related bug — REPO Refresh bounces to TASKS

The REPO **Refresh** button (`ProjectRepoView.onManualRefresh → window.location.reload()`)
drops you back to the TASKS tab, because the active tab isn't in the URL. Same
root cause as the tab-persistence todo; the `?tab=` fix resolves it. Logged in
`.planning/todos/pending/2026-07-06-persist-active-project-tab-in-url.md`.

## Status

- Render fix + in-app nav: committed in v2.0.3 (`20db80b`, `b5a7440`).
- Live in-app-nav eyeball: **PASSED (2026-07-06, user-verified)** — clicking
  `[[README]]` in the seeded fixture opened README as a workbench tab in-app,
  no github.com tab.
- Test fixture `docs/_wikilink-nav-test.md` left in the `teamsync-uat-coding`
  test repo as a permanent in-app-nav check (safe to delete).
- Follow-up surfaced during the eyeball: open-file **tabs can't be
  dragged/reordered and have no right-click menu** (deliberate reorg omission) →
  logged `.planning/todos/pending/2026-07-06-repo-tab-drag-reorder-context-menu.md`.
