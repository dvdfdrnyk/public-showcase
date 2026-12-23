# Phase 7: CRON Jobs & Automation — Context

**Gathered:** 2026-03-18
**Status:** Ready for research

<domain>
## Phase Boundary

The system runs three scheduled jobs without any manual intervention: (1) a nightly auto-detect job that scans `auto` and `hybrid` projects for file changes, generates AI-written synopses via the Anthropic API, creates auto-threads, and upserts activity logs; (2) a morning digest job that compiles yesterday's threads across each user's followed projects and delivers a `digest_ready` notification (with opt-in email); (3) a midnight reset job that clears all `working_on_today` arrays so each day starts fresh.

All three jobs are plain async functions in `src/jobs/` registered by a `node-cron` scheduler in a custom `server.ts`. Job logic has zero dependency on the scheduler — swapping to EventBridge + Lambda in production is a caller-layer change only.

</domain>

<decisions>
## Implementation Decisions

### File Change Detection — Git paths (`type: "git"`)
- **MVP**: Run `git log --since="1 day ago" --stat` on the local repo path. Zero dependencies, works offline, requires no API token.
- **Future expansion**: GitHub API fallback (fetch commits via `GET /repos/:owner/:repo/commits?since=...`) is explicitly noted for when the app moves to non-local hosting. The detection function should accept a strategy parameter so the fallback can be wired in without rewriting job logic.
- Per-commit author is extracted from `git log` output and mapped to an `account_id` via email or name match against the `accounts` collection.

### File Change Detection — Local paths (`type: "local"`)
- Snapshot storage: **MongoDB `_snapshots` collection**. Each document stores `{ project_id, path, files: [{ path, mtime, size }], snapshot_date }`.
- Compare current filesystem state (file listing + mtimes) against the previous day's snapshot document.
- After comparison, upsert the snapshot document for today. No files written to disk — consistent with the MongoDB-only data layer.

### Multi-path threads
- When a project has multiple `paths[]` entries, **all path changes are merged into one combined thread per project per day**. No separate thread per path.
- All contributing paths' file changes are concatenated into a single `file_changes[]` array passed to the Anthropic API for synopsis generation.

### Anthropic API failure handling
- If the Anthropic API call fails or times out, the auto-thread is **still created** with a fallback synopsis: `"Auto-generated — synopsis unavailable."` and a flag `synopsis_fallback: true` on the thread document.
- On the thread card/modal, placeholder threads show a **"Retry synopsis generation"** button (visible only on threads where `synopsis_fallback: true`).
- The retry button calls a new API route (`POST /api/updates/:threadId/regenerate-synopsis`) which re-calls the Anthropic API and replaces the placeholder.
- **Rate limit**: the retry is debounced to once every 30 seconds per thread (enforced server-side via a `last_synopsis_attempt_at` timestamp on the thread document; return 429 if called too soon).

### Digest scope
- Digest compiles threads for projects in each user's **`followed_projects`** array — consistent with how every other notification works. The spec's reference to `active_projects` is superseded by this decision.
- A user with no followed projects receives no digest notification that day.

### Digest schedule
- **Single fixed daily run** — one CRON fires at a configured time and processes all users at once.
- Schedule is configurable via **`CRON_DIGEST_TIME`** env var (format: `HH:MM` 24hr, e.g. `09:00`). Default: `09:00`.
- The `/digest` page displays when the digest last ran and what time it is configured to run next.

### Digest delivery
- **In-app**: Creates a `digest_ready` notification in each user's inbox.
- **Email (opt-in)**: If a user has `notification_preferences.channels` containing `"email"` and an email address on their account, send a plain-text/HTML email via Nodemailer. `EMAIL_FROM` and `SMTP_*` env vars control the transport.
- Email and in-app are both delivered in the same job run — not separate jobs.
- Slack delivery remains deferred (Phase 5 decision stands).

### Digest notification preview
- Body preview in the inbox: **`"X projects had activity yesterday — Y new threads."`**
- `action_url` on the notification points to `/digest`.

### Auto-detect schedule
- Configurable via **`CRON_AUTO_DETECT_TIME`** env var (format: `HH:MM` 24hr). Default: `23:00` (11 PM).
- Chosen default gives a full work day's commits and a 1hr buffer before the midnight reset.

### Midnight reset schedule
- Runs at `00:00` local time. **Not configurable** — midnight reset needs to be midnight.
- Resets `working_on_today: []` on all account documents in a single `updateMany` call.
- CRON-06 is met by this implementation.

### progress-report-guide.md
- Claude authors the full guide; user will tweak after seeing the output. The guide lives in the project root and is loaded fresh from disk on every auto-detect run (`fs.readFileSync`).
- **Tone**: Concise and accessible. Explains what changed and **why it matters / how it fits into the larger system**. Avoids technical jargon unless essential (and if used, briefly clarifies it in plain language). Non-technical teammates should be able to understand every synopsis.
- **Format**: Markdown, structured with per-contributor sections:
  ```markdown
  ## Alice's Changes
  [what Alice changed and why it matters]

  ## Bob's Changes
  [what Bob changed and why it matters]
  ```
- If only one contributor, no section heading — just the synopsis as a paragraph.
- Length: 1–3 sentences per contributor section. Total synopsis should stay under ~200 words.
- The guide instructs the AI to infer context from file names and diff stats, not invent facts not present in the change list.

### Claude's Discretion
- Exact `_snapshots` collection Mongoose schema shape
- Retry button placement in the thread modal/card UI
- Email HTML template design for digest delivery
- Exact error logging strategy for failed Anthropic API calls
- Nodemailer transport config details (host, port, secure flag)

</decisions>

<specifics>
## Specific Ideas

- `synopsis_fallback: true` flag on the thread document — used by the UI to conditionally show the "Retry" button; cleared when a successful synopsis is written
- `last_synopsis_attempt_at` timestamp on the thread — server-side rate limit enforcement for the retry route (return 429 with `Retry-After` header if < 30 seconds since last attempt)
- `CRON_AUTO_DETECT_TIME` and `CRON_DIGEST_TIME` env vars — both shown in `.env.example` with defaults commented in
- `/digest` page: shows last-ran timestamp + next scheduled run time (derived from `CRON_DIGEST_TIME`)
- GitHub API git detection: noted for future, not implemented in Phase 7 — add a `// TODO: Phase 7 future — GitHub API fallback` comment in auto-detect.ts

</specifics>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### CRON job specs
- `TEAM-SYNC.md` §8 — Full spec for all three jobs (auto-detect §8.1, digest §8.2, reset §8.3)
- `TEAM-SYNC.md` §14 — `progress-report-guide.md` spec and format requirements
- `TEAM-SYNC.md` §5.4 — Auto-detect process narrative

### Scheduler integration
- the "hosting cron" memory note — node-cron MVP strategy, server.ts registration rule, AWS migration plan
- **Rule**: Register cron jobs in `server.ts` only — never inside Next.js app layer to avoid hot-reload duplicates

### Existing lib functions Phase 7 must call
- `code/src/lib/recordManualActivity.ts` → `recalculateIntensity()` called after each auto-thread upsert (CRON-03)
- `code/src/lib/notifications.ts` → `triggerAutoThreadCreatedNotifications()` called after each auto-thread creation (NOTF-09)
- `code/src/lib/notifications.ts` → `createNotification()` called for each `digest_ready` notification (CRON-05)

### Data schemas
- `TEAM-SYNC.md` §3.3 — `updates` (threads) collection schema; note `source: "auto"` and `authorship.origin: "auto"` are required and immutable on auto-threads
- `TEAM-SYNC.md` §3.4 — `activity_logs` schema and `recalculateIntensity()` implementation
- `TEAM-SYNC.md` §3.6 — `notifications` schema and `digest_ready` type spec
- `code/src/models/` — All existing Mongoose models; Phase 7 may need to add `synopsis_fallback` field to Update model and `_snapshots` model

### Requirements
- `.planning/REQUIREMENTS.md` CRON-01 through CRON-06, NOTF-09

### API contracts
- `TEAM-SYNC.md` §4 — Existing API routes; `POST /api/updates/:threadId/regenerate-synopsis` is **new** and must be added

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `recalculateIntensity()` — already implemented in Phase 4; import and call after each auto-thread activity upsert
- `triggerAutoThreadCreatedNotifications()` — already exported from Phase 5's `lib/notifications.ts`; call after each auto-thread insert
- `createNotification()` — already implemented; use for `digest_ready` notifications
- `recordManualActivity()` — review to understand the upsert pattern; auto-detect uses a similar but separate upsert (file-change counts, not manual_updates_count)
- `withAuth` middleware — **not used** in CRON jobs (they run server-side, not via HTTP); jobs connect to MongoDB directly via `connectDB()`
- `Update` (thread) Mongoose model — needs `synopsis_fallback: Boolean` and `last_synopsis_attempt_at: Date` fields added for the retry feature

### Established Patterns
- `connectDB()` called at the top of every lib function — CRON jobs follow the same pattern
- `$setOnInsert` in `recordManualActivity()` for activity log upserts — follow same pattern in auto-detect's activity upsert
- Dynamic Tailwind colors use inline `style=` not dynamic class strings — relevant if any Phase 7 UI touches exist (retry button)
- `withAuth` route wrapper — used in `POST /api/updates/:threadId/regenerate-synopsis` (this IS an HTTP route, unlike the jobs themselves)

### Integration Points
- `server.ts` (to be created) — registers all three node-cron jobs; imports `runAutoDetect`, `runMorningDigest`, `runResetToday` from `src/jobs/`
- `Update` model — add `synopsis_fallback` + `last_synopsis_attempt_at` fields
- `_snapshots` — new Mongoose model and collection for local-path filesystem snapshots
- `POST /api/updates/:threadId/regenerate-synopsis` — new HTTP route for manual synopsis retry (uses `withAuth`; enforces 30-second server-side rate limit via `last_synopsis_attempt_at`)
- `.env.example` — add `CRON_AUTO_DETECT_TIME`, `CRON_DIGEST_TIME`, `ANTHROPIC_API_KEY`, `EMAIL_FROM`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`

</code_context>

<deferred>
## Deferred Ideas

- **GitHub API git detection** — noted for production/AWS phase; MVP uses local `git log` only. Add `// TODO` comment in auto-detect.ts.
- **Per-user digest_time** — staggered delivery respecting each user's `digest_time` preference; deferred in favor of a single fixed run for MVP
- **Slack digest delivery** — `channels: ["slack"]` is configurable in settings but sending logic deferred beyond Phase 7
- **SMS/push notifications** — out of scope for v1
- **Contributor reply prompt** — spec §8.1 step 9 mentions optionally notifying contributors to add a reply; deferred (not in CRON requirements)

</deferred>

---

*Phase: 07-cron-jobs-automation*
*Context gathered: 2026-03-18*
