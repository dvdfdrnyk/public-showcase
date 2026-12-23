/**
 * POST /api/modules/seed — one-time / idempotent canonical-repo seed (C-29 /
 * MODULE-10).
 *
 * **HOST GATE (T-18-16):** only a host-role account may trigger the seed; a
 * member-role caller receives 403 `admin_only`. The grep audit asserts the
 * `role` check is present.
 *
 * Delegates to `seedModulesRepo` (App-identity, empty-repo-safe, idempotent).
 * No bare Octokit (LM8) — the seed lib owns the GitHub writes via the
 * installation Octokit.
 *
 * Error paths:
 *   - 401 Unauthorized — withAuth (no/invalid JWT).
 *   - 403 admin_only   — caller is not a host.
 *   - 500 seed_failed  — unexpected error.
 */

import { publicErrorDetail } from '@/lib/http-errors';
import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth';
import { seedModulesRepo } from '@/lib/modules/seed';

export const POST = withAuth(async (_req, _ctx, user) => {
  // HOST GATE (T-18-16): non-host callers cannot seed the canonical repo.
  if (user.role !== 'host') {
    return NextResponse.json({ error: 'admin_only' }, { status: 403 });
  }

  try {
    const { committed } = await seedModulesRepo({ adminAccount: user });
    return NextResponse.json({ committed }, { status: 200 });
  } catch (err) {
    const e = err as Error;
    return NextResponse.json(
      { error: 'seed_failed', detail: publicErrorDetail(e, '/api/modules/seed') },
      { status: 500 },
    );
  }
});
