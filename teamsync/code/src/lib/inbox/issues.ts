/**
 * Phase 17 PC-03 lib-gate for the GitHub Issues API + sub-issues API.
 *
 * **lib-gate pattern (PATTERNS S1):** every Phase 17 API route + React hook
 * goes through this module — no route ever calls Octokit Issues directly.
 * This is the single point of withFreshToken-wrapping (LM8), frontmatter
 * serialization on create/close (Plan 17-01 schema carrier), depth-2
 * sub-issue enforcement (LM10 + CONTEXT Area #10), and audit emission on
 * every state change.
 *
 * **withFreshToken wrap (LM8):** EVERY public function below wraps its
 * Octokit construction inside `withFreshToken(account, async (accessToken)
 * => { const octokit = makeGitHubClient(encryptToken(accessToken)); ... })`.
 * This is a hard contract — Plan 17-02 acceptance criteria greps the file
 * to enforce that every Octokit construction is preceded by a
 * `withFreshToken`. In practice we go through `makeGitHubClient` which
 * constructs the Octokit client internally; the same property holds and the
 * grep audit finds zero bare Octokit constructors here.
 *
 * **Audit emission (PATTERNS S5):** every state-changing call emits a
 * `recordAudit` row BEFORE returning — `inbox_item_created`,
 * `inbox_item_closed`, `inbox_item_reopened`, `inbox_item_updated`. The
 * route layer (Plan 17-03) MUST NOT re-emit these audits — duplication is a
 * recordAudit-contract violation.
 *
 * **LM10 sub-issue parameter:** `linkSubIssue` and `unlinkSubIssue` accept
 * `child_issue_id` (named `child_issue_id` rather than `child_number` to
 * make the LM10 contract unmistakable at the call site). The value is
 * forwarded to GitHub as `sub_issue_id` — the GitHub-internal numeric `id`
 * field, NOT the human-readable `number`. Mislabeling causes silent 404s.
 *
 * **Depth guard (CONTEXT Area #10):** before linking child→parent, we GET
 * the parent's `/parent`. A 200 response means the parent ALREADY has a
 * parent, which would put the new child at depth 3 — rejected with
 * `DepthExceededError` BEFORE any mutating call.
 */

import mongoose from 'mongoose';
import { encryptToken } from '@/lib/encryption';
import { withFreshToken } from '@/lib/github-app';
import { makeGitHubClient } from '@/lib/github/client';
import { recordAudit } from '@/lib/audit';
import { getOrFetchIssueList, invalidateIssueListsForRepo } from './cache';
import {
  parseFrontmatter,
  parseInboxBody,
  serializeFrontmatter,
  updateFrontmatter,
  upsertEstimateLine,
  type InboxFrontmatter,
} from './frontmatter';
import { extractDueDate } from './due-date';
import type { EstimateValue } from './rollup';
import type { AccountDocument } from '@/models/Account';
import { isDemoMode } from '@/lib/demo';
import { demoIssuesRequest } from '@/lib/demo-github';

// ─────────────────────────────────────────────────────────────────────────────
// Error classes
// ─────────────────────────────────────────────────────────────────────────────

/** Thrown when an Issue lookup hits a GitHub 404. */
export class InboxNotFoundError extends Error {
  constructor(public readonly issueNumber: number) {
    super(`Inbox issue #${issueNumber} not found`);
    this.name = 'InboxNotFoundError';
  }
}

/**
 * Thrown by `linkSubIssue` when the target parent ALREADY has a parent —
 * a third-level depth would violate the CONTEXT Area #10 cap of 2 levels.
 * Thrown BEFORE the POST sub_issues call (no GitHub mutation attempted).
 */
export class DepthExceededError extends Error {
  constructor(public readonly parentNumber: number) {
    super(
      `sub-issue depth exceeded (max 2): parent #${parentNumber} already has a parent`,
    );
    this.name = 'DepthExceededError';
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Shared types
// ─────────────────────────────────────────────────────────────────────────────

interface BaseArgs {
  owner: string;
  name: string;
  account: AccountDocument;
}

interface IssueSummary {
  issue_number: number;
  state: 'open' | 'closed';
  title: string;
  html_url: string;
  id: number;
  labels: Array<{ name: string; color?: string }>;
  assignees: Array<{ login: string; avatar_url?: string }>;
  created_at: string;
  updated_at: string;
  closed_at: string | null;
  /**
   * E-08 — OPTIONAL due date (`YYYY-MM-DD`) extracted from the Issue body
   * frontmatter. Surfaced on list rows AND the timeline so a browser never
   * needs the full body to render the due-date badge. Absent when the item has
   * no (valid) `due_date` frontmatter key.
   */
  due_date?: string;
}

interface IssueDetail extends IssueSummary {
  body: string;
  frontmatter: Record<string, unknown>;
  parent?: { number: number; id: number } | null;
}

/**
 * Plan 20-01 (PC-05 Timeline) — an IssueSummary enriched with the parsed
 * `estimated_time.manual` tier + `rollup` state from the Issue body
 * frontmatter. Returned by `listIssuesWithFrontmatter` so the timeline can
 * render a per-row estimate + the scope-at-a-glance aggregate WITHOUT the
 * browser ever touching the body (T-20-01: only the extracted estimate/rollup
 * keys are surfaced — never the full body).
 */
export interface IssueSummaryWithEstimate extends IssueSummary {
  estimated_time?: EstimateValue;
  rollup?: 'auto' | 'manual';
  /** Actual time recorded at close (front matter `actual_time`). */
  actual_time?: { value: number; unit: 'hours' | 'days' | 'weeks' | 'months' };
  /**
   * This task's sub-issue numbers, so the timeline can show a parent as the
   * sum of its children (rollup) and count each estimate once.
   */
  sub_issue_numbers?: number[];
}

interface CreateIssueResult {
  issue_number: number;
  html_url: string;
  node_id: string;
  id: number;
}

// ─────────────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────────────

type IssuesClient = Pick<ReturnType<typeof makeGitHubClient>, 'request'>;

/**
 * Runs `op` with a GitHub client for the account. The demo copy has no GitHub:
 * there `op` gets a client whose requests are answered from the demo's repo
 * snapshots and the copy's own task changes (lib/demo-github.ts).
 */
function withGitHub<T>(account: AccountDocument, op: (octokit: IssuesClient) => Promise<T>): Promise<T> {
  if (isDemoMode()) {
    const demoClient = { request: (route: string, params?: Record<string, unknown>) => demoIssuesRequest(route, params ?? {}) };
    return op(demoClient as unknown as IssuesClient);
  }
  return withFreshToken(account, async (accessToken) => op(makeGitHubClient(encryptToken(accessToken))));
}

function is404(err: unknown): boolean {
  if (err && typeof err === 'object' && 'status' in err) {
    return (err as { status: number }).status === 404;
  }
  return false;
}

function accountId(account: AccountDocument): mongoose.Types.ObjectId {
  return (account as unknown as { _id: mongoose.Types.ObjectId })._id;
}

/**
 * Map a raw GitHub Issue response into a normalized summary. Used by listIssues
 * (no body parse) and getIssue (extends with body+frontmatter).
 */
function summarize(d: {
  number: number;
  state: string;
  title: string;
  html_url: string;
  id: number;
  labels?: Array<{ name?: string; color?: string } | string>;
  assignees?: Array<{ login: string; avatar_url?: string }>;
  created_at: string;
  updated_at: string;
  closed_at: string | null;
}): IssueSummary {
  return {
    issue_number: d.number,
    state: d.state === 'closed' ? 'closed' : 'open',
    title: d.title,
    html_url: d.html_url,
    id: d.id,
    labels: (d.labels ?? []).map((l) =>
      typeof l === 'string' ? { name: l } : { name: l.name ?? '', color: l.color },
    ),
    assignees: (d.assignees ?? []).map((a) => ({ login: a.login, avatar_url: a.avatar_url })),
    created_at: d.created_at,
    updated_at: d.updated_at,
    closed_at: d.closed_at,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// createIssue
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Create a new GitHub Issue with optional frontmatter in the body.
 *
 * Flow:
 *   1. Compose final body via `serializeFrontmatter(frontmatter, body)`. Empty
 *      frontmatter is a no-op (body unchanged; no `---` block prepended).
 *   2. POST /repos/{owner}/{repo}/issues via withFreshToken-wrapped Octokit.
 *   3. Emit `inbox_item_created` audit with the new issue's number + url.
 *
 * Returns the created issue's `number`, `html_url`, `node_id`, and numeric
 * `id` (the LM10 key for downstream `linkSubIssue` calls).
 */
export async function createIssue(args: BaseArgs & {
  title: string;
  body: string;
  frontmatter?: InboxFrontmatter | Record<string, unknown>;
  labels?: string[];
  assignees?: string[];
}): Promise<CreateIssueResult> {
  // v2.0.6: surface the estimate as a human-readable line at the top of the body
  // prose (visible on github.com, where the YAML block is hidden).
  // serializeFrontmatter additionally suffixes the YAML estimate values with
  // their unit (`low: 2 hours`), so both the body AND the raw frontmatter read
  // naturally.
  const manualEstimate = (
    args.frontmatter as { estimated_time?: { manual?: unknown } } | undefined
  )?.estimated_time?.manual;
  const bodyWithEstimate =
    manualEstimate != null ? upsertEstimateLine(args.body, manualEstimate) : args.body;
  const finalBody = serializeFrontmatter(
    (args.frontmatter ?? {}) as Record<string, unknown>,
    bodyWithEstimate,
  );

  const res = await withGitHub(args.account, async (octokit) => {
    return octokit.request('POST /repos/{owner}/{repo}/issues', {
      owner: args.owner,
      repo: args.name,
      title: args.title,
      body: finalBody,
      labels: args.labels,
      assignees: args.assignees,
    });
  });

  const d = res.data as {
    number: number;
    html_url: string;
    node_id: string;
    id: number;
  };

  await recordAudit({
    account_id: accountId(args.account),
    action: 'inbox_item_created',
    repo: { owner: args.owner, name: args.name },
    success: true,
    inbox_issue_number: d.number,
    inbox_issue_url: d.html_url,
  });

  // Write-through invalidation: drop every cached issue_list for this repo so
  // the next list read (any user, any query variant) sees the new Issue.
  await invalidateIssueListsForRepo(args.owner, args.name);

  return {
    issue_number: d.number,
    html_url: d.html_url,
    node_id: d.node_id,
    id: d.id,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// getIssue
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Fetch a single Issue + parse its frontmatter.
 *
 * Maps GitHub 404 → `InboxNotFoundError` so route handlers can render a
 * dedicated not-found UI rather than a generic 500.
 */
export async function getIssue(args: BaseArgs & {
  issueNumber: number;
}): Promise<IssueDetail> {
  let res;
  try {
    res = await withGitHub(args.account, async (octokit) => {
      return octokit.request('GET /repos/{owner}/{repo}/issues/{issue_number}', {
        owner: args.owner,
        repo: args.name,
        issue_number: args.issueNumber,
      });
    });
  } catch (err) {
    if (is404(err)) throw new InboxNotFoundError(args.issueNumber);
    throw err;
  }

  const d = res.data as Parameters<typeof summarize>[0] & { body?: string };
  const body = d.body ?? '';
  // parseInboxBody normalizes `estimated_time.manual` (suffixed-string OR legacy
  // numeric+unit) back to the canonical numeric form so InboxItemDetail /
  // SubIssueRollup / the EstimatePicker always receive numbers.
  const { frontmatter, body: bodyProper } = parseInboxBody(body);
  return {
    ...summarize(d),
    body: bodyProper,
    frontmatter,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// listIssues
// ─────────────────────────────────────────────────────────────────────────────

/**
 * List Issues with optional filter args. No frontmatter parse — list views
 * don't need bodies; callers requesting details fetch the single issue via
 * `getIssue`.
 */
export async function listIssues(args: BaseArgs & {
  state?: 'open' | 'closed' | 'all';
  assignee?: string;
  labels?: string;
  per_page?: number;
  page?: number;
}): Promise<IssueSummary[]> {
  const state = args.state ?? 'open';
  const per_page = args.per_page ?? 100;
  const page = args.page ?? 1;

  // Read-through InboxCache (the Phase 17 PC-03 cache — previously built but
  // never wired in, so every list hit GitHub live; this call sits on the SSR
  // critical path of every /projects/[id] navigation). The key is PER-ACCOUNT:
  // access control here is GitHub's 403/404 on the live call, so a repo-scoped
  // key would let user B read a list user A cached for a repo B can't access.
  // Writes invalidate all variants via invalidateIssueListsForRepo.
  const cacheKey =
    `issue_list:${String(accountId(args.account))}:` +
    `${args.owner.toLowerCase()}/${args.name.toLowerCase()}:` +
    `state=${state}:assignee=${args.assignee ?? ''}:labels=${args.labels ?? ''}:` +
    `page=${page}:pp=${per_page}`;

  const { payload } = await getOrFetchIssueList<IssueSummary[]>({
    cache_key: cacheKey,
    repo_owner: args.owner.toLowerCase(),
    repo_name: args.name.toLowerCase(),
    fetcher: async () => {
      const res = await withGitHub(args.account, async (octokit) => {
        return octokit.request('GET /repos/{owner}/{repo}/issues', {
          owner: args.owner,
          repo: args.name,
          state,
          assignee: args.assignee,
          labels: args.labels,
          per_page,
          page,
        });
      });

      const items = (res.data ?? []) as Array<
        Parameters<typeof summarize>[0] & { body?: string }
      >;
      // GET /repos/{owner}/{repo}/issues returns issues AND pull requests —
      // filter PRs out (they have a `pull_request` property in the wire shape).
      return items
        .filter((it) => !('pull_request' in (it as Record<string, unknown>)))
        .map((it) => {
          const summary = summarize(it);
          // E-08: surface `due_date` on list rows. The list payload already
          // carries each issue's `body` (same as listIssuesWithFrontmatter), so
          // this is a zero-extra-request parse. No per-item fallback fetch here
          // (keeps listIssues lean on the SSR critical path); a row whose body
          // is absent simply renders without a due-date badge.
          if (typeof it.body === 'string') {
            const { frontmatter } = parseFrontmatter(it.body);
            const due = extractDueDate(frontmatter);
            if (due) summary.due_date = due;
          }
          return summary;
        });
    },
  });
  return payload;
}

// ─────────────────────────────────────────────────────────────────────────────
// listIssuesWithFrontmatter  (Plan 20-01 — timeline enrichment)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Pull the `estimated_time.manual` tier + `rollup` state + `due_date` (E-08)
 * out of a parsed frontmatter object. Returns only the timeline-relevant fields
 * (T-20-01: never the full body). Defensive: tolerates absent/malformed keys.
 */
function extractEstimate(
  frontmatter: Record<string, unknown>,
): Pick<IssueSummaryWithEstimate, 'estimated_time' | 'rollup' | 'due_date' | 'actual_time'> {
  const fm = frontmatter as Partial<InboxFrontmatter>;
  const out: Pick<
    IssueSummaryWithEstimate,
    'estimated_time' | 'rollup' | 'due_date' | 'actual_time'
  > = {};
  const actual = fm.actual_time;
  if (actual && typeof actual === 'object' && typeof actual.value === 'number') {
    out.actual_time = { value: actual.value, unit: actual.unit };
  }

  const manual = fm.estimated_time?.manual;
  if (manual && typeof manual === 'object') {
    out.estimated_time = manual as EstimateValue;
  }
  if (fm.rollup === 'auto' || fm.rollup === 'manual') {
    out.rollup = fm.rollup;
  }
  const due = extractDueDate(frontmatter);
  if (due) out.due_date = due;
  return out;
}

/**
 * List Issues AND attach each item's parsed `estimated_time.manual` + `rollup`
 * frontmatter — the timeline's enriched data source (RESEARCH § Data Source,
 * Option C / D-PP-20-03).
 *
 * Same args + same auth path (LM8: a single `withFreshToken` +
 * `makeGitHubClient` wrap, identical to `listIssues`) — purely additive; does
 * NOT modify `listIssues`/`getIssue`.
 *
 * **PRIMARY PATH (one API call):** `GET /repos/{owner}/{repo}/issues` already
 * returns each issue's `body` in the list payload. We KEEP the body (unlike
 * `listIssues`, which discards it) and run `parseFrontmatter` per item — zero
 * extra round-trips.
 *
 * **FALLBACK PATH (bounded):** if the list payload omits `body` on an item, we
 * fall back to a per-item `getIssue` for that item only (bounded to the page,
 * ≤ per_page). T-20-03: the primary path avoids fan-out entirely; the fallback
 * is capped at the page size and shares the same rate-limit posture as
 * `listIssues`.
 */
export async function listIssuesWithFrontmatter(args: BaseArgs & {
  state?: 'open' | 'closed' | 'all';
  assignee?: string;
  labels?: string;
  per_page?: number;
  page?: number;
}): Promise<IssueSummaryWithEstimate[]> {
  const res = await withGitHub(args.account, async (octokit) => {
    return octokit.request('GET /repos/{owner}/{repo}/issues', {
      owner: args.owner,
      repo: args.name,
      state: args.state ?? 'open',
      assignee: args.assignee,
      labels: args.labels,
      per_page: args.per_page ?? 100,
      page: args.page ?? 1,
    });
  });

  const raw = (res.data ?? []) as Array<
    Parameters<typeof summarize>[0] & { body?: string }
  >;
  // Same PR filter as listIssues — GET issues returns issues AND PRs.
  const issues = raw.filter(
    (it) => !('pull_request' in (it as Record<string, unknown>)),
  );

  const out: IssueSummaryWithEstimate[] = [];
  for (const it of issues) {
    const summary = summarize(it);
    // PRIMARY PATH: body present in the list payload → parse it directly.
    // parseInboxBody normalizes the estimate to numeric (suffixed-string OR
    // legacy numeric+unit) so the timeline aggregate arithmetic stays numeric.
    if (typeof it.body === 'string') {
      const { frontmatter } = parseInboxBody(it.body);
      out.push({ ...summary, ...extractEstimate(frontmatter) });
      continue;
    }
    // FALLBACK PATH: body absent on this list item → bounded per-item fetch.
    const detail = await getIssue({
      owner: args.owner,
      name: args.name,
      issueNumber: summary.issue_number,
      account: args.account,
    });
    out.push({ ...summary, ...extractEstimate(detail.frontmatter) });
  }

  // Parents: their sub-issue numbers, for the timeline's rollup. GitHub reports
  // how many children an issue has (sub_issues_summary); only those are asked.
  const parents = issues.filter(
    (it) => ((it as { sub_issues_summary?: { total?: number } }).sub_issues_summary?.total ?? 0) > 0,
  );
  for (const parent of parents) {
    const children = await withGitHub(args.account, async (octokit) =>
      octokit.request('GET /repos/{owner}/{repo}/issues/{issue_number}/sub_issues', {
        owner: args.owner,
        repo: args.name,
        issue_number: parent.number,
      }),
    );
    const item = out.find((o) => o.issue_number === parent.number);
    if (item) item.sub_issue_numbers = ((children.data ?? []) as Array<{ number: number }>).map((c) => c.number);
  }

  return out;
}

// ─────────────────────────────────────────────────────────────────────────────
// updateIssue
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Update an Issue. Three audit transitions:
 *   - `state: 'closed'` → `inbox_item_closed`
 *   - `state: 'open'` (reopen) → `inbox_item_reopened`
 *   - other mutations (title/body/labels/assignees) → `inbox_item_updated`
 *
 * When `state === 'closed'` OR `actualTime` is provided, we first GET the
 * existing body and use `updateFrontmatter` to merge `actual_time` into the
 * existing frontmatter — this preserves `context_files` and any other keys.
 * Both `state` AND `actualTime` go in a SINGLE PATCH.
 *
 * **v2.1.x sub-issue rollup write-back (INBOX-05):** `rollup` and/or
 * `estimatedTime` follow the SAME frontmatter-merge path as `actualTime` — a
 * single GET → `updateFrontmatter` → PATCH round-trip that preserves
 * `context_files` and every other existing key. Setting `rollup: 'manual'`
 * with `estimatedTime` pins the parent estimate; `rollup: 'auto'` reverts the
 * parent to the computed sum. Passing `estimatedTime: null` clears the pin.
 * These are NOT state transitions → audit emits `inbox_item_updated`.
 */
export async function updateIssue(args: BaseArgs & {
  issueNumber: number;
  title?: string;
  body?: string;
  state?: 'open' | 'closed';
  labels?: string[];
  assignees?: string[];
  actualTime?: { value: number; unit: 'hours' | 'days' | 'weeks' | 'months' };
  rollup?: 'auto' | 'manual';
  estimatedTime?: EstimateValue | null;
  // E-08: set/reschedule (`YYYY-MM-DD`) or clear (`null`) the due date.
  dueDate?: string | null;
  // v2.0.6: replace the frontmatter `context_files` list wholesale (the detail
  // view saves its whole draft in one PATCH). Empty array clears the key.
  contextFiles?: string[];
}): Promise<IssueSummary> {
  // Does this call mutate a frontmatter key (actual_time / rollup /
  // estimated_time.manual / due_date)? Any of these requires the GET → merge →
  // PATCH path. A plain `body` is NOT in this set on purpose: some callers (the
  // context-files route) pre-serialize the FULL body (frontmatter + prose) and
  // pass it as `body` for a raw pass-through — re-wrapping it here would DOUBLE
  // the `---` block. Callers that pass frontmatter-stripped prose (InboxItemDetail
  // Save) always also send `estimated_time`, so they take the merge path below —
  // where `args.body ?? current.body` re-serializes their prose with frontmatter.
  const mergesFrontmatter =
    args.actualTime !== undefined ||
    args.rollup !== undefined ||
    args.estimatedTime !== undefined ||
    args.dueDate !== undefined ||
    args.contextFiles !== undefined;

  // If we need to merge a frontmatter key, first read the current body.
  let mergedBody: string | undefined = args.body;
  if (mergesFrontmatter) {
    const current = await getIssue({
      owner: args.owner,
      name: args.name,
      issueNumber: args.issueNumber,
      account: args.account,
    });
    // An explicit body edit wins as the prose base; otherwise keep the stored
    // prose. Either way the frontmatter below is preserved via re-serialization.
    let bodyProper = args.body ?? current.body;
    // v2.0.6: keep the human-readable "**Estimated effort:** …" line in the body
    // prose in sync when the estimate changes (a `null` estimate clears it).
    if (args.estimatedTime !== undefined) {
      bodyProper = upsertEstimateLine(bodyProper, args.estimatedTime);
    }
    // Reconstruct content (frontmatter+body) so updateFrontmatter has the source string.
    const sourceContent = serializeFrontmatter(current.frontmatter, bodyProper);
    mergedBody = updateFrontmatter(sourceContent, (fm) => {
      const next: Record<string, unknown> = { ...fm };
      if (args.actualTime) {
        next.actual_time = { value: args.actualTime.value, unit: args.actualTime.unit };
      }
      if (args.rollup !== undefined) {
        next.rollup = args.rollup;
      }
      if (args.estimatedTime !== undefined) {
        // Merge into the existing estimated_time object (preserve any future
        // claude_* tiers). `null` clears the pinned manual value.
        const existing =
          (next.estimated_time as Record<string, unknown> | undefined) ?? {};
        if (args.estimatedTime === null) {
          const { manual: _manual, ...rest } = existing;
          void _manual;
          next.estimated_time = rest;
        } else {
          next.estimated_time = { ...existing, manual: args.estimatedTime };
        }
      }
      if (args.dueDate !== undefined) {
        // `null` clears the due date; a `YYYY-MM-DD` string sets/reschedules it.
        if (args.dueDate === null) {
          delete next.due_date;
        } else {
          next.due_date = args.dueDate;
        }
      }
      if (args.contextFiles !== undefined) {
        // Replace the list wholesale; an empty list removes the key entirely.
        if (args.contextFiles.length > 0) next.context_files = args.contextFiles;
        else delete next.context_files;
      }
      return next;
    });
  }

  const patchPayload: Record<string, unknown> = {
    owner: args.owner,
    repo: args.name,
    issue_number: args.issueNumber,
  };
  if (args.title !== undefined) patchPayload.title = args.title;
  if (mergedBody !== undefined) patchPayload.body = mergedBody;
  if (args.state !== undefined) patchPayload.state = args.state;
  if (args.labels !== undefined) patchPayload.labels = args.labels;
  if (args.assignees !== undefined) patchPayload.assignees = args.assignees;

  const res = await withGitHub(args.account, async (octokit) => {
    return octokit.request(
      'PATCH /repos/{owner}/{repo}/issues/{issue_number}',
      // Cast: payload is assembled dynamically (only set keys are present);
      // the typed Octokit endpoint requires the full param union, so we widen.
      patchPayload as {
        owner: string;
        repo: string;
        issue_number: number;
      } & Record<string, unknown>,
    );
  });

  const d = res.data as {
    number: number;
    html_url: string;
    state: string;
    title?: string;
    id?: number;
    labels?: Array<{ name?: string; color?: string } | string>;
    assignees?: Array<{ login: string; avatar_url?: string }>;
    created_at?: string;
    updated_at?: string;
    closed_at?: string | null;
  };

  // Decide the audit action.
  let action: 'inbox_item_closed' | 'inbox_item_reopened' | 'inbox_item_updated';
  if (args.state === 'closed') action = 'inbox_item_closed';
  else if (args.state === 'open') action = 'inbox_item_reopened';
  else action = 'inbox_item_updated';

  await recordAudit({
    account_id: accountId(args.account),
    action,
    repo: { owner: args.owner, name: args.name },
    success: true,
    inbox_issue_number: d.number,
    inbox_issue_url: d.html_url,
  });

  // Write-through invalidation: title/state/label edits all change list
  // content, so ANY successful update drops the repo's cached issue_lists
  // (broader than the route layer's state-gated search-cache invalidation).
  await invalidateIssueListsForRepo(args.owner, args.name);

  return summarize({
    number: d.number,
    state: d.state,
    title: d.title ?? '',
    html_url: d.html_url,
    id: d.id ?? 0,
    labels: d.labels,
    assignees: d.assignees,
    created_at: d.created_at ?? '',
    updated_at: d.updated_at ?? '',
    closed_at: d.closed_at ?? null,
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// linkSubIssue / unlinkSubIssue / listSubIssues  (LM10 territory)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Link `child_issue_id` as a sub-issue of `parent_number`.
 *
 * **LM10:** `child_issue_id` is the GitHub-internal numeric Issue `id`, NOT
 * the human-readable `number`. Callers can obtain this from `createIssue`'s
 * `id` return field or from `getIssue` (`.id`).
 *
 * **Depth guard (CONTEXT Area #10):** before posting, we GET `/parent` on
 * the proposed parent. A 200 means parent already has a parent → adding
 * this child would create depth-3, which we reject as `DepthExceededError`
 * WITHOUT calling POST /sub_issues. A 404 means the parent has no parent
 * (depth-1) → the new child sits at depth-2, which is allowed.
 */
export async function linkSubIssue(args: BaseArgs & {
  parent_number: number;
  /** GitHub-internal numeric Issue id (NOT issue number; LM10). */
  child_issue_id: number;
}): Promise<void> {
  await withGitHub(args.account, async (octokit) => {

    // 1. Depth guard — GET /parent. 200 = grandparent exists → reject.
    try {
      await octokit.request(
        'GET /repos/{owner}/{repo}/issues/{issue_number}/parent',
        { owner: args.owner, repo: args.name, issue_number: args.parent_number },
      );
      // If we got here, the parent already has a parent (depth would become 3).
      throw new DepthExceededError(args.parent_number);
    } catch (err) {
      if (err instanceof DepthExceededError) throw err;
      if (!is404(err)) throw err;
      // 404 → no grandparent; allowed.
    }

    // 2. Link.
    await octokit.request(
      'POST /repos/{owner}/{repo}/issues/{issue_number}/sub_issues',
      {
        owner: args.owner,
        repo: args.name,
        issue_number: args.parent_number,
        // LM10: parameter name is `sub_issue_id`. The value is the numeric
        // GitHub Issue id, NOT the human-readable issue number. Passing the
        // issue number here causes silent 404s.
        sub_issue_id: args.child_issue_id,
      },
    );
  });
}

/**
 * Unlink a previously linked sub-issue from its parent.
 *
 * LM10: `child_issue_id` is the numeric Issue id (NOT issue number).
 */
export async function unlinkSubIssue(args: BaseArgs & {
  parent_number: number;
  /** GitHub-internal numeric Issue id (NOT issue number; LM10). */
  child_issue_id: number;
}): Promise<void> {
  await withGitHub(args.account, async (octokit) => {
    await octokit.request(
      'DELETE /repos/{owner}/{repo}/issues/{issue_number}/sub_issue',
      {
        owner: args.owner,
        repo: args.name,
        issue_number: args.parent_number,
        sub_issue_id: args.child_issue_id,
      },
    );
  });
}

/**
 * List the sub-issues of a parent.
 */
export async function listSubIssues(args: BaseArgs & {
  parent_number: number;
}): Promise<Array<IssueSummary & { frontmatter?: Record<string, unknown> }>> {
  const res = await withGitHub(args.account, async (octokit) => {
    return octokit.request(
      'GET /repos/{owner}/{repo}/issues/{issue_number}/sub_issues',
      {
        owner: args.owner,
        repo: args.name,
        issue_number: args.parent_number,
      },
    );
  });
  const items = (res.data ?? []) as Array<Parameters<typeof summarize>[0] & { body?: string }>;
  return items.map((it) => ({
    ...summarize(it),
    ...(typeof it.body === 'string' ? { frontmatter: parseInboxBody(it.body).frontmatter } : {}),
  }));
}
