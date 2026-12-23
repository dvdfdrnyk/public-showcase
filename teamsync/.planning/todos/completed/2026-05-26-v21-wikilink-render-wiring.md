---
target_milestone: v2.1
resolves_phase: 19
severity: medium
created: 2026-05-26
source: Phase 19 gsd-verifier (19-AUTO-VERIFICATION.md — 2 WARNINGs: built-but-not-wired)
---

# Wire Phase 19 wikilink surfaces into live UI (WIKI-03 + WIKI-08 reach)

Phase 19 shipped the full wikilink/backlink engine (parser, resolver, index, routes,
renderer, panels) — all unit-tested, tsc + build clean. But the verifier found two
components that are **built + tested yet not mounted in any live surface**. Both match
the documented design intent (deferred wiring), so neither is a blocker — but until wired,
the headline PC-06 feature isn't user-reachable.

## Gap 1 — `MarkdownRenderer.resolveWikilink` has no live caller (WIKI-03)

- `grep "resolveWikilink="` returns nothing. The inline `[[note]]` render path
  (resolved→link / unresolved→muted / ambiguous→picker) is exercised only by unit tests.
- Net effect: when a user views a `.md` file containing `[[links]]` in the Phase 11
  read-substrate file view, the links currently render as **plain text**, not clickable.
- The backlinks PANEL works (it's mounted in InboxItemDetail via `useWikilinkResolver`);
  it's the inline rendering inside markdown bodies that's unwired.

**Fix:** Pass `resolveWikilink` + `onWikilinkNavigate` (backed by `useWikilinkResolver`
→ the 19-03 `/resolve` route) into `MarkdownRenderer` from the read-substrate file detail
view (and any other markdown-rendering surface where wikilinks should resolve). Default-off
back-compat is intentional; this opts the file view in.

## Gap 2 — `ObsidianModeToggle` is mounted nowhere (WIKI-08)

- The component + `/obsidian-mode` PATCH/POST routes are complete, but the toggle
  self-documents host-wiring as a follow-up. The `.obsidian/` mode + lazy `.gitignore`
  commit is not UI-reachable.

**Fix:** Mount `ObsidianModeToggle` in project settings (host/owner-gated, consistent
with other project-settings controls).

## Acceptance
- Viewing a repo `.md` file with `[[note]]` renders resolved links (navigate), unresolved
  (muted), ambiguous (disambiguation picker) — observable in a real file view.
- Project settings exposes the `.obsidian/` mode toggle; flipping to commit-mode writes
  `.obsidian/` into `.gitignore` (idempotent, audited) on explicit action only.
