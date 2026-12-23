/**
 * GET/PATCH /api/projects/[id]/inbox/[issueNumber] — read + update a single
 * project-scoped Issue.
 *
 * Thin HTTP orchestrator over the Plan 17-02 lib-gate (LM8). The lib-gate
 * wraps `withFreshToken` and emits the `inbox_item_*` audit on every state
 * change — the route MUST NOT re-emit.
 *
 * Methods:
 *   - GET   — fetch one Issue (+ parsed frontmatter) → { issue }.
 *   - PATCH — update / close / reopen. When `state` is present the route
 *             push-invalidates the cross-project search cache (D-PP-02 — only
 *             state transitions change My Inbox results; a body-only edit does
 *             not). `actual_time` is forwarded as `actualTime` so the lib-gate
 *             merges it into existing frontmatter without dropping keys.
 */

import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth';
import { getIssue, updateIssue } from '@/lib/inbox/issues';
import { invalidateSearchCache } from '@/lib/inbox/search';
import {
  validateProjectAndRepo,
  mapInboxError,
  readJsonBody,
  UpdateIssueBodySchema,
  parseIssueNumberParam,
} from '../_shared';
import type mongoose from 'mongoose';

/** Parse `issueNumber` from route params; null when not a whole number in RANGE.issueNumber. */
const parseIssueNumber = parseIssueNumberParam;

// ─────────────────────────────────────────────────────────────────────────────
// GET — read single Issue
// ─────────────────────────────────────────────────────────────────────────────

export const GET = withAuth(async (_req, ctx, user) => {
  const v = await validateProjectAndRepo(ctx, user);
  if (!v.ok) return v.error;
  const { repo } = v;

  const issueNumber = await parseIssueNumber(ctx);
  if (issueNumber === null) {
    return NextResponse.json({ error: 'invalid_issue_number' }, { status: 400 });
  }

  try {
    const issue = await getIssue({
      owner: repo.owner,
      name: repo.name,
      account: user,
      issueNumber,
    });
    return NextResponse.json({ issue }, { status: 200 });
  } catch (err) {
    return mapInboxError(err);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// PATCH — update / close / reopen
// ─────────────────────────────────────────────────────────────────────────────

export const PATCH = withAuth(async (req, ctx, user) => {
  const v = await validateProjectAndRepo(ctx, user);
  if (!v.ok) return v.error;
  const { repo } = v;

  const issueNumber = await parseIssueNumber(ctx);
  if (issueNumber === null) {
    return NextResponse.json({ error: 'invalid_issue_number' }, { status: 400 });
  }

  const raw = await readJsonBody(req);
  if (!raw) return NextResponse.json({ error: 'invalid_body' }, { status: 400 });
  const parsed = UpdateIssueBodySchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'invalid_body', detail: parsed.error.message },
      { status: 400 },
    );
  }

  // D-PP-02: only state transitions (close/reopen) change My Inbox search
  // results, so push-invalidate is gated on a state change.
  const isStateChange = parsed.data.state !== undefined;

  try {
    await updateIssue({
      owner: repo.owner,
      name: repo.name,
      account: user,
      issueNumber,
      title: parsed.data.title,
      body: parsed.data.body,
      state: parsed.data.state,
      labels: parsed.data.labels,
      assignees: parsed.data.assignees,
      actualTime: parsed.data.actual_time,
      // v2.1.x rollup write-back (INBOX-05): forwarded to the lib-gate
      // frontmatter merge. `rollup`/`estimated_time` are NOT state transitions,
      // so the search-cache invalidation below stays gated on `state`.
      rollup: parsed.data.rollup,
      estimatedTime: parsed.data.estimated_time,
      // E-08: forwarded to the lib-gate frontmatter merge (set / reschedule /
      // clear with null). Not a state transition — search cache stays gated on `state`.
      dueDate: parsed.data.due_date,
      // v2.0.6: the detail view saves its whole draft in one PATCH (context_files
      // included). Rides the same frontmatter-merge path.
      contextFiles: parsed.data.context_files,
    });

    if (isStateChange) {
      invalidateSearchCache(user._id as mongoose.Types.ObjectId);
    }

    return NextResponse.json(
      { issue_number: issueNumber, state: parsed.data.state ?? 'unchanged' },
      { status: 200 },
    );
  } catch (err) {
    return mapInboxError(err);
  }
});
