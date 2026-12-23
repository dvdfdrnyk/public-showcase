---
title: "Parallelize the wikilink index build (bounded worker pool) — cut cold large-repo build from minutes to ~30s"
created: 2026-06-30
target_milestone: "v2.x perf backlog"
priority: medium
source: "2026-06-30 wikilink non-blocking-build + progress-bar session (live finding: 23-street = 866 .md files, cold build ~218s)"
related:
  - code/src/lib/wikilink/index-builder.ts (the sequential fetchFile loop)
  - code/src/lib/wikilink/index-cache.ts (ensureIndexFresh — onProgress passthrough)
  - code/src/lib/wikilink/build-progress.ts (progress store the bar reads)
  - code/src/jobs/auto-detect.ts (existing bounded-worker-pool precedent, commit 876f8ca)
---

# Parallelize the wikilink index build (bounded worker pool)

## Context

The wikilink index build now runs in the **background** (fire-and-forget from `getRepoStructure`)
with a live progress bar in the REPO tab (`WikilinkBuildBar`), so a slow build no longer reads as a
hung page. But the build itself is still **slow** for large repos.

Live finding (2026-06-30): the **23-street** project (`example-org/23-street`) has **866 markdown files**. Its
cold wikilink build fetches one GitHub blob per file and took **~218 seconds (3.6 min)** end-to-end.
The root cause is the **sequential** fetch loop in `buildIndex`:

```
// code/src/lib/wikilink/index-builder.ts  (~lines 135–160)
for (const entry of mdEntries) {
  ...
  const content = await args.fetchFile(entry.path);   // ← one GitHub blob round-trip, awaited serially
  ...
}
```

At ~4 files/sec that's minutes for an 866-file vault. The non-blocking fix + progress bar make this
**tolerable**, but it's still a long wait before backlinks are available.

## Work

Convert the sequential `fetchFile` loop to a **bounded worker pool** (concurrency ~5–8), mirroring
the precedent already in this repo: `code/src/jobs/auto-detect.ts` (commit `876f8ca`,
"perf(jobs): parallelize auto-detect per-project loop (bounded worker pool)"). Reuse that shape
rather than inventing a new one.

**Preserve (do not regress):**

- **Progress reporting.** `onProgress(done, total)` must still fire with a monotonic running `done`
  — increment a shared counter as each fetch *completes* (not as it starts), so the bar's fraction
  stays accurate under concurrency. `total` is already computed up front (changed/added entry count).
- **Incremental-diff semantics.** Only changed/added entries are fetched; unchanged entries carry
  their edges forward without a fetch (the `unchanged` branch). Keep that — the pool should only
  cover the to-fetch entries.
- **Order-independence.** `forward` / `entry_sha` are keyed by path, and the deleted-entry remap +
  `invert()` run *after* the loop, so result correctness doesn't depend on fetch order. One subtle
  exception: `applyOversizedGuard` greedily keeps entries in `Object.entries(forward)` insertion
  order, so parallel completion order could change *which* entries survive truncation on an
  oversized vault. If deterministic truncation matters, sort `forward` keys before the guard.
- **Best-effort error handling.** `ensureIndexFresh` already wraps the build so it never throws into
  the read path; keep per-file failures from aborting the whole pool (skip the file, keep going).

**Expected impact:** ~218s → ~30s for 23-street at concurrency 8.

**Out of scope (separate concern — flag, don't silently skip):** parallelism does **not** reduce
the GitHub API *call count* — a cold build still spends ~866 of the 5000/hr OAuth rate budget. For
very large vaults consider a follow-on: a per-repo file cap (with an "indexed first N files" notice),
a longer blob-cache TTL, or a conditional/ETag batch. Track separately if it becomes a problem.

## Acceptance for closure

- `buildIndex` fetches changed/added `.md` blobs via a bounded worker pool (concurrency configurable,
  default ~5–8) instead of a serial `await` loop.
- `onProgress` still reports an accurate, monotonic `(done, total)` under concurrency (the progress
  bar fraction climbs smoothly; verified live on a cold build of a large repo).
- `index-builder.test.ts` updated: existing tests pass + a case asserting all changed entries are
  fetched and `onProgress` reaches `(total, total)` under the pooled path.
- A cold rebuild of a large repo (e.g. 23-street, 866 files) completes in well under a minute.
- This todo file is moved to `.planning/todos/done/`.

## Tags

`perf` `wikilink` `phase-19` `worker-pool` `v2.x`
