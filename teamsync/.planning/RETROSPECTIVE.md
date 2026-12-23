# Project Retrospective

*A living document updated after each milestone. Lessons feed forward into future planning.*

## Milestone: v1.0 — milestone

**Shipped:** 2026-05-21
**Phases:** 9 | **Plans:** 78 | **Tasks:** 114 | **LOC:** ~20,354 TypeScript
**Timeline:** 2026-03-12 → 2026-05-21 (~70 days)
**Requirements:** 60/61 v1 requirements shipped (98%)

### What Was Built

- **Multi-user team productivity app** with project directory, tags, today-tracking, threads + replies, GridFS images, markdown rendering, heartbeat graphs, sparklines, notification inbox (12 event types), morning digest, CRON auto-detect with Anthropic synopsis fallback, JWT auth with self-registration + host approval + status gating + token denylist, multi-stage Docker build, PWA with offline fallback, and one-command Docker Compose self-hosting
- **Phase 9 added mid-milestone** (Self-hosting: Docker Compose + PWA, 5 plans) — direct response to user need for non-Vercel deployment
- **Phase 6 mid-course correction** — original "simple shared token" auth abandoned; replaced with full JWT cookies + multi-user system after discovering single-user limitation when serving multiple team members on same network

### What Worked

- **TDD Wave 0 stub pattern with `it.todo()`** — Vitest skips named todos rather than vacuously passing; surfaces RED → GREEN progression cleanly. Established in Phase 1, used in every subsequent phase
- **Shared lib functions enforce invariants** — `recordManualActivity()`, `addTagToProject()`, `createNotification()`, `withAuth()` HOF — callers can't bypass canonical behaviors. Pattern caught multiple regressions
- **MongoMemoryServer for integration tests** — real Mongoose queries, no mocks. The deferred-tag-API bug (synchronous handlers + diff-and-apply on submit) would have been mockable-away if tests hadn't hit real Mongoose
- **`recordManualActivity()` vs `recalculateIntensity()` scope split** — Phase 4 scope boundary enforced at code level via JSDoc comments. Prevented scope creep across plans
- **Distilled "Key Decisions" table in STATE.md** (~50 entries by milestone end) — each new pattern decision documented in real-time. Future me knows why `attachment:` protocol pre-resolves before rehype-sanitize, why pin uses `timestamps:false`, why Account.pinned_projects omits default:[]
- **Phase verification gates with human-in-the-loop checkpoints** — caught 5/10 Phase 3 (THRD) gaps and 6 Phase 5 (notification) gaps before declaring complete
- **GSD framework's atomic commit + plan-by-plan execution** — `feat(02-03)` style commits made bisecting trivial; 392 commits total but each one ships a coherent unit

### What Was Inefficient

- **Mid-milestone scope additions** (Phase 9 self-hosting, Phase 6 auth overhaul) — both were correct calls, but if discovered earlier would have informed PROJECT.md scoping. Heuristic: surface assumptions about deployment + multi-user-ness BEFORE Phase 1
- **Stale state files lingered** — 3 debug sessions, 1 UAT marker, 2 verification artifacts all marked `human_needed` / `diagnosed` long after the underlying issues shipped. `audit-open` at milestone close caught them. Heuristic: when fixing a debug session, also archive the session file
- **ACTV-05 requirement marker not flipped** despite the functionality landing in CRON auto-detect — the requirement-tracking discipline drifted during the v2 scoping arc. Heuristic: tick REQ-IDs at the same commit as the implementation, not retroactively
- **Tailwind v4 dynamic class strings** — multiple cases (avatar colors, line-clamp) where Tailwind purge stripped runtime-computed classes. Pattern decision: always inline-style for runtime-computed CSS; reserve class strings for compile-time-known values
- **Hydration mismatches** — localStorage view mode flash, paginated thread visibility — required the two-phase SSR pattern (`useState('grid')` + `useEffect` post-mount). Should be the default approach for ANY localStorage-driven UI state from now on
- **77 plan-level SUMMARY.md files crammed into milestone accomplishments dump** — `gsd-tools milestone complete` extracts raw one-liners and concatenates them. Useful as historical reference but not the 4-6 milestone-level summary the workflow envisioned. Workflow accepts manual distillation step; documented this in milestone notes
- **`--dry-run` flag silently ignored by `gsd-tools milestone complete`** — wrote real files when previewing. Did not corrupt archives but lost STATE.md stacked frontmatter history (recovered from commit 325dd30). Heuristic for v2.X: always commit immediately before running any `milestone` CLI command

### Patterns Established

- **Wave 0 TDD stubs** — `it.todo()` files before any implementation; turn green as plans execute
- **Two-phase SSR for localStorage state** — `useState('default')` then `useEffect` reads localStorage post-mount, server + client both start with default to avoid hydration mismatch
- **Inline style for runtime CSS, Tailwind class for compile-time CSS** — always inline `style={{ backgroundColor: hex }}` for dynamic values
- **Soft delete > hard delete** for threads/replies; hard delete only when explicitly authorized (DeleteProjectModal)
- **Shared lib functions are mandatory invariant enforcers** — never call collection.insertOne / collection.updateOne directly; always go through `recordManualActivity()`, `addTagToProject()`, `createNotification()`
- **fire-and-forget try/catch for notification side effects** — POST routes that create notifications never block on notification creation failures
- **Dot-notation `$set` for partial updates** — never replace entire subdocuments when only some fields should change; `authorship.origin` is immutable specifically because raw `updateOne()` bypasses Mongoose `immutable: true`
- **Plan files batch into atomic steps; present one step at a time** — established via user feedback; flowed through all subsequent execute-phase invocations
- **Verification gates with human checkpoint per phase** — `04-VERIFICATION.md`, `05-VERIFICATION.md` etc. capture gaps before declaring phase complete

### Key Lessons

1. **Re-verify framework assumptions when migrating major versions** — Tailwind v4 dropped `tailwind.config.ts`; Next.js 16 bundles Tailwind v4 differently than Next.js 15. Cost: 2 redundant config attempts in Phase 1
2. **Multi-user is a Phase-1 question, not a Phase-6 question** — single-user mode hidden assumption in env-token auth design caused full Phase 6 rewrite
3. **Self-hosting requirements surface late** — by Phase 8, user requested Docker Compose. Should have asked "deployment model?" in initial PROJECT.md
4. **Workflow CLI flags don't always behave as documented** — `--dry-run` was a no-op. Always verify with `git status` before assuming a CLI command was preview-only
5. **Stacked STATE.md frontmatter is fragile** — `gsd-tools milestone complete` rewrote it. Stash important state in dedicated `HANDOFF.json` or `RETROSPECTIVE.md` not in STATE.md frontmatter
6. **Per-plan accomplishment dump ≠ milestone summary** — the auto-generated MILESTONES.md needed manual distillation. Build that distillation expectation into the workflow

### Cost Observations

- Model mix: predominantly Opus 4.6 → 4.7 (1M context) for plan/execute/verify; Sonnet for some discuss/research
- Sessions: ~25 distinct GSD sessions across 70 days (rough — exact count would require transcript audit)
- Notable: GSD framework's parallelization (`/gsd:execute-phase`) cut wall-clock time materially; agents handled 78 plans in ~70 days

---

## Cross-Milestone Trends

### Process Evolution

| Milestone | Sessions | Phases | Key Change |
|-----------|----------|--------|------------|
| v1.0 | ~25 | 9 | First milestone; established Wave 0 TDD, atomic commits, plan-by-plan execution, shared-lib invariant enforcement |

### Cumulative Quality

| Milestone | Tests       | Coverage     | Zero-Dep Additions |
|-----------|-------------|--------------|--------------------|
| v1.0      | ~150 tests across 30+ test files | Not measured (vitest --coverage not run at close) | Several (recordManualActivity, normalizeTagSlug, runBootstrapIfNeeded — all native libs only) |

### Top Lessons (Verified Across Milestones)

1. (Will be filled in once v2.0 ships and we can cross-validate)
