/**
 * GET/POST /api/projects/[id]/inbox — project-scoped inbox list + create.
 *
 * Thin HTTP orchestrator over the Plan 17-02 lib-gate (`@/lib/inbox/issues`).
 * Routes NEVER call Octokit directly (LM8) — every GitHub Issues call flows
 * through the lib-gate, which wraps `withFreshToken` internally and emits the
 * `inbox_item_*` audit rows. The route therefore MUST NOT re-emit those audits
 * (one recordAudit row per state-changing request — lib-level here).
 *
 * Methods:
 *   - GET  — list Issues for the project's linked repo → { items, total }.
 *   - POST — create a new Issue (frontmatter serialized into the body by the
 *            lib-gate) → 201 { issue_number, html_url }. On success the route
 *            push-invalidates the cross-project search cache (D-PP-02) so a
 *            sibling tab's My Inbox sees the new Issue immediately.
 *
 * Error paths (via `mapInboxError`, shared from ./_shared):
 *   - 400 invalid_body         — zod validation failure.
 *   - 401 Unauthorized         — withAuth (no/invalid JWT).
 *   - 401 no_github_token      — user has no stored OAuth token.
 *   - 401 session_expired      — OAuth refresh failed (D-NEW-3).
 *   - 403 no_repo_access       — lost repo access.
 *   - 404 project_not_found    — unknown project id.
 *   - 404 issue_not_found      — InboxNotFoundError (downstream routes).
 *   - 412 not_v2_mode          — project.github_repos.length !== 1.
 *   - 422 depth_exceeded       — DepthExceededError (sub-issues route).
 *   - 429 rate_limited         — GitHub rate-limit hit.
 *   - 500 inbox_failed         — unexpected error.
 */

import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth';
import { createIssue, listIssues, listIssuesWithFrontmatter } from '@/lib/inbox/issues';
import { invalidateSearchCache } from '@/lib/inbox/search';
import {
  validateProjectAndRepo,
  mapInboxError,
  readJsonBody,
  CreateIssueBodySchema,
} from './_shared';
import type mongoose from 'mongoose';
import { RANGE, parseWholeNumber } from '@/lib/limits';

// ─────────────────────────────────────────────────────────────────────────────
// GET — list Issues
// ─────────────────────────────────────────────────────────────────────────────

export const GET = withAuth(async (req, ctx, user) => {
  const v = await validateProjectAndRepo(ctx, user);
  if (!v.ok) return v.error;
  const { repo } = v;

  const url = new URL(req.url);
  const stateParam = url.searchParams.get('state');
  const state: 'open' | 'closed' | 'all' =
    stateParam === 'closed' || stateParam === 'all' ? stateParam : 'open';
  // Each distinct page/per_page is its own cache key and a live GitHub call:
  // both must be whole numbers in range (RANGE.page, RANGE.perPage), else 400.
  // Absent, they default to page 1 of 30.
  const perPageRaw = url.searchParams.get('per_page');
  const pageRaw = url.searchParams.get('page');
  const per_page = perPageRaw === null ? 30 : parseWholeNumber(perPageRaw, RANGE.perPage);
  const page = pageRaw === null ? 1 : parseWholeNumber(pageRaw, RANGE.page);
  if (per_page === null || page === null) {
    return NextResponse.json({ error: 'invalid_query' }, { status: 400 });
  }
  // Plan 20-01 (PC-05 Timeline): opt-in frontmatter enrichment. When
  // `include=frontmatter`, each item carries its parsed estimated_time +
  // rollup (server-side parse via the lib-gate; T-20-01 returns only those
  // keys, never the full body). Without the param, behavior is byte-identical
  // to Phase 17 (listIssues, no body).
  const include = url.searchParams.get('include');

  try {
    const items =
      include === 'frontmatter'
        ? await listIssuesWithFrontmatter({
            owner: repo.owner,
            name: repo.name,
            account: user,
            state,
            per_page,
            page,
          })
        : await listIssues({
            owner: repo.owner,
            name: repo.name,
            account: user,
            state,
            per_page,
            page,
          });
    return NextResponse.json({ items, total: items.length }, { status: 200 });
  } catch (err) {
    return mapInboxError(err);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// POST — create Issue
// ─────────────────────────────────────────────────────────────────────────────

export const POST = withAuth(async (req, ctx, user) => {
  const v = await validateProjectAndRepo(ctx, user);
  if (!v.ok) return v.error;
  const { repo } = v;

  const raw = await readJsonBody(req);
  if (!raw) return NextResponse.json({ error: 'invalid_body' }, { status: 400 });
  const parsed = CreateIssueBodySchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'invalid_body', detail: parsed.error.message },
      { status: 400 },
    );
  }

  try {
    const result = await createIssue({
      owner: repo.owner,
      name: repo.name,
      account: user,
      title: parsed.data.title,
      body: parsed.data.body,
      frontmatter: parsed.data.frontmatter,
      labels: parsed.data.labels,
      assignees: parsed.data.assignees,
    });

    // D-PP-02: push-invalidate cross-project search so the new Issue shows up
    // in My Inbox immediately (no await — synchronous Map delete). The lib-gate
    // already emitted the inbox_item_created audit; the route does NOT re-emit.
    invalidateSearchCache(user._id as mongoose.Types.ObjectId);

    return NextResponse.json(
      { issue_number: result.issue_number, html_url: result.html_url },
      { status: 201 },
    );
  } catch (err) {
    return mapInboxError(err);
  }
});
