import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth';
import { markAsRead } from '@/lib/notifications';

// 404 for a notification that is not the caller's, as dismiss answers: a 200
// would confirm nothing, but must not look like success on another person's.
export const PATCH = withAuth(async (_req, context, user) => {
  const { notificationId } = await context.params;
  if (!(await markAsRead(notificationId, user._id))) {
    return NextResponse.json({ error: 'Notification not found' }, { status: 404 });
  }
  return NextResponse.json({ ok: true }, { status: 200 });
});
