/**
 * POST/DELETE /api/projects/[id]/inbox/[issueNumber]/context-files —
 * attach / detach a repo-relative context-file path on an Issue's frontmatter
 * `context_files` list (17-CONTEXT Area #9).
 *
 * Thin HTTP orchestrator over the Plan 17-02 lib-gate (LM8). Flow per request:
 *   1. `getIssue` → current { frontmatter, body }.
 *   2. Reconstruct the source content via `serializeFrontmatter` so
 *      `updateFrontmatter` has a string to mutate.
 *   3. POST adds the path (deduped via Set); DELETE removes it.
 *   4. `updateIssue({ body: newBody })` writes back — the lib-gate emits the
 *      `inbox_item_updated` audit for the body mutation.
 *   5. The route ALSO emits a semantic `context_file_attached` /
 *      `context_file_detached` audit. **This double-emit is intentional and
 *      plan-sanctioned** (Plan 17-03 Task 2): the lib-level row records the
 *      generic body update; the route-level row records the specific
 *      attach/detach action — they are two distinct logical events, not a
 *      duplicate of the same action.
 *
 * **T-17-11 path-traversal mitigation:** zod regex restricts paths to
 * `[a-zA-Z0-9_\-./]` and the route explicitly rejects any `..` segment.
 *
 * Limits (lib/limits.ts): a path is at most TEXT.contextPath characters; an
 * issue holds at most COUNT.contextFiles context files, and the issue body it
 * writes back at most TEXT.issueBody characters (GitHub's own limit). The
 * same route serves the demo copy (lib/demo-github.ts answers the issue reads
 * and writes there), so the caps hold in both.
 */

import { NextResponse } from 'next/server';
import { z } from 'zod';
import { withAuth } from '@/lib/auth';
import { getIssue, updateIssue } from '@/lib/inbox/issues';
import { serializeFrontmatter, updateFrontmatter } from '@/lib/inbox/frontmatter';
import { recordAudit } from '@/lib/audit';
import {
  validateProjectAndRepo,
  mapInboxError,
  readJsonBody,
  parseIssueNumberParam,
  isContextFileEntry,
} from '../../_shared';
import { COUNT, TEXT, tooLongMessage, tooManyMessage } from '@/lib/limits';
import type mongoose from 'mongoose';

/** T-17-11: constrained charset; `..` segments rejected separately below. */
const ContextPathSchema = z
  .string()
  .min(1)
  .max(TEXT.contextPath)
  .regex(/^[a-zA-Z0-9_\-./]+$/, 'path contains disallowed characters');
const AttachBodySchema = z.object({ path: ContextPathSchema });

/** Reject any path containing a `..` path segment (defense-in-depth, T-17-11). */
function hasTraversal(path: string): boolean {
  return path.split('/').some((seg) => seg === '..');
}

const parseIssueNumber = parseIssueNumberParam;

/** Read current Issue → return reconstructed source content string + frontmatter. */
async function readSourceContent(
  repo: { owner: string; name: string },
  user: Parameters<typeof getIssue>[0]['account'],
  issueNumber: number,
): Promise<string> {
  const issue = await getIssue({
    owner: repo.owner,
    name: repo.name,
    account: user,
    issueNumber,
  });
  return serializeFrontmatter(issue.frontmatter, issue.body);
}

// ─────────────────────────────────────────────────────────────────────────────
// POST — attach a context file
// ─────────────────────────────────────────────────────────────────────────────

export const POST = withAuth(async (req, ctx, user) => {
  const v = await validateProjectAndRepo(ctx, user);
  if (!v.ok) return v.error;
  const { repo } = v;

  const issueNumber = await parseIssueNumber(ctx);
  if (issueNumber === null) {
    return NextResponse.json({ error: 'invalid_issue_number' }, { status: 400 });
  }

  const raw = await readJsonBody(req);
  if (!raw) return NextResponse.json({ error: 'invalid_body' }, { status: 400 });
  const parsed = AttachBodySchema.safeParse(raw);
  if (!parsed.success || hasTraversal(parsed.data.path)) {
    return NextResponse.json(
      { error: 'invalid_body', detail: parsed.success ? 'path traversal rejected' : parsed.error.message },
      { status: 400 },
    );
  }
  const path = parsed.data.path;

  try {
    const source = await readSourceContent(repo, user, issueNumber);
    let contextFiles: string[] = [];
    let full = false;
    const newBody = updateFrontmatter(source, (fm) => {
      const existing = (fm.context_files as string[] | undefined) ?? [];
      // An issue holds at most COUNT.contextFiles: a new path past that is refused.
      if (!existing.includes(path) && existing.length >= COUNT.contextFiles) {
        full = true;
        return fm;
      }
      contextFiles = Array.from(new Set([...existing, path]));
      return { ...fm, context_files: contextFiles };
    });
    if (full) {
      return NextResponse.json(
        { error: 'invalid_body', detail: tooManyMessage('An issue', COUNT.contextFiles, 'context files') },
        { status: 400 },
      );
    }
    if (newBody.length > TEXT.issueBody) {
      return NextResponse.json(
        { error: 'invalid_body', detail: tooLongMessage('Body', TEXT.issueBody) },
        { status: 400 },
      );
    }

    // Lib-gate emits inbox_item_updated for the body write.
    await updateIssue({
      owner: repo.owner,
      name: repo.name,
      account: user,
      issueNumber,
      body: newBody,
    });

    // Route-level semantic audit (intentional double-emit per Plan 17-03).
    await recordAudit({
      account_id: user._id as mongoose.Types.ObjectId,
      action: 'context_file_attached',
      repo: { owner: repo.owner, name: repo.name },
      success: true,
      inbox_issue_number: issueNumber,
      context_file_path: path,
    });

    return NextResponse.json({ context_files: contextFiles }, { status: 200 });
  } catch (err) {
    return mapInboxError(err);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// DELETE — detach a context file
// ─────────────────────────────────────────────────────────────────────────────

export const DELETE = withAuth(async (req, ctx, user) => {
  const v = await validateProjectAndRepo(ctx, user);
  if (!v.ok) return v.error;
  const { repo } = v;

  const issueNumber = await parseIssueNumber(ctx);
  if (issueNumber === null) {
    return NextResponse.json({ error: 'invalid_issue_number' }, { status: 400 });
  }

  const url = new URL(req.url);
  const path = url.searchParams.get('path');
  if (!path) {
    return NextResponse.json(
      { error: 'invalid_body', detail: 'path query param required' },
      { status: 400 },
    );
  }
  // Any entry the issue can hold may be detached: the PATCH stores paths with
  // spaces and [[wikilinks]] (isContextFileEntry), which attach's stricter
  // character set refuses, so detaching uses the stored-entry rule.
  if (!isContextFileEntry(path)) {
    return NextResponse.json({ error: 'invalid_body', detail: 'not a context file path' }, { status: 400 });
  }

  try {
    const source = await readSourceContent(repo, user, issueNumber);
    let contextFiles: string[] = [];
    const newBody = updateFrontmatter(source, (fm) => {
      const existing = (fm.context_files as string[] | undefined) ?? [];
      contextFiles = existing.filter((p) => p !== path);
      return { ...fm, context_files: contextFiles };
    });

    await updateIssue({
      owner: repo.owner,
      name: repo.name,
      account: user,
      issueNumber,
      body: newBody,
    });

    await recordAudit({
      account_id: user._id as mongoose.Types.ObjectId,
      action: 'context_file_detached',
      repo: { owner: repo.owner, name: repo.name },
      success: true,
      inbox_issue_number: issueNumber,
      context_file_path: path,
    });

    return NextResponse.json({ context_files: contextFiles }, { status: 200 });
  } catch (err) {
    return mapInboxError(err);
  }
});
