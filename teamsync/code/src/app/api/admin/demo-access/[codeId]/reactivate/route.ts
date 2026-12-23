import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth';
import { reactivateAccessCode } from '@/lib/demo-admin';
import { auditDemoAccess, bodyOf, demoAccessFailure, demoAccessGuard } from '../../_shared';

/**
 * POST /api/admin/demo-access/:codeId/reactivate `{ data: 'restore' | 'fresh',
 * code? }`: brings a suspended code back, with its archived changes or on a
 * fresh copy (seeded at the next sign-in), under the same code or `code`.
 * 409 `slots_full` when every slot is taken.
 */
export const POST = withAuth(async (req, context, user) => {
  const refused = demoAccessGuard(user);
  if (refused) return refused;
  const { codeId } = await context.params;
  const body = await bodyOf(req);
  if (body.data !== 'restore' && body.data !== 'fresh') {
    return NextResponse.json({ error: 'invalid_choice' }, { status: 400 });
  }
  try {
    const done = await reactivateAccessCode(codeId, { data: body.data, newCode: body.code ?? undefined });
    await auditDemoAccess(user, 'demo_code_reactivated', codeId);
    return NextResponse.json(done);
  } catch (err) {
    return demoAccessFailure(err);
  }
});
