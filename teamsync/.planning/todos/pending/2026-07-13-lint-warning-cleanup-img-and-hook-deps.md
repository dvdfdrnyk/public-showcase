---
title: "Lint-warning cleanup — <img> vs next/image (6) + react-hooks/exhaustive-deps (5)"
created: 2026-07-13
target_milestone: "v2.0.x debt / cleanup"
priority: low
source: "v2.0.7 lint baseline (2026-07-13). After the Group-A unused-var sweep, these 11 warnings remain. They are TOLERATED (CI passes on 0 errors — warnings don't block), but each needs careful, individual investigation to fix WITHOUT regressions. Handoff intended for a focused session (Fable 5)."
files:
  - code/src/components/Avatar.tsx
  - code/src/components/ImageLightbox.tsx
  - code/src/components/MarkdownRenderer.tsx
  - code/src/components/ReplyComposer.tsx
  - code/src/components/TodoSection.tsx
  - code/src/components/repo/ContactsGrid.tsx
  - code/src/app/settings/page.tsx
  - code/src/components/AppShell.tsx
  - code/src/components/ProjectModal.tsx
  - code/src/components/ProjectsPageClient.tsx
---

# Lint-warning cleanup — `<img>` + react-hooks/exhaustive-deps

These are the **pre-existing lint warnings** left after the v2.0.7 Group-A unused-var
sweep. **None block CI** (the gate fails only on errors; these are warnings). This todo is a
handoff for a focused session to resolve them *carefully* — several are deliberate and a
naive "fix" would introduce regressions. **Do NOT bulk-fix.** Investigate each individually,
verify no behavior/visual regression (drive the affected UI where relevant), and prefer
**explicit intent** (a justified `eslint-disable-next-line` with a reason comment, or a
`useMemo`/`useCallback` wrap) over silently changing behavior.

Reproduce the current list any time with: `cd code && pnpm lint` (expect ~11 warnings after
Group A lands).

---

## Group B — `@next/next/no-img-element` (6): `<img>` → consider `next/image`

**The rule wants `next/image` `<Image>` for LCP/bandwidth.** Converting is NOT free: `<Image>`
needs explicit `width`/`height` (or `fill` + a positioned parent), and for **remote** hosts a
`next.config` `images.remotePatterns` allowlist (GitHub avatar CDNs, arbitrary markdown image
hosts). For an internal tool these images are mostly small/remote/dynamic, so the LCP win is
marginal and the layout-regression risk is real.

**Recommended default: keep `<img>` where the source is remote/arbitrary/data-URI, and clear
the warning with a justified `{/* eslint-disable-next-line @next/next/no-img-element -- <reason> */}`.
Convert to `<Image>` only where dimensions are fixed and the host is known/allowlisted.**

Per-item:

| # | File : Line | What it renders | Consideration |
|---|---|---|---|
| B1 | `components/Avatar.tsx:40` | user avatar, remote GitHub `avatar_url`, fixed `px` size + `tagColor` border | Fixed size (24/32/48) — `<Image width height>` is feasible, BUT the src is a remote GitHub CDN → needs `remotePatterns`. Highest-traffic avatar; verify the border + `object-cover` + fallback-initials path still render identically. Likely the best conversion candidate IF remotePatterns is acceptable. |
| B2 | `components/ImageLightbox.tsx:99` | full-size image in a zoom/lightbox overlay | Intrinsic/variable dimensions, user-driven zoom → `<Image>` (which wants known dims or `fill`) fights the lightbox. Likely **keep `<img>` + justified disable**. |
| B3 | `components/MarkdownRenderer.tsx:164` | images embedded in **arbitrary user/markdown content** | Src + dimensions are unknown at build time; could be any host or a data URI. `next/image` can't allowlist arbitrary hosts. **Keep `<img>` + justified disable** (this is the clearest deliberate case). |
| B4 | `components/ReplyComposer.tsx:346` | inline image in a reply composer | Check whether it's a fixed preview thumb (convertible) or arbitrary content (keep). |
| B5 | `components/TodoSection.tsx:26` | an avatar (`<img>`) | Same shape as Avatar (B1) — likely reuses `<Avatar>` or a remote src; align the decision with B1. |
| B6 | `components/repo/ContactsGrid.tsx:176` | contact avatar | Same as B1/B5 — remote/dynamic avatar; align with the avatar decision. |

**Investigation steps per item:** (1) read the element + where `src` comes from; (2) is the
host known/fixed or arbitrary/remote? (3) are dimensions fixed? (4) if convertible: add
`remotePatterns` if needed, set `width`/`height`, and **visually verify no layout shift**
(the images render in the running app — /projects, /team, a project's REPO/THREADS, the
lightbox); (5) else: add a one-line justified `eslint-disable-next-line` explaining why `<img>`
is correct here. Decide B1/B5/B6 (avatars) as a set for consistency.

---

## Group C — `react-hooks/exhaustive-deps` (5): missing effect/memo deps

**These are SUBTLE. A missing dep is often INTENTIONAL** (mount-only effect, or a dep whose
inclusion would re-run/loop). Blindly adding the dep can cause infinite loops, double-fetches,
or behavior changes. For each: determine the INTENDED behavior first, then choose the correct
fix — add the dep, wrap the value in `useMemo`/`useCallback`, or add a justified
`// eslint-disable-next-line react-hooks/exhaustive-deps` with a comment stating why it's
intentional.

| # | File : Line | Missing / issue | What to check |
|---|---|---|---|
| C1 | `app/settings/page.tsx:504` | `useEffect` missing dep `showToast` | Is this effect meant to run once/on a specific trigger? `showToast` is likely a stable callback from a context/hook — if stable, adding it is harmless; if it changes identity each render, adding it could re-run the effect. Confirm `showToast`'s stability (memoized in its hook?) then add it or justify-disable. |
| C2 | `components/AppShell.tsx:175` | `useEffect` missing dep `isAuthPage` | `isAuthPage` is derived from the pathname. Determine whether the effect SHOULD re-run when the route changes to/from an auth page. If yes → add it; if the effect is deliberately mount/auth-scoped → justify-disable. (Touches the notification-count polling area — verify the badge/poll behavior is unchanged after any change.) |
| C3 | `components/ProjectModal.tsx:61` | `useEffect` missing dep `handleCloseAttempt` | `handleCloseAttempt` is likely a handler recreated each render → adding it to deps would re-run the effect every render. Correct fix is usually to wrap `handleCloseAttempt` in `useCallback`, THEN add it — or justify-disable if the effect is a one-time key/listener setup. Verify the modal's Escape/backdrop-close + unsaved-guard still work. |
| C4 | `components/ProjectsPageClient.tsx:122` | `useEffect` missing deps `editProjectId`, `initialProjects` | This effect likely seeds state from props on mount / a specific trigger (e.g. opening the edit modal from a query param). Adding `initialProjects` (a new array each render/poll) could clobber local state on every 30s poll. Investigate carefully — this is the highest-risk one; almost certainly a deliberate mount/param-scoped effect → likely justify-disable, but confirm the edit-deep-link + the 30s poll don't fight. |
| C5 | `components/ProjectsPageClient.tsx:367` | `workingOnToday` logical expr makes `useMemo` (line ~376) deps change every render | The fix the linter suggests: wrap `workingOnToday`'s initialization in its own `useMemo` so its identity is stable, so the downstream `useMemo` deps don't churn. Low-risk, mechanical-ish, but verify the "working on today" filtering/highlighting still updates correctly. |

**General guidance:** run the app and exercise each surface after a change — settings page,
AppShell notification badge, the project modal (open/close/escape/unsaved-guard), and the
/projects edit-deep-link + the 30s poll. For anything genuinely intentional, a justified
`eslint-disable-next-line` (with a WHY comment) is an acceptable, honest resolution — it
documents intent and clears the warning without risking behavior.

---

## Acceptance
- `cd code && pnpm lint` → 0 warnings from these two rules (either fixed or intentionally
  disabled with a reason), still **0 errors**.
- `pnpm exec tsc --noEmit` clean; full suite green.
- No visual/behavioral regression on the affected surfaces (verified in the running app).
- The unused-var warnings (Group A) were already cleared in v2.0.7 — do not reopen.
