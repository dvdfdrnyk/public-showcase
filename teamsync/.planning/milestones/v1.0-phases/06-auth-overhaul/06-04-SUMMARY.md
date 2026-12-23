---
phase: 06-auth-overhaul
plan: 04
subsystem: auth
tags: [nextjs, edge-middleware, jwt, jose, route-groups, client-components, httponly-cookie]

# Dependency graph
requires:
  - phase: 06-03
    provides: POST /api/auth/login, POST /api/auth/register, GET /api/auth/host-info routes
  - phase: 06-02
    provides: withAuth HOF, JWT cookie pattern, Account schema with status field
provides:
  - Edge middleware at code/middleware.ts — JWT cookie verification, status-based redirects for all routes
  - (auth) route group layout — standalone full-page layout suppressing AppShell nav
  - /login page — email+password form with ?error=denied/?error=suspended query param handling
  - /register page — name+email+password form, redirects to /pending on 201
  - /pending page — awaiting approval holding page with host email from /api/auth/host-info
affects: [06-05, 06-06, 06-07]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - Next.js (auth) route group with own layout.tsx suppresses root AppShell for auth pages
    - Edge middleware uses jose jwtVerify (not jsonwebtoken — Edge Runtime compatible)
    - PUBLIC_PATHS startsWith check covers path prefixes as well as exact matches
    - useSearchParams wrapped in Suspense boundary for SSR compatibility
    - Dynamic dark theme colors via inline style={{ }} not dynamic Tailwind class strings

key-files:
  created:
    - code/middleware.ts
    - code/src/app/(auth)/layout.tsx
    - code/src/app/(auth)/login/page.tsx
    - code/src/app/(auth)/register/page.tsx
    - code/src/app/(auth)/pending/page.tsx
  modified: []

key-decisions:
  - "(auth) route group with standalone layout.tsx overrides root layout for /login /register /pending — no conditional AppShell suppression needed in root layout"
  - "Middleware PUBLIC_PATHS uses startsWith check (p + '/') in addition to exact match — covers potential sub-routes under /api/auth/login etc."
  - "Login ?error handling fetches /api/auth/host-info on mount before composing error message — uses 'the host' as fallback if fetch fails"
  - "LoginForm wrapped in Suspense boundary — required by Next.js when useSearchParams is used in a client component"

patterns-established:
  - "(auth) route group pattern: route group directory with layout.tsx creates isolated layout segment without AppShell"
  - "Edge middleware jwtVerify pattern: read cookie -> verify -> check status in payload -> redirect or next()"
  - "Login error param pattern: ?error=denied and ?error=suspended trigger host-info fetch then compose personalized message"

requirements-completed: [AUTH-01, AUTH-03, AUTH-06]

# Metrics
duration: 8min
completed: 2026-03-18
---

# Phase 06 Plan 04: Edge Middleware and Auth Pages Summary

**Next.js edge middleware with jose JWT verification plus three standalone auth pages (login/register/pending) in an (auth) route group that suppresses the AppShell nav**

## Performance

- **Duration:** 8 min
- **Started:** 2026-03-18T07:32:28Z
- **Completed:** 2026-03-18T07:40:00Z
- **Tasks:** 2
- **Files modified:** 5

## Accomplishments
- Edge middleware at code/middleware.ts intercepts all routes, reads JWT from httpOnly cookie, checks status payload, redirects unauthenticated/pending/denied/suspended users appropriately
- (auth) route group layout suppresses AppShell nav — all three auth pages are clean standalone dark-theme full-page layouts
- Login page handles ?error=denied and ?error=suspended query params by fetching host email from /api/auth/host-info and composing specific error messages
- Register page posts to /api/auth/register, handles 201/409/400 status codes, redirects to /pending on success
- Pending page is a read-only holding page displaying the host's email from /api/auth/host-info

## Task Commits

Each task was committed atomically:

1. **Task 1: Create middleware.ts and (auth) route group layout** - `d04b3fb` (feat)
2. **Task 2: Implement login, register, and pending pages** - `a6dd231` (feat)

## Files Created/Modified
- `code/middleware.ts` - Edge middleware with jwtVerify, PUBLIC_PATHS, status-based redirect logic
- `code/src/app/(auth)/layout.tsx` - Standalone layout without AppShell, dark background (#121212)
- `code/src/app/(auth)/login/page.tsx` - Login form with error param handling and host-info fetch
- `code/src/app/(auth)/register/page.tsx` - Registration form redirecting to /pending on success
- `code/src/app/(auth)/pending/page.tsx` - Approval waiting page with host email display

## Decisions Made
- The (auth) route group with its own layout.tsx cleanly overrides the root layout for /login, /register, and /pending — no conditional suppression needed anywhere in the root layout (which remains unchanged)
- `useSearchParams` in LoginForm wrapped in a Suspense boundary — required by Next.js SSR when using search params in client components
- Login error messages fetch /api/auth/host-info dynamically (public route, no auth needed) to compose personalized "Contact [host_email]" messages; falls back to "the host" if the fetch fails
- PUBLIC_PATHS check uses `pathname === p || pathname.startsWith(p + '/')` to handle both exact paths and potential sub-paths under the auth API routes

## Deviations from Plan

None — plan executed exactly as written. The Suspense boundary around LoginForm is required by Next.js (not a deviation — it's a correctness requirement for useSearchParams in client components).

## Issues Encountered
Pre-existing TypeScript errors in `code/src/lib/gridfs.ts`, `code/src/components/MarkdownRenderer.tsx`, `code/src/components/ThreadCard.tsx`, and `code/src/app/api/updates/[threadId]/route.ts` were found during `tsc --noEmit`. These are out-of-scope pre-existing errors unrelated to this plan. No new TypeScript errors were introduced by the auth pages or middleware.

## Next Phase Readiness
- Full client-side auth gate is in place: unauthenticated users cannot access any route except /login, /register, /pending, or the three public API routes
- Plans 05 (identity migration) and 06+ (host admin panel) can now consume the auth infrastructure
- Auth pages are styled consistently with the existing dark theme design system

---
*Phase: 06-auth-overhaul*
*Completed: 2026-03-18*
