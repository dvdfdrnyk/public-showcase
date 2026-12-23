# Phase 7: CRON Jobs & Automation - Research

**Researched:** 2026-03-18
**Domain:** Node.js CRON scheduling, git log parsing, Anthropic SDK, Nodemailer, MongoDB snapshot storage, Next.js custom server
**Confidence:** HIGH

---

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions

**CRON runner:** `node-cron` in custom `server.ts` (NOT inside Next.js app layer)
**Job structure:** Plain async functions in `src/jobs/` — `runAutoDetect()`, `runMorningDigest()`, `runResetToday()`
**Git detection:** `git log --since="1 day ago" --stat` locally; GitHub API noted as future TODO
**Local snapshot storage:** MongoDB `_snapshots` collection
**Multi-path:** One combined thread per project per day
**API failure:** Placeholder thread with `synopsis_fallback: true` + retry button with 30s rate limit via `last_synopsis_attempt_at`
**Digest scope:** `followed_projects` (not `active_projects`)
**Digest schedule:** Single fixed run, configurable via `CRON_DIGEST_TIME` env var (default `09:00`)
**Auto-detect schedule:** Configurable via `CRON_AUTO_DETECT_TIME` env var (default `23:00`)
**Digest delivery:** In-app `digest_ready` notification + opt-in email via Nodemailer
**Reset job:** Implemented, fires at midnight (00:00)
**Synopsis guide:** Claude writes it; accessible/non-jargon tone; per-contributor `## Name's Changes` sections

### Claude's Discretion

- Exact `_snapshots` collection Mongoose schema shape
- Retry button placement in the thread modal/card UI
- Email HTML template design for digest delivery
- Exact error logging strategy for failed Anthropic API calls
- Nodemailer transport config details (host, port, secure flag)

### Deferred Ideas (OUT OF SCOPE)

- **GitHub API git detection** — MVP uses local `git log` only
- **Per-user digest_time** — single fixed run only
- **Slack digest delivery** — sending logic deferred beyond Phase 7
- **SMS/push notifications** — out of scope for v1
- **Contributor reply prompt** — deferred (not in CRON requirements)
</user_constraints>

---

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|-----------------|
| CRON-01 | Nightly auto-detect job scans `auto` and `hybrid` projects for file changes | `git log --since="1 day ago" --name-stat` pattern; `_snapshots` model for local paths |
| CRON-02 | Auto-detect calls Anthropic API to generate synopsis from file changes | `@anthropic-ai/sdk` 0.79.0 `messages.create()` with `system` field; `progress-report-guide.md` as system prompt |
| CRON-03 | Auto-detect inserts auto-thread and upserts `activity_logs` per project per day | Mirrors `recordManualActivity()` pattern; calls `recalculateIntensity()` after upsert |
| CRON-04 | Morning digest job compiles yesterday's threads per project and delivers to subscribed users | `followed_projects` scope; Nodemailer SMTP transport |
| CRON-05 | Digest creates `digest_ready` notification in inbox for each subscribed user | Calls existing `createNotification()` from `lib/notifications.ts` |
| CRON-06 | Optional midnight reset clears all `working_on_today` arrays | `Account.updateMany({}, { $set: { working_on_today: [] } })` |
| NOTF-09 | `auto_thread_created` notifications sent to all project `active_workers` on CRON run | Calls existing `triggerAutoThreadCreatedNotifications()` from `lib/notifications.ts`; function already implemented in Phase 5 |
</phase_requirements>

---

## Summary

Phase 7 assembles three standalone async job functions — auto-detect, digest, and reset — registered by a custom `server.ts` that wraps the Next.js HTTP server. The job logic has zero scheduler dependency; `node-cron` is only the trigger layer in the MVP. All three jobs connect to MongoDB directly via `connectDB()`, exactly as other lib functions do. No `withAuth` middleware is involved in job execution.

The auto-detect job is the most complex: it runs `git log --since="1 day ago" --name-stat` on each `type: "git"` path, compares `fs.stat()` results against a `_snapshots` document for each `type: "local"` path, builds a `file_changes[]` array, calls `@anthropic-ai/sdk` for a synopsis, inserts an Update document, and calls the existing `recalculateIntensity()` and `triggerAutoThreadCreatedNotifications()` functions. If the Anthropic API fails, the thread is still created with `synopsis_fallback: true`.

The existing codebase provides all required integration points: `triggerAutoThreadCreatedNotifications()` is already exported and ready from Phase 5; `recalculateIntensity()` is fully implemented; `Update` and `ActivityLog` schemas are stable, needing only two new fields (`synopsis_fallback`, `last_synopsis_attempt_at`) on `Update`. A new `_snapshots` Mongoose model, a new `POST /api/updates/:threadId/regenerate-synopsis` route, an updated `/digest` page, and `server.ts` are the only new artifacts.

**Primary recommendation:** Build all three job functions as pure async functions first (no scheduler), test them in isolation via `tsx src/jobs/auto-detect.ts` dev invocation, then wire `node-cron` in `server.ts` last. This separation follows the project's established pattern and makes the future AWS Lambda migration a caller-only change.

---

## Standard Stack

### Core

| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| `node-cron` | 4.2.1 | Cron scheduling in custom server | Zero-infrastructure, long-running process, GNU crontab syntax, project-confirmed choice |
| `@anthropic-ai/sdk` | 0.79.0 | Anthropic API calls for synopsis generation | Official SDK, TypeScript-native, handles retries and streaming |
| `nodemailer` | 8.0.2 | SMTP email delivery for digest | Industry standard for Node.js email; no external service required |
| `@types/nodemailer` | 7.0.11 | TypeScript types for nodemailer | Required for type safety |

### Supporting

| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| `tsx` | Already in devDeps (^4.21.0) | Run `server.ts` directly | Dev mode custom server execution |
| `node:child_process` | Built-in | Run `git log` subprocess | Native, no additional dep needed |
| `node:fs` | Built-in | Read `progress-report-guide.md`; stat files for local snapshots | Filesystem access for CRON |
| `node:path` | Built-in | Resolve project paths | Cross-platform path handling |

### Alternatives Considered

| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| `node-cron` 4.x | `cron` package (kelektiv/node-cron) | `cron` has more features (timezone, next-fire-date) but node-cron is the project-locked choice |
| `@anthropic-ai/sdk` | Raw `fetch` to Anthropic API | SDK handles retries, type safety, streaming — no reason to use raw fetch |
| `nodemailer` | SendGrid / Mailgun SDK | External service dependency; nodemailer + own SMTP is self-contained for MVP |

**Installation:**
```bash
npm install node-cron @anthropic-ai/sdk nodemailer
npm install --save-dev @types/nodemailer @types/node-cron
```

---

## Architecture Patterns

### Recommended Project Structure

```
code/
├── server.ts                          # Custom Next.js server — registers node-cron jobs
├── progress-report-guide.md          # AI system prompt for synopsis generation (project root)
└── src/
    ├── jobs/
    │   ├── auto-detect.ts            # export async function runAutoDetect()
    │   ├── digest.ts                 # export async function runMorningDigest()
    │   ├── reset-today-status.ts     # export async function runResetToday()
    │   └── scheduler.ts              # node-cron wiring (MVP only)
    ├── models/
    │   └── Snapshot.ts               # NEW: _snapshots collection Mongoose model
    ├── app/
    │   ├── api/
    │   │   └── updates/
    │   │       └── [threadId]/
    │   │           └── regenerate-synopsis/
    │   │               └── route.ts  # NEW: POST endpoint for retry button
    │   └── digest/
    │       └── page.tsx              # REPLACE: stub → real digest page
    └── lib/
        └── notifications.ts          # ALREADY has triggerAutoThreadCreatedNotifications()
```

### Pattern 1: Custom server.ts wrapping Next.js

`server.ts` must live at the project root (same level as `package.json`), not inside `src/`. The `package.json` start script is changed from `next start` to `tsx server.ts` (dev) and `node server.js` (prod after build). The scheduler is only called once, after `app.prepare()` resolves.

```typescript
// server.ts (project root — code/server.ts)
import { createServer } from 'http';
import { parse } from 'url';
import next from 'next';
import { startScheduler } from './src/jobs/scheduler';

const dev = process.env.NODE_ENV !== 'production';
const app = next({ dev });
const handle = app.getRequestHandler();

app.prepare().then(() => {
  createServer((req, res) => {
    const parsedUrl = parse(req.url!, true);
    handle(req, res, parsedUrl);
  }).listen(3000, () => {
    console.log('Server ready on http://localhost:3000');
    startScheduler();  // Register cron jobs AFTER server is ready
  });
});
```

```typescript
// src/jobs/scheduler.ts
import cron from 'node-cron';
import { runAutoDetect } from './auto-detect';
import { runMorningDigest } from './digest';
import { runResetToday } from './reset-today-status';

export function startScheduler(): void {
  // Convert "HH:MM" env var to cron expression "0 MM HH * * *"
  function timeToCron(hhmm: string): string {
    const [hh, mm] = hhmm.split(':');
    return `0 ${mm} ${hh} * * *`;
  }

  const autoDetectTime = process.env.CRON_AUTO_DETECT_TIME ?? '23:00';
  const digestTime = process.env.CRON_DIGEST_TIME ?? '09:00';

  cron.schedule(timeToCron(autoDetectTime), () => { runAutoDetect().catch(console.error); });
  cron.schedule(timeToCron(digestTime),    () => { runMorningDigest().catch(console.error); });
  cron.schedule('0 0 0 * * *',            () => { runResetToday().catch(console.error); });
}
```

**package.json script changes** required:
```json
{
  "scripts": {
    "dev":   "tsx server.ts",
    "start": "node server.js"
  }
}
```

The build step compiles `server.ts` via `next build` + `tsc server.ts --outDir .` or by using `tsx` in production too. Simplest prod approach: keep `tsx server.ts` for both dev and start given the project is locally hosted.

### Pattern 2: Auto-detect job structure

```typescript
// src/jobs/auto-detect.ts
import { connectDB } from '@/lib/db';
import Project from '@/models/Project';
import { detectGitChanges } from './utils/git-detection';
import { detectLocalChanges } from './utils/local-detection';
import { generateSynopsis } from './utils/synopsis';
import { createAutoThread } from './utils/auto-thread';

export async function runAutoDetect(): Promise<void> {
  await connectDB();
  const today = new Date().toISOString().slice(0, 10);

  const projects = await Project.find({
    status: 'active',
    tracking_mode: { $in: ['auto', 'hybrid'] },
  }).lean();

  for (const project of projects) {
    const allFileChanges = [];

    for (const pathEntry of project.paths) {
      const changes = pathEntry.type === 'git'
        ? await detectGitChanges(pathEntry.path, pathEntry.branch)
        : await detectLocalChanges(project._id.toString(), pathEntry.path);
      allFileChanges.push(...changes);
    }

    if (allFileChanges.length === 0) continue;

    const synopsis = await generateSynopsis(project.title, allFileChanges);
    await createAutoThread(project, today, allFileChanges, synopsis);
  }
}
```

### Pattern 3: git log parsing

**Command** (HIGH confidence — standard git CLI):
```bash
git log --since="1 day ago" --name-status --format="COMMIT:%H|%ae|%an" <branch>
```

**Why `--name-status` not `--stat`:** `--name-status` gives tab-separated `ACTION\tFILEPATH` per line (A/M/D), which is machine-parseable. `--stat` gives human-readable lines with `+/-` counts but harder to parse reliably. For `lines_changed`, a separate `--numstat` pass can be used: `git log --since="1 day ago" --numstat --format=""`.

**Parsing approach:**
```typescript
import { execSync } from 'child_process';

interface RawCommit { hash: string; authorEmail: string; authorName: string; files: string[]; }

function parseGitLog(repoPath: string, branch?: string | null): RawCommit[] {
  const branchArg = branch ?? '';
  const raw = execSync(
    `git -C "${repoPath}" log --since="1 day ago" --name-status --format="COMMIT:%H|%ae|%an" ${branchArg}`,
    { encoding: 'utf-8' }
  );
  // Parse blocks separated by COMMIT: lines
  // Each file line: "A\tsrc/foo.ts", "M\tsrc/bar.ts", "D\tsrc/baz.ts"
}
```

**Author email → account._id mapping:**
```typescript
const accounts = await Account.find({}, { email: 1, name: 1 }).lean();
const emailMap = new Map(accounts.map(a => [a.email.toLowerCase(), a._id]));
// Fallback: name match if email doesn't exist in accounts collection
const contributorId = emailMap.get(authorEmail.toLowerCase()) ?? null;
```

**Important:** `execSync` blocks the event loop. For the nightly batch job this is acceptable. Use `{ encoding: 'utf-8', cwd: repoPath }` rather than `-C flag` as alternative.

### Pattern 4: Local snapshot comparison

The `_snapshots` model stores per-project, per-path file listings with mtimes. On each run: load the previous snapshot, compare to current `fs.readdirSync` + `fs.statSync` walk, write a new snapshot for today.

**Recommended `_snapshots` schema (Claude's Discretion):**
```typescript
// src/models/Snapshot.ts
interface SnapshotFile {
  path: string;       // relative path from project root
  mtime: number;      // ms timestamp — fast integer compare
  size: number;       // bytes — secondary change signal
}

interface SnapshotDocument {
  project_id: ObjectId;
  project_path: string;  // which path entry this snapshot covers
  snapshot_date: string; // YYYY-MM-DD
  files: SnapshotFile[];
  created_at: Date;
}
```

Upsert pattern:
```typescript
await Snapshot.findOneAndReplace(
  { project_id, project_path: pathEntry.path, snapshot_date: today },
  { project_id, project_path: pathEntry.path, snapshot_date: today, files: currentFiles },
  { upsert: true, new: true }
);
```

**File diff algorithm:** Build a Map of `path → { mtime, size }` from both old and new snapshots; iterate new map for added/modified; iterate old map for deletions.

### Pattern 5: Anthropic SDK call

```typescript
// Source: https://github.com/anthropics/anthropic-sdk-typescript
import Anthropic from '@anthropic-ai/sdk';
import fs from 'fs';
import path from 'path';

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

export async function generateSynopsis(
  projectTitle: string,
  fileChanges: FileChange[],
  contributorNames: string[],
): Promise<string | null> {
  const guide = fs.readFileSync(
    path.join(process.cwd(), 'progress-report-guide.md'),
    'utf-8'
  );

  try {
    const response = await client.messages.create({
      model: 'claude-sonnet-4-20250514',
      max_tokens: 500,
      system: guide,
      messages: [{
        role: 'user',
        content: `Generate a progress report synopsis for file changes on project "${projectTitle}":\n\n${JSON.stringify(fileChanges, null, 2)}\n\nContributors: ${contributorNames.join(', ')}`,
      }],
    });

    const block = response.content[0];
    return block.type === 'text' ? block.text : null;
  } catch {
    return null;  // Caller creates fallback thread
  }
}
```

**Response handling:** `response.content` is an array of content blocks. Check `block.type === 'text'` and read `block.text`. The SDK throws on network errors and API errors (4xx/5xx).

**Model name:** `claude-sonnet-4-20250514` — used in TEAM-SYNC.md §14 code sample. This is appropriate for a batch nightly job (not latency-sensitive).

### Pattern 6: Activity log upsert for auto-detect (CRON-03)

Auto-detect uses a different upsert from `recordManualActivity()`: it increments `auto_updates_count` and `total_changes`, not `manual_updates_count`. Follow the same `$setOnInsert` + `$inc` + `$addToSet` structure:

```typescript
// Mirrors recordManualActivity() but for auto-detected file changes
await ActivityLog.updateOne(
  { project_id: projectId, date },
  {
    $inc: {
      auto_updates_count: 1,
      total_changes: fileChanges.length,
      lines_added: totalLinesAdded,
      lines_removed: totalLinesRemoved,
    },
    $addToSet: { contributors: { $each: contributorIds } },
    $setOnInsert: {
      manual_updates_count: 0,
      reply_count: 0,
    },
  },
  { upsert: true },
);
await recalculateIntensity(projectId.toString(), date);
```

### Pattern 7: Nodemailer digest email

```typescript
import nodemailer from 'nodemailer';

const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: parseInt(process.env.SMTP_PORT ?? '587'),
  secure: process.env.SMTP_PORT === '465',
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
  },
});

await transporter.sendMail({
  from: process.env.EMAIL_FROM,
  to: account.email,
  subject: `Your team-sync digest for ${yesterday}`,
  text: plainTextBody,
  html: htmlBody,  // optional, Claude's discretion
});
```

**Guard:** Only send if `account.notification_preferences.channels` includes `'email'` AND `account.email` is non-null.

### Pattern 8: `POST /api/updates/:threadId/regenerate-synopsis` route

This is an HTTP route (not a job), so `withAuth` applies. Pattern follows `synopsis/route.ts`:

```typescript
// src/app/api/updates/[threadId]/regenerate-synopsis/route.ts
export const POST = withAuth(async (req, context) => {
  const { threadId } = await context.params;
  await connectDB();

  const thread = await Update.findById(threadId).lean();
  if (!thread || !thread.synopsis_fallback) {
    return NextResponse.json({ error: 'Not eligible for regeneration' }, { status: 400 });
  }

  // Rate limit: 30s between attempts
  const now = new Date();
  if (thread.last_synopsis_attempt_at) {
    const elapsed = now.getTime() - new Date(thread.last_synopsis_attempt_at).getTime();
    if (elapsed < 30_000) {
      const retryAfter = Math.ceil((30_000 - elapsed) / 1000);
      return NextResponse.json(
        { error: 'Rate limited', retryAfter },
        { status: 429, headers: { 'Retry-After': String(retryAfter) } }
      );
    }
  }

  // Update attempt timestamp before calling API
  await Update.updateOne({ _id: threadId }, { $set: { last_synopsis_attempt_at: now } });

  const synopsis = await generateSynopsis(/* ... */);
  if (synopsis) {
    await Update.updateOne({ _id: threadId }, {
      $set: { synopsis, synopsis_fallback: false, last_synopsis_attempt_at: now }
    });
  }

  return NextResponse.json({ thread: await Update.findById(threadId).lean() });
});
```

### Anti-Patterns to Avoid

- **Registering cron in a Next.js route or API handler:** Next.js hot-reload causes duplicate cron registrations. Only in `server.ts`.
- **Calling `withAuth` in job functions:** Jobs run server-side, not via HTTP. They call `connectDB()` directly.
- **Creating empty auto-threads:** If `allFileChanges.length === 0` for a project, skip — no thread, no activity upsert.
- **Separate threads per path:** All paths for a project merge into a single thread per day.
- **Blocking the digest for email errors:** Nodemailer failure should log and continue; in-app notification is the primary delivery.
- **Using `next start` in the start script:** Must be replaced with custom server invocation so cron jobs run.
- **Running `execSync` with user-supplied paths without validation:** Project paths come from the DB (admin-controlled), but still validate they are absolute/exist before running git.

---

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Cron expression parsing | Custom time-to-cron converter beyond simple HH:MM | `node-cron` schedule string | `CRON_AUTO_DETECT_TIME` is always HH:MM — simple `split(':')` is sufficient |
| Anthropic API retries | Custom retry loop | `@anthropic-ai/sdk` built-in retry + catch | SDK handles transient errors; job-level catch creates fallback thread |
| Email transport | Custom SMTP socket code | `nodemailer` | Handles TLS, auth, MIME, HTML/text multipart |
| Activity upsert logic | New function from scratch | Follow `recordManualActivity()` + `recalculateIntensity()` exactly | Already tested; consistent with heartbeat calculation |
| Notification creation | Job-level notification logic | `createNotification()` from `lib/notifications.ts` | Enforces preference checks, mute list, self-notification guard |
| `auto_thread_created` fanout | Manual loop over followers | `triggerAutoThreadCreatedNotifications()` from `lib/notifications.ts` | Already implemented in Phase 5; handles all edge cases |

**Key insight:** Most of the "hard" work in Phase 7 is already implemented — the notification system, activity recording, and intensity calculation are complete. Phase 7 is primarily orchestration: calling the right existing functions in the right order.

---

## Common Pitfalls

### Pitfall 1: Duplicate cron registrations in dev (hot-reload)

**What goes wrong:** If `startScheduler()` is called inside any Next.js app layer code (e.g., in a server component, `instrumentation.ts`, or route), Next.js hot-reload re-executes the module on every file change, creating multiple cron instances that all fire simultaneously.
**Why it happens:** Next.js hot-reload re-requires modules; `node-cron` creates a new interval on each `cron.schedule()` call.
**How to avoid:** Only call `startScheduler()` from `server.ts` after `app.prepare()` resolves. `server.ts` is not hot-reloaded.
**Warning signs:** CRON fires multiple times; logs show multiple "running auto-detect" lines within the same second.

### Pitfall 2: `CRON_AUTO_DETECT_TIME` parsing breaks with invalid format

**What goes wrong:** If the env var is set to `23` (missing minutes) or `11:00 PM`, `split(':')` produces garbage and the cron expression is invalid — `node-cron` will throw or silently fail.
**How to avoid:** Validate the env var at startup: match `/^\d{2}:\d{2}$/`. If invalid, log a warning and fall back to the default.

### Pitfall 3: Auto-detect runs AFTER midnight reset clears `working_on_today`

**What goes wrong:** If the server clock drifts and auto-detect fires after 00:00, the `working_on_today` arrays are already cleared. This doesn't affect auto-detect's function (it uses `active_workers`, not `working_on_today`), but `today` variable would compute as the new day, creating a thread for the wrong date.
**How to avoid:** Auto-detect explicitly computes `yesterday` for the date field on created threads: `new Date(Date.now() - 86_400_000).toISOString().slice(0, 10)`. Default schedule (23:00) runs well before midnight.
**Note:** The `date` field on threads should reflect the day the file changes happened, which for a 23:00 job is always today (same calendar day as the changes). Use `today` not `yesterday` for the thread `date`.

### Pitfall 4: `execSync` throws on repos with no commits in the time window

**What goes wrong:** `git log --since="1 day ago"` returns an empty string (exit code 0) when there are no commits. `execSync` does NOT throw on empty output, so the parser must handle empty string gracefully — returning an empty array, not crashing.
**How to avoid:** Check `if (!raw.trim()) return []` before parsing.

### Pitfall 5: `_snapshots` upsert creates duplicate documents

**What goes wrong:** If the snapshot upsert uses `findOneAndReplace` without a unique index, a race condition (or two runs on the same day) creates two snapshot documents for the same `(project_id, project_path, snapshot_date)`.
**How to avoid:** Add a compound unique index on `{ project_id: 1, project_path: 1, snapshot_date: 1 }` in the Snapshot model.

### Pitfall 6: Digest fanout sends email to users with no followed projects

**What goes wrong:** Iterating all accounts and calling `createNotification()` for every user sends digest notifications even to users who follow zero projects — resulting in a blank digest.
**How to avoid:** Skip users where `account.followed_projects.length === 0`. Also skip users where `notification_preferences.daily_digest === false`.

### Pitfall 7: `synopsis_fallback` field missing from Update model (schema mismatch)

**What goes wrong:** Mongoose will silently drop fields not in the schema. If `synopsis_fallback: true` is set on the Update document but the field isn't in `UpdateSchema`, it never persists to MongoDB.
**How to avoid:** Add `synopsis_fallback: { type: Boolean, default: false }` and `last_synopsis_attempt_at: { type: Date, default: null }` to `UpdateSchema` before any auto-thread creation runs.

---

## Code Examples

Verified patterns from official sources and project codebase:

### `triggerAutoThreadCreatedNotifications` — already implemented signature

```typescript
// Source: code/src/lib/notifications.ts (verified)
export async function triggerAutoThreadCreatedNotifications(
  projectId: mongoose.Types.ObjectId,
  creatorId: mongoose.Types.ObjectId,   // use a "system" account ID or null equivalent
  threadId: mongoose.Types.ObjectId,
  projectTitle: string,
  threadSynopsis: string,
): Promise<void>
```

The function finds all accounts with `followed_projects.project_id === projectId` and calls `createNotification()` for each. Called after the auto-thread `Update.create()` returns.

### `recalculateIntensity` — call signature (verified)

```typescript
// Source: code/src/lib/recalculateIntensity.ts (verified)
export async function recalculateIntensity(
  projectId: string,   // toString() of ObjectId
  date: string,        // YYYY-MM-DD
): Promise<void>
```

### `createNotification` for `digest_ready` (verified)

```typescript
// Source: code/src/lib/notifications.ts (verified)
await createNotification({
  recipientId: account._id,
  type: 'digest_ready',
  projectId: null,           // digest is not project-scoped
  threadId: null,
  actorId: null,
  title: `Your morning digest is ready`,
  body: `${projectCount} projects had activity yesterday — ${threadCount} new threads.`,
  actionUrl: '/digest',
});
```

Note: `digest_ready` has no `projectId`, so `createNotification()`'s Guard 3 (followed_projects check) is skipped. Guard 2 (`in_app_enabled`) still applies. The `digest` preference key in `notification_preferences.notify_on` is the gate.

### ActivityLog upsert key (verified from existing schema)

The `ActivityLog` schema has fields: `total_changes`, `lines_added`, `lines_removed`, `auto_updates_count`, `manual_updates_count`, `reply_count`, `intensity`. Auto-detect increments `auto_updates_count` (not `manual_updates_count`) and sets `total_changes`.

### `withAuth` current signature (verified — Phase 6 will update this)

```typescript
// Source: code/src/lib/auth.ts (verified — current shared-token impl)
// Phase 6 will replace this with JWT cookie validation.
// Phase 7's regenerate-synopsis route uses withAuth — it will automatically benefit
// from Phase 6's new auth without any changes to the route itself.
export function withAuth(handler: AuthedHandler): RouteHandler
```

The `user` parameter passed to the handler is an `AccountDocument`. Phase 7's regenerate-synopsis route receives `user` but only needs it for auth gating, not for identity (synopsis replacement doesn't track who retried it).

---

## Integration Points (Existing Code Phase 7 Calls)

| File | Status | Phase 7 Action |
|------|--------|----------------|
| `code/src/lib/notifications.ts` | Exists | Import `triggerAutoThreadCreatedNotifications` (NOTF-09) and `createNotification` (CRON-05) |
| `code/src/lib/recalculateIntensity.ts` | Exists | Import `recalculateIntensity` (CRON-03) |
| `code/src/models/Update.ts` | Exists | Add `synopsis_fallback: Boolean` + `last_synopsis_attempt_at: Date` fields |
| `code/src/models/Account.ts` | Exists | Read-only — `followed_projects` field shape confirmed: `Array<{ project_id, notify_on }>`; email is on root of document |
| `code/src/models/ActivityLog.ts` | Exists | Read-only — has `auto_updates_count` field confirmed |
| `code/src/models/Snapshot.ts` | Does not exist | Create new model for `_snapshots` collection |
| `code/src/app/digest/page.tsx` | Exists (stub) | Replace stub with real digest UI showing last-ran info + project thread list |
| `code/src/app/api/updates/[threadId]/regenerate-synopsis/route.ts` | Does not exist | Create new POST route |
| `code/.env.example` | Exists | Add 6 new vars: `CRON_AUTO_DETECT_TIME`, `CRON_DIGEST_TIME`, `EMAIL_FROM`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` |
| `code/server.ts` | Does not exist | Create custom Next.js server |
| `code/src/jobs/*.ts` | `.gitkeep` only | Create 4 files: `auto-detect.ts`, `digest.ts`, `reset-today-status.ts`, `scheduler.ts` |
| `progress-report-guide.md` | Does not exist | Create in `code/` root (alongside `server.ts`) |

---

## `progress-report-guide.md` Specification

The guide lives at `code/progress-report-guide.md` and is loaded via `fs.readFileSync(path.join(process.cwd(), 'progress-report-guide.md'), 'utf-8')`. It is the system prompt for every Anthropic API synopsis call.

**Required sections per TEAM-SYNC.md §14 + CONTEXT.md tone decisions:**

1. **Role & voice:** Non-technical, accessible tone. Explains what changed and why it matters for the larger system. Avoids jargon unless essential (briefly clarifies when used). Non-technical teammates should understand every synopsis.

2. **Synopsis structure:** Per-contributor sections using `## Name's Changes` headings. Single contributor: no heading, one paragraph. 1–3 sentences per contributor section; total under ~200 words.

3. **Formatting rules:** Markdown output (not plaintext — CONTEXT.md overrides TEAM-SYNC §14 plaintext default). File paths in backticks.

4. **Tone guidelines:** Factual, specific. Infer context from file names and diff stats. Never invent facts not present in the change list.

5. **Edge cases:** Many files → summarize by directory. Deletions → frame as cleanup. Config-only → note succinctly.

6. **What NOT to generate:** No speculation, no editorializing, no action items, no references to previous days.

---

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| Cron in Next.js `instrumentation.ts` | Custom `server.ts` with node-cron | Established pattern | Avoids hot-reload duplicate registrations |
| `fetch()` to Anthropic REST API | `@anthropic-ai/sdk` client | SDK v0.x → current | Type safety, built-in retry, cleaner error handling |
| `node-cron` v2 (5-field expressions) | `node-cron` v4 (6-field with optional seconds) | v3+/v4 | First field is now seconds; `0 MM HH * * *` for daily at HH:MM |
| `recordManualActivity()` for all activity | Separate auto upsert for CRON file changes | Phase 7 | Increments `auto_updates_count` not `manual_updates_count`; both feed `recalculateIntensity()` |

**node-cron v4 cron format clarification** (MEDIUM confidence — verified from npm show version + README):
The 6-field format is `second minute hour day month weekday`. To schedule at 23:00 daily: `0 0 23 * * *`. The `timeToCron(hhmm)` helper must produce `0 ${mm} ${hh} * * *`.

---

## Open Questions

1. **`server.ts` + `next build` TypeScript compilation**
   - What we know: `tsx server.ts` runs TypeScript directly in dev; Next.js `next build` does not compile `server.ts`
   - What's unclear: Whether `tsx server.ts` should be used for production start, or if `tsc` should compile `server.ts` separately
   - Recommendation: Use `tsx server.ts` for both dev and start scripts (the project is locally hosted MVP; no production optimization pressure). Add `tsx` to dependencies (not devDependencies) if it needs to run in production.

2. **CRON actor ID for `triggerAutoThreadCreatedNotifications`**
   - What we know: `creatorId` param is a `mongoose.Types.ObjectId`; auto-threads have `author_id: null`
   - What's unclear: What to pass as `creatorId` to the notification function — there is no "system" account
   - Recommendation: Pass a sentinel `new mongoose.Types.ObjectId('000000000000000000000000')` or look up a designated admin account. The `createNotification()` function's self-notification guard (`actorId.equals(recipientId)`) will never match since no user has this ID. This is Claude's discretion.

3. **Digest page data source**
   - What we know: The stub is a client component; the spec says it shows yesterday's threads grouped by project
   - What's unclear: Whether the digest page should be SSR or client-fetched, and whether it needs a new API route (`GET /api/digest?date=...`) or fetches existing update routes
   - Recommendation: Create `GET /api/digest` that accepts an optional `?date=YYYY-MM-DD` param, queries `Update.find({ date: yesterday })`, groups by `project_id`, and filters to current user's `followed_projects`. Reuse this route in the digest email rendering too.

---

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Framework | Vitest 4.x |
| Config file | `code/vitest.config.ts` |
| Quick run command | `cd code && npx vitest run src/jobs` |
| Full suite command | `cd code && npx vitest run` |

### Phase Requirements → Test Map

| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| CRON-01 | `detectGitChanges()` returns FileChange[] from git log output | unit | `npx vitest run src/jobs/utils/git-detection.test.ts -x` | Wave 0 |
| CRON-01 | `detectLocalChanges()` returns FileChange[] comparing snapshot vs filesystem | unit | `npx vitest run src/jobs/utils/local-detection.test.ts -x` | Wave 0 |
| CRON-02 | `generateSynopsis()` returns null on API failure (not throw) | unit | `npx vitest run src/jobs/utils/synopsis.test.ts -x` | Wave 0 |
| CRON-03 | Auto-detect activity upsert increments `auto_updates_count` not `manual_updates_count` | unit | `npx vitest run src/jobs/auto-detect.test.ts -x` | Wave 0 |
| CRON-04 | Digest job skips users with no followed projects | unit | `npx vitest run src/jobs/digest.test.ts -x` | Wave 0 |
| CRON-05 | `createNotification()` called with `type: 'digest_ready'` per qualifying user | unit | `npx vitest run src/jobs/digest.test.ts -x` | Wave 0 |
| CRON-06 | Reset job calls `Account.updateMany` with `$set: { working_on_today: [] }` | unit | `npx vitest run src/jobs/reset-today-status.test.ts -x` | Wave 0 |
| NOTF-09 | `triggerAutoThreadCreatedNotifications` called after auto-thread creation | unit | `npx vitest run src/jobs/auto-detect.test.ts -x` | Wave 0 |
| CRON-02 | Thread created with `synopsis_fallback: true` when API returns null | unit | `npx vitest run src/jobs/auto-detect.test.ts -x` | Wave 0 |
| Rate limit | Regenerate-synopsis returns 429 if called within 30s | unit | `npx vitest run src/app/api/updates/\\[threadId\\]/regenerate-synopsis/route.test.ts -x` | Wave 0 |

### Sampling Rate
- **Per task commit:** `cd code && npx vitest run src/jobs`
- **Per wave merge:** `cd code && npx vitest run`
- **Phase gate:** Full suite green before `/gsd:verify-work`

### Wave 0 Gaps
- [ ] `src/jobs/utils/git-detection.test.ts` — covers CRON-01 git path parsing
- [ ] `src/jobs/utils/local-detection.test.ts` — covers CRON-01 local snapshot comparison
- [ ] `src/jobs/utils/synopsis.test.ts` — covers CRON-02 API failure handling
- [ ] `src/jobs/auto-detect.test.ts` — covers CRON-01, CRON-02, CRON-03, NOTF-09
- [ ] `src/jobs/digest.test.ts` — covers CRON-04, CRON-05
- [ ] `src/jobs/reset-today-status.test.ts` — covers CRON-06
- [ ] `src/app/api/updates/[threadId]/regenerate-synopsis/route.test.ts` — covers rate limit
- [ ] Framework install: `npm install node-cron @anthropic-ai/sdk nodemailer && npm install --save-dev @types/nodemailer @types/node-cron` — not yet installed

---

## Sources

### Primary (HIGH confidence)
- `code/src/lib/notifications.ts` — verified `triggerAutoThreadCreatedNotifications()` and `createNotification()` signatures
- `code/src/lib/recordManualActivity.ts` — verified upsert pattern with `$setOnInsert`
- `code/src/lib/recalculateIntensity.ts` — verified call signature
- `code/src/models/Update.ts` — verified current schema; confirmed `synopsis_fallback` and `last_synopsis_attempt_at` are absent (need to add)
- `code/src/models/Account.ts` — verified `followed_projects` field shape and `email` field location
- `code/src/models/ActivityLog.ts` — verified `auto_updates_count` field exists
- `code/src/app/api/updates/[threadId]/synopsis/route.ts` — verified PATCH pattern for new regenerate route
- `code/.env.example` — confirmed `ANTHROPIC_API_KEY` already present; SMTP and CRON vars missing
- `.planning/phases/07-cron-jobs-and-automation/07-CONTEXT.md` — all locked decisions
- the "hosting cron" memory note — node-cron MVP strategy, server.ts rule

### Secondary (MEDIUM confidence)
- `@anthropic-ai/sdk` v0.79.0 (npm show verified) — `messages.create()` with `system` field; content block `type === 'text'` check
- `node-cron` v4.2.1 (npm show verified) — 6-field cron format (seconds first)
- `nodemailer` v8.0.2 / `@types/nodemailer` v7.0.11 (npm show verified) — `createTransport` + `sendMail` API stable
- TEAM-SYNC.md §8, §14 — job step-by-step logic and `progress-report-guide.md` spec

### Tertiary (LOW confidence)
- node-cron README (GitHub) — 6-field format verification matches web fetch; cron expression conversion pattern
- `claude-sonnet-4-20250514` model name from TEAM-SYNC.md §14 sample — may need version check at implementation time

---

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH — all package versions verified from npm registry
- Architecture: HIGH — all integration points verified from live codebase
- Pitfalls: HIGH — derived from direct code inspection and known Next.js cron patterns
- `progress-report-guide.md` spec: HIGH — derived from TEAM-SYNC.md §14 + CONTEXT.md tone decisions
- node-cron 6-field format: MEDIUM — README-confirmed, worth double-checking at implementation time

**Research date:** 2026-03-18
**Valid until:** 2026-04-18 (stable stack — npm packages unlikely to break; CRON logic is project-internal)
