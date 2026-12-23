import { Suspense } from 'react';
import { notFound, redirect } from 'next/navigation';
import mongoose from 'mongoose';
import ProjectDetailClient from '@/components/ProjectDetailClient';
import ProjectDetailSkeleton from '@/components/project/ProjectDetailSkeleton';
import { parseProjectTab } from '@/components/project/detail-pieces';
import { RouteGhost } from '@/components/skeleton/Skeleton';
import type { RepoTabData } from '@/components/repo/RepoTabContent';
import type { ProjectListItem } from '@/types/project';
import Update from '@/models/Update';
import type { AccountDocument } from '@/models/Account';
import { checkRepoAccess, withFreshToken } from '@/lib/github-app';
import { hasGitHubToken } from '@/lib/github-tokens';
import { getCachedAccess, refreshAccess } from '@/lib/github/access-cache';
import { getPageUser } from '@/lib/auth';
import { getAllTags } from '@/lib/tags';
import { getAllAccounts } from '@/lib/accounts';
import { resolveProjectByIdOrSlug } from '@/lib/projects';
import { canDeleteProject } from '@/lib/project-permissions';
import { trackedPathsEnabled } from '@/lib/tracked-paths';
import { getActivitySeries } from '@/lib/activity';
import { getRepoStructure } from '@/lib/github/repo-structure';
import { readAllChangelogs, type ChangelogVersion, type ChangelogEntry } from '@/jobs/utils/changelog-ingest';
import { readGitHubChangelogs } from '@/lib/github/changelog';
import { toPlainJSON } from '@/lib/serialize';
import { isDemoMode } from '@/lib/demo';
import { demoChangelogs, demoRepoAccess } from '@/lib/demo-github';

// ── Direct (Atlas) loaders — replace the former loopback `/api` self-fetches.
// Each is serialized via toPlainJSON so the shape matches what the old
// `await res.json()` produced (ObjectId→string, Date→ISO) and stays
// RSC-serializable.

async function getProject(idOrSlug: string): Promise<ProjectListItem | null> {
  // v2.0.4: accept BOTH the slug and the raw _id (transition + old links).
  const project = await resolveProjectByIdOrSlug(idOrSlug);
  if (!project) return null;
  return toPlainJSON(project) as unknown as ProjectListItem;
}

// Serialize resolved searchParams back into a query string so the canonical
// id→slug redirect below preserves e.g. ?tab=repo. Empty ⇒ ''.
function buildQueryString(
  sp: Record<string, string | string[] | undefined>,
): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(sp)) {
    if (Array.isArray(value)) {
      for (const v of value) params.append(key, v);
    } else if (value !== undefined) {
      params.set(key, value);
    }
  }
  const qs = params.toString();
  return qs ? `?${qs}` : '';
}

async function getAvailableTags(): Promise<{ slug: string; label: string }[]> {
  const tags = toPlainJSON(await getAllTags()) as { _id: string; label: string }[];
  return tags.map((t) => ({ slug: t._id, label: t.label }));
}

async function getThreads(projectId: string): Promise<Record<string, unknown>[]> {
  const threads = await Update.find({ project_id: projectId })
    .sort({ is_pinned: -1, updated_at: -1 })
    .lean();
  return toPlainJSON(threads) as Record<string, unknown>[];
}

async function getAccounts(): Promise<
  Array<{ _id: string; name: string; avatarUrl?: string | null; tagColor?: string }>
> {
  const accounts = toPlainJSON(await getAllAccounts()) as Array<{
    _id: string;
    name: string;
    avatar_url?: string | null;
    tag_color?: string;
  }>;
  return accounts.map((a) => ({
    _id: a._id,
    name: a.name,
    avatarUrl: a.avatar_url ?? null,
    tagColor: a.tag_color ?? undefined,
  }));
}

async function getActivity(projectId: string): Promise<{ date: string; intensity: number }[]> {
  return getActivitySeries(projectId, 90);
}

async function getRepoAccessFromAccount(
  project: ProjectListItem,
  account: AccountDocument | null,
): Promise<{ access: boolean; default_branch: string | null } | null> {
  // D-18: per-repo access check on RENDER for v2-mode projects only.
  if (!project.github_repos || project.github_repos.length === 0) return null;
  if (!account) return { access: false, default_branch: null };
  // The demo copy: access comes from its repo snapshots (readable, never writable).
  if (isDemoMode()) {
    const a = await demoRepoAccess(project.github_repos[0].owner, project.github_repos[0].name);
    return { access: a.access, default_branch: a.default_branch };
  }
  if (!(await hasGitHubToken(account))) return { access: false, default_branch: null };

  const { owner, name } = project.github_repos[0];

  // Perf: for v2-mode projects, getRepoStructure (which runs earlier in this
  // render) already resolved this exact access check through the 5-min
  // access-cache — reuse its entry instead of paying a second, uncached GitHub
  // round-trip on every project navigation.
  const cached = getCachedAccess(
    account._id as mongoose.Types.ObjectId,
    owner,
    name,
  );
  if (cached) return cached;

  try {
    // The token is loaded by id inside withFreshToken (lib/github-tokens.ts);
    // it is never on the account object this page renders from.
    const result = await withFreshToken(account, (token) => checkRepoAccess(token, owner, name));
    // Populate the shared cache so the next render (or the structure path)
    // skips the round-trip too.
    refreshAccess(account._id as mongoose.Types.ObjectId, owner, name, result);
    return result;
  } catch {
    // Network failure, decrypt failure, or transient GitHub error — treat as no
    // access; the UI shows the no-access panel and the Refresh button gives the
    // user a recovery path without a page crash.
    return { access: false, default_branch: null };
  }
}

/**
 * v2.1 nav-latency P1c: resolve the v2 repo structure + D-18 access pair OFF the
 * page's critical render path. The page creates (does NOT await) this promise and
 * streams it to the client; RepoTabContent consumes it via `use()` only when the
 * REPO tab is opened. Creating the promise still runs getRepoStructure's server-
 * side side effects on every load (wikilink-index kickoff, deviation audits,
 * access-cache warming) — only the BLOCKING await is removed.
 *
 * Total by construction (never rejects) so `use()` can't throw into a client
 * error boundary: unexpected discriminants collapse to `repo_not_found`, which
 * RepoTabContent renders as a graceful inline panel. `session_expired` is
 * surfaced for the client-side re-auth redirect (see RepoTabContent). This maps
 * the same error precedence the former inline server block used, minus the
 * server `redirect()` (now client-side, off the critical path).
 */
async function getRepoData(
  project: ProjectListItem,
  user: AccountDocument,
): Promise<RepoTabData> {
  const structure = await getRepoStructure(project, user);

  let repoStructure: RepoTabData['repoStructure'] = null;
  let repoStructureError: RepoTabData['repoStructureError'] = null;
  if (structure.ok) {
    repoStructure = structure.data;
  } else if (
    structure.error === 'no_repo_access' ||
    structure.error === 'no_github_token' ||
    structure.error === 'data_integrity_violation' ||
    structure.error === 'session_expired' ||
    structure.error === 'repo_not_found'
  ) {
    repoStructureError = structure.error;
  } else {
    // not_v2_mode — unreachable on this guarded path (caller only builds the
    // promise when github_repos.length === 1). Fail soft instead of throwing.
    console.error('[projects/[id]] unexpected repo structure error', structure.error);
    repoStructureError = 'repo_not_found';
  }

  // D-18 access pair — reads the access-cache entry getRepoStructure just warmed
  // (no extra GitHub round-trip); the live fallback only fires in edge states.
  const repoAccess = await getRepoAccessFromAccount(project, user);

  return { repoStructure, repoStructureError, repoAccess };
}

export default async function ProjectDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;

  // Single auth resolution per render. `user` is the live, active AccountDocument
  // — it serves as currentUser (id + working_on_today + github_login) AND as the
  // serverAccount input to the D-18 repo-access check, collapsing what used to be
  // /api/auth/me + /api/accounts/[id] + a separate getServerAccount DB load into
  // one. The proxy normally prevents reaching here unauthenticated; redirect
  // defensively (with return_to) if so.
  const user = await getPageUser();
  if (!user) {
    redirect(`/login?return_to=${encodeURIComponent(`/projects/${id}`)}`);
  }

  // Fetch the project first so we can branch on github_repos before doing the
  // heavier parallel fetches. RESEARCH Q11: v2 routing is a direct check
  // `if (project.github_repos.length === 1)` — no helper fn.
  const project = await getProject(id);
  if (!project) {
    notFound();
  }

  // Canonical URL (v2.0.4): if we arrived via the raw _id but the project has a
  // slug, redirect to the slug URL, preserving the query string (?tab=…). Both
  // forms resolve, so this is purely cosmetic — skipped when already on the slug
  // (or for un-backfilled docs with no slug yet).
  const projectSlug = project.slug;
  if (projectSlug && String(project._id) === id && projectSlug !== id) {
    redirect(`/projects/${projectSlug}${buildQueryString(await searchParams)}`);
  }

  // ──────────────────────────────────────────────────────────────────────────
  // Shared chrome path — both v1 and v2 projects render through
  // ProjectDetailClient so v2 keeps the full project page (EDIT/DELETE/FOLLOW/
  // TODAY chrome, contributor count, BACK breadcrumb, ACTIVITY heartbeat,
  // TASKS, THREADS). Bug #16 P0 fix: v2 mode used to swap-out the entire page
  // for ProjectRepoView; now it AUGMENTS — ProjectRepoView is nested inside
  // ProjectDetailClient as the body content.
  // ──────────────────────────────────────────────────────────────────────────

  // v2.1 nav-latency P1c: DON'T block the shell on the v2 repo structure. The
  // former inline `await getRepoStructure(...)` here forced the entire page to
  // wait on a serial GitHub chain (access → recursive tree → yml blob), 0.8-3.0s
  // cold, before ANY HTML streamed — even though all the Atlas-backed chrome
  // below was ready in tens of ms. Instead, create (do NOT await) the promise so
  // the shell streams immediately; RepoTabContent resolves it via `use()` when
  // the REPO tab is opened. getRepoData is total, so `use()` can't throw; the
  // former server-side session_expired redirect now happens client-side (off the
  // critical path — see RepoTabContent). getRepoStructure's own side effects
  // (wikilink kickoff, deviation audits, access-cache warming) still run here.
  const repoDataPromise: Promise<RepoTabData> | null =
    project.github_repos && project.github_repos.length === 1
      ? getRepoData(project, user)
      : null;

  // P1b: the INBOX/TIMELINE SSR seed (getInbox → listIssues, one live GitHub RTT
  // on EVERY detail nav to seed a NON-default tab) is dropped. TASKS is the
  // default tab; useInboxIssues/useTimelineItems fetch on mount when unseeded, so
  // the INBOX/TIMELINE tabs self-populate on first open instead of pre-paying the
  // round-trip on navs that never touch them.
  // Use the RESOLVED project._id (never the route param `id`, which may be a slug)
  // for downstream ObjectId queries — getThreads/getActivity query by `project_id`,
  // so a slug string would throw CastError (v2.0.4 slug-URL regression fix).
  const projectId = String(project._id);
  const [availableTags, initialThreads, accounts, initialActivity] =
    await Promise.all([
      getAvailableTags(),
      getThreads(projectId),
      getAccounts(),
      getActivity(projectId),
    ]);

  // currentUser is derived from the single authed-user load above (no extra
  // /api/auth/me + /api/accounts/[id] round-trips).
  const currentUser = {
    id: String(user._id),
    workingOnToday: toPlainJSON(user.working_on_today ?? []) as unknown as string[],
  };

  // Phase 17 (Plan 17-05): the INBOX tab's "ASSIGNED TO ME" filter compares
  // assignee logins against the current user's GitHub login. Pull it from the
  // already-loaded authed user (null-safe — empty string when absent).
  const currentUserLogin =
    (user as unknown as { github_login?: string | null }).github_login ?? '';

  // E-11 P5 (v2.0.6): resolve the project's committed `.teamsync/changelog/`
  // buckets for the Changelogs tab + the detail-header version tag.
  //
  // Resolution order — LOCAL first, then GitHub fallback:
  //   1. LOCAL (fast, no network): walk the project's git/local paths and use
  //      the first checkout that has a `.teamsync/changelog/` bucket. Present in
  //      BOTH git checkouts (type 'git') and manually-added local folders
  //      (ProjectForm saves those as type 'local'); readAllChangelogs is a
  //      no-op on a path without the dir.
  //   2. GITHUB (only when local yields nothing AND the project has a GitHub
  //      repo): fetch `.teamsync/changelog/` from the repo the same way the
  //      README / repo tree is fetched, so changelogs work for any viewer with
  //      no local checkout. Since this only runs when local is empty, awaiting
  //      a single Contents listing + a few small file fetches here is
  //      acceptable. readGitHubChangelogs is total (never throws) — a missing
  //      dir / GitHub error degrades to [].
  //
  // The header version tag is derived from `changelogs[0]` (the newest resolved
  // entry, whichever source won) so the tag + the tab ALWAYS agree.
  let changelogs: ChangelogEntry[] = [];
  // The demo copy: changelogs come from the linked repo's snapshot.
  if (isDemoMode()) {
    const repo = project.github_repos?.[0];
    changelogs = repo ? await demoChangelogs(repo.owner, repo.name) : [];
  } else for (const pathEntry of project.paths) {
    if (pathEntry.type !== 'git' && pathEntry.type !== 'local') continue;
    const all = readAllChangelogs(pathEntry.path);
    if (all.length > 0) {
      changelogs = all;
      break;
    }
  }
  if (!isDemoMode() && changelogs.length === 0 && project.github_repos?.[0]) {
    const { owner, name, default_branch } = project.github_repos[0];
    changelogs = await readGitHubChangelogs({
      owner,
      name,
      ref: default_branch,
      user,
    });
  }
  const changelogVersion: ChangelogVersion | null =
    changelogs.length > 0
      ? { bucket: changelogs[0].bucket, kind: changelogs[0].kind }
      : null;

  // Row 10: the skeleton's copy, with the same tab open, which fades out over
  // the content when the route's skeleton was drawn (components/skeleton/).
  const tabParam = (await searchParams).tab;
  const ghostTab = parseProjectTab(typeof tabParam === 'string' ? tabParam : null);
  return (
    <RouteGhost route="project" skeleton={<ProjectDetailSkeleton tab={ghostTab} variant="ghost" />}>
    {/* Suspense boundary: ProjectDetailClient reads useSearchParams() (?tab=
        persistence). Wrapping it keeps that hook from opting the route into
        full client-side rendering, matching the /login page's convention. */}
    <Suspense>
      <ProjectDetailClient
        initialProject={project}
        availableTags={availableTags}
        currentUserId={currentUser.id}
        initialWorkingOnToday={currentUser.workingOnToday}
        initialThreads={initialThreads}
        accounts={accounts}
        initialActivity={initialActivity}
        repoDataPromise={repoDataPromise}
        currentUserLogin={currentUserLogin}
        changelogVersion={changelogVersion}
        changelogs={changelogs}
        canDelete={canDeleteProject(user, project.created_by)}
        trackedPathsEnabled={trackedPathsEnabled()}
      />
    </Suspense>
    </RouteGhost>
  );
}
