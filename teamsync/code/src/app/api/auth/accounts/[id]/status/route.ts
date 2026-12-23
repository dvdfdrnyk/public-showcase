import { NextRequest, NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth';
import mongoose from 'mongoose';
import { connectDB } from '@/lib/db';
import Account from '@/models/Account';
import { pushInvalidation } from '@/lib/sse';
import { ACCOUNT_SECRET_PROJECTION } from '@/lib/accounts';
import { nameOnActivation } from '@/lib/account-names';

const ALLOWED_STATUSES = ['active', 'denied', 'suspended', 'pending'] as const;
type AllowedStatus = (typeof ALLOWED_STATUSES)[number];

export const PATCH = withAuth(async (req: NextRequest, context, user) => {
  if (user.role !== 'host') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const { id } = await context.params;
  if (!mongoose.isValidObjectId(id)) {
    return NextResponse.json({ error: 'Account not found' }, { status: 404 });
  }
  const body = await req.json().catch(() => null);
  const status = body && typeof body === 'object' ? (body as { status?: unknown }).status : undefined;

  if (!ALLOWED_STATUSES.includes(status as AllowedStatus)) {
    return NextResponse.json({ error: 'Invalid status value' }, { status: 400 });
  }

  await connectDB();
  const target = await Account.findById(id).lean();
  if (!target) {
    return NextResponse.json({ error: 'Account not found' }, { status: 404 });
  }

  if (String(target._id) === String(user._id)) {
    return NextResponse.json({ error: 'Cannot change your own status' }, { status: 400 });
  }

  // Names are unique between active members (lib/account-names.ts). An account
  // coming back to active whose name an active member took meanwhile gets the
  // first free `name-2`, `name-3`, …, so an @mention still reaches one person.
  const set: Record<string, unknown> = { status };
  if (status === 'active' && target.status !== 'active' && typeof target.name === 'string') {
    const name = await nameOnActivation(target.name, id);
    if (name !== target.name) set.name = name;
  }

  const updated = await Account.findByIdAndUpdate(
    id,
    { $set: set },
    { new: true, returnDocument: 'after', projection: ACCOUNT_SECRET_PROJECTION },
  ).lean();

  // Push immediate invalidation if account is being restricted
  if (status === 'suspended' || status === 'denied') {
    pushInvalidation(id);
  }

  return NextResponse.json({ account: updated });
});
