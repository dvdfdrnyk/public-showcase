'use client';

/**
 * RepoTabContent — the REPO tab body, split out of ProjectDetailClient for the
 * v2.1 nav-latency pass (P1c; see `.planning/NAV-LATENCY-INVESTIGATION.md`).
 *
 * WHY THIS EXISTS. `/projects/[id]` used to `await getRepoStructure(...)` in the
 * page's Server Component before sending ANY HTML — a serial GitHub chain
 * (access check → recursive tree → yml blob) that blocked the whole page shell
 * for 0.8-3.0s cold (worse on App Runner's small vCPU) even though the chrome,
 * tabs, tasks, heatmap, and threads were all ready in tens of ms. Now the page
 * hands down a PENDING promise (`getRepoData`) instead of awaiting it; the shell
 * streams immediately, and this component resolves the promise with `use()` only
 * when the user actually opens the REPO tab. ProjectRepoView stays behind a
 * `next/dynamic` import so the heavy CodeMirror stack is still code-split (the
 * 2026-07-02 LCP win) — it loads on REPO open, not on every detail nav.
 *
 * BEHAVIOUR NOTES (vs. the pre-P1c server-side path):
 *   - session_expired (both GitHub tokens dead) was a server `redirect()` on
 *     page load; it is now a client redirect fired when the REPO tab is opened,
 *     because detecting it requires the (now-deferred) GitHub round-trip. The
 *     rest of the app (tasks/threads/non-GitHub surfaces) stays usable until
 *     then.
 *   - The panels/refresh-access UX are a verbatim port from ProjectDetailClient.
 */

import { use, useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import type { ProjectListItem } from '@/types/project';
import type { StructureResponse } from './ProjectRepoView';
import DisplayText from '../DisplayText';
import { TabPanelSkeleton } from '../project/ProjectDetailSkeleton';
import GithubOnlyLink from '../links/GithubOnlyLink';

// Row 10 (v2.0.10): the Repo tab's own skeleton while its code loads.
const tabPanelLoading = () => <TabPanelSkeleton tab="repo" />;

// Code-split, exactly as it was in ProjectDetailClient — the ~850 KB CodeMirror
// stack loads only when the REPO tab (this component) mounts.
const ProjectRepoView = dynamic(
  () => import('./ProjectRepoView').then((m) => m.ProjectRepoView),
  { loading: tabPanelLoading },
);

/**
 * Resolved shape of the deferred repo data the page streams down. `repoStructure`
 * is populated on success; `repoStructureError` carries the discriminated failure
 * the panels below map to their own surface; `repoAccess` is the D-18 access pair
 * (reused from the access-cache warmed while resolving the structure).
 */
export type RepoTabData = {
  repoStructure: StructureResponse | null;
  repoStructureError:
    | 'no_repo_access'
    | 'no_github_token'
    | 'data_integrity_violation'
    | 'session_expired'
    | 'repo_not_found'
    | null;
  repoAccess: { access: boolean; default_branch: string | null } | null;
};

interface RepoTabContentProps {
  /** Pending (or resolved) repo data from the page Server Component. */
  dataPromise: Promise<RepoTabData>;
  /** Live project client-state (owner/name/classification/obsidian mode). */
  project: ProjectListItem;
  /** Parent toast so the refresh-access failure message matches the old UX. */
  onShowToast: (msg: string) => void;
  /** v2.0.10 (row 8): open the workbench at this file (`?file=`, or an issue's context file). */
  openRequest?: RepoOpenRequest | null;
}

/** A file the Repo tab is asked to open; a new `seq` asks again. */
export type RepoOpenRequest = { path: string; seq: number };

/**
 * Thin suspense shell: resolve the deferred data with `use()`, then hand it to
 * the pure RepoTabBody. Split this way so the branch/panel logic is testable
 * with data passed directly (no promise/Suspense plumbing in tests).
 *
 * Suspends (showing the parent <Suspense> fallback) until the structure is
 * resolved. Already-resolved in the common case (fetched in the background while
 * the user was on the TASKS tab), so REPO opens instantly when warm.
 */
export default function RepoTabContent({
  dataPromise,
  project,
  onShowToast,
  openRequest,
}: RepoTabContentProps) {
  const data = use(dataPromise);
  return <RepoTabBody data={data} project={project} onShowToast={onShowToast} openRequest={openRequest} />;
}

interface RepoTabBodyProps {
  data: RepoTabData;
  project: ProjectListItem;
  onShowToast: (msg: string) => void;
  openRequest?: RepoOpenRequest | null;
}

/** Pure REPO-tab renderer — maps resolved repo data to its panel/surface. */
export function RepoTabBody({ data, project, onShowToast, openRequest }: RepoTabBodyProps) {
  const { repoStructure, repoStructureError, repoAccess } = data;
  const [refreshInFlight, setRefreshInFlight] = useState(false);

  // session_expired: GitHub OAuth access + refresh tokens both expired/revoked.
  // Bounce to /login with return_to so the user re-auths and lands back here.
  useEffect(() => {
    if (repoStructureError === 'session_expired') {
      const rt = encodeURIComponent(window.location.pathname);
      window.location.href = `/login?error=session_expired&return_to=${rt}`;
    }
  }, [repoStructureError]);

  async function handleRefreshAccess() {
    if (refreshInFlight) return;
    setRefreshInFlight(true);
    try {
      const res = await fetch(`/api/projects/${project._id}/github/check-access`, {
        method: 'POST',
      });
      const data = await res.json().catch(() => ({}));
      if (data?.access) {
        // Server-side re-render is the source of truth — reload to pick up the
        // freshly-resolved structure/access.
        window.location.reload();
      } else {
        onShowToast('Still no access. Ask the project owner to add you on GitHub.');
      }
    } catch {
      onShowToast('Could not check access. Please try again.');
    } finally {
      setRefreshInFlight(false);
    }
  }

  const hasRepoAccess = repoAccess?.access === true;

  if (repoStructureError === 'session_expired') {
    // The effect above is redirecting; render a quiet placeholder meanwhile.
    return tabPanelLoading();
  }

  return (
    <div>
      {repoStructureError === 'data_integrity_violation' ? (
        <div className="bg-[#3D1E1E] border border-[#5A2E2E] px-4 py-3 text-sm text-[#EFECE7]">
          This project is in v2 mode but is missing a profile selection. Contact
          support.
        </div>
      ) : repoStructureError === 'no_github_token' ? (
        <div className="bg-[#232323] border border-[#2E2E2E] px-4 py-3 text-sm text-[#A39C8F]">
          This project is git-backed — sign in with GitHub to view its content.{' '}
          <a href="/api/auth/github/start" className="text-[#EFECE7] underline">
            Sign in with GitHub →
          </a>
        </div>
      ) : repoStructureError === 'repo_not_found' ? (
        <div className="bg-[#232323] border border-[#2E2E2E] px-4 py-3 text-sm text-[#A39C8F]">
          This repo could not be loaded — it may have been renamed, deleted, or
          is temporarily unavailable on GitHub.
        </div>
      ) : !hasRepoAccess && project.github_repos && project.github_repos[0] ? (
        // D-18: no-access panel — EDIT/DELETE/FOLLOW/TODAY chrome stays visible.
        <div
          className="bg-[#232323] border border-[#2E2E2E] p-6"
          data-testid="no-access-panel"
        >
          <h2 className="font-[family-name:var(--font-display)] text-lg text-[#EFECE7] tracking-wide mb-2">
            <DisplayText>No access to this repo</DisplayText>
          </h2>
          <p className="text-sm text-[#A39C8F] mb-4">
            You don&apos;t have access to{' '}
            <strong className="text-[#EFECE7]">
              {project.github_repos[0].owner}/{project.github_repos[0].name}
            </strong>
            . Ask the project owner to add you as a collaborator on GitHub.
          </p>
          <p className="text-xs text-[#A39C8F] mb-4">
            If you were just granted access, click <em>Refresh access</em> to
            re-check without waiting for any cache.
          </p>
          <div className="flex items-center gap-2 flex-wrap">
            <GithubOnlyLink
              href={`https://github.com/${project.github_repos[0].owner}/${project.github_repos[0].name}`}
              className="inline-flex items-center justify-center btn-trim btn-pad-2 text-xs uppercase tracking-widest border border-[#EFECE7] bg-transparent text-[#EFECE7] hover:bg-[#EFECE7] hover:text-[#121212] transition-colors"
            >
              <span>Open on GitHub</span>
            </GithubOnlyLink>
            <button
              type="button"
              onClick={handleRefreshAccess}
              disabled={refreshInFlight}
              className="inline-flex items-center justify-center btn-trim btn-pad-2 text-xs uppercase tracking-widest border border-[#383838] bg-[#2E2E2E] text-[#EFECE7] hover:bg-[#383838] transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              data-testid="refresh-access-button"
            >
              <span>{refreshInFlight ? 'Checking…' : 'Refresh access'}</span>
            </button>
          </div>
        </div>
      ) : repoStructure &&
        project.classification &&
        project.github_repos &&
        project.github_repos[0] ? (
        <ProjectRepoView
          project_id={project._id as string}
          owner={project.github_repos[0].owner}
          name={project.github_repos[0].name}
          // Phase 16 D-10: Project field is now `classification` (free-form).
          // ProjectRepoView's prop name is unchanged (`profile`) because its
          // downstream consumers still expect a ProfileId-typed value; route
          // only the value through, not the field name.
          profile={project.classification as 'coding' | 'outreach'}
          initial={repoStructure}
          default_branch={project.github_repos[0].default_branch}
          // Phase 19 follow-up (WIKI-08) — seed the host/owner-gated
          // ObsidianModeToggle. Undefined on docs predating the field →
          // ProjectRepoView defaults to 'gitignored'.
          obsidian_commit_mode={project.obsidian_commit_mode}
          openRequest={openRequest}
        />
      ) : null}
    </div>
  );
}
