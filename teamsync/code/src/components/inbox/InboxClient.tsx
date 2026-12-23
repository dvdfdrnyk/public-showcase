'use client';

/**
 * InboxClient — client shell for the /inbox page (Tier-3 SSR conversion).
 *
 * The page used to be a `'use client'` component that fetched `/api/auth/me` on
 * mount to learn its own `accountId` before it could render NotificationList,
 * forcing a "Loading…" flash on every visit. The route is now a server
 * component (`app/inbox/page.tsx`) that resolves the account + SSR-seeds the
 * cross-project inbox, then hands them here as props.
 *
 * DOM order is preserved exactly from the v1 page (LM6 / Plan 17-06 D-PP-08):
 *   h1 "Inbox" → CrossProjectInbox → NotificationList.
 */

import NotificationList from '@/components/NotificationList';
import CrossProjectInbox from '@/components/inbox/CrossProjectInbox';
import type { MyInboxData } from '@/hooks/useMyInbox';
import { INBOX_PAGE_CLASS, INBOX_SECTIONS_CLASS, INBOX_TITLE_CLASS } from '@/components/inbox/InboxSkeleton';

interface InboxClientProps {
  accountId: string;
  /** SSR seed for the cross-project inbox; null when unavailable (client refetches). */
  initialInbox?: MyInboxData | null;
}

export default function InboxClient({ accountId, initialInbox }: InboxClientProps) {
  return (
    <div className={INBOX_PAGE_CLASS}>
      <div className={INBOX_SECTIONS_CLASS}>
        <h1 className={INBOX_TITLE_CLASS} style={{ color: '#EFECE7' }} data-skel="inbox-title">
          Inbox
        </h1>
        {/* PHASE 17 (D-PP-08): cross-project Issues assigned to me, ABOVE v1 notifications */}
        <CrossProjectInbox initialData={initialInbox} />
        <NotificationList accountId={accountId} />
      </div>
    </div>
  );
}
