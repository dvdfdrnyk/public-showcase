import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import ProjectsPageClient from '@/components/ProjectsPageClient';
import ProjectsSkeleton from '@/components/projects/ProjectsSkeleton';
import { RouteGhost } from '@/components/skeleton/Skeleton';
import type { ProjectListItem, AccountListItem } from '@/types/project';
import { getPageUser } from '@/lib/auth';
import { getActivitySortedProjects } from '@/lib/projects';
import { getAllTags } from '@/lib/tags';
import { getAllAccounts } from '@/lib/accounts';
import { toPlainJSON } from '@/lib/serialize';
import { warmProjectsForUser } from '@/lib/warm/project-warmer';
import { computeTodoCompletion } from '@/lib/completion';
import { trackedPathsEnabled } from '@/lib/tracked-paths';

async function getProjectsData() {
  // Resolve auth ONCE per render, then read directly from the data libs. This
  // replaces four loopback `/api` fetches (projects, tags, accounts, auth/me) —
  // each of which re-ran withAuth (JWT verify + 2 Atlas reads) over HTTP.
  const user = await getPageUser();
  if (!user) redirect('/login');

  // E-06 Trigger 2 — /projects visit: fire-and-forget cache warm (covers the
  // long-lived-tab case that never re-logs-in, which Trigger 1 misses). The
  // dedup guard makes repeat visits free, and it never throws into this render.
  warmProjectsForUser(user);

  const [projects, tags, accounts] = await Promise.all([
    getActivitySortedProjects({ status: 'active' }),
    getAllTags(),
    getAllAccounts(),
  ]);

  const currentUserId = String(user._id);
  const followedProjectIds: string[] = (user.followed_projects ?? []).map((fp) =>
    String(fp.project_id),
  );

  // toPlainJSON mirrors the JSON round-trip the old fetch did (ObjectId→string,
  // Date→ISO), so shapes + RSC-serializability match exactly.
  const plainProjects = toPlainJSON(projects) as ProjectListItem[];

  // E-14 (+ lean-payload follow-up): attach the leaf-only completion rollup
  // (done/total/percent) to each card item, computed server-side from the todo
  // tree — reuses E-09's detail-header metric (`computeTodoCompletion`) — then
  // STRIP the full `todos` array off the wire payload. The card renders its bar
  // from the tiny `completion` counts alone; the multi-KB per-project todo tree
  // is never shipped to the list (the detail page + ProjectForm's edit/import
  // guard fetch it on demand). The 30s poll (/api/projects) attaches the same
  // counts, so cards stay correct across refreshes without `todos`.
  const projectsWithCompletion = plainProjects.map(({ todos, ...rest }) => ({
    ...rest,
    completion: computeTodoCompletion(todos),
  }));

  return {
    projects: projectsWithCompletion,
    tags: toPlainJSON(tags) as { _id: string; label: string }[],
    accounts: toPlainJSON(accounts) as AccountListItem[],
    currentUserId,
    currentUserIsHost: user.role === 'host',
    followedProjectIds,
    // E-02: DB-persisted view preference (undefined on pre-migration docs — lean
    // reads skip the schema default). Used as the fallback when no cookie hint.
    accountViewPreference: user.view_preference,
  };
}

interface ProjectsPageProps {
  searchParams: Promise<{ edit?: string }>;
}

export default async function ProjectsPage({ searchParams }: ProjectsPageProps) {
  const { edit: editProjectId } = await searchParams;
  const { projects, tags, accounts, currentUserId, currentUserIsHost, followedProjectIds, accountViewPreference } =
    await getProjectsData();

  // E-02 two-phase resolution: the cookie is the FAST first-paint hint (written
  // client-side on every toggle). When it's absent (cleared / new device), fall
  // back to the DB-persisted account preference, then to 'grid'. Both stay in
  // sync because ProjectsPageClient writes cookie + DB together on change.
  const cookieStore = await cookies();
  const viewModeCookie = cookieStore.get('project-view-mode')?.value;
  const initialViewMode: 'grid' | 'table' | 'list' =
    viewModeCookie === 'grid' || viewModeCookie === 'table' || viewModeCookie === 'list'
      ? viewModeCookie
      : accountViewPreference === 'grid' ||
          accountViewPreference === 'table' ||
          accountViewPreference === 'list'
        ? accountViewPreference
        : 'grid';

  // Row 10: the skeleton's copy, which fades out over the content when the
  // route's skeleton was drawn (components/skeleton/Skeleton.tsx).
  return (
    <RouteGhost route="projects" skeleton={<ProjectsSkeleton variant="ghost" />}>
      <ProjectsPageClient
        initialProjects={projects}
        availableTags={tags}
        accounts={accounts}
        currentUserId={currentUserId}
        currentUserIsHost={currentUserIsHost}
        editProjectId={editProjectId}
        initialViewMode={initialViewMode}
        followedProjectIds={followedProjectIds}
        trackedPathsEnabled={trackedPathsEnabled()}
      />
    </RouteGhost>
  );
}
