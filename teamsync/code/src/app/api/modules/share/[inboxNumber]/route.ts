/**
 * POST /api/modules/share/[inboxNumber] — host-gated accept / deny of a
 * share-publicly request (C-28).
 *
 * **HOST GATE (T-18-16):** only a host-role account may accept (commit to the
 * canonical repo) or deny. A member-role caller receives 403 `admin_only`. The
 * grep audit asserts the `role` check is present.
 *
 * - accept → `acceptShareRequest` (App-identity `commitAndPush` into the
 *   module sub-folder + close the inbox item) + `module_share_accepted` audit.
 * - deny  → `denyShareRequest` (close with reason, NO commit) +
 *   `module_share_denied` audit.
 *
 * **Path-confinement (T-18-17):** on accept, the committed path is constructed
 * from the validated `target_subfolder` enum + a sanitized filename, so the
 * commit can only ever land under `guides/` or `resources/`. The route never
 * commits a client-supplied absolute or `..`-bearing path.
 *
 * No bare Octokit (LM8) — every GitHub write flows through the 18-05 lib-gate.
 *
 * Error paths:
 *   - 400 invalid_body          — zod validation failure.
 *   - 401 Unauthorized          — withAuth (no/invalid JWT).
 *   - 401 session_expired       — OAuth refresh failed (D-NEW-3).
 *   - 403 admin_only            — caller is not a host.
 *   - 409 remote_diverged       — RemoteDivergedError on the canonical commit.
 *   - 500 share_decision_failed — unexpected error.
 */

import { publicErrorDetail } from '@/lib/http-errors';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { withAuth } from '@/lib/auth';
import { acceptShareRequest, denyShareRequest } from '@/lib/modules/share';
import { RemoteDivergedError } from '@/lib/github/write';
import { recordAudit } from '@/lib/audit';
import { RANGE, TEXT, parseWholeNumber } from '@/lib/limits';
import type mongoose from 'mongoose';

/**
 * The file the host accepts into the module repo: one plain `.md` name that
 * starts with a letter or digit (never empty, `.`, `..` or a path).
 */
const SHARE_FILENAME = /^[A-Za-z0-9][A-Za-z0-9._ -]*\.md$/;

const DecisionBodySchema = z
  .object({
    decision: z.enum(['accept', 'deny']),
    target_subfolder: z.enum(['guides', 'resources']).optional(),
    filename: z.string().max(TEXT.shareFilename).regex(SHARE_FILENAME).optional(),
    content: z.string().max(TEXT.shareBody).optional(),
    commit_message: z.string().max(TEXT.commitMessage).optional(),
    reason: z.string().max(TEXT.shareReason).optional(),
  })
  .refine(
    (b) =>
      b.decision === 'deny'
        ? typeof b.reason === 'string' && b.reason.length > 0
        : Boolean(b.target_subfolder) &&
          Boolean(b.filename) &&
          typeof b.content === 'string',
    { error: 'missing_decision_fields' },
  );

/**
 * Build a canonical sub-folder path from a validated subfolder + a sanitized
 * filename. Strips any path separators / `..` segments from the filename so the
 * commit is confined to the sub-folder (T-18-17).
 */
function buildTargetPath(subfolder: 'guides' | 'resources', filename: string): string {
  const safe = filename
    .replace(/\\/g, '/')
    .split('/')
    .pop()!
    .replace(/\.\.+/g, '.')
    .trim();
  return `${subfolder}/${safe}`;
}

export const POST = withAuth(async (req, ctx, user) => {
  // HOST GATE (T-18-16): non-host callers cannot accept/deny.
  if (user.role !== 'host') {
    return NextResponse.json({ error: 'admin_only' }, { status: 403 });
  }

  const { inboxNumber: inboxNumberRaw } = await ctx.params;
  // A plain whole number in GitHub's issue range (`1e3`, `0x10` and `1.0` are not).
  const inboxNumber = parseWholeNumber(inboxNumberRaw, RANGE.issueNumber);
  if (inboxNumber === null) {
    return NextResponse.json({ error: 'invalid_inbox_number' }, { status: 400 });
  }

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return NextResponse.json({ error: 'invalid_body' }, { status: 400 });
  }

  const parsed = DecisionBodySchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'invalid_body', detail: parsed.error.message },
      { status: 400 },
    );
  }

  const body = parsed.data;

  try {
    if (body.decision === 'accept') {
      const targetPath = buildTargetPath(body.target_subfolder!, body.filename!);
      const commitMessage =
        body.commit_message ?? `feat(modules): publish ${targetPath} via share-publicly`;
      await acceptShareRequest({
        adminAccount: user,
        inboxNumber,
        targetPath,
        content: body.content!,
        commitMessage,
      });
      await recordAudit({
        account_id: user._id as mongoose.Types.ObjectId,
        action: 'module_share_accepted',
        success: true,
        target_path: targetPath,
        inbox_issue_number: inboxNumber,
      });
    } else {
      await denyShareRequest({
        adminAccount: user,
        inboxNumber,
        reason: body.reason!,
      });
      await recordAudit({
        account_id: user._id as mongoose.Types.ObjectId,
        action: 'module_share_denied',
        success: true,
        inbox_issue_number: inboxNumber,
      });
    }

    return NextResponse.json({ ok: true }, { status: 200 });
  } catch (err) {
    if (err instanceof RemoteDivergedError) {
      return NextResponse.json({ error: 'remote_diverged' }, { status: 409 });
    }
    const e = err as Error;
    if (e.message?.includes('GitHub OAuth refresh failed')) {
      return NextResponse.json({ error: 'session_expired' }, { status: 401 });
    }
    return NextResponse.json(
      { error: 'share_decision_failed', detail: publicErrorDetail(e, '/api/modules/share/[inboxNumber]') },
      { status: 500 },
    );
  }
});
