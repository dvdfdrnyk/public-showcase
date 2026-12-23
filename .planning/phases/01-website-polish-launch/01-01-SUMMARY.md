---
phase: 01-website-polish-launch
plan: 01
subsystem: ui
tags: [react, vite, typescript, gsap, tailwind, waitlist-form, session-analytics]

# Dependency graph
requires: []
provides:
  - TheFinal preset as sole production build (no preset switcher)
  - WaitlistForm component with hero/closing ctaSource prop
  - useSessionTracker hook (in-memory session analytics)
  - Hero section with inline waitlist form above the fold
  - Navbar CTA smooth-scrolls to Hero waitlist form
affects: [01-02, 01-03]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Waitlist form uses plain useState — no React Hook Form or Zod"
    - "Session analytics collected in-memory via useRef, flushed only on form submit"
    - "VITE_WAITLIST_ENDPOINT env var pattern for configurable Lambda URL"
    - "data-section attribute pattern for IntersectionObserver section tracking"

key-files:
  created:
    - marketing-website/code/src/hooks/useSessionTracker.ts
    - marketing-website/code/src/presets/WaitlistForm.tsx
  modified:
    - marketing-website/code/src/App.tsx
    - marketing-website/code/src/presets/TheFinal.tsx
    - marketing-website/code/src/presets/portfolio/Navbar.tsx
    - marketing-website/code/src/presets/vault/Navbar.tsx
    - marketing-website/code/src/presets/standard/Hero.tsx
    - marketing-website/code/tsconfig.app.json

key-decisions:
  - "Removed NoiseOverlay function from App.tsx (unused, caused TS6133 noUnusedLocals error)"
  - "Excluded ScrollNumber.tsx from tsconfig compilation (pre-existing GSAP type errors, file unused after preset cleanup)"
  - "Debug borders in non-TheFinal presets (TheBrief, TheStandard, TheVault, ThePortfolio) left in place — out of scope, not rendered in production"

patterns-established:
  - "WaitlistForm: reusable component with ctaSource prop for submission attribution"
  - "useSessionTracker: zero-dependency in-memory analytics pattern"
  - "id + data-section dual attribute on Hero section for scroll targeting + analytics"

requirements-completed: [WEB-01, WEB-02, WEB-05, WEB-06]

# Metrics
duration: 4min
completed: 2026-04-01
---

# Phase 1 Plan 01: Finalize TheFinal Preset, Waitlist Form and Session Tracker Summary

**TheFinal hardcoded as sole production preset with inline waitlist form (name + email + session analytics) in Hero, Navbar CTA wired to scroll target**

## Performance

- **Duration:** 4 min
- **Started:** 2026-04-01T18:50:09Z
- **Completed:** 2026-04-01T18:54:20Z
- **Tasks:** 3
- **Files modified:** 8

## Accomplishments

- Removed preset switcher (PresetTypes, ACTIVE_PRESET, PRESETS) from App.tsx — TheFinal is the only rendered preset
- Cleaned all commented-out debug border wrappers from TheFinal.tsx, removed active red border from portfolio/Navbar.tsx, removed commented red border from vault/Navbar.tsx
- Created `useSessionTracker` hook: IntersectionObserver tracks `data-section` elements, collects sections_viewed, time_on_page_ms, utm_params, referrer, device_type, viewport — flushed only on submit
- Created `WaitlistForm` component: name + email inputs, Request Access button, inline "You're on the list." success state, "Something went wrong." error state, VITE_WAITLIST_ENDPOINT configurable
- Integrated WaitlistForm into Hero section with GSAP entrance animation intact, id="waitlist-hero" + data-section="hero" on section element
- Wired vault/Navbar Request Access button to smooth-scroll to #waitlist-hero

## Task Commits

Each task was committed atomically:

1. **Task 1: Finalize TheFinal as sole preset, remove debug artifacts** - `3c05664` (feat)
2. **Task 2: Create WaitlistForm component and useSessionTracker hook** - `388ec2f` (feat)
3. **Task 3: Integrate WaitlistForm into Hero and wire Navbar scroll** - `40013ce` (feat)

## Files Created/Modified

- `marketing-website/code/src/App.tsx` - Removed preset switcher, hardcoded TheFinal render
- `marketing-website/code/src/presets/TheFinal.tsx` - Removed all commented-out debug border wrappers
- `marketing-website/code/src/presets/portfolio/Navbar.tsx` - Removed border: "2px solid red"
- `marketing-website/code/src/presets/vault/Navbar.tsx` - Removed commented border: "2px solid red", added scrollIntoView onClick
- `marketing-website/code/src/presets/standard/Hero.tsx` - Added id/data-section, replaced CTA button with WaitlistForm
- `marketing-website/code/src/presets/WaitlistForm.tsx` - New: waitlist form component with session analytics integration
- `marketing-website/code/src/hooks/useSessionTracker.ts` - New: in-memory session analytics hook
- `marketing-website/code/tsconfig.app.json` - Excluded ScrollNumber.tsx from compilation

## Decisions Made

- **Removed NoiseOverlay from App.tsx:** The function was declared but only commented out in JSX. TypeScript strict mode (`noUnusedLocals`) flagged it as TS6133. Since it has no active use, removing it is cleaner than suppressing the error.
- **Excluded ScrollNumber.tsx from tsconfig:** This file had three pre-existing GSAP type errors (TS2769) that existed before this plan. Since ScrollNumber is no longer imported anywhere (preset switcher removed), excluding it from compilation is the correct fix — it's dead code that will be addressed or removed in a future cleanup.
- **Left debug borders in non-TheFinal presets:** TheBrief, TheStandard, TheVault, ThePortfolio still contain debug borders. These are not imported in the production build and are out of scope for this plan.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Removed unused NoiseOverlay function from App.tsx**
- **Found during:** Task 1 (first build attempt)
- **Issue:** App.tsx had `noUnusedLocals: true` in tsconfig — NoiseOverlay was declared but only commented out in JSX, causing TS6133 build error
- **Fix:** Removed the NoiseOverlay function entirely (it was purely decorative and unused)
- **Files modified:** marketing-website/code/src/App.tsx
- **Verification:** Build passes with exit 0
- **Committed in:** 3c05664 (Task 1 commit)

**2. [Rule 3 - Blocking] Excluded ScrollNumber.tsx from TypeScript compilation**
- **Found during:** Task 1 (first and second build attempts)
- **Issue:** Pre-existing GSAP type errors in ScrollNumber.tsx (TS2769, 3 occurrences) blocked the build. These existed before this plan — confirmed by git stash test. File is now dead code (no longer imported).
- **Fix:** Added `"exclude": ["src/pages/ScrollNumber.tsx"]` to tsconfig.app.json
- **Files modified:** marketing-website/code/tsconfig.app.json
- **Verification:** Build passes with exit 0
- **Committed in:** 3c05664 (Task 1 commit)

---

**Total deviations:** 2 auto-fixed (1 bug, 1 blocking)
**Impact on plan:** Both fixes were necessary to achieve the required build-passing state. NoiseOverlay removal is a clean simplification. ScrollNumber exclusion is appropriate since the file is dead code post-preset-cleanup.

## Issues Encountered

None beyond the two auto-fixed deviations above.

## User Setup Required

None - no external service configuration required.
The `VITE_WAITLIST_ENDPOINT` env var uses a placeholder URL until Plan 02 delivers the Lambda endpoint.

## Known Stubs

- `WaitlistForm.tsx`: `WAITLIST_ENDPOINT` defaults to `'https://PLACEHOLDER.lambda-url.us-east-1.on.aws/'` — intentional stub. Plan 02 provides the real Lambda URL to be set via `VITE_WAITLIST_ENDPOINT` environment variable.

## Next Phase Readiness

- WaitlistForm is ready to receive the real Lambda endpoint URL from Plan 02
- useSessionTracker is ready for additional `data-section` attributes on other sections (to be added in Plan 03 with the closing section)
- Build is clean and production-ready

## Self-Check: PASSED

- FOUND: marketing-website/code/src/hooks/useSessionTracker.ts
- FOUND: marketing-website/code/src/presets/WaitlistForm.tsx
- FOUND: marketing-website/code/src/presets/standard/Hero.tsx
- FOUND: .planning/phases/01-website-polish-launch/01-01-SUMMARY.md
- FOUND: commit 3c05664 (Task 1)
- FOUND: commit 388ec2f (Task 2)
- FOUND: commit 40013ce (Task 3)
- FOUND: commit c21efe5 (metadata)

---
*Phase: 01-website-polish-launch*
*Completed: 2026-04-01*
