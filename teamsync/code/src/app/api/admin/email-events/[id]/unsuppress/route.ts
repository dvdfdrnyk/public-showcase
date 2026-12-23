import { NextResponse } from 'next/server';
import mongoose from 'mongoose';
import { withAuth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import Account from '@/models/Account';
import AuditLog from '@/models/AuditLog';
import { TEXT, isUrlSegment } from '@/lib/limits';

/** An email address's shape: one `@` with something on each side, no spaces or controls. */
const EMAIL = /^[^\s@\u0000-\u001f\u007f]+@[^\s@\u0000-\u001f\u007f]+$/;

/**
 * POST /api/admin/email-events/[id]/unsuppress
 *
 * Phase 14 Plan 14-07 Task 07-3. Host-only manual un-suppress endpoint (D-16).
 * The [id] segment is interpreted as either an Account ObjectId or an email
 * address — admin panel can pass either depending on the UI flow.
 *
 * Emits AuditLog with action='email_unsuppressed' (one of the 5 Phase 14
 * enum values added in Plan 14-01 T01-4) + dual-write console JSON line
 * for CloudWatch ingestion (Phase 10 D-11 pattern).
 */
export const POST = withAuth(async (_req, context, user) => {
  if (user.role !== 'host') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  await connectDB();

  const params = await context.params;
  const id = params.id;
  if (!id) {
    return NextResponse.json({ error: 'Missing recipient id' }, { status: 400 });
  }

  // Lookup by ObjectId or by email. Anything that is neither (a 24-hex id, or
  // an address of at most TEXT.email characters) names no account.
  const byId = mongoose.isObjectIdOrHexString(id);
  // The URL allowlist's rule for this segment (lib/limits.ts): a 24-hex id or
  // an address of allowed characters, at most TEXT.email.
  if (!byId && !(id.length <= TEXT.email && EMAIL.test(id) && isUrlSegment('accountOrEmail', id))) {
    return NextResponse.json({ error: 'Account not found' }, { status: 404 });
  }
  let account;
  if (byId) {
    account = await Account.findById(id);
  } else {
    account = await Account.findOne({ email: id });
  }

  if (!account) {
    return NextResponse.json({ error: 'Account not found' }, { status: 404 });
  }

  if (account.email_suppressed !== true) {
    return NextResponse.json(
      { error: 'Account is not currently suppressed' },
      { status: 409 },
    );
  }

  account.email_suppressed = false;
  // Only the flag is validated: a field stored before its current limit must
  // not stop the host from lifting a suppression.
  await account.save({ validateModifiedOnly: true });

  await AuditLog.create({
    account_id: account._id,
    // The host who lifted the suppression (it used to reach only the console log).
    actor_account_id: user._id,
    action: 'email_unsuppressed',
    timestamp: new Date(),
    success: true,
  });

  console.log(
    JSON.stringify({
      tag: 'audit',
      action: 'email_unsuppressed',
      account_email: account.email,
      account_id: account._id.toString(),
      actor_account_id: user._id?.toString(),
    }),
  );

  return NextResponse.json({
    ok: true,
    account: {
      _id: account._id,
      email: account.email,
      email_suppressed: false,
    },
  });
});
