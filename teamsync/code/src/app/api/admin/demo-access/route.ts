import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth';
import { createAccessCode, demoAccessOverview } from '@/lib/demo-admin';
import { auditDemoAccess, bodyOf, demoAccessFailure, demoAccessGuard } from './_shared';

/**
 * GET /api/admin/demo-access: every access code (decrypted for the host),
 * newest first, with the summary line's numbers.
 *
 * POST /api/admin/demo-access `{ label, code }`: creates an active code for
 * `label`, the one the New code modal showed. 409 `slots_full` when every
 * slot is taken, 409 `code_taken` if the code is somehow in use.
 */
export const GET = withAuth(async (_req, _context, user) => {
  const refused = demoAccessGuard(user);
  if (refused) return refused;
  try {
    return NextResponse.json(await demoAccessOverview());
  } catch (err) {
    return demoAccessFailure(err);
  }
});

export const POST = withAuth(async (req, _context, user) => {
  const refused = demoAccessGuard(user);
  if (refused) return refused;
  const body = await bodyOf(req);
  try {
    const made = await createAccessCode(body.label, body.code);
    await auditDemoAccess(user, 'demo_code_created', made.codeId);
    return NextResponse.json(made, { status: 201 });
  } catch (err) {
    return demoAccessFailure(err);
  }
});
