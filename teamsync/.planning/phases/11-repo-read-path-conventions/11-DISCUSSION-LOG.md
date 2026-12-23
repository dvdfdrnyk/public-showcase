# Phase 11: Repo Read Path + Conventions - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in `11-CONTEXT.md` — this log preserves the alternatives considered.

**Date:** 2026-05-21
**Phase:** 11-repo-read-path-conventions
**Areas discussed:** #1 Fetching mechanism + cache schema, #2 Profile preset concrete definitions, #3 .team-sync.yml schema + validation, #4 Page-view refresh blocking behavior

**Areas at Claude's discretion (not discussed):** #5 Convention-deviation telemetry mechanism, #6 Public vs private repo handling

---

## Area #1 — Fetching Mechanism + Cache Schema

**Initial selection (gray-area pick):** Locked the hybrid recommendation — Git Trees API for listings + GitHub Contents API for content; dedicated `RepoCache` MongoDB collection keyed by `{repo_owner, repo_name, path, ref}` with `{sha, content_b64, fetched_at, etag}` value.

**Sub-decision asked:** What happens when GitHub API rate limit is hit (or near-hit)?

| Option | Description | Selected |
|--------|-------------|----------|
| Serve stale cache + persistent banner | On 403 rate-limit OR <100 remaining: all reads fall back to MongoDB cache regardless of TTL; persistent dismissible banner with reset countdown; background scheduler retries after reset. UX continuity preferred. | ✓ |
| Error per-fetch, succeed on cache hits | Each rate-limited fetch returns its specific error to that route; pages with cached data render normally; pages with no cache show per-section error blocks. Per-route debugging easier; messier UX. | |
| Pre-emptive throttle when bucket <20% | Stop serving fresh fetches when <1000 remaining; serve cache for the rest of the hour. Aggressive protection; false-positive risk in normal usage. | |

**User's choice:** Option 1 (serve stale + banner).

**Notes:** Trade-off accepted: users may see stale content during a rate-limit incident in exchange for UX continuity. Backed by AuditLog entry `github_rate_limit_reached` for forensics. Captured in CONTEXT.md D-01..D-04.

---

## Area #2 — Profile Preset Concrete Definitions

**Initial selection (gray-area pick):** Locked the spec — `coding` = `{README.md, docs/, src/, tests/}` → sections `[Overview, Docs, Code, Tests]`; `outreach` = `{README.md, contacts/, interactions/, notes/}` → sections `[Overview, Contacts (grid), Interactions (timeline), Notes (list)]`.

**Sub-decision asked:** Render richness for v2.0 — full custom view components, all-markdown uniform, or strict minimum?

| Option | Description | Selected |
|--------|-------------|----------|
| All sections render as markdown list/file-tree | Uniform rendering everywhere in v2.0; `grid`/`timeline`/`list` modes are informational tags only. Lowest risk; fastest ship. Custom views deferred to v2.1+ trigger. | |
| Custom views per section type in v2.0 (full vision) | Phase 11 ships `ContactsGrid`, `InteractionsTimeline`, `NotesList` actual component implementations. Bigger scope; matches the registry vision. | ✓ |
| Strictest cut: Overview + flat file-list everywhere | Profile presets affect ONLY scaffolding behavior in the migration wizard (Phase 10 D-13); rendering is uniform; profiles become "these are the folder names you should use" conventions. v2.1+ trigger for section-aware rendering. | |

**User's choice:** Option 2 (full custom views) with explicit note: "a visual audit with Claude Design will be completed later to avoid unnecessary work on UI details."

**Notes:** Functional correctness is the v2.0 bar; visual polish deferred to a Claude Design audit wave (likely via `/gsd:ui-phase 11`). Plan-phase researcher and planner should ship working components with minimal default styling — NOT pre-emptively polish layout / color / typography / interaction states. Captured in CONTEXT.md D-05..D-08 + Specifics + Deferred Ideas (Visual / UX polish bucket).

---

## Area #3 — .team-sync.yml Schema + Validation

**Initial selection (gray-area pick):** Locked the schema:
```yaml
schema_version: 1
profile: 'coding' | 'outreach'
sections: [{ name, path, render }]
ignore: [glob]
render_overrides: { ... }
```
Validation: error on unknown TOP-LEVEL keys; warn-and-log unknown nested keys.

**Sub-decision asked:** Behavior when .team-sync.yml is malformed (YAML parse error / schema violation)?

| Option | Description | Selected |
|--------|-------------|----------|
| Fall back to profile default + show error banner | Project renders using Project doc's profile preset; persistent banner with specific error; logs to AuditLog as `team_sync_yml_invalid`. UX continuity. | ✓ |
| Block project page render — require valid yml | Project page shows only error block until file is fixed/removed. Strict enforcement; disruptive to normal usage. | |
| Ignore the override silently | Pretend file doesn't exist; render using profile defaults; no user-facing signal. Errors logged to AuditLog only. Invisible failures. | |

**User's choice:** Option 1 (fall back + banner).

**Notes:** Same UX-continuity preference as Area #1. Schema version forward-compat handled by `schema_version: 1` required field; newer-version files trigger a distinct banner ("Update team-sync to apply"). Captured in CONTEXT.md D-09..D-12.

---

## Area #4 — Page-View Refresh Blocking Behavior

**Initial selection (gray-area pick):** Locked the cache-first render + background-refresh recommendation. Cold cache → skeleton loaders + blocking fetch; warm cache → render-from-cache immediately + background refresh + "Updated" toast on change with user-controlled reload.

**Sub-decision asked:** Multi-tab + stale-content signaling — when one tab detects an update, how do other tabs respond?

| Option | Description | Selected |
|--------|-------------|----------|
| BroadcastChannel: other tabs show same 'Updated' toast | Browser-native BroadcastChannel API; cross-tab toast; each tab independently controls when to reload. Eliminates redundant fetches. Adds "last fetched: 2m ago" footer. | ✓ |
| Each tab fetches independently | Simpler; each tab does its own refresh cycle; more API calls (but 304 responses are free per C-19). | |
| Auto-reload other tabs silently after toast click | BroadcastChannel triggers silent reload across all tabs when active tab user clicks 'Reload'. Aggressive; jumps users mid-scroll. | |

**User's choice:** Option 1 (BroadcastChannel + per-tab user-controlled reload).

**Notes:** Each tab gets the same toast; user explicitly clicks reload in each tab they want fresh. Subtle "last fetched: 2m ago" footer added with hover-for-full-timestamp + source SHA. Captured in CONTEXT.md D-13..D-16.

---

## Claude's Discretion (defaults locked without discussion)

### #5 — Convention-deviation telemetry mechanism
- Reuse Phase 10's AuditLog collection with new action `convention_deviation_observed`
- Schema additions: `deviation_type`, `expected`, `actual` fields
- No new collection; future "phase out .team-sync.yml" work queries AuditLog with this action filter

### #6 — Public vs private repo handling
- v2.0 supports private + private-via-App-install only
- Public repos without App installed → 404 with install link
- Public repo support flagged as v2.1 trigger (requires unauthenticated API path + separate cache scoping)

### Additional Claude discretion captured in CONTEXT.md
- **D-04: File-size cap** — `.md` >1MB truncated with view-on-GitHub link; binary files (outside allowlist) skipped entirely
- **D-08: Profile-section frontmatter spec** for outreach (`contacts/*.md` + `interactions/*.md` use YAML frontmatter; missing/invalid frontmatter → fallback raw render + AuditLog entry)
- **D-19: Deviation banner on first render of newly-linked repo** — one-time-dismissible banner if migration wizard skipped some scaffolded files; "View structure analysis" link goes to per-project structure audit page (page itself = deferred triggered todo)

---

## Deferred Ideas

- **Public repo support** (v2.1 trigger)
- **Multi-repo per project** (C-20 v2.1 trigger)
- **GitHub webhooks for real-time refresh** (C-19/C-23 v2.1 trigger)
- **Read-cache fallback for non-GitHub users** (C-16 v2.1 trigger)
- **Per-project structure audit page** at `/projects/[id]/structure` (referenced in D-19 banner; triggered todo)
- **Convention-deviation absorption tooling** — admin "promote to canonical" mechanism, v2.X CISO review wave (Phase 10 D-14 strategic direction)
- **Visual polish via `/gsd:ui-phase 11`** UI-SPEC.md — Claude Design audit wave (post-execute)

### Folded Todos
- `2026-03-16-support-github-urls-as-project-sources.md` — linked to Phase 11 via `resolves_phase: 11` (from /gsd:new-milestone). This todo's "GitHub URLs as project sources" capability IS Phase 11's main thrust; effectively folded.

### Cross-phase prereqs noted
- **Phase 10:** Phase 11 depends on `github_oauth_token_enc` field on Account + `code/src/lib/encryption.ts` helpers + auth callback (all Phase 10 deliverables); Phase 11 plans cannot start until Phase 10's Plan 01 is shippable
- **Phase 12 forward:** `CodeFileTree.tsx` either scaffolds a placeholder OR Phase 11 introduces CodeMirror 6 read-only mode directly. Researcher decides at plan-phase.
- **AuditLog action enum** in `code/src/models/AuditLog.ts` (created in Phase 10): Phase 11 adds `convention_deviation_observed`, `team_sync_yml_invalid`, `team_sync_yml_unknown_key`, `github_rate_limit_reached`

---

*Phase: 11-repo-read-path-conventions*
*Discussion logged: 2026-05-21*
