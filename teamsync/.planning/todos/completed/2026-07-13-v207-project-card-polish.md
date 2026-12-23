---
title: "Project-card polish (grid) — info-layout declutter, avatar reverse-animation bug, TODAY height shift"
created: 2026-07-13
target_milestone: "v2.0.x refinement"
priority: medium
source: "v2.0.7 MCP sweep visual verify (2026-07-13, David, with screenshots). Three PRE-EXISTING v2.0.6 project-CARD (grid view) issues surfaced during the sweep — NOT v2.0.7 regressions. Grid card component: code/src/components/ProjectCard.tsx."
files:
  - code/src/components/ProjectCard.tsx (grid card layout + avatar animation)
  - code/src/app/globals.css (card animation keyframes, if the avatar morph is CSS)
---

# Project-card polish (grid view)

Surfaced by the v2.0.7 visual sweep (David, with screenshots). All three are pre-existing
v2.0.6 card issues, not v2.0.7 regressions. The grid card is `ProjectCard.tsx`.

## Finding 1 — info layout cluttered (active counter vs "last active" nearly overlap)
The "0 active" counter and the "Last active > 7 days ago" text sit on the same row and nearly
overlap, reading as cluttered. Desired card section order (top → bottom):
  1. heading + New/Today badges
  2. completion bar
  3. **active workers** (the GitHub/account avatar circles) — move here, UNDER the completion
     bar / ABOVE the tags
  4. tags (Mode: Manual/Hybrid + GitHub-backed)
  5. **activity bar** ("Last active …" / date) — move here, UNDERNEATH the tags

So: activity bar goes under the tags; active-worker avatars go under the completion bar and
above the tags — separating the active counter from the last-active text.

## Finding 2 — avatar BACKWARD animation flies to top-left (BUG)
Forward animation (mark active / TODAY) works and lines up perfectly. The backward animation
(un-mark) makes the avatar icon fly into the TOP-LEFT of the screen instead of simply reversing
the forward animation. Likely a bad exit target / transform-origin on the reverse morph. (This
is the animation preserved by reverting #5d's framer-motion removal per the sweep decision.)

## Finding 3 — slight card height change when TODAY is selected
Selecting "TODAY" (which adds the TODAY badge + the active-worker avatar) causes a slight height
change on some cards — specifically "UAT-8 coding test v2". Stabilize the layout so toggling
TODAY doesn't shift card height.

## Notes
- Frontend/UI work → per workflow, pull a FRESH Claude Design "Send to Claude Code" handoff for
  the card before the layout reorg (findings 1 & 3) so it matches 23 STREET Design System V2.
  Finding 2 is a straight animation bug fix (no design pull needed).
- Screenshots provided in the 2026-07-13 session.
