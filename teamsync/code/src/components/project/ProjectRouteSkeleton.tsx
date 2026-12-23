'use client';

import { useSearchParams } from 'next/navigation';
import ProjectDetailSkeleton from './ProjectDetailSkeleton';
import { parseProjectTab } from './detail-pieces';

/**
 * The project page's loading.tsx skeleton, with the tab in the URL open
 * (`?tab=`): a loading.tsx gets no search params, so this reads them.
 */
export default function ProjectRouteSkeleton() {
  const searchParams = useSearchParams();
  return <ProjectDetailSkeleton tab={parseProjectTab(searchParams.get('tab'))} />;
}
