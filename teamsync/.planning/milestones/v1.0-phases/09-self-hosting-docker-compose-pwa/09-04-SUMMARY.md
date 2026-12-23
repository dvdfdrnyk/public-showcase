---
phase: 09-self-hosting-docker-compose-pwa
plan: "04"
subsystem: pwa-install-ux
tags: [pwa, install-prompt, beforeinstallprompt, settings, nav]
dependency_graph:
  requires: [09-03]
  provides: [pwa-install-ux]
  affects: [AppShell, settings-page]
tech_stack:
  added: []
  patterns: [beforeinstallprompt, localStorage-dismissal, display-mode-standalone]
key_files:
  created: []
  modified:
    - code/src/components/AppShell.tsx
    - code/src/app/settings/page.tsx
decisions:
  - showInstallBanner renders unconditionally (not gated on isAuthPage in JSX) because the useEffect already skips non-auth pages and the button only renders when showInstallBanner is true — simplifies JSX without risk
  - settingsPrompt is independent of AppShell's deferredPrompt; both listen to beforeinstallprompt and both can hold the event simultaneously — avoids shared state complexity
  - handleSettingsInstall removes pwa-install-dismissed on success so the nav banner can reappear if the user installs from Settings
metrics:
  duration: 2min
  completed_date: "2026-03-24"
  tasks: 2
  files: 2
requirements:
  - PWA-04
  - PWA-05
---

# Phase 09 Plan 04: PWA Install Prompt UX Summary

**One-liner:** Subtle nav install link via beforeinstallprompt with localStorage dismissal, plus a three-state Install App section on the Settings page.

## Tasks Completed

| Task | Name | Commit | Files |
| ---- | ---- | ------ | ----- |
| 1 | Add PWA install banner to AppShell nav bar | e81deb9 | code/src/components/AppShell.tsx |
| 2 | Add Install App section to Settings page | 10d836b | code/src/app/settings/page.tsx |

## What Was Built

### AppShell nav bar install link (Task 1)
- Added `BeforeInstallPromptEvent` TypeScript interface after existing imports
- Added `deferredPrompt` and `showInstallBanner` state variables
- Added `useEffect` that listens for `beforeinstallprompt`, skips if `pwa-install-dismissed` is set in localStorage
- Added `handleInstall` function: calls `deferredPrompt.prompt()`, awaits `userChoice`, then saves `pwa-install-dismissed` and hides the banner regardless of accept/dismiss
- Added `{showInstallBanner && (...)}` button in the nav right-side flex container, just before the bell icon, styled with `text-xs uppercase tracking-widest text-[#A39C8F] hover:text-[#EFECE7] transition-colors`

### Settings page Install App section (Task 2)
- Added `BeforeInstallPromptEvent` interface at top of file
- Extended `open` state to include `install: false`
- Added `settingsPrompt` and `appInstalled` state variables
- Added `useEffect` that captures `beforeinstallprompt` (independent from AppShell) and checks `window.matchMedia('(display-mode: standalone)')` to detect already-installed state
- Added `handleSettingsInstall`: prompts install, sets `appInstalled` on accept, removes `pwa-install-dismissed` from localStorage, clears prompt
- Added "Install app" collapsible section using `SectionHeader` + `Collapsible` components, with three content states:
  1. Already installed: `"team-sync is installed on this device."`
  2. Prompt available: description text + primary Install button
  3. No prompt (Firefox/Safari): fallback instructions pointing to browser menu

## Deviations from Plan

None — plan executed exactly as written.

## Self-Check

### Files verified
- `code/src/components/AppShell.tsx` — FOUND: contains `beforeinstallprompt`, `pwa-install-dismissed`, `showInstallBanner`, `deferredPrompt`, `Install app`
- `code/src/app/settings/page.tsx` — FOUND: contains `settingsPrompt`, `appInstalled`, `beforeinstallprompt`, `display-mode: standalone`, `Install app`, `handleSettingsInstall`, `install: false`

### Commits verified
- e81deb9: FOUND — feat(09-04): add PWA install banner to AppShell nav bar
- 10d836b: FOUND — feat(09-04): add Install App section to Settings page

### TypeScript
- `npx tsc --noEmit` produces only the 4 pre-existing errors in sw.ts, ProjectDetailClient.tsx, parseMarkdown.ts, parseTodoMarkdown.ts — no new errors from modified files

## Self-Check: PASSED
