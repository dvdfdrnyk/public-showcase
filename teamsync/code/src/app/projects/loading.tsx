import ProjectsSkeleton from '@/components/projects/ProjectsSkeleton';
import { RouteSkeleton } from '@/components/skeleton/Skeleton';

/**
 * Route-level loading skeleton for the projects list. Shown instantly during
 * navigation while the SSR page resolves its data fetches, instead of leaving
 * the previous screen frozen.
 *
 * Row 10 (v2.0.10): drawn from the page's own layout, in the view the user
 * last chose (the view-mode cookie, read by a head script), with the data
 * masked. The page carries a copy (its ghost) that crossfades to the content.
 */
export default function Loading() {
  return (
    <RouteSkeleton route="projects">
      <ProjectsSkeleton />
    </RouteSkeleton>
  );
}
