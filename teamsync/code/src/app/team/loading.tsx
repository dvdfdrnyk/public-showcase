import TeamSkeleton from '@/components/team/TeamSkeleton';
import { RouteSkeleton } from '@/components/skeleton/Skeleton';

/**
 * Route-level loading skeleton for the Team page. Row 10 (v2.0.10): drawn from
 * TeamPage's own layout (components/team/TeamSkeleton.tsx), with names and
 * projects masked; the page carries a copy (its ghost) that crossfades to the
 * content.
 */
export default function Loading() {
  return (
    <RouteSkeleton route="team">
      <TeamSkeleton />
    </RouteSkeleton>
  );
}
