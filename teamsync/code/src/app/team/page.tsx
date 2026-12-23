import { redirect } from 'next/navigation';
import TeamPage from '@/components/TeamPage';
import TeamSkeleton from '@/components/team/TeamSkeleton';
import { RouteGhost } from '@/components/skeleton/Skeleton';
import type { AccountListItem, ProjectListItem } from '@/types/project';
import { getPageUser } from '@/lib/auth';
import { getActivitySortedProjects } from '@/lib/projects';
import { getAllAccounts } from '@/lib/accounts';
import { toPlainJSON } from '@/lib/serialize';

async function getTeamData() {
  // One auth resolution per render, then direct lib reads — replaces the three
  // loopback `/api` fetches (accounts, projects, auth/me) this page used to make.
  const user = await getPageUser();
  if (!user) redirect('/login');

  const [accounts, projects] = await Promise.all([
    getAllAccounts(),
    getActivitySortedProjects({ status: 'active' }),
  ]);

  return {
    accounts: toPlainJSON(accounts) as AccountListItem[],
    projects: toPlainJSON(projects) as ProjectListItem[],
    currentUserId: String(user._id),
  };
}

export default async function TeamRoute() {
  const { accounts, projects, currentUserId } = await getTeamData();

  // Row 10: the skeleton's copy, which fades out over the content when the
  // route's skeleton was drawn (components/skeleton/Skeleton.tsx).
  return (
    <RouteGhost route="team" skeleton={<TeamSkeleton variant="ghost" />}>
      <TeamPage accounts={accounts} projects={projects} currentUserId={currentUserId} />
    </RouteGhost>
  );
}
