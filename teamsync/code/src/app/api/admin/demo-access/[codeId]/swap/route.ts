import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth';
import { swapAccessCode } from '@/lib/demo-admin';
import { auditDemoAccess, bodyOf, demoAccessFailure, demoAccessGuard } from '../../_shared';

/**
 * POST /api/admin/demo-access/:codeId/swap `{ code }`: the same copy behind
 * the new code the Swap modal showed. The old code stops working and anyone
 * using it is signed out; the visitor is renamed to the new code.
 */
export const POST = withAuth(async (req, context, user) => {
  const refused = demoAccessGuard(user);
  if (refused) return refused;
  const { codeId } = await context.params;
  const body = await bodyOf(req);
  try {
    const done = await swapAccessCode(codeId, body.code);
    await auditDemoAccess(user, 'demo_code_swapped', codeId);
    return NextResponse.json(done);
  } catch (err) {
    return demoAccessFailure(err);
  }
});
