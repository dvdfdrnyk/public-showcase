/**
 * Folder-private shared helpers for the project-scoped inbox API routes
 * (Plan 17-03). All four route files import from here so the project-mode +
 * repo-access guard, the zod body schemas, and the lib-error → HTTP-status
 * mapper live in exactly one place.
 *
 * `validateProjectAndRepo` is a verbatim port of the same helper in
 * `code/src/app/api/projects/[id]/repo/file/write/route.ts` (lines 86-133),
 * adapted to drop `default_branch` from the return (the Issues lib-gate keys
 * only on owner+name). Same auth / v2-mode / repo-access-cache guarantees as
 * the Phase 12 write routes.
 *
 * `mapInboxError` mirrors that route's `mapWriteError`, swapping in the Issues
 * lib-gate error classes (`InboxNotFoundError`, `DepthExceededError`) and the
 * Phase 11 GitHub client classes (`RateLimitError`, `ForbiddenError`,
 * `NotFoundError`).
 *
 * **LM8:** no Octokit construction here — repo-access uses `checkRepoAccess`
 * inside `withFreshToken`; the grep audit finds zero bare Octokit constructors.
 */

import { publicErrorDetail } from '@/lib/http-errors';
import { hasGitHubToken } from '@/lib/github-tokens';
import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import mongoose from 'mongoose';
import { connectDB } from '@/lib/db';
import Project, { type ProjectDocument } from '@/models/Project';
import { withFreshToken, checkRepoAccess } from '@/lib/github-app';
import { getCachedAccess, refreshAccess } from '@/lib/github/access-cache';
import { InboxNotFoundError, DepthExceededError } from '@/lib/inbox/issues';
import { RateLimitError, ForbiddenError, NotFoundError } from '@/lib/github/client';
import type { AccountDocument } from '@/models/Account';
import { isDemoMode } from '@/lib/demo';
import { demoRepoAccess } from '@/lib/demo-github';
import { isValidGitHubOwner } from '@/lib/github/repo-name';
import {
  COUNT,
  RANGE,
  TEXT,
  TIME_UNIT_MAX,
  ACTUAL_TIME,
  hasForbiddenCharacters,
  isRealDate,
  parseWholeNumber,
} from '@/lib/limits';

// ─────────────────────────────────────────────────────────────────────────────
// validateProjectAndRepo — port of write/route.ts lines 86-133
// ─────────────────────────────────────────────────────────────────────────────

type ValidateOk = {
  ok: true;
  project: ProjectDocument & { _id: mongoose.Types.ObjectId };
  repo: { owner: string; name: string; default_branch: string };
};
type ValidateErr = { ok: false; error: NextResponse };

/**
 * connectDB → project exists → v2 mode (exactly one linked repo) → user has
 * OAuth token → user has live repo access (short-TTL access-cache, refreshed
 * via `withFreshToken` on miss). Returns the resolved project + repo on
 * success, or a pre-built NextResponse on any guard failure.
 */
export async function validateProjectAndRepo(
  ctx: { params: Promise<Record<string, string>> },
  user: AccountDocument,
): Promise<ValidateOk | ValidateErr> {
  await connectDB();
  const { id } = await ctx.params;

  const project = mongoose.isObjectIdOrHexString(id) ? await Project.findById(id) : null;
  if (!project) {
    return {
      ok: false,
      error: NextResponse.json({ error: 'project_not_found' }, { status: 404 }),
    };
  }
  if (!project.github_repos || project.github_repos.length !== 1) {
    return {
      ok: false,
      error: NextResponse.json({ error: 'not_v2_mode' }, { status: 412 }),
    };
  }
  if (!isDemoMode() && !(await hasGitHubToken(user))) {
    return {
      ok: false,
      error: NextResponse.json({ error: 'no_github_token' }, { status: 401 }),
    };
  }

  const repo = project.github_repos[0];
  const account_id = user._id as mongoose.Types.ObjectId;

  // Repo-access check via short-TTL cache (mirrors write/route.ts pattern).
  // #28: GitHub OAuth refresh failure surfaces as session_expired.
  const cachedAccess = isDemoMode()
    ? await demoRepoAccess(repo.owner, repo.name)
    : getCachedAccess(account_id, repo.owner, repo.name);
  if (cachedAccess !== null) {
    if (!cachedAccess.access) {
      return {
        ok: false,
        error: NextResponse.json({ error: 'no_repo_access' }, { status: 403 }),
      };
    }
  } else {
    try {
      const accessCheck = await withFreshToken(user, async (accessToken) => {
        return await checkRepoAccess(accessToken, repo.owner, repo.name);
      });
      refreshAccess(account_id, repo.owner, repo.name, accessCheck);
      if (!accessCheck.access) {
        return {
          ok: false,
          error: NextResponse.json({ error: 'no_repo_access' }, { status: 403 }),
        };
      }
    } catch (err) {
      const e = err as Error;
      if (e.message?.includes('GitHub OAuth refresh failed')) {
        return {
          ok: false,
          error: NextResponse.json({ error: 'session_expired' }, { status: 401 }),
        };
      }
      throw err;
    }
  }

  return { ok: true, project: project as ValidateOk['project'], repo };
}

// ─────────────────────────────────────────────────────────────────────────────
// Body parsing + zod schemas (T-17-09 / T-17-11 tampering mitigations)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * The `[issueNumber]` path param: a whole number written plainly within
 * RANGE.issueNumber (`1e3`, `0x10`, ` 12 ` and `12.0` are refused); null
 * otherwise, which the routes answer with 400 invalid_issue_number.
 */
export async function parseIssueNumberParam(
  ctx: { params: Promise<Record<string, string>> },
): Promise<number | null> {
  const { issueNumber } = await ctx.params;
  return parseWholeNumber(issueNumber, RANGE.issueNumber);
}

/**
 * GitHub's internal issue ids (the sub-issue routes' `child_issue_id`, NOT the
 * issue number) are past 2^31 already, so they get the safe-integer range
 * rather than RANGE.issueNumber. lib/limits.ts has no range for them.
 */
export const GITHUB_ISSUE_ID_RANGE = { min: 1, max: Number.MAX_SAFE_INTEGER } as const;

/** Safe JSON body parser. Returns null on parse error so callers return 400. */
export async function readJsonBody(
  req: NextRequest,
): Promise<Record<string, unknown> | null> {
  try {
    return (await req.json()) as Record<string, unknown>;
  } catch {
    return null;
  }
}

const UNIT = z.enum(['hours', 'days', 'weeks', 'months']);

/**
 * Point or range estimate — same UX surface, two shapes (17-CONTEXT Area #4).
 * Each amount is above 0 and at most TIME_UNIT_MAX[unit]; a range runs low to
 * high.
 */
export const EstimateValueSchema = z.union([
  z
    .object({ value: z.number().positive(), unit: UNIT })
    .refine((e) => e.value <= TIME_UNIT_MAX[e.unit], 'estimate is too large'),
  z
    .object({ low: z.number().positive(), high: z.number().positive(), unit: UNIT })
    .refine((e) => e.low <= e.high && e.high <= TIME_UNIT_MAX[e.unit], 'estimate range is out of order or too large'),
]);

/**
 * Time spent on an issue (closing it): at least ACTUAL_TIME.min and at most
 * TIME_UNIT_MAX[unit], the range the Close Issue dialog states ("Actual time
 * must be 0.25–2,000 hours"). The 0.25 step is the field's; any value in the
 * range is kept.
 */
const ActualTimeSchema = z
  .object({ value: z.number().min(ACTUAL_TIME.min), unit: UNIT })
  .refine((t) => t.value <= TIME_UNIT_MAX[t.unit], 'actual time is too large');

/** A real calendar date `YYYY-MM-DD` within RANGE.year (E-08 inbox due dates). */
export const DueDateSchema = z.string().refine((d) => isRealDate(d), 'not a real date');

/** One line: no control, direction or zero-width characters (lib/limits.ts). */
const OneLine = (max: number) =>
  z
    .string()
    .min(1)
    .max(max)
    .refine((s) => !hasForbiddenCharacters(s), 'contains characters a single line may not hold');

/**
 * A context file: a repo-relative path or a `[[wikilink]]` (the detail view
 * saves both; repo paths may hold spaces), at most TEXT.contextPath
 * characters, no control or direction characters and no `..` segment.
 */
export function isContextFileEntry(entry: string): boolean {
  if (entry.length > TEXT.contextPath || hasForbiddenCharacters(entry)) return false;
  const inner = entry.trim().replace(/^\[\[/, '').replace(/\]\]$/, '');
  return !inner.split(/[\\/]/).some((segment) => segment.trim() === '..');
}
const ContextFilesSchema = z
  .array(z.string().refine(isContextFileEntry, 'not a context file path'))
  .max(COUNT.contextFiles);

/** GitHub's label rules: one line of at most TEXT.issueLabel characters; at most COUNT.issueLabels. */
const LabelsSchema = z.array(OneLine(TEXT.issueLabel)).max(COUNT.issueLabels);
/** GitHub logins (lib/github/repo-name.ts); GitHub allows COUNT.issueAssignees per issue. */
const AssigneesSchema = z
  .array(z.string().refine((login) => isValidGitHubOwner(login), 'not a GitHub login'))
  .max(COUNT.issueAssignees);

/** Frontmatter accepted on create. `z.strictObject` rejects unknown keys (T-17-09). */
export const InboxFrontmatterSchema = z.strictObject({
  // Same caps as the PATCH body's context_files.
  context_files: ContextFilesSchema.optional(),
  estimated_time: z
    .object({ manual: EstimateValueSchema.optional() })
    .optional(),
  // E-08: optional due date, stored in the issue-body frontmatter (GitHub
  // Issues have no native due date). Same carrier as context_files/estimate.
  due_date: DueDateSchema.optional(),
});

/** POST create body. `z.strictObject` rejects unknown keys (T-17-09). */
export const CreateIssueBodySchema = z.strictObject({
  title: OneLine(TEXT.issueTitle),
  body: z.string().max(TEXT.issueBody),
  frontmatter: InboxFrontmatterSchema.optional(),
  labels: LabelsSchema.optional(),
  assignees: AssigneesSchema.optional(),
});

/**
 * PATCH update body — at least one field required; `z.strictObject` per T-17-09.
 *
 * v2.1.x sub-issue rollup write-back (INBOX-05): `rollup` pins/un-pins the
 * parent estimate, `estimated_time` carries the pinned value (`null` clears
 * the pin). Both ride the lib-gate's frontmatter-merge path alongside the
 * existing `actual_time` handling. `estimated_time` reuses `EstimateValueSchema`
 * (point OR range) — identical shape to the create-frontmatter `manual` tier.
 */
export const UpdateIssueBodySchema = z
  .strictObject({
    title: OneLine(TEXT.issueTitle).optional(),
    body: z.string().max(TEXT.issueBody).optional(),
    state: z.enum(['open', 'closed']).optional(),
    labels: LabelsSchema.optional(),
    assignees: AssigneesSchema.optional(),
    actual_time: ActualTimeSchema.optional(),
    rollup: z.enum(['auto', 'manual']).optional(),
    estimated_time: EstimateValueSchema.nullable().optional(),
    // E-08: set/reschedule (`YYYY-MM-DD`) or clear (`null`) the due date; rides
    // the same frontmatter-merge path as actual_time/estimated_time.
    due_date: DueDateSchema.nullable().optional(),
    // v2.0.6: the detail view saves its whole draft in one PATCH — context_files
    // included (lenient string[]: entries may be plain paths OR `[[wikilinks]]`).
    // Rides the same frontmatter-merge path; an empty array clears the key.
    context_files: ContextFilesSchema.optional(),
  })
  .refine((obj) => Object.keys(obj).length > 0, 'at least one field required');

// ─────────────────────────────────────────────────────────────────────────────
// mapInboxError — mirror of write/route.ts mapWriteError
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Map a lib-gate / GitHub-client error to a typed HTTP NextResponse. Shared by
 * every inbox route so the status-code contract is single-sourced.
 */
export function mapInboxError(err: unknown): NextResponse {
  if (err instanceof RateLimitError) {
    return NextResponse.json(
      { error: 'rate_limited', resets_at: err.resets_at ?? null },
      { status: 429 },
    );
  }
  if (err instanceof ForbiddenError) {
    return NextResponse.json({ error: 'no_repo_access' }, { status: 403 });
  }
  if (err instanceof DepthExceededError) {
    return NextResponse.json({ error: 'depth_exceeded' }, { status: 422 });
  }
  if (err instanceof InboxNotFoundError || err instanceof NotFoundError) {
    return NextResponse.json({ error: 'issue_not_found' }, { status: 404 });
  }
  const e = err as Error;
  if (e?.name === 'ForbiddenError') {
    return NextResponse.json({ error: 'no_repo_access' }, { status: 403 });
  }
  if (e?.name === 'NotFoundError') {
    return NextResponse.json({ error: 'issue_not_found' }, { status: 404 });
  }
  if (e?.message?.includes('GitHub OAuth refresh failed')) {
    return NextResponse.json({ error: 'session_expired' }, { status: 401 });
  }
  return NextResponse.json(
    { error: 'inbox_failed', detail: publicErrorDetail(err, '/api/projects/[id]/inbox/_shared') },
    { status: 500 },
  );
}
