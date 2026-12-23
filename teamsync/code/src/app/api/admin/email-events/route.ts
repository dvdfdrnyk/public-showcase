import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import EmailEvent from '@/models/EmailEvent';
import Account from '@/models/Account';
import { TEXT, tooLongMessage } from '@/lib/limits';

/** The event types the listing filters by (the admin-relevant subset). */
const EVENT_TYPES: string[] = ['bounce', 'complaint'];

/**
 * GET /api/admin/email-events
 *
 * Phase 14 Plan 14-07 Task 07-1. Host-only admin listing of recent EmailEvent docs
 * (default: bounce + complaint only, last 30d). Supports filter query params:
 *
 *   - event_type=bounce|complaint  (default: both)
 *   - recipient=user@example.com
 *   - days=7|30|90 (default 30; capped at 365)
 *
 * Response: { events: EmailEvent[], suppression_by_recipient: { [email]: boolean } }
 *
 * No pagination for v2.0 (D-16) — low volume / ~10 team members; limit 200 per query.
 */
export const GET = withAuth(async (req, _context, user) => {
  if (user.role !== 'host') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const eventType = searchParams.get('event_type');
  const recipient = searchParams.get('recipient');
  const daysRaw = parseInt(searchParams.get('days') ?? '30', 10);
  const days = Number.isFinite(daysRaw) ? Math.min(Math.max(daysRaw, 1), 365) : 30;

  // A type outside the two the panel offers used to drop the type filter
  // altogether (listing deliveries too); now it is refused.
  if (eventType && !EVENT_TYPES.includes(eventType)) {
    return NextResponse.json({ error: 'event_type must be bounce or complaint' }, { status: 400 });
  }
  if (recipient && recipient.length > TEXT.email) {
    return NextResponse.json({ error: tooLongMessage('Recipient', TEXT.email) }, { status: 400 });
  }

  await connectDB();
  const query: Record<string, unknown> = {
    timestamp: { $gte: new Date(Date.now() - days * 86_400_000) },
  };
  if (eventType) {
    query.event_type = eventType;
  } else {
    // Default: list both bounce + complaint events (admin-relevant subset).
    query.event_type = { $in: EVENT_TYPES };
  }
  if (recipient) query.recipient = recipient;

  const events = await EmailEvent.find(query).sort({ timestamp: -1 }).limit(200).lean();

  // Aggregate suppression status per unique recipient.
  const recipients = Array.from(new Set(events.map((e) => e.recipient)));
  const accounts = recipients.length > 0
    ? await Account.find({ email: { $in: recipients } }, { email: 1, email_suppressed: 1 }).lean()
    : [];
  const suppressionMap = Object.fromEntries(
    accounts.map((a: { email?: string; email_suppressed?: boolean }) => [
      a.email ?? '',
      a.email_suppressed === true,
    ]),
  );

  return NextResponse.json({
    events,
    suppression_by_recipient: suppressionMap,
  });
});
