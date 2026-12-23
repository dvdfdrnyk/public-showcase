import InboxSkeleton from '@/components/inbox/InboxSkeleton';
import { RouteSkeleton } from '@/components/skeleton/Skeleton';

/**
 * Route-level loading skeleton for the cross-project Inbox. Shown during
 * navigation before the page arrives, instead of a blank frame.
 *
 * Row 10 (v2.0.10): drawn from InboxClient's own layout (its issue cards and
 * notification cards), with the data masked; the page carries a copy (its
 * ghost) that crossfades to the content.
 */
export default function Loading() {
  return (
    <RouteSkeleton route="inbox">
      <InboxSkeleton />
    </RouteSkeleton>
  );
}
