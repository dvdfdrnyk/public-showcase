# Phase 17: PC-03 Inbox Foundation - Context

**Drafted:** 2026-05-26
**Status:** PRE-FILL from V2-SCOPING-REGISTRY.md (C-21..C-25, C-32..C-37, OQ-07, OQ-11, OQ-13). Compressed `/gsd:discuss-phase` to follow — 4-6 open decisions surface to operator for confirmation before lock.
**Depends on:** Phase 10 (OAuth + AuditLog + withFreshToken), Phase 11 (RepoCache + If-Modified-Since pattern + `.team-sync.yml` conventions), Phase 12 (CodeMirror 6 + commitAndPush + 3-way merge + pullAndMerge)

---

<domain>

## Phase Boundary

Phase 17 adds the **first PC-03 layer**: per-project structured Inbox using GitHub Issues as the task-state store, plus markdown context files committed alongside Issues in the linked repo. Cross-project "My Inbox" aggregates assigned Issues across all the user's linked repos via the GitHub Search API. The inbox is **additive to v1 Phase 5 notifications** — it does not replace them; both surfaces continue to work in parallel.

The phase also lands the **inbox-item schema with three-tier estimate fields** (`manual` / `claude_assistant` / `claude_centric`) schema-day-1 so v2.2.X AI auto-estimation lands without future migration. Sub-issues use GitHub's native parent/child relationship; rollup logic auto-sums children into parent with visible override state.

**In scope:**

- Project-scoped Inbox panel (new UI surface on every linked-repo Project page): list open Issues, status badges (open / closed), assignee avatars, priority labels, created/updated timestamps
- "Create Issue" CTA inside team-sync: title + body (CodeMirror 6 inline editor) + labels + assignees + linked `context_files`; writes via the App identity (Phase 12 `commitAndPush` for context files; Issues API for the Issue itself)
- "My Inbox" route (`/inbox` or similar): cross-project aggregation via `GET /search/issues?q=is:open+is:issue+assignee:@me`; 5-min in-process cache; separate search-API rate limit (30/min)
- Inbox-item-detail view: full Issue body rendered (with wikilink awareness coming in Phase 19); linked `context_files` rendered as a sidebar with quick-open into CodeMirror; @-mention support
- `context_files` frontmatter convention on Issues: stored in Issue body as YAML frontmatter (`---\ncontext_files: [docs/feature-x-primer.md, docs/feature-x-data.md]\n---`); v2.1.3 PC-06 adds wikilink syntax support (path-or-wikilink resolves at render)
- `estimated_time` schema: `{ manual: { value | low, high, unit }, claude_assistant: null, claude_centric: null, actual_time: null }`; units = `hours | days | weeks | months` only (no minutes, no years per OQ-11 / C-37)
- Sub-issue rollup: parent's `estimated_time.manual` auto-computes as sum-of-children (range arithmetic: `low_sum + high_sum`); user can manually pin parent (override sum); UI badge surfaces "auto-summed" vs "manual override" state
- Actual-time capture on close: optional, soft default = `time_since_creation` pre-fill (user adjusts or accepts; doesn't block closure)
- Inbox notifications: per-user poll `GET /notifications` ~5-10min cache + `If-Modified-Since` 304s (no rate-limit cost); surface as in-app notification dot + dropdown
- Permission model: GitHub default repo permissions (write = inbox-write); per-project override toggle in project settings (`Project.inbox_permission_mode: 'github_default' | 'project_lead_only' | 'rbac'`); v2.1.1 ships `github_default` only, override modes are scaffolded (UI hidden until needed)
- AuditLog enum extension: new actions for inbox-create, inbox-update, inbox-close, inbox-reopen, context-file-attach, context-file-detach (count TBD at plan-phase; estimate +6)
- Manual UAT runbook (`17-VERIFICATION.md`, `autonomous: false`): scenarios cover create-issue, list-render, search-aggregate, context-file-attach, sub-issue-rollup, override-pin, notification-poll, permission-override-toggle

**Out of scope (Phase 17 specifically):**

- AI auto-estimation populating `claude_assistant` / `claude_centric` fields — v2.2.1 trigger (C-33 + C-36); fields stay null
- AI-assisted context-file generation from task prompt (Option 4 deferred) — v2.X trigger after ANTHROPIC_API_KEY restored (C-25)
- "Time Saved with Claude" derived metric — depends on AI auto-estimation (v2.2.X+) and Anthropic API setup (C-36)
- Webhook-based notifications — v2.2.X trigger to eliminate polling cost (C-23)
- Wikilink syntax in `context_files` (`[[task-a-primer]]`) — v2.1.3 PC-06 adds; v2.1.1 ships path-list-only (C-43)
- Inbox-item-detail Backlinks panel ("which other Issues reference this") — Phase 19 (PC-06) pairs the index with the panel
- Sub-issue depth limits / cycle detection — flat-or-2-level only; arbitrary depth deferred unless GitHub native supports it
- Inbox bulk actions (multi-select close, multi-assign) — v2.2.X polish trigger
- Saved-search / smart-filter UI for cross-project My Inbox — v2.2.X
- Inbox-only mobile responsive treatment — inherits v1-era mobile-overhaul todo (`2026-03-16-mobile-responsiveness-overhaul.md`)
- `claude_assistant` / `claude_centric` field UI surfaces — fields exist in schema but UI hidden until v2.2.X
- Inbox view for non-GitHub-linked v1 projects — only linked v2 projects show the panel
- Replacement of v1 Phase 5 notifications system — additive, parallel surface; v1 stays as-is

</domain>

<decisions>

## Implementation Decisions

### Inbox-item storage layer (Area #1)

**🔒 LOCKED — GitHub Issues as task state store** (PC-03 scoping decision, C-21):
- Source of truth for inbox-item state = GitHub Issues on the linked repo
- team-sync Mongo: optional read-cache layer only (similar to RepoCache pattern)
- No team-sync-canonical inbox-item collection — Issues IS the schema
- @-mentions via GitHub native (assignees + body `@username`)
- Closure = Issue close on GitHub; state syncs back to team-sync via polling + on-page-view refresh

**Rationale:** PC-03 explicitly chose GitHub Issues + GitHub @-mentions over a team-sync-native model so we get free GitHub-native primitives (notifications, mentions, assignment, labels, projects-v2 boards, etc.) without re-implementing them.

**Implication:** Estimate fields + `context_files` go in Issue body frontmatter (parsed YAML), NOT a separate Mongo collection. Issues body is the schema carrier.

### Cross-project My Inbox query (Area #2)

**🔒 LOCKED — GitHub Search API** (C-24 resolution):
- Endpoint: `GET /search/issues?q=is:open+is:issue+assignee:@me`
- Single call returns all assignee-matching Issues across user's accessible repos
- Cache: 5-min default TTL, in-process
- Separate rate limit: 30/min authenticated (vs 5000/hr main)
- Re-evaluate caching if user has access to 50+ repos (pagination concerns)

**Open at plan-phase:** Search-API pagination handling above 30 results; cache invalidation strategy on Issue create/close (push-invalidate vs TTL-only).

### Notification polling (Area #3)

**🔒 LOCKED — Polling with cache + If-Modified-Since** (C-23 resolution):
- Endpoint: `GET /notifications`
- Cadence: 5-10min per active user (open page-view)
- Cache: in-process or RepoCache-shaped
- `If-Modified-Since` headers — 304s don't count against rate limit
- Math: ~120 calls/hour at 10 users (well under 5000/hr limit)
- Webhook migration deferred to v2.2.X (eliminates polling entirely)

**Open at plan-phase:** Whether polling fires only on inbox page-view or background-continuous; how to surface notification badge (header dot vs sidebar count).

### Estimate field schema (Area #4)

**🔒 LOCKED — Three-tier with range arithmetic from schema-day-1** (C-32 + C-33 + OQ-11):
```yaml
estimated_time:
  manual:
    value: 4         # point estimate
    # OR
    low: 2           # range estimate
    high: 6
    unit: hours      # hours | days | weeks | months (no minutes, no years)
  claude_assistant: null   # populated v2.2.1 (AI auto-estimation)
  claude_centric: null     # populated v2.2.1 (AI auto-estimation)
actual_time:
  value: 3.5
  unit: hours
```

**Rationale (locked-via-scoping):**
- Day-1 three-tier schema = zero migration when AI lands in v2.2.X
- Point-or-range = same UX as user mental model
- Units excluded: minutes (too granular for sane planning), years (out-of-scope for tactical work)

### Subtask rollup (Area #5)

**🔒 LOCKED — Auto-sum-with-override** (C-34):
- Parent `estimated_time.manual` defaults to sum-of-children (range arithmetic)
- User can manually pin parent (override sum)
- UI surfaces override state explicitly (badge: "auto-summed" / "manually pinned")
- Pin breaks when child set changes? **OPEN** — needs UX decision at plan-phase

### Actual-time-on-close capture (Area #6)

**🔒 LOCKED — Optional + soft default** (OQ-13):
- On Issue close: pre-fill `actual_time` field with `now - created_at` as suggested value
- User adjusts or accepts; doesn't block closure
- Empty value allowed (skip via close-without-time)

### Permission model (Area #7)

**🔒 LOCKED — Hybrid GitHub-default + per-project override** (OQ-07):
- v2.1.1 default: GitHub default repo permissions (write access = inbox-write)
- Schema includes `Project.inbox_permission_mode: 'github_default' | 'project_lead_only' | 'rbac'`
- UI for override modes deferred (`'project_lead_only'` + `'rbac'` modes scaffolded but UI hidden until needed)
- v2.1.1 only exposes `'github_default'` — override toggle appears as future-state when one of the 4 users requests it

### Editor surface (Area #8)

**🔒 LOCKED — CodeMirror 6** (C-22 resolution):
- Reuse the Phase 12 CodeMirror 6 substrate
- Issues body + `context_files` markdown both edit via the same primitive
- v2.2.X trigger: swap to Monaco if CodeMirror found too simple / unintuitive / poorly received

### `context_files` field location (Area #9)

**🔒 LOCKED 2026-05-26 — Path A: Issue body frontmatter (YAML at top of Issue body):**
```markdown
---
context_files:
  - docs/feature-x-primer.md
  - docs/feature-x-data.md
estimated_time:
  manual: { value: 4, unit: hours }
---

# Feature X — what we want

body text here…
```

**Rationale:** Issue IS the schema carrier (matches "GitHub Issues as task state" + PC-03's "git-tracked context" framing). No drift between Mongo and GitHub. Hand-editable on github.com if user has GH access. Aligns with existing `.team-sync.yml` convention pattern.

**Implication:** team-sync writes frontmatter on Issue create/update via GitHub Issues API; parses on read. Body parsing reuses `gray-matter` or similar lib already in repo (verify at plan-phase).

### Sub-issue depth (Area #10)

**🔒 LOCKED 2026-05-26 — Start with 2 levels (Path B); arbitrary-depth flagged as future upgrade trigger:**

- v2.1.1 ships: parent → children → grandchildren rollup; cap at depth 2
- Covers ~95% of real task hierarchies without arbitrary-depth complexity
- **Triggered todo to file:** when users deem arbitrary-depth necessary, upgrade to Path C with cycle detection. File trigger: "user requests sub-issue depth >2"

### Inbox surface in UI (Area #11)

**🔒 LOCKED 2026-05-26 — Path A: New tab on Project detail page, PLUS new cross-cutting Table-of-Contents navigator (Area #14, below):**

- Inbox sits as a sibling tab: `Overview | Repo | Threads | Inbox | Activity`
- Matches v1 navigation pattern (Threads is already a tab)
- See Area #14 for the cross-cutting Table-of-Contents navigation addition that applies to ALL Project detail sections (not just Inbox)

### My Inbox cross-project navigation (Area #12)

**🔒 LOCKED 2026-05-26 — Merge into existing `/inbox` route (v1 surface already exists at `code/src/app/inbox/page.tsx`):**

The current v1 `/inbox` page (renders v1 Phase 5 notifications) gets expanded to ALSO surface cross-project PC-03 My Inbox items (assigned GitHub Issues). One unified inbox surface — users get both v1 notifications + v2 GitHub-Issues-based assignments in a single view.

**Implementation:**
- Existing `/inbox` route stays the same
- New section on the page (above or below v1 notifications, TBD plan-phase): "Issues assigned to me"
- Top nav doesn't get a new top-level entry — `/inbox` already linkable from the existing nav
- Visual treatment: cleanly distinguish v1-notification rows from v2-Issue rows (different icons / source labels)

**Rationale:** Users think of "inbox" as one thing. Splitting v1 notifications and v2 GitHub Issues into separate surfaces would create cognitive load + force users to check two places.

**Implication:** Phase 17 modifies the existing `/inbox` page rather than creating a new route. v1 notification system stays intact (additive merge, not replacement, per PC-03 framing).

### Cross-cutting addition — Table-of-Contents navigation (Area #14)

**🔒 LOCKED 2026-05-26 — Project detail page gets a TOC-style navigator (operator addition during discuss-phase):**

Add a Table-of-Contents-style navigation sidebar/menu to the Project detail page so users can quickly jump between sections (Overview / Repo / Threads / Inbox / Activity / any future sections) without scrolling through the full page.

**Scope NOT pinned to Phase 17 alone** — this is a cross-cutting UX addition that benefits all Project detail sections. Plan-phase decides:
- Sidebar (sticky left) vs. floating dropdown vs. top-pinned nav strip
- Scroll-spy active-section highlighting (yes/no)
- Mobile treatment (collapsed dropdown? bottom sheet? hidden?)

**Why surfaced now (vs. own phase):** The Inbox tab adds a 4th major section to Project detail. Scrolling-only navigation will get worse with each PC-04/05/06 addition. Better to land the TOC primitive in Phase 17 alongside the new tab so future phases just slot in.

### Deferred-vs-now scope boundary (Area #13)

**🔒 LOCKED 2026-05-26 — Use recommended scope (no override during discuss-phase):**

| Feature | Phase | Rationale |
|---|---|---|
| Create / list / close Issues from team-sync | **17 must-ship** | Core inbox flow |
| Cross-project My Inbox via Search API (merged into `/inbox`) | **17 must-ship** | C-24 explicit scope |
| Context-file attach + CodeMirror edit | **17 must-ship** | Core PC-03 framing |
| Sub-issue parent/child rollup (2-level) | **17 must-ship** | C-34 explicit scope |
| Three-tier estimate schema | **17 must-ship** | C-33 explicit scope |
| Actual-time-on-close capture | **17 must-ship** | OQ-13 explicit scope |
| Notification polling | **17 must-ship** | C-23 explicit scope |
| Table-of-Contents Project detail nav | **17 must-ship** | Operator addition Area #14 |
| Permission override modes (`project_lead_only` / `rbac`) | **Defer to v2.2.X** | OQ-07 schema scaffolded; UI hidden |
| `@mention` autocomplete in CodeMirror | **17 if cheap, defer otherwise** | UX polish — plan-phase decides |
| Saved-search / smart-filter UI | **Defer to v2.2.X** | Future polish |
| Bulk multi-select actions | **Defer to v2.2.X** | Future polish |
| Inbox-only mobile responsive treatment | **Defer (inherits v1 mobile-overhaul todo)** | Cross-cutting |
| Arbitrary sub-issue depth (>2) | **Triggered upgrade** | File on user-requested |

</decisions>

<plan_blockers>

## Plan-Phase Blockers — RESOLVED 2026-05-26

All 5 compressed-discuss-phase decisions locked:

1. ✅ `context_files` field location (Area #9) — Path A: Issue body frontmatter
2. ✅ Sub-issue depth (Area #10) — Path B: 2-level rollup in v2.1.1; Path C deferred to triggered upgrade
3. ✅ Inbox UI surface (Area #11) — Path A: new tab on Project detail
4. ✅ My Inbox cross-project nav (Area #12) — Merge into existing `/inbox` route (v1 surface)
5. ✅ Deferred-vs-now scope boundary (Area #13) — Recommended scope locked
6. ✅ Cross-cutting addition (Area #14) — Table-of-Contents Project detail navigator (operator addition)

Areas 1-8 LOCKED from V2-SCOPING-REGISTRY (no re-discussion).

**Status:** Ready for `/gsd:plan-phase 17`.

</plan_blockers>

<deferred_for_followup>

## Deferred for Phase 17.5 / v2.2.X follow-up todos

To be filed as triggered todos after Phase 17 ships:

- Permission override modes (`project_lead_only` / `rbac`) — UI implementation when first user requests
- Saved searches / smart filters on My Inbox
- Bulk multi-select actions on inbox list
- Webhook migration replacing notification polling (C-23 v2.2.X trigger)
- AI auto-estimation populating `claude_assistant` / `claude_centric` fields (v2.2.1)
- AI-assisted context-file generation from prompt (C-25, gated on ANTHROPIC_API_KEY)
- "Time Saved with Claude" derived metric (C-36, gated on AI auto-estimation + actual-time tracking)
- Backlinks panel on inbox-item-detail (Phase 19 PC-06 pairs the index with the panel)
- Wikilink syntax in `context_files` (Phase 19 PC-06)

</deferred_for_followup>

---

## References

- V2-SCOPING-REGISTRY.md: C-21 (PC-01 dep), C-22 (editor surface), C-23 (polling), C-24 (search API), C-25 (AI deferred), C-28 (PC-04 cross-ref), C-32 (estimate UX), C-33 (estimate schema), C-34 (subtask rollup), C-36 (Time-Saved metric), C-37 (units), C-43 (wikilink interop)
- V2-SCOPING-REGISTRY.md: OQ-07 (permissions), OQ-11 (units), OQ-13 (actual-time)
- REQUIREMENTS.md: INBOX-01..INBOX-09 (added 2026-05-26)
- ROADMAP.md: Phase 17 entry (v2.1.1, depends on Phases 10/11/12)
- Phase 11 patterns: RepoCache TTL, If-Modified-Since, BroadcastChannel
- Phase 12 patterns: commitAndPush, pullAndMerge, AuditLog enum extension, CodeMirror 6 substrate
