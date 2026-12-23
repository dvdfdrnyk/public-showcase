---
title: "v2.0.6 visual refinements — completion bar, avatar animation, changelog version display"
created: 2026-07-09
target_milestone: "v2.0.6 (bug-fixes + refinement)"
priority: medium
source: "User visual-verify pass during the v2.0.5 MCP-functional global sweep (2026-07-09). All 5 are polish/refinement/new-display, NOT functional regressions — v2.0.5 tagged with these deferred to the v2.0.6 bucket the milestone reserved for exactly this."
related:
  - .planning/V2-FEATURE-BRIEF.md (§2 easy-wins: E-04, E-14, E-11 P5)
  - v2.0.5 sweep session (2026-07-09)
---

# v2.0.6 visual refinements (from the v2.0.5 sweep visual pass)

Five items the user flagged eyeballing the shipped v2.0.5 features. Functional behavior is verified/correct; these are look-and-feel + one new display. File refs are exact as of v2.0.5.

## 1. E-14 — completion bar: neutral until 100%, green at 100%
Both bars are **always green** (`bg-[#4ade80]`), regardless of %:
- card: `code/src/components/ProjectCard.tsx:228`
- detail header (E-09): `code/src/components/ProjectDetailClient.tsx:624`
**Want:** fill is neutral (gray/white, e.g. the `#A39C8F/50` used by the TodoSection mini-bar at `TodoSection.tsx:816`) while `< 100`, turning green only at `=== 100`. Apply to BOTH bars for consistency. Small conditional-class change. Update `ProjectCard.test.tsx` / `ProjectDetailClient` tests.

## 2. E-14 — fire the "large" confetti when a project hits 100% completion
Confetti is NOT removed. It lives in `code/src/components/TodoSection.tsx` and fires on task completion (small, 22 particles) + a **large 55-particle burst when a child *section* completes** (`handleComplete`, ~line 617-638; `sectionComplete` gate). It is never tied to the completion **bar** reaching project-100%.
**Want:** also fire the large celebration when the whole project reaches 100% (all leaf tasks done), tied to the completion metric — not just child-section completion. Enhancement (new trigger; decide the anchor point for the burst on the card vs. detail).

## 3. E-04 — avatar/em-dash alignment (real layout bug)
Table active-worker cell: `code/src/components/ProjectRow.tsx`. Empty state is a literal em-dash `—` (`:138`, selectable text); the animated avatar swaps in with a different baseline (`:115-134`), so the avatar doesn't line up with where the `—` sat, and the `—` is a highlightable char that reads as misaligned on select.
**Want:** align the avatar (and the initial dash frame of `animate-dash-open`) to the same baseline/box as the empty-state `—`; consider a non-selectable placeholder. Small fix.

## 4. E-04 — reverse (exit) animation on un-mark
The dash→circle morph is **enter-only** (`animate-dash-open` / `animate-avatar-reveal`, `globals.css:34-56`). On worker removal the `<span>` is dropped → it just disappears.
**Want:** play the morph in reverse (circle → dash → fade) on removal. Needs an exit mechanism — wrap the avatars in framer-motion `AnimatePresence` (the row already uses `motion.tr`) with an exit variant, or a CSS leave animation. Enhancement.

## 5. E-11 P5 — surface the current changelog version on the project
P5 built the *setting* (`changelog_mode`/`cadence`/`label` on Project + ProjectForm), but there's no display of "what version the project is on." Detail header (`ProjectDetailClient.tsx` ~:534) shows `· N contributor(s)` + the v1/v2 GitHubBackedBadge only.
**Want:** show the current changelog version (for `changelog_mode:'version'`) — or the current date bucket for `'date'` — in the detail header next to the date/contributor/GitHub-backed tags. Derive it like the TeamSync CLI's status script does (newest `.teamsync/changelog/` bucket / latest tag). New derived display.
