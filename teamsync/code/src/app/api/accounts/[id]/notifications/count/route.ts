import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth';
import { noStore } from '@/lib/no-store';
import { connectDB } from '@/lib/db';
import Account from '@/models/Account';

export const GET = noStore(withAuth(async (_req, context, user) => {
  const { id } = await context.params;

  // Users can only access their own notification count
  if (user._id.toString() !== id) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  await connectDB();

  // Fast path: read denormalized count from account document (no aggregation)
  const account = await Account.findById(id, { unread_count: 1 }).lean();
  const count = account?.unread_count ?? 0;

  return NextResponse.json({ count }, { status: 200 });
}));
