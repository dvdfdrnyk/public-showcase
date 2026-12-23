---
created: 2026-07-06T20:00:00.000Z
title: Creating an inbox issue doesn't invalidate the per-project inbox LIST cache
area: inbox
files:
  - code/src/app/api/projects/[id]/inbox/route.ts
  - code/src/lib/inbox/issues.ts
  - code/src/lib/inbox/search.ts
---

## Problem

Found during the v2.0.4 Playwright verification of inbox due dates (2026-07-06).
`POST /api/projects/[id]/inbox` (create issue) calls `invalidateSearchCache(user)`
— which busts the **cross-project** My-Inbox search cache (D-PP-02) — but does
**NOT** invalidate the **per-project** inbox LIST cache used by `listIssues` /
`listIssuesWithFrontmatter` (the Phase-11 RepoCache, persisted in Atlas, ~5min TTL,
keyed per owner/name/state/per_page/include).

Result: after creating an issue, the project's INBOX tab (`GET .../inbox?state=open&per_page=100`)
keeps serving the STALE cached list and shows `OPEN (0) / NO OPEN ISSUES` until the
TTL expires — even though the issue exists (the TIMELINE tab, which fetches a
different cache key `include=frontmatter`, showed it immediately). Verified live:
a created issue was absent from the INBOX tab but present via a no-param API GET and
on the TIMELINE. **Pre-existing (Phase 17), not a due-date bug — affects every newly
created issue.**

## Solution

On successful create (and likely close/reopen/edit too), invalidate the
per-project inbox list cache for `{owner, name}` alongside the existing
`invalidateSearchCache`. Options:
- Add an `invalidateRepoIssuesCache(owner, name)` helper in `lib/inbox/issues.ts`
  (or wherever `listIssues` reads RepoCache) that clears all cache entries for
  that repo's issues, and call it from the POST route + the PATCH `[issueNumber]`
  route on state change.
- OR give the inbox GET a `refresh=1` bypass (mirrors the repo structure's manual
  Refresh) and have the tab refetch with it after a create.

Prefer the invalidate-on-write approach so the tab is correct with no user action.

## Verify

Create an issue in a project's INBOX tab → it appears in the OPEN list
immediately (no ~5min wait, no manual refresh).

## Origin

2026-07-06 v2.0.4 resume-work Playwright verification (inbox due-date check on the
`UAT-8 coding test v2` fixture).
