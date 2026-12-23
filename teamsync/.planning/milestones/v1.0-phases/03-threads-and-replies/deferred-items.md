# Deferred Items — Phase 03

## Pre-existing Test Failures (Out of Scope for 03-01)

Discovered during 03-01 full suite run. These failures exist in Phase 2 test files
not modified by this plan.

### 1. src/app/api/projects/route.test.ts — GET returns only active projects
- **Test:** `GET /api/projects > returns only active projects by default`
- **Error:** `expected array to have length 1 but got 2`
- **Cause:** Test isolation issue — archived projects from other tests leaking through
- **Last modified:** Phase 2 commits (7f877a1, 2ea77e1)

### 2. src/app/api/projects/[id]/route.test.ts — DELETE soft-delete
- **Test:** `DELETE /api/projects/:id > sets status to archived (soft delete)`
- **Error:** `TypeError: Cannot read properties of undefined (reading 'status')`
- **Cause:** `body.project` is undefined — DELETE route may return 404 or empty body
- **Last modified:** Phase 2 commit (7f877a1)

Both failures are pre-existing regressions unrelated to Phase 3 work.
Should be addressed in a dedicated fix plan or at start of Phase 3 implementation.
