import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth';
import { noStore } from '@/lib/no-store';
import { connectDB } from '@/lib/db';
import Notification from '@/models/Notification';

/** Result cap for one notifications list. */
const MAX_NOTIFICATIONS_LISTED = 200;

/** The `?type` values a list may filter by: the Notification model's own types. */
function notificationTypes(): readonly string[] {
  const path = Notification.schema.path('type') as unknown as { enumValues?: string[] } | undefined;
  return path?.enumValues ?? [];
}

export const GET = noStore(withAuth(async (req, context, user) => {
  const { id } = await context.params;

  // Users can only access their own notifications
  if (user._id.toString() !== id) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const url = new URL(req.url);
  const readParam = url.searchParams.get('read');   // 'false' to filter unread only
  const typeParam = url.searchParams.get('type');   // e.g. 'thread_mention'
  const tabParam = url.searchParams.get('tab');     // 'dismissed' for dismissed tab

  // A type the model doesn't have is a mistake, not an empty list.
  if (typeParam && !notificationTypes().includes(typeParam)) {
    return NextResponse.json({ error: 'invalid_type' }, { status: 400 });
  }

  await connectDB();

  // Build query
  const query: Record<string, unknown> = { recipient_id: user._id };

  if (tabParam === 'dismissed') {
    // Dismissed tab: show only dismissed notifications
    query.dismissed = true;
  } else {
    // All other tabs: exclude dismissed
    query.dismissed = false;
    if (readParam === 'false') {
      query.read = false;
    }
    // One of the model's types (checked above): an operator object never reaches the query.
    if (typeParam) {
      query.type = typeParam;
    }
  }

  // Newest first, and never more than the drawer could show.
  const notifications = await Notification.find(query)
    .sort({ created_at: -1 })
    .limit(MAX_NOTIFICATIONS_LISTED)
    .lean();

  return NextResponse.json({ notifications }, { status: 200 });
}));
