/**
 * POST /api/modules/share — request that content be published to the canonical
 * module repo (the "share publicly" flow, C-28).
 *
 * Account-scoped (no project context). Any authenticated member MAY request;
 * the request is materialized as a host-assigned PC-03 inbox item on
 * `example-org/teamsync-modules` via the Phase 17 inbox lib-gate (`createIssue`,
 * inside `shareContentPublicly`). The route NEVER constructs Octokit directly
 * (LM8 / T-18-19) — the only GitHub access happens inside the lib-gate.
 *
 * Audit: the route emits the `module_share_requested` row (T-18-18); the inbox
 * lib-gate separately emits its own `inbox_item_created` row.
 *
 * Error paths:
 *   - 400 invalid_body          — zod validation failure.
 *   - 401 Unauthorized          — withAuth (no/invalid JWT).
 *   - 401 session_expired       — OAuth refresh failed (D-NEW-3).
 *   - 412 no_admin_configured   — no host-role account to assign (Pitfall 8).
 *   - 500 share_failed          — unexpected error.
 */

import { publicErrorDetail } from '@/lib/http-errors';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { withAuth } from '@/lib/auth';
import { shareContentPublicly, NoAdminConfiguredError } from '@/lib/modules/share';
import { recordAudit } from '@/lib/audit';
import { rateLimitResponse } from '@/lib/rate-limit';
import { MODULE_ID_PATTERN } from '@/lib/modules/manifest';
import { TEXT } from '@/lib/limits';
import type mongoose from 'mongoose';

// module_id becomes a GitHub label and the title an issue title, so both are
// bounded; the body is bounded like an inbox issue body.
const ShareBodySchema = z.object({
  module_id: z.string().max(TEXT.moduleId).regex(MODULE_ID_PATTERN),
  content_title: z.string().min(1).max(TEXT.shareTitle),
  content_body: z.string().min(1).max(TEXT.shareBody),
  target_subfolder: z.enum(['guides', 'resources']),
});

export const POST = withAuth(async (req, _ctx, user) => {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return NextResponse.json({ error: 'invalid_body' }, { status: 400 });
  }

  const parsed = ShareBodySchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'invalid_body', detail: parsed.error.message },
      { status: 400 },
    );
  }

  const { module_id, content_title, content_body, target_subfolder } = parsed.data;

  // Each request opens an issue on the canonical module repo.
  const limited = await rateLimitResponse('moduleShare', user._id);
  if (limited) return limited;

  try {
    const result = await shareContentPublicly({
      account: user,
      moduleId: module_id,
      contentTitle: content_title,
      contentBody: content_body,
      targetSubfolder: target_subfolder,
    });

    await recordAudit({
      account_id: user._id as mongoose.Types.ObjectId,
      action: 'module_share_requested',
      success: true,
      module_id,
      inbox_issue_number: result.issue_number,
      inbox_issue_url: result.html_url,
    });

    return NextResponse.json(
      { issue_number: result.issue_number, html_url: result.html_url },
      { status: 201 },
    );
  } catch (err) {
    if (err instanceof NoAdminConfiguredError) {
      return NextResponse.json({ error: 'no_admin_configured' }, { status: 412 });
    }
    const e = err as Error;
    if (e.message?.includes('GitHub OAuth refresh failed')) {
      return NextResponse.json({ error: 'session_expired' }, { status: 401 });
    }
    return NextResponse.json(
      { error: 'share_failed', detail: publicErrorDetail(e, '/api/modules/share') },
      { status: 500 },
    );
  }
});
