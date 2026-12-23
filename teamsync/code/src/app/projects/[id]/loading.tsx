import ProjectRouteSkeleton from '@/components/project/ProjectRouteSkeleton';
import { RouteSkeleton } from '@/components/skeleton/Skeleton';

/**
 * Route-level loading skeleton for the project detail page. This is the highest-
 * value loading.tsx: the page blocks on multiple data fetches plus a live GitHub
 * repo-access check before first byte, so without this the navigation froze on
 * the previous screen.
 *
 * Row 10 (v2.0.10): drawn from the page's own layout (header, heartbeat panel,
 * tabs) with the open tab's own shape, the data masked; the page carries a
 * copy (its ghost) that crossfades to the content.
 */
export default function Loading() {
  return (
    <RouteSkeleton route="project">
      <ProjectRouteSkeleton />
    </RouteSkeleton>
  );
}
