import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth';
import { markAllAsRead } from '@/lib/notifications';

export const POST = withAuth(async (_req, context, user) => {
  const { id } = await context.params;

  if (user._id.toString() !== id) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  await markAllAsRead(user._id);
  return NextResponse.json({ ok: true }, { status: 200 });
});
