import { NextResponse } from 'next/server';
import mongoose from 'mongoose';
import { withAuth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import Account from '@/models/Account';
import Notification from '@/models/Notification';

export const PATCH = withAuth(async (_req, context, user) => {
  const { notificationId } = await context.params;
  if (!mongoose.isValidObjectId(notificationId)) {
    return NextResponse.json({ error: 'Notification not found' }, { status: 404 });
  }

  await connectDB();

  // Match unread notifications separately so we know whether to decrement the badge
  const result = await Notification.updateOne(
    { _id: notificationId, recipient_id: user._id, dismissed: false },
    { $set: { dismissed: true, dismissed_at: new Date() } },
  );

  if (result.matchedCount === 0) {
    return NextResponse.json({ error: 'Notification not found' }, { status: 404 });
  }

  // If the dismissed notification was unread, decrement the denormalized badge count
  const wasUnread = await Notification.exists({
    _id: notificationId,
    recipient_id: user._id,
    read: false,
  });
  if (wasUnread) {
    // Never below zero.
    await Account.updateOne({ _id: user._id, unread_count: { $gt: 0 } }, { $inc: { unread_count: -1 } });
  }

  return NextResponse.json({ ok: true }, { status: 200 });
});
