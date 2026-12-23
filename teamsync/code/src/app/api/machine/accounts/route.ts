/**
 * GET /api/machine/accounts — machine-facing account roster (SR-06, SR-10,
 * SR-11). Dormant until the `withAuth` machine branch ships (plan 21-07); a
 * Bearer request 401s until then. Wired as a normal `withAuth(GET)` handler
 * so 21-07 can light it up without touching this file.
 *
 * SR-11 field list (all sourced from `getMachineRoster()` — see
 * `code/src/lib/machine-projection.ts`): name, status, role, tag_color,
 * avatar_url, working_on_today, plus `email`/`github_login` — the latter two
 * ONLY when the individual account's `machine_access_opt_in` is `true`
 * (SR-10, default off, never backfilled). The two encrypted GitHub OAuth
 * token fields and the account's password-hash field are NEVER present
 * (SR-06/G-06) — excluded by absence in `getMachineRoster()`'s projection,
 * not by a denylist here.
 */
import { withAuth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import { getMachineRoster } from '@/lib/machine-projection';
import { NextResponse } from 'next/server';

export const GET = withAuth(async (_req, _context, _user) => {
  await connectDB();
  const accounts = await getMachineRoster();
  return NextResponse.json({ accounts });
});
