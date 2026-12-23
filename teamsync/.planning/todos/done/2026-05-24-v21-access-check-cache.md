---
resolution_commit: 4beea2e
date_filed: 2026-05-24
target_milestone: v2.1
severity: POLISH (perf optimization)
related_bugs:
  - "#37"  # /structure cache_hit bypassed access check; fixed by always-call checkRepoAccess
surfaced_by: P10 UAT-9 automation revealed cache-hit access leak; fixed in f861726
---

# v2.1: Cache the access-check result on /repo/structure

## Why this is filed

The `#37` fix at `f861726` calls `checkRepoAccess` on every request to
`/api/projects/[id]/repo/structure`. This is correct for security
(closes the cache-hit bypass), but adds one GitHub API roundtrip per
request — roughly 100-200ms latency + 1 unit of the user's hourly
rate-limit budget.

For active users hitting the same project repeatedly within a short
window (e.g., reloading or polling), every request goes to GitHub for
just the access check, even though the access state rarely changes
mid-session.

## v2.1 scope

Add a short-TTL access-check cache:

```typescript
// New collection or in-memory map (depending on dyno topology)
interface AccessCacheEntry {
  account_id: ObjectId;
  repo_owner: string;
  repo_name: string;
  access: boolean;
  default_branch: string | null;
  checked_at: Date;
  expires_at: Date; // checked_at + 60s
}
```

Flow in `/repo/structure`:

1. Look up `AccessCacheEntry` for `{account_id, owner, name}` where `expires_at > now`
2. If found → use cached `access` flag (skip GitHub call)
3. If not found OR expired → call `checkRepoAccess`, write entry with 60s TTL

Edge cases to handle:

- **Cache invalidation on explicit revoke**: if the host removes a user
  from a project's contributors, the cache should be flushed. Could
  hook into the contributor-remove route OR rely on the 60s TTL.
- **Cache invalidation on `/api/projects/[id]/github/check-access`**:
  when the page-level Refresh-access button is clicked, it re-checks
  via this endpoint — should clear the cache row for the user so a
  fresh /structure call picks up the new state.
- **Distributed deployment**: when the app runs on App Runner (Phase
  13), an in-memory cache becomes per-instance. Either use Mongo for
  the cache OR accept the per-instance TTL boundary (since `min=max=1`
  instance per the Phase 13 plan, this is moot for v2.0/v2.1).

## TTL choice

60s feels right:

- Short enough that revoke takes effect within a minute
- Long enough to amortize across rapid reloads (typical user reload
  cadence is 5-30s)
- Predictable for users — the longest a stale state can live is ~60s

## Performance estimate

| Scenario | Current (#37 fix) | With 60s cache |
|---|---|---|
| Cold load (no cache) | 1 access call + 1 tree call | 1 access call + 1 tree call (no change) |
| Reload within 60s | 1 access call + 0 tree calls (cache_hit) | 0 access calls + 0 tree calls — fully cached |
| Reload at 61s | 1 access call + 0 tree calls | 1 access call + 0 tree calls (cache_miss, re-check) |
| 10 reloads in 60s | 10 access calls | 1 access call (90% reduction) |

## Implementation notes

- Mongoose model: `AccessCache` (new) OR add a TTL-indexed `RepoCache` row variant
- Mongo TTL index on `expires_at` for automatic cleanup
- Update `/api/projects/[id]/github/check-access` to write/refresh the cache
  entry as a side effect (so the page-level Refresh-access button stays
  synchronized)

## Dependencies

None. Pure perf optimization. Safe to land in any v2.1 wave.
