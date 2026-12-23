import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth';
import { suspendAccessCode } from '@/lib/demo-admin';
import { auditDemoAccess, demoAccessFailure, demoAccessGuard } from '../../_shared';

/**
 * POST /api/admin/demo-access/:codeId/suspend: the code stops and anyone using
 * it is signed out; its copy is archived, then dropped, freeing its slot.
 * Takes several seconds (it waits out the demo copy's few-second cache of the
 * code's state before it archives).
 */
export const POST = withAuth(async (_req, context, user) => {
  const refused = demoAccessGuard(user);
  if (refused) return refused;
  const { codeId } = await context.params;
  try {
    const done = await suspendAccessCode(codeId);
    await auditDemoAccess(user, 'demo_code_suspended', codeId);
    return NextResponse.json(done);
  } catch (err) {
    return demoAccessFailure(err);
  }
});
