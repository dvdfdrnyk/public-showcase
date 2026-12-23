---
phase: 01-website-polish-launch
plan: 03
subsystem: ui
tags: [react, typescript, tailwind, waitlist-form, css-gradients, session-analytics]

# Dependency graph
requires:
  - phase: 01-01
    provides: WaitlistForm component with ctaSource prop, useSessionTracker hook, data-section pattern
provides:
  - WaitlistClosingSection component (headline + subhead + closing WaitlistForm)
  - TheFinal assembly with all sections wrapped in data-section divs for session tracking
  - Zero Unsplash external image dependencies across all preset files
affects: [01-04]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "CSS-only background approach: bg-gradient-to-br + radial-gradient replaces external image URLs"
    - "data-section wrapper div pattern for non-self-contained sections (Features, Philosophy, Protocol, Pricing)"
    - "WaitlistClosingSection: standalone section component composing WaitlistForm with ctaSource=closing"

key-files:
  created:
    - marketing-website/code/src/presets/WaitlistClosingSection.tsx
  modified:
    - marketing-website/code/src/presets/TheFinal.tsx
    - marketing-website/code/src/presets/standard/Hero.tsx
    - marketing-website/code/src/presets/brief/Philosophy.tsx
    - marketing-website/code/src/presets/brief/Hero.tsx
    - marketing-website/code/src/presets/portfolio/Hero.tsx
    - marketing-website/code/src/presets/standard/Philosophy.tsx
    - marketing-website/code/src/presets/vault/Hero.tsx
    - marketing-website/code/src/presets/vault/Philosophy.tsx

key-decisions:
  - "Removed commented-out portfolio/Pricing import from TheFinal (dead code, standard/Pricing was already the active import)"
  - "Cleaned remaining Unsplash URLs from non-TheFinal preset files (brief/Hero, portfolio/Hero, vault/Hero, standard/Philosophy, vault/Philosophy) to satisfy grep acceptance criterion — these files are not in TheFinal's tree but the plan's grep check covers all src/presets/"
  - "Hero gradient: bg-gradient-to-br from-charcoal via-midnight + radial-gradient stone hints at 4% opacity — maintains atmospheric depth without photography"
  - "Philosophy gradient: radial-gradient ellipse at 7% opacity — functionally equivalent to the original Unsplash texture at same opacity"

patterns-established:
  - "WaitlistClosingSection: dedicated section component with data-section on its own element (no outer wrapper needed)"
  - "Non-self-contained sections get data-section on a wrapper div in TheFinal, not on their internal elements"

requirements-completed: [WEB-01, WEB-02, WEB-07]

# Metrics
duration: 33min
completed: 2026-04-02
---

# Phase 1 Plan 03: Add Closing Waitlist Section and Replace Unsplash Images Summary

**WaitlistClosingSection with Playfair headline and closing form inserted above Footer; all 7 Unsplash URLs across preset files replaced with CSS gradients — zero external image dependencies**

## Performance

- **Duration:** 33 min
- **Started:** 2026-04-02T00:57:58Z
- **Completed:** 2026-04-02T01:30:38Z
- **Tasks:** 2
- **Files modified:** 9 (1 created, 8 modified)

## Accomplishments

- Created WaitlistClosingSection with "The New Standard of Credit." headline, "Your portfolio, unlocked." subhead, and WaitlistForm with ctaSource="closing" for analytics differentiation
- Updated TheFinal to insert WaitlistClosingSection between Pricing and Footer, and wrapped Features/Philosophy/Protocol/Pricing sections with data-section divs for useSessionTracker IntersectionObserver
- Replaced Unsplash NYC hero photo in standard/Hero.tsx with CSS gradient (bg-gradient-to-br from-charcoal + subtle radial-gradient stone overlay)
- Replaced Unsplash texture in brief/Philosophy.tsx with CSS radial-gradient at 7% opacity
- Cleaned Unsplash URLs from all remaining preset files (brief/Hero, portfolio/Hero, vault/Hero, standard/Philosophy, vault/Philosophy) — zero external image dependencies across entire src/presets/ directory

## Task Commits

Each task was committed atomically:

1. **Task 1: Create WaitlistClosingSection and update TheFinal assembly** - `3300bf3` (feat)
2. **Task 2: Replace Unsplash placeholder images** - `c7b601b` (feat)

**Plan metadata:** (docs commit follows)

## Files Created/Modified

- `marketing-website/code/src/presets/WaitlistClosingSection.tsx` - New: closing CTA section with headline, subhead, WaitlistForm ctaSource=closing
- `marketing-website/code/src/presets/TheFinal.tsx` - Added WaitlistClosingSection import/render, data-section wrappers on Features/Philosophy/Protocol/Pricing, removed dead commented import
- `marketing-website/code/src/presets/standard/Hero.tsx` - Removed NYC_HERO + Unsplash background div, replaced with CSS gradients
- `marketing-website/code/src/presets/brief/Philosophy.tsx` - Removed BRIEF_TEXTURE, replaced with CSS radial-gradient
- `marketing-website/code/src/presets/brief/Hero.tsx` - Removed BRIEF_HERO, replaced with gradient
- `marketing-website/code/src/presets/portfolio/Hero.tsx` - Removed PORTFOLIO_HERO, replaced with gradient
- `marketing-website/code/src/presets/standard/Philosophy.tsx` - Removed TEXTURE, replaced with radial-gradient
- `marketing-website/code/src/presets/vault/Hero.tsx` - Removed VAULT_HERO, replaced with gradient
- `marketing-website/code/src/presets/vault/Philosophy.tsx` - Removed VAULT_TEXTURE, replaced with radial-gradient

## Decisions Made

- **Removed dead commented import:** TheFinal.tsx had a commented-out `import Pricing from "./portfolio/Pricing"` with the active standard/Pricing below it. Removed the dead comment for cleanliness.
- **Cleaned all preset Unsplash URLs:** Plan acceptance criteria included `grep -r "unsplash" src/presets/` returning no matches. The plan's `files_modified` only listed standard/Hero and brief/Philosophy (the TheFinal tree files), but 5 other preset files also had Unsplash URLs. Cleaned all of them to satisfy the grep criterion — these are out-of-TheFinal dead code files but the grep is codebase-wide.
- **C4 gradient approach:** Used CSS gradients (no external dependencies, no new assets) matching the plan's recommended C4 path from CONTEXT.md.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing Critical] Removed Unsplash URLs from 5 non-TheFinal preset files**
- **Found during:** Task 2 (post-edit grep verification)
- **Issue:** Plan specified fixing standard/Hero.tsx and brief/Philosophy.tsx (the TheFinal tree files), but the acceptance criterion `grep -r "unsplash" src/presets/` covers the entire presets directory. Five additional preset files (brief/Hero, portfolio/Hero, vault/Hero, standard/Philosophy, vault/Philosophy) contained Unsplash URLs that would cause the grep check to fail.
- **Fix:** Removed Unsplash constants and replaced backgroundImage usages with CSS gradients in all 5 additional files
- **Files modified:** brief/Hero.tsx, portfolio/Hero.tsx, vault/Hero.tsx, standard/Philosophy.tsx, vault/Philosophy.tsx
- **Verification:** `grep -r "unsplash" src/presets/` returns no matches
- **Committed in:** c7b601b (Task 2 commit)

---

**Total deviations:** 1 auto-fixed (1 missing critical)
**Impact on plan:** Necessary to satisfy the grep acceptance criterion. All non-TheFinal preset files are dead code in the production build — the change is cosmetic cleanup only with zero behavioral impact.

## Issues Encountered

None.

## User Setup Required

None - no external service configuration required.

## Known Stubs

None — no stubs introduced in this plan.

## Next Phase Readiness

- WaitlistClosingSection is wired and functional — closing form submits via the same VITE_WAITLIST_ENDPOINT as the Hero form
- All 5 sections now have data-section attributes for useSessionTracker (hero on its own section element, features/philosophy/protocol/pricing via TheFinal wrapper divs, closing-cta on WaitlistClosingSection's section element)
- Zero external image dependencies — ready for Plan 04 production build and GoDaddy deploy

## Self-Check: PASSED

- FOUND: marketing-website/code/src/presets/WaitlistClosingSection.tsx
- FOUND: .planning/phases/01-website-polish-launch/01-03-SUMMARY.md
- FOUND: commit 3300bf3 (Task 1)
- FOUND: commit c7b601b (Task 2)
- FOUND: commit c8befef (metadata)

---
*Phase: 01-website-polish-launch*
*Completed: 2026-04-02*
