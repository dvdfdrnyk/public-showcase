# Phase 4: Activity & Heartbeat - Research

**Researched:** 2026-03-17
**Domain:** Activity data pipeline, GitHub-style heatmap, sparkline chart, MongoDB aggregation, React SVG rendering
**Confidence:** HIGH

---

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions

**Heartbeat graph — color & windows**
- Color: app accent color (blue/indigo) at varying opacity for intensity 0–4; NOT GitHub green
- Three window sizes supported: 7 days, 90 days, 1 year
- Default window on page load: 7 days
- Window switcher: pill/tab buttons above the graph (`7d | 90d | 1y`)
- Mobile: show last 30 days on small screens (fewer columns, not horizontal scroll)
- Tooltip: none for v1

**Heartbeat graph — labels & axes**
- Day-of-week labels: single letters (M/W/F) on the left side
- Date axis: single subtitle below the graph showing date range (e.g. "Jan 15 – Mar 17"); no per-column month labels

**Heartbeat graph — empty & new states**
- New project (created < 7 days ago, zero activity_logs): full gray grid + "No activity recorded yet" + "New" banner
- Dormant project (has history but nothing in selected window): "Last active X days ago" label; NO faded historical data

**Sparkline on project cards**
- Style: line chart (connected points), NOT bars (existing bar-style Sparkline.tsx is being replaced)
- Window: matches global page-level window toggle
- Data granularity: daily data points regardless of window (start with C; fallback to variable density if cluttered)
- Color: single accent color at varying opacity (A is starting point)
- Zero-activity state: gray dashed/muted placeholder line
- Active vs dormant: both height AND color shift together

**Global window toggle**
- 7d/90d/1y selector is page-level — affects ALL project cards' sparklines simultaneously
- Placement TBD (likely top of projects page)
- Sort order always uses last 7 days regardless of display window

**Project list sorting**
- Default sort: activity score over last 7 days (fixed window)
- Tiebreaker: alphabetical by project name
- User can toggle: Activity (default) vs Alphabetical
- Sort selector: inline with existing search/filter controls
- Activity score: hidden by default; shown on hover over sparkline or heartbeat graph

**Project pinning & floating**
- Sort priority: (1) working_on_today → (2) explicitly pinned → (3) activity-ranked → (4) zero-activity non-new
- Explicit pins are per-user, stored in Account document (new `pinned_projects` array field)

**Project state & sort position**
- New project: created < 7 days ago AND zero activity_logs → "New" banner, sorts to top
- Active project: has activity_logs → sorted by activity score descending
- Dormant project: has history, zero activity in sort window → sorts to bottom; "Last active X days ago" on card AND detail page

**recalculateIntensity() — first activity edge case**
- When a project has no prior history, first activity_logs entry receives intensity 2 (middle of 0–4 scale)

**reply_count wiring**
- recordManualActivity() currently increments manual_updates_count only
- Phase 4 must split: thread creation → manual_updates_count; reply creation → reply_count
- recalculateIntensity() called after every upsert (both routes)

### Claude's Discretion
- Exact Tailwind color tokens for the accent opacity scale (intensity 0–4)
- SVG vs Canvas vs CSS grid for the heartbeat heatmap cells
- SVG vs CSS for the sparkline line chart
- Skeleton/loading state design for sparkline and heartbeat
- Exact `pinned_projects` field location in Account model and API surface

### Deferred Ideas (OUT OF SCOPE)
- Auto-thread activity recording (ACTV-05) — Phase 6
- Tooltip on heartbeat cells — future polish
- Labeled "Your projects today" section — later version
- Grouping projects by state (New / Active / Dormant) with visual dividers — later version
- Mobile tooltip or tap-to-reveal for heartbeat cells — not in scope for v1
- Actionable empty state message — evaluate post-v1
</user_constraints>

---

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|-----------------|
| ACTV-01 | Each project shows a 90-day heartbeat graph (GitHub-style heatmap, 0–4 intensity) | HeartbeatGraph component using SVG CSS grid; data from GET /api/projects/:id/activity |
| ACTV-02 | Intensity calculated as composite score: total_changes×1 + manual_updates×3 + replies×1.5, mapped 0–4 via percentile history | recalculateIntensity() lib function; full algorithm in TEAM-SYNC.md §3.4 |
| ACTV-03 | Manual thread creation upserts activity_logs via recordManualActivity() | Already wired in /api/projects/:id/updates POST; needs reply_count split + recalculateIntensity() call added |
| ACTV-04 | Reply addition upserts activity_logs via recordManualActivity() | Already wired in /api/updates/:threadId/replies POST; needs reply_count split + recalculateIntensity() call added |
| ACTV-05 | Auto-thread creation upserts activity_logs with file change data | DEFERRED to Phase 6 (CRON job scope) |
</phase_requirements>

---

## Summary

Phase 4 is primarily a **data pipeline completion + visualization layer** phase. The underlying infrastructure (ActivityLog schema, recordManualActivity(), route wiring) was built in Phases 1–3. What's missing is: (1) the intensity recalculation that turns raw counts into 0–4 values, (2) the reply_count split so the formula gets all three signals, (3) the API route that serves aggregated activity data for graphs, and (4) the UI components that render it.

The existing `Sparkline.tsx` is a bar-chart component. It must be replaced with a line-chart variant per locked decisions. The existing `projects.ts` `getActivitySortedProjects()` already does MongoDB activity-based sorting but must be augmented to include New/pinned/dormant tier logic. The Account model needs a `pinned_projects` array field — this is a schema addition, not a migration, since Mongoose will default it to `[]` on first access.

The heartbeat grid renders best as a CSS grid or inline SVG — both approaches work in Next.js/React. Given this project already uses SVG for the sparkline, SVG with `<rect>` elements for cells (same pattern as GitHub's own calendar) is the recommended approach. Dynamic intensity colors MUST use `style={{ fill }}` not Tailwind class strings (Tailwind v4 purge rule is already established).

**Primary recommendation:** Build recalculateIntensity() as a standalone lib function, wire it into both route handlers with minimal disruption, serve data via GET /api/projects/:id/activity, and build the HeartbeatGraph and Sparkline components as pure display components accepting pre-computed intensity arrays.

---

## Standard Stack

### Core

| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| Mongoose | Already installed | recalculateIntensity() queries, activity API route | All other DB lib functions use Mongoose |
| React/Next.js 15 | Already installed | HeartbeatGraph, Sparkline components | Established stack |
| SVG (native) | Browser API | Heartbeat cells, sparkline line | Zero dependency; already used by existing Sparkline.tsx |
| Tailwind v4 | Already installed | Layout, spacing, static colors | Established; dynamic fills must use inline style |

### Supporting

| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| date-fns | Check package.json | Date range generation, "X days ago" labels | If already installed; else use native Date arithmetic |

### Alternatives Considered

| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| SVG for heatmap | CSS grid + divs | CSS grid is simpler markup; SVG gives precise pixel control for variable cell sizes. Either works — SVG chosen for consistency with existing Sparkline.tsx pattern |
| SVG for sparkline | Recharts / Victory | External chart libraries add bundle weight and opinionated styling; SVG path is lightweight and fully controllable |
| Inline percentile calculation | lodash.percentile | lodash adds dependency; the percentile algorithm is ~10 lines of native JS |

**No additional npm installs required.** All visualization is native SVG/React.

---

## Architecture Patterns

### Recommended Project Structure

New files this phase:

```
code/src/
├── lib/
│   ├── recalculateIntensity.ts    # new — pure lib function
│   └── recordManualActivity.ts   # modify — split reply_count, call recalculate
├── app/api/projects/[id]/
│   └── activity/
│       └── route.ts              # new — GET handler
├── components/
│   ├── HeartbeatGraph.tsx         # new — pure display, accepts ActivityDay[]
│   └── Sparkline.tsx              # replace — bar chart → line chart
```

Modified files:

```
code/src/
├── app/api/projects/[id]/updates/route.ts   # add recalculateIntensity() after upsert
├── app/api/updates/[threadId]/replies/route.ts # change $inc field, add recalculate
├── lib/projects.ts                          # augment sort with New/pin/dormant tiers
├── models/Account.ts                        # add pinned_projects field
├── components/ProjectCard.tsx               # accept activityData prop, render Sparkline
├── components/ProjectDetailClient.tsx       # add HeartbeatGraph, window state
├── app/projects/page.tsx                    # pass activity data, global window toggle
```

### Pattern 1: recalculateIntensity() as standalone lib function

**What:** Pure async function that fetches 90-day history, computes percentile buckets, writes intensity back to the ActivityLog document.

**When to use:** Called at the end of both POST /api/projects/:id/updates and POST /api/updates/:threadId/replies, after the upsert completes.

**Example:**
```typescript
// code/src/lib/recalculateIntensity.ts
// Source: TEAM-SYNC.md §3.4

export async function recalculateIntensity(
  projectId: string,
  date: string,
): Promise<void> {
  await connectDB();
  const log = await ActivityLog.findOne({ project_id: projectId, date }).lean();
  if (!log) return;

  const activityScore =
    (log.total_changes ?? 0) * 1.0 +
    (log.manual_updates_count ?? 0) * 3.0 +
    (log.reply_count ?? 0) * 1.5;

  const ninetyDaysAgo = new Date();
  ninetyDaysAgo.setDate(ninetyDaysAgo.getDate() - 90);
  const ninetyDaysAgoStr = ninetyDaysAgo.toISOString().slice(0, 10);

  const history = await ActivityLog.find(
    { project_id: projectId, date: { $gte: ninetyDaysAgoStr } },
    { total_changes: 1, manual_updates_count: 1, reply_count: 1 },
  ).lean();

  // First-entry edge case: no history → default to intensity 2
  if (history.length === 0) {
    await ActivityLog.updateOne(
      { project_id: projectId, date },
      { $set: { intensity: 2 } },
    );
    return;
  }

  const scores = history.map(
    (h) =>
      (h.total_changes ?? 0) * 1.0 +
      (h.manual_updates_count ?? 0) * 3.0 +
      (h.reply_count ?? 0) * 1.5,
  );

  const intensity =
    activityScore === 0
      ? 0
      : activityScore <= percentile(scores, 25)
        ? 1
        : activityScore <= percentile(scores, 50)
          ? 2
          : activityScore <= percentile(scores, 75)
            ? 3
            : 4;

  await ActivityLog.updateOne(
    { project_id: projectId, date },
    { $set: { intensity } },
  );
}

function percentile(arr: number[], p: number): number {
  if (arr.length === 0) return 0;
  const sorted = [...arr].sort((a, b) => a - b);
  const idx = (p / 100) * (sorted.length - 1);
  const lower = Math.floor(idx);
  const upper = Math.ceil(idx);
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (idx - lower);
}
```

### Pattern 2: reply_count split in recordManualActivity()

**What:** Accept a `type` parameter that determines which counter to increment. Both types still call recalculateIntensity() after the upsert.

**When to use:** Replaces current single-purpose function.

**Example:**
```typescript
// Modified code/src/lib/recordManualActivity.ts
// Source: TEAM-SYNC.md §3.3 + CONTEXT.md reply_count wiring decision

export async function recordManualActivity(
  projectId: string,
  accountId: string,
  date: string,
  type: 'thread' | 'reply' = 'thread',  // NEW parameter
): Promise<void> {
  await connectDB();
  const incField = type === 'reply'
    ? { reply_count: 1 }
    : { manual_updates_count: 1 };

  await ActivityLog.updateOne(
    { project_id: projectId, date },
    {
      $inc: incField,
      $addToSet: { contributors: accountId },
      $setOnInsert: {
        total_changes: 0,
        lines_added: 0,
        lines_removed: 0,
        auto_updates_count: 0,
      },
    },
    { upsert: true },
  );

  await recalculateIntensity(projectId, date);  // NEW call
}
```

Callers change:
- Thread-create route: `await recordManualActivity(projectId, userId, today)` — no change needed (default = 'thread')
- Reply-create route: `await recordManualActivity(projectId, userId, today, 'reply')` — add `'reply'`

### Pattern 3: GET /api/projects/:id/activity route

**What:** Returns N days of activity_logs for a project, padded with zero-intensity entries for days with no records.

**When to use:** Called by HeartbeatGraph and sparkline data fetching.

**Example:**
```typescript
// code/src/app/api/projects/[id]/activity/route.ts
// Source: TEAM-SYNC.md §7 Activity endpoints

export const GET = withAuth(async (_req, context) => {
  const { id: projectId } = await context.params;
  const { searchParams } = new URL(_req.url);
  const days = parseInt(searchParams.get('days') ?? '90', 10);

  await connectDB();

  const startDate = new Date();
  startDate.setDate(startDate.getDate() - days + 1);
  const startStr = startDate.toISOString().slice(0, 10);

  const logs = await ActivityLog.find(
    { project_id: projectId, date: { $gte: startStr } },
    { date: 1, intensity: 1, _id: 0 },
  )
    .sort({ date: 1 })
    .lean();

  // Build complete date range with gaps filled as intensity 0
  const logMap = new Map(logs.map((l) => [l.date, l.intensity]));
  const result: { date: string; intensity: number }[] = [];
  for (let i = 0; i < days; i++) {
    const d = new Date(startDate);
    d.setDate(d.getDate() + i);
    const dateStr = d.toISOString().slice(0, 10);
    result.push({ date: dateStr, intensity: logMap.get(dateStr) ?? 0 });
  }

  return NextResponse.json({ activity: result });
});
```

### Pattern 4: HeartbeatGraph as pure SVG display component

**What:** Accepts `ActivityDay[]` (date + intensity pairs), renders a CSS-grid-aligned SVG heatmap. Window prop controls which slice to display.

**When to use:** Embedded in ProjectDetailClient; receives data from SSR fetch of activity endpoint.

**Key implementation decisions:**
- Cell size: fixed px (e.g., 14×14) with 2px gap
- Columns: one column per week; rows: 7 (Sun–Sat) or Mon–Sun
- Day-of-week labels (M/W/F) rendered as `<text>` elements left of the grid
- Window 7d: 1 column wide; 90d: 13 columns (91 days); 1y: 52+ columns
- Mobile (30d): detect via `useEffect` + `window.innerWidth` or CSS container query
- Intensity → color: inline `style={{ fill: intensityColor(intensity) }}` on each `<rect>`

**Intensity color scale (Claude's Discretion):**
```typescript
function intensityColor(intensity: number): string {
  // Blue/indigo accent at varying opacity — matches app theme
  const opacities = ['#1e1e2e', '#3730a3', '#4f46e5', '#6366f1', '#818cf8'];
  //                  0=empty    1=low     2=mid     3=high    4=peak
  return opacities[intensity] ?? opacities[0];
}
```
Note: These are hardcoded hex values (not Tailwind classes) — safe from purge.

### Pattern 5: Sparkline as SVG line chart

**What:** Replaces the existing bar-chart `Sparkline.tsx` with a connected-points line chart. Accepts `data: number[]` (intensity values) and `empty: boolean` (gray dashed if all zeros).

**When to use:** Rendered inside ProjectCard; data comes from the same activity endpoint windowed to the global toggle value.

**Example:**
```typescript
// code/src/components/Sparkline.tsx (replacement)
// SVG polyline for connected data points

export default function Sparkline({
  data,
  window: windowDays,
  empty = false,
}: {
  data: number[];
  window?: number;
  empty?: boolean;
}) {
  const W = 80, H = 24;
  const points = data.map((v, i) => {
    const x = (i / Math.max(data.length - 1, 1)) * W;
    const y = H - (v / 4) * H;
    return `${x},${y}`;
  }).join(' ');

  if (empty || data.every(v => v === 0)) {
    // Gray dashed placeholder — visually distinct from flat-zero real data
    return (
      <svg width={W} height={H} aria-hidden="true">
        <line x1="0" y1={H / 2} x2={W} y2={H / 2}
          stroke="#3a3a3a" strokeWidth="1.5" strokeDasharray="4 3" />
      </svg>
    );
  }

  return (
    <svg width={W} height={H} aria-hidden="true">
      <polyline points={points}
        fill="none"
        stroke="#6366f1"   // inline — not Tailwind class
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round" />
    </svg>
  );
}
```

### Pattern 6: Global window state via React context or prop drilling

**What:** The window toggle (7d/90d/1y) lives on the projects page and must propagate to all ProjectCard sparklines.

**When to use:** Projects page owns the state; passes `activeWindow` down to each card.

**Implementation note:** No context library needed — ProjectsPageClient already owns projects state; `useState<'7d' | '90d' | '1y'>('7d')` at that level with prop drilling to ProjectCard is sufficient.

**Activity data strategy:** The projects list page needs sparkline data for every project. Two options:
- Option A: Fetch activity for each project individually on mount (N+1 calls) — simple but slow
- Option B: Add `?activity_days=7` to GET /api/projects to include activity_logs in the aggregation response — one call, already uses MongoDB aggregation

**Recommendation: Option B.** `getActivitySortedProjects()` in `projects.ts` already does a `$lookup` against `activity_logs`. Extend it to project the intensity array into the response alongside the existing `activity_score`. The client receives everything in the initial SSR fetch.

### Pattern 7: Activity-based sort with project state tiers

**What:** Extends `getActivitySortedProjects()` to encode the four-tier sort priority.

**When to use:** GET /api/projects response (already calls this function).

**Example logic:**
```typescript
// In getActivitySortedProjects() aggregation pipeline, add a sort_tier field:
{
  $addFields: {
    sort_tier: {
      $cond: [
        // New: created < 7 days ago AND no activity_logs
        { $and: [
          { $gte: ['$created_at', sevenDaysAgoDate] },
          { $eq: [{ $size: '$recent_activity' }, 0] }
        ]},
        0,  // sorts first (ascending on tier, descending on score)
        {
          $cond: [
            { $gt: ['$activity_score', 0] },
            1,  // active
            2,  // dormant (has logs but none in window, OR no logs ever but > 7 days old)
          ]
        }
      ]
    }
  }
}
// Sort: { sort_tier: 1, activity_score: -1, title: 1 }
// pinned_projects tier is applied client-side (per-user, from Account)
```

Note: The "working_on_today" and "explicitly pinned" tiers are per-user — they cannot be encoded in the server-side sort without per-user queries. Apply these client-side in ProjectsPageClient after receiving the server-sorted list.

### Anti-Patterns to Avoid

- **Dynamic Tailwind class for intensity fill:** `className={\`fill-indigo-${intensity*100}\`` }` — Tailwind v4 purges these. Always use `style={{ fill: color }}` with computed hex values.
- **Fetching activity data per-card on mount:** Causes N parallel API calls. Use the $lookup pipeline to include activity data in the initial projects fetch.
- **Calling recalculateIntensity() inside ActivityLog model hook:** Causes circular dependency and makes the model test-unfriendly. Keep it as a standalone lib function called explicitly in route handlers.
- **Not padding activity array with zero-days:** Heartbeat graph needs a complete date range. If only days-with-activity are returned, columns will be misaligned. Always fill gaps server-side or client-side.
- **Storing percentile buckets globally across all projects:** Intensity is calculated relative to each project's own history, not across all projects. Do NOT compare projects to each other.

---

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| SVG polyline/path for sparkline | Canvas renderer, third-party chart lib | Native SVG `<polyline>` | Already used in project; zero dependency |
| Date sequence generation | Complex date math | Simple loop `new Date(); d.setDate(d.getDate() + i)` | Native Date is sufficient for YYYY-MM-DD strings |
| Percentile calculation | Statistics library | 10-line sort+interpolate function | Only needs P25/P50/P75; no library justified |
| Activity data fetching | React Query, SWR | SSR via server component + `cache: 'no-store'` | Established pattern in this codebase |
| Global window state | Redux, Zustand | `useState` in ProjectsPageClient | Single component owns the state |

**Key insight:** This phase is all custom domain logic (the intensity formula is bespoke to team-sync), paired with native SVG rendering. The right answer is consistently "write it directly" rather than adding dependencies.

---

## Common Pitfalls

### Pitfall 1: reply_count vs manual_updates_count double-increment

**What goes wrong:** If both fields are incremented on every recordManualActivity() call regardless of caller type, the intensity formula gets wrong inputs. A reply would score as `manual_updates×3 + reply×1.5 = 4.5 points` instead of `reply×1.5 = 1.5 points`.

**Why it happens:** The current implementation increments `manual_updates_count` on every call. The split was deferred to Phase 4.

**How to avoid:** Use the `type: 'thread' | 'reply'` parameter. Increment exactly one field per call. Update tests for both routes.

**Warning signs:** Activity scores appear higher than expected for projects that only have replies; dormant projects don't appear dormant.

### Pitfall 2: Tailwind v4 purging dynamic fill/background colors

**What goes wrong:** A class like `fill-indigo-400` or `bg-[#6366f1]` generated at runtime is not in the Tailwind purge scan and renders as unstyled.

**Why it happens:** Tailwind v4 scans source files at build time. Runtime-computed class strings are invisible to the scanner.

**How to avoid:** All intensity-mapped colors MUST use `style={{ fill: hex }}` or `style={{ backgroundColor: hex }}` with a precomputed array of hex values indexed by intensity level. Never construct a Tailwind class string from a variable.

**Warning signs:** All heartbeat cells appear the same color; sparkline has no color variation.

### Pitfall 3: Heartbeat column misalignment from missing zero-days

**What goes wrong:** If the activity API returns only days with records, the 90-day grid will have gaps — columns won't line up with days of the week.

**Why it happens:** MongoDB only stores documents for days with activity. Querying the collection directly returns a sparse array.

**How to avoid:** The API route fills the complete date range server-side (see Pattern 3 above). Client builds the grid from the padded array, not raw DB results.

**Warning signs:** Heartbeat shows sporadic filled cells at incorrect day-of-week positions; week columns have variable heights.

### Pitfall 4: recalculateIntensity() wrong first-entry behavior

**What goes wrong:** The percentile of a single-item array is always that item — so the first activity entry would map to intensity 0 (since `activityScore <= percentile([score], 25)` is always true when there's one element equal to itself).

**Why it happens:** Percentile interpolation breaks down with N=1.

**How to avoid:** The first-entry edge case check must run before the percentile logic: `if (history.length === 0) { intensity = 2; return; }`. The locked decision sets this to 2 (middle of scale). The history fetch returns the current day's log too — so history.length will be 1 on first entry. The edge case check must be `history.length <= 1` OR check if `scores` contains only one non-zero value.

**Warning signs:** First thread on a new project shows as intensity 0 or 1 instead of 2.

### Pitfall 5: Working-on-today and pinned sorts applied server-side

**What goes wrong:** Including working_on_today and pinned_projects in the MongoDB sort requires per-user filtering, which is not how the current route is structured (it returns all projects).

**Why it happens:** It's tempting to add `{ $in: workingOnToday }` to the pipeline, but the route doesn't have user state available at sort time.

**How to avoid:** Sort tiers 1 (working_on_today) and 2 (explicitly pinned) are applied client-side in ProjectsPageClient after the server returns the activity-sorted list. The server handles tiers 3 (active by score) and 4 (dormant/zero).

**Warning signs:** Pinning a project has no visual effect; working-on-today projects don't float to top.

### Pitfall 6: Account model `pinned_projects` field missing

**What goes wrong:** If `pinned_projects` is not defined in the Mongoose schema, `$addToSet` and `$pull` operations on it will still work (MongoDB is flexible), but `account.pinned_projects` will be `undefined` in TypeScript and cause runtime errors.

**Why it happens:** The field was not in the original Account schema — it's new in Phase 4.

**How to avoid:** Add `pinned_projects: [{ type: Schema.Types.ObjectId, ref: 'Project' }]` to `AccountSchema` with `default: []` before writing any API code that reads or writes it. Update the `AccountDocument` TypeScript interface.

---

## Code Examples

Verified patterns from official sources (TEAM-SYNC.md spec + existing codebase):

### Heartbeat grid layout — week-column CSS approach

```typescript
// HeartbeatGraph.tsx — grid of day cells organized by week column
// Each column = one week (7 rows); columns represent weeks from oldest (left) to newest (right)

const CELL_SIZE = 14;
const CELL_GAP = 2;
const DAY_LABELS = ['', 'M', '', 'W', '', 'F', ''];  // indices 0=Sun...6=Sat

// Build week arrays from padded activity array
// activity: ActivityDay[] sorted by date ascending, length = days param
function buildWeekColumns(activity: ActivityDay[]): ActivityDay[][] {
  const cols: ActivityDay[][] = [];
  let col: ActivityDay[] = [];
  activity.forEach((day) => {
    col.push(day);
    if (col.length === 7) {
      cols.push(col);
      col = [];
    }
  });
  if (col.length) cols.push(col);
  return cols;
}
```

### Last active date computation

```typescript
// Used for "Last active X days ago" label on dormant projects
// Source: TEAM-SYNC.md §5.6 + CONTEXT.md dormant project definition

function lastActiveLabel(activityLogs: { date: string; intensity: number }[]): string | null {
  const activeDays = activityLogs.filter((d) => d.intensity > 0);
  if (activeDays.length === 0) return null;
  const lastDate = activeDays[activeDays.length - 1].date; // logs sorted ascending
  const diffMs = Date.now() - new Date(lastDate).getTime();
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
  if (diffDays === 0) return 'Active today';
  if (diffDays === 1) return 'Last active yesterday';
  return `Last active ${diffDays} days ago`;
}
```

### Project state classification

```typescript
// Used for "New" banner, dormant label, sort tier
// Source: CONTEXT.md project state decisions

type ProjectState = 'new' | 'active' | 'dormant';

function classifyProject(
  createdAt: string,
  activityLogs: { date: string; intensity: number }[],
): ProjectState {
  const sevenDaysAgo = new Date();
  sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
  const isNew =
    new Date(createdAt) >= sevenDaysAgo &&
    activityLogs.every((d) => d.intensity === 0);
  if (isNew) return 'new';
  const hasRecentActivity = activityLogs.some((d) => d.intensity > 0);
  return hasRecentActivity ? 'active' : 'dormant';
}
```

### Sort tier application in ProjectsPageClient

```typescript
// Client-side tier sort after server returns activity-sorted list
// Source: CONTEXT.md project pinning & floating decisions

function applyClientSort(
  projects: ProjectListItem[],
  workingOnToday: string[],     // current user's working_on_today
  pinnedProjects: string[],     // current user's pinned_projects
  sortMode: 'activity' | 'alphabetical',
): ProjectListItem[] {
  if (sortMode === 'alphabetical') {
    return [...projects].sort((a, b) => a.title.localeCompare(b.title));
  }

  // Activity mode: tier sort
  return [...projects].sort((a, b) => {
    const tierA = workingOnToday.includes(a._id) ? 0
      : pinnedProjects.includes(a._id) ? 1
      : a.activity_score > 0 ? 2 : 3;
    const tierB = workingOnToday.includes(b._id) ? 0
      : pinnedProjects.includes(b._id) ? 1
      : b.activity_score > 0 ? 2 : 3;
    if (tierA !== tierB) return tierA - tierB;
    // Within tier 2: activity score descending, then alphabetical
    if (tierA === 2) {
      if (b.activity_score !== a.activity_score) return b.activity_score - a.activity_score;
    }
    return a.title.localeCompare(b.title);
  });
}
```

---

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| Recharts / Victory for data viz | Native SVG `<polyline>` / `<rect>` | Phase 4 decision | Zero bundle cost; full style control |
| Tailwind class for dynamic colors | inline `style={{ fill/backgroundColor }}` | Established Phase 2 | Required for Tailwind v4 purge safety |
| Sort by created_at or title | MongoDB aggregation + weighted activity score | Phase 2 (getActivitySortedProjects) | Manual projects sort fairly alongside code projects |

**Deprecated/outdated:**
- `Sparkline.tsx` bar chart: current implementation renders bars; Phase 4 replaces with line chart per locked decision.

---

## Open Questions

1. **Activity data in initial projects fetch vs separate per-project calls**
   - What we know: GET /api/projects already uses `getActivitySortedProjects()` which does a `$lookup` against `activity_logs` for the last 7 days. The sparkline for each card needs N days of intensity data.
   - What's unclear: Should the projects response include a `sparkline_data: number[]` field (intensity values for the display window), or should the client fetch activity per-project separately?
   - Recommendation: Add `sparkline_data` to the projects aggregation response — computed server-side during the existing `$lookup`. This avoids N client-side fetches. The heartbeat graph (detail page only) fetches its own activity endpoint separately since it needs more data.

2. **pinned_projects API surface**
   - What we know: Explicit pins are per-user, stored in Account document.
   - What's unclear: Is a dedicated `PUT /api/accounts/:id/pins` endpoint cleaner, or should the existing `PATCH /api/accounts/:id` handle it?
   - Recommendation: Dedicated `POST /api/accounts/:id/pins/:projectId` and `DELETE /api/accounts/:id/pins/:projectId` — follows the established `today` toggle pattern and keeps the PATCH route from growing unbounded.

---

## Validation Architecture

### Test Framework

| Property | Value |
|----------|-------|
| Framework | Vitest (vitest.config.ts in code/) |
| Config file | `code/vitest.config.ts` |
| Quick run command | `cd code && npx vitest run --reporter=verbose src/lib/recalculateIntensity.test.ts` |
| Full suite command | `cd code && npx vitest run` |

### Phase Requirements → Test Map

| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| ACTV-02 | recalculateIntensity() maps activityScore to 0–4 via percentile | unit | `npx vitest run src/lib/recalculateIntensity.test.ts` | ❌ Wave 0 |
| ACTV-02 | First-entry edge case returns intensity 2 | unit | same file | ❌ Wave 0 |
| ACTV-02 | activityScore=0 always returns intensity 0 | unit | same file | ❌ Wave 0 |
| ACTV-03 | POST /api/projects/:id/updates increments manual_updates_count (not reply_count) | unit | `npx vitest run src/app/api/projects/[id]/updates/route.test.ts` | ✅ exists — update test |
| ACTV-04 | POST /api/updates/:threadId/replies increments reply_count (not manual_updates_count) | unit | `npx vitest run src/app/api/updates/[threadId]/replies/route.test.ts` | ✅ exists — update test |
| ACTV-01 | GET /api/projects/:id/activity returns padded date array | unit | `npx vitest run src/app/api/projects/[id]/activity/route.test.ts` | ❌ Wave 0 |
| ACTV-01 | GET /api/projects/:id/activity?days=7 returns 7 entries | unit | same file | ❌ Wave 0 |

### Sampling Rate
- **Per task commit:** `cd code && npx vitest run src/lib/recalculateIntensity.test.ts src/app/api/projects/\\[id\\]/activity/route.test.ts`
- **Per wave merge:** `cd code && npx vitest run`
- **Phase gate:** Full suite green before `/gsd:verify-work`

### Wave 0 Gaps
- [ ] `code/src/lib/recalculateIntensity.test.ts` — covers ACTV-02 intensity calculation, first-entry edge case, zero-score case
- [ ] `code/src/app/api/projects/[id]/activity/route.test.ts` — covers ACTV-01 padded array, days param, empty project

*(Existing tests `route.test.ts` for updates and replies routes need assertions updated to verify correct field incremented per call type, but the files already exist — not Wave 0 gaps.)*

---

## Sources

### Primary (HIGH confidence)
- `TEAM-SYNC.md` §3.4 — `recalculateIntensity()` full algorithm with percentile buckets
- `TEAM-SYNC.md` §3.3 — `recordManualActivity()` spec and reply_count field
- `TEAM-SYNC.md` §5.6 — Heartbeat graph data source, intensity scale, sort spec
- `TEAM-SYNC.md` §7 (Activity section) — `GET /api/projects/:id/activity` route spec
- `code/src/lib/recordManualActivity.ts` — current implementation (read directly)
- `code/src/models/ActivityLog.ts` — schema with all required fields (read directly)
- `code/src/lib/projects.ts` — existing `getActivitySortedProjects()` aggregation (read directly)
- `code/src/components/Sparkline.tsx` — existing bar-chart sparkline being replaced (read directly)
- `.planning/phases/04-activity-and-heartbeat/04-CONTEXT.md` — all locked decisions

### Secondary (MEDIUM confidence)
- Existing route files for thread-create and reply-create — confirmed `recordManualActivity()` call sites

### Tertiary (LOW confidence)
- None — all findings verified against canonical spec or existing codebase

---

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH — all libraries already installed, no new deps needed
- Architecture patterns: HIGH — verified against TEAM-SYNC.md spec and existing code
- Pitfalls: HIGH — derived from direct code inspection and spec constraints
- Validation: HIGH — Vitest already configured and in use across the project

**Research date:** 2026-03-17
**Valid until:** 2026-04-17 (stable domain — MongoDB aggregation patterns and SVG rendering don't change rapidly)
