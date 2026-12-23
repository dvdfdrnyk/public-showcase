---
phase: 19-pc06-wikilinks-backlinks
plan: 04
subsystem: wikilinks
tags: [wikilink, remark, transformer, mdast, react-markdown, render, picker, server-safe]
dependency_graph:
  requires:
    - "parseWikilinks tokenizer + WikilinkToken (19-01 code/src/lib/wikilink/parse.ts)"
    - "WikilinkResolution discriminated union (19-01 code/src/lib/wikilink/resolve.ts)"
    - "MarkdownRenderer react-markdown v10 pipeline (existing)"
  provides:
    - "remarkWikilink({resolve}) hand-rolled unified transformer (code/src/lib/wikilink/remark-wikilink.ts)"
    - "MarkdownRenderer optional resolveWikilink + onWikilinkNavigate props (default OFF, back-compat)"
    - "DisambiguationPicker modal (code/src/components/wikilink/DisambiguationPicker.tsx)"
  affects:
    - "19-05 resolver hook feeds the resolve closure (calls 19-03 /resolve route) into MarkdownRenderer.resolveWikilink"
    - "Any caller wanting [[wikilink]] rendering passes resolveWikilink + onWikilinkNavigate"
tech-stack:
  added: []
  patterns:
    - "Hand-rolled unified/remark transformer (manual mdast walk; no unist-util-visit; LM4)"
    - "data.hName + data.hProperties to emit a real <a> with data-* attrs via react-markdown"
    - "Opt-in additive prop (resolveWikilink absent → byte-identical legacy render; LM5)"
    - "Inline candidate list on ambiguous anchor → picker selects without re-resolve (Pitfall 3)"
key-files:
  created:
    - code/src/lib/wikilink/remark-wikilink.ts
    - code/src/lib/wikilink/remark-wikilink.test.ts
    - code/src/components/wikilink/DisambiguationPicker.tsx
  modified:
    - code/src/components/MarkdownRenderer.tsx
decisions:
  - "Transformer emits mdast `link` nodes with data.hName='a' + data.hProperties carrying data-wikilink/data-resolved/data-path/data-paths — react-markdown lowers these to a real <a> the components.a branch reads (no raw HTML, T-19-11 safe)"
  - "sanitizeSchema widened to allow the 4 wikilink data-* attributes on anchors (camelCased per hast: dataWikilink/dataResolved/dataPath/dataPaths) — otherwise rehype-sanitize strips them before components.a sees them"
  - "Picker open-state lives in the public MarkdownRenderer (survives section re-renders); ambiguous anchor carries candidate paths inline so selection navigates directly (Pitfall 3, no re-resolve)"
  - "Wikilink handlers threaded explicitly through Collapsible* components rather than via React context — keeps the change additive/scoped, no refactor of section-splitting"
metrics:
  duration: ~11m
  completed: 2026-05-26
  tasks: 2
  files: 4
---

# Phase 19 Plan 04: PC-06 Wikilink Render Integration Summary

A hand-rolled `remarkWikilink` unified transformer plus a surgical, opt-in `MarkdownRenderer` extension and a `DisambiguationPicker` — `[[wikilinks]]` now render as in-app links (resolved → navigate, unresolved → muted/broken, ambiguous → picker) in any `MarkdownRenderer` call that supplies a resolver, with code fences untouched and zero new packages (WIKI-03).

## What Was Built

- **`code/src/lib/wikilink/remark-wikilink.ts`** — `remarkWikilink({ resolve })` factory returning a unified transformer `(tree) => void`. A MANUAL recursive mdast walk (no `unist-util-visit` import — LM4) skips `code`/`inlineCode` nodes (Pitfall 1, code-fence-safe) and, for every `text` node containing `[[...]]`, splits the value around each token's `start`/`end` into interleaved `text` + anchor (`link`) nodes. Each anchor carries `data.hName='a'` + `data.hProperties` with `data-wikilink` (raw target), `data-resolved` (`resolved`/`unresolved`/`ambiguous`), `data-path` (resolved hit) or `data-paths` (comma-joined ambiguous candidates), and a child text of `alias ?? target`. `![[embed]]` tokens (`isEmbed`) are emitted as literal text (OPEN-2 — recognized-not-rendered). A minimal local `MdNode` interface keeps the module zero-type-package-dep; the only imports are the in-repo `parse` (runtime) and `resolve` (type-only). No `react-markdown`/`remark-*`/`unist-*` runtime import.
- **`code/src/components/wikilink/DisambiguationPicker.tsx`** — `'use client'` default-export modal: props `{ open, target, paths, onSelect, onClose }`. Titled `Multiple notes named "<target>"`, lists each candidate path as a clickable mono-font row; clicking calls `onSelect(path)` then `onClose()`. ESC keydown + backdrop click close. Dark palette per 19-PATTERNS S10. Pure presentational — no fetch, no re-resolve (Pitfall 3).
- **`code/src/components/MarkdownRenderer.tsx`** (modified, additive) — added optional `resolveWikilink?: (target) => WikilinkResolution` + `onWikilinkNavigate?: (path, heading?) => void` props. When `resolveWikilink` is present, `remarkWikilink({ resolve })` is appended to `remarkPlugins` (otherwise `[remarkGfm, remarkBreaks]` exactly as before). `components.a` gained a `data-wikilink` branch: `resolved` → in-app `<a>` (`#EFECE7` underline) calling `onWikilinkNavigate(data-path)`; `unresolved` → muted `<span>` (`#A39C8F`, dashed, non-navigating, title "Unresolved note"); `ambiguous` → dotted-underline link that opens the picker with `data-paths.split(',')`. Picker open-state lives in the public `MarkdownRenderer`; handlers are threaded through `CollapsibleBody`/`CollapsibleSection`/`CollapsibleSubSection`. `sanitizeSchema.attributes.a` widened to allow the 4 wikilink `data-*` attrs (hast camelCase). Non-wikilink anchors and `DescriptionRenderer` are unchanged.

## Test Results

- `remark-wikilink.test.ts` — **9/9 pass** (resolved transform + data props, alias display, unresolved, ambiguous comma-join, code-node skip, inlineCode skip, embed literal, multiple-per-node interleave, no-wikilink passthrough). TDD: RED commit (`530a2cb`) → GREEN commit (`66c917c`).
- `node node_modules/typescript/bin/tsc --noEmit` → **exit 0**.
- `npm run build:server` (esbuild server bundle) → **exit 0** (5.1 MB) — react-markdown/remark stay client-side, ESM does not leak into the server bundle.
- `node node_modules/vitest/vitest.mjs run src/components` → **110 passed, 0 failed** (no regression in existing MarkdownRenderer-dependent component rendering).

## Verification Against Success Criteria

- [x] `remark-wikilink.ts` (hand-rolled transformer) + tests; `MarkdownRenderer` wired; `DisambiguationPicker.tsx`
- [x] resolved → navigate link; unresolved → muted/broken (dashed) style; ambiguous → picker; code fences untouched (Tests 5/6); embeds literal (Test 7)
- [x] LM1 clean (`grep "'type':" package.json` → none; no package.json edits); LM4 clean (manual mdast walk; no `unist-util-visit`/`remark-wiki-link` runtime import — verified via `grep "^import"` matched only `./parse` + type-only `./resolve`)
- [x] `tsc` exit 0; transformer 9/9 + 110 component tests pass; existing MarkdownRenderer behavior preserved (wikilink rendering OFF when `resolveWikilink` absent)
- [x] No STATE/ROADMAP/REQUIREMENTS edits
- [x] Verification greps: `resolveWikilink` ×4 (≥2), `data-wikilink` ×2 (≥1), `remarkGfm` ×5 (≥1, no regression), `DisambiguationPicker` ×2 (≥1), `remarkWikilink` ×4

## Threat Model Compliance

- **T-19-11 (XSS):** Anchors are produced via react-markdown `components.a` (React-escaped), NOT raw HTML. `data-*` props carry repo-relative paths / resolution kinds only. `sanitizeSchema` was widened ONLY to allow the 4 named `data-*` attrs on `<a>` — no new tag, no `href` protocol widening.
- **T-19-12 (code-fence linkify):** Transformer skips `code`/`inlineCode` mdast nodes (Tests 5/6 green).
- **T-19-13 (unresolved spoof):** `data-resolved` distinguishes states; unresolved renders muted/non-navigating.
- **T-19-SC (npm installs):** Zero new packages; hand-rolled transformer; no `remark-wiki-link`/`unist-util-visit` runtime dep.

## Deviations from Plan

- **[Rule 3 — Blocking] No `npm run typecheck` script exists.** The plan's `<verify>` references `npm run typecheck`, but `code/package.json` defines no such script (confirmed in 19-01 SUMMARY). Per parallel-execution guidance, ran the toolchain directly: `node node_modules/typescript/bin/tsc --noEmit` (exit 0). `npm run build:server` and `npm run test:run` (the vitest scripts) DO exist and were used as written. No source change — verification-command substitution only.
- **[Rule 3 — Blocking] Worktree had no `node_modules`.** Created a filesystem junction `code/node_modules → <main>/code/node_modules` (gitignored, not committed) so tsc/vitest/esbuild resolve. No npm install, no package.json change.
- **[Rule 2 — Missing critical] `sanitizeSchema` widened for wikilink `data-*` attrs.** Not spelled out in the plan's `<action>`, but rehype-sanitize would otherwise strip `data-wikilink`/`data-resolved`/`data-path`/`data-paths` before `components.a` could read them — the wikilink branch would never fire. Added the 4 named attrs (hast camelCase) to `attributes.a`. This is a correctness requirement for WIKI-03 and stays within the T-19-11 mitigation (named attrs only, no raw HTML, no protocol change).

No bugs, no architectural changes.

## Zero-Package / Server-Safe Confirmation

- `code/package.json` unmodified (no `git diff` against it; `grep "'type':"` → none — LM1).
- `remark-wikilink.ts` imports only `./parse` (runtime) + `./resolve` (type-only) — no `react-markdown`/`remark-*`/`unist-*` runtime dep (LM4). The `MarkdownRenderer` (client component, `'use client'`) is the only consumer that imports the transformer alongside react-markdown.
- `npm run build:server` exit 0 — the server esbuild bundle does not pull in the ESM render pipeline.

## Self-Check: PASSED
