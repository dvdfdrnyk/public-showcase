---
title: "E-05 later — mermaid (+ other diagram renderers) + author Guides/Resources documents"
created: 2026-07-07
target_milestone: "v2.0.6+ / content track"
priority: low
source: "E-05 scoping (2026-07-07). v2.0.5 decision: the EXISTING markdown + SVG/image rendering (Phase-18 module framework already renders markdown from teamsync-modules) is sufficient infra — no new dep, no build. This defers the richer renderers + the content itself."
related:
  - E-05 (V2-FEATURE-BRIEF §2 — infra-only for v2.0.5)
  - .planning/todos/pending/2026-07-07-teamsync-report-narrative-update-command.md (the non-code content track)
---

# E-05 later — diagram renderers + Guides/Resources content

**v2.0.5 shipped nothing here by design:** org/flow charts render today via committed SVG/images + structured markdown through the existing module renderer. This todo captures the deferred richer path + the content:

1. **Add a mermaid renderer** to `MarkdownRenderer` so ```mermaid blocks render as live, text-editable diagrams — and evaluate any other useful renderer plugins. **Mermaid is a NEW dependency:** respect the 7-day supply-chain cooldown, vet it, and weigh its (large) bundle size before adding.
2. **Author the actual Guides/Resources documents** to test the renderers on — SOPs, the org chart, the problem-routing flow chart, Claude Skills install/setup/usage guides, and the master `.claude` + memory + CLAUDE.md download pack (the E-05/I-23 content). This is the content half (part of the non-code / less-technical track).

Per the user: "existing now; add the mermaid + any other renderers and the documents to test these out on later."
