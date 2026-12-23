/**
 * GET/POST/DELETE /api/projects/[id]/inbox/[issueNumber]/sub-issues —
 * sub-issue link / unlink / list for a parent Issue.
 *
 * Thin HTTP orchestrator over the Plan 17-02 lib-gate (LM8). The depth-2 cap
 * (CONTEXT Area #10) is enforced server-side inside `linkSubIssue`, which
 * throws `DepthExceededError` BEFORE any GitHub mutation; this route maps that
 * to HTTP 422 `{ error: 'depth_exceeded' }` via `mapInboxError`.
 *
 * **LM10:** the link/unlink body carries `child_issue_id` — the GitHub-internal
 * numeric Issue `id`, NOT the human-readable issue `number`. Callers obtain it
 * from `createIssue` (`.id`) or `getIssue` (`.id`). Passing the issue number
 * here causes silent 404s on GitHub's sub_issues API.
 */

import { NextResponse } from 'next/server';
import { z } from 'zod';
import { withAuth } from '@/lib/auth';
import { linkSubIssue, unlinkSubIssue, listSubIssues } from '@/lib/inbox/issues';
import {
  validateProjectAndRepo,
  mapInboxError,
  readJsonBody,
  parseIssueNumberParam,
  GITHUB_ISSUE_ID_RANGE,
} from '../../_shared';
import { parseWholeNumber } from '@/lib/limits';

/**
 * LM10: `child_issue_id` is the GitHub-internal numeric Issue id (NOT the
 * issue number). Forwarded to GitHub's `sub_issue_id` param by the lib-gate.
 */
const LinkSubIssueBodySchema = z.object({
  child_issue_id: z.number().int().positive(),
});

/** The parent's issue number: a whole number in RANGE.issueNumber, else null. */
const parseParentNumber = parseIssueNumberParam;

// ─────────────────────────────────────────────────────────────────────────────
// GET — list sub-issues
// ─────────────────────────────────────────────────────────────────────────────

export const GET = withAuth(async (_req, ctx, user) => {
  const v = await validateProjectAndRepo(ctx, user);
  if (!v.ok) return v.error;
  const { repo } = v;

  const parent_number = await parseParentNumber(ctx);
  if (parent_number === null) {
    return NextResponse.json({ error: 'invalid_issue_number' }, { status: 400 });
  }

  try {
    const items = await listSubIssues({
      owner: repo.owner,
      name: repo.name,
      account: user,
      parent_number,
    });
    return NextResponse.json({ items, total: items.length }, { status: 200 });
  } catch (err) {
    return mapInboxError(err);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// POST — link a child as sub-issue (depth-2 cap → 422)
// ─────────────────────────────────────────────────────────────────────────────

export const POST = withAuth(async (req, ctx, user) => {
  const v = await validateProjectAndRepo(ctx, user);
  if (!v.ok) return v.error;
  const { repo } = v;

  const parent_number = await parseParentNumber(ctx);
  if (parent_number === null) {
    return NextResponse.json({ error: 'invalid_issue_number' }, { status: 400 });
  }

  const raw = await readJsonBody(req);
  if (!raw) return NextResponse.json({ error: 'invalid_body' }, { status: 400 });
  const parsed = LinkSubIssueBodySchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'invalid_body', detail: parsed.error.message },
      { status: 400 },
    );
  }

  try {
    await linkSubIssue({
      owner: repo.owner,
      name: repo.name,
      account: user,
      parent_number,
      child_issue_id: parsed.data.child_issue_id,
    });
    return NextResponse.json({ linked: true }, { status: 200 });
  } catch (err) {
    // DepthExceededError → 422 depth_exceeded (mapped in _shared.mapInboxError).
    return mapInboxError(err);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// DELETE — unlink a sub-issue
// ─────────────────────────────────────────────────────────────────────────────

export const DELETE = withAuth(async (req, ctx, user) => {
  const v = await validateProjectAndRepo(ctx, user);
  if (!v.ok) return v.error;
  const { repo } = v;

  const parent_number = await parseParentNumber(ctx);
  if (parent_number === null) {
    return NextResponse.json({ error: 'invalid_issue_number' }, { status: 400 });
  }

  const url = new URL(req.url);
  // Digits only (`1e21`, `0x10` and ` 12 ` are refused), a safe integer:
  // the same values the POST body's z.number().int().positive() accepts.
  const child_issue_id = parseWholeNumber(url.searchParams.get('child_issue_id'), GITHUB_ISSUE_ID_RANGE);
  if (child_issue_id === null) {
    return NextResponse.json(
      { error: 'invalid_body', detail: 'child_issue_id query param required (positive integer)' },
      { status: 400 },
    );
  }

  try {
    await unlinkSubIssue({
      owner: repo.owner,
      name: repo.name,
      account: user,
      parent_number,
      child_issue_id,
    });
    return new NextResponse(null, { status: 204 });
  } catch (err) {
    return mapInboxError(err);
  }
});
