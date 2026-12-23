/**
 * The repo → project lookup behind every github.com link (v2.0.10 row 8, C2):
 * for each GitHub repo a page links to, the TeamSync project the caller can
 * open there, or null.
 *
 * The rules (the build plan's acceptance hook 7 and the builder defaults):
 *   - it answers only a signed-in caller (the route wraps it in withAuth);
 *   - it never calls GitHub in the demo copy: access there is the demo's own
 *     snapshot check (lib/demo-github.ts demoRepoAccess);
 *   - it reveals nothing about a project the caller can't open: such a repo
 *     answers null, exactly as a repo with no project does, so the link falls
 *     back to GitHub. "Can open" is the caller's access to the linked repo,
 *     the same check the project's Repo and Inbox tabs make;
 *   - if two projects share a repo (the `github_repos` index isn't unique),
 *     the one the caller can open wins, then the most recently active
 *     (`updated_at`), then the newest id, so the answer is stable.
 *
 * Every repo is checked against GitHub's owner and repo-name allowlists with
 * their length caps (lib/github/repo-name.ts), and a lookup holds at most
 * COUNT.repoLookup repos.
 */

import type mongoose from 'mongoose';
import Project from '@/models/Project';
import { connectDB } from '@/lib/db';
import { isDemoMode } from '@/lib/demo';
import { demoRepoAccess } from '@/lib/demo-github';
import { hasGitHubToken } from '@/lib/github-tokens';
import { checkRepoAccess, withFreshToken } from '@/lib/github-app';
import { getCachedAccess, refreshAccess } from '@/lib/github/access-cache';
import { parseOwnerRepo } from '@/lib/github/repo-name';
import { COUNT, URL_QUERY, isUrlSegment } from '@/lib/limits';
import type { RepoProject } from '@/lib/github-links';
import type { AccountDocument } from '@/models/Account';

export type RepoRef = { owner: string; name: string };

/**
 * The repos a lookup asks about, from its repeated `repo=owner/name` values:
 * null (the request is refused) when there are none, more than
 * COUNT.repoLookup, or any value fails the allowlist. Each value passes the
 * URL rule (lib/limits.ts URL_QUERY.repo) and GitHub's owner and repo-name
 * rules (parseOwnerRepo, which also refuses `.` and `..`).
 */
export function parseRepoParams(values: readonly string[]): RepoRef[] | null {
  if (values.length === 0 || values.length > COUNT.repoLookup) return null;
  const rule = URL_QUERY.repo as RegExp;
  const out: RepoRef[] = [];
  for (const value of values) {
    if (typeof value !== 'string' || !rule.test(value)) return null;
    const parsed = parseOwnerRepo(value);
    if (!parsed) return null;
    out.push(parsed);
  }
  return out;
}

type Candidate = {
  _id: mongoose.Types.ObjectId;
  slug?: string;
  github_repos: Array<{ owner: string; name: string; default_branch: string }>;
  updated_at?: Date;
};

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/**
 * Whether the caller can open a linked repo: the demo's snapshot check in the
 * demo copy (no GitHub), otherwise the access cache, then a live check with
 * the caller's own GitHub token (written back to the cache). No token, or a
 * failed check, is no access.
 */
async function canOpenRepo(user: AccountDocument, owner: string, name: string, hasToken: () => Promise<boolean>): Promise<boolean> {
  if (isDemoMode()) return (await demoRepoAccess(owner, name)).access;
  if (!(await hasToken())) return false;
  const account_id = user._id as mongoose.Types.ObjectId;
  const cached = getCachedAccess(account_id, owner, name);
  if (cached !== null) return cached.access;
  try {
    const live = await withFreshToken(user, (accessToken) => checkRepoAccess(accessToken, owner, name));
    refreshAccess(account_id, owner, name, live);
    return live.access;
  } catch (err) {
    console.warn('[repo-projects] an access check failed; the link falls back to GitHub', (err as Error)?.name ?? 'Error');
    return false;
  }
}

/**
 * For each repo, in order, the project the caller can open there (its slug,
 * or its id when it has none; its id; its default branch), or null.
 */
export async function findOpenableProjects(user: AccountDocument, repos: readonly RepoRef[]): Promise<Array<RepoProject | null>> {
  if (repos.length === 0) return [];
  await connectDB();
  // One query for the whole batch. GitHub names are case-insensitive, so the
  // match is too (strength 2); the stored casing is what the access check uses.
  const candidates = await Project.find(
    { $or: repos.map((r) => ({ 'github_repos.owner': r.owner, 'github_repos.name': r.name })) },
    { slug: 1, github_repos: 1, updated_at: 1 },
  )
    .collation({ locale: 'en', strength: 2 })
    .lean<Candidate[]>();

  // The token is looked up once, and only if a live check is needed.
  let tokenPromise: Promise<boolean> | null = null;
  const hasToken = () => (tokenPromise ??= hasGitHubToken(user));
  const accessByRepo = new Map<string, Promise<boolean>>();
  const canOpen = (owner: string, name: string) => {
    const key = `${owner}/${name}`.toLowerCase();
    let access = accessByRepo.get(key);
    if (!access) {
      access = canOpenRepo(user, owner, name, hasToken);
      accessByRepo.set(key, access);
    }
    return access;
  };

  const out: Array<RepoProject | null> = [];
  for (const repo of repos) {
    const matching = candidates.filter((p) => {
      const linked = p.github_repos?.[0];
      return Boolean(linked && same(linked.owner, repo.owner) && same(linked.name, repo.name));
    });
    const project = await chooseProject(matching, (p) => canOpen(p.github_repos[0].owner, p.github_repos[0].name));
    if (!project) {
      out.push(null);
      continue;
    }
    const id = String(project._id);
    const ref = project.slug && isUrlSegment('projectRef', project.slug) ? project.slug : id;
    out.push({ ref, id, default_branch: project.github_repos[0].default_branch });
  }
  return out;
}

/**
 * Of the projects linked to one repo, the one a link opens: the caller can
 * open it, and it is the most recently active (`updated_at`), with the newest
 * id breaking a tie so the answer never flips. Null when the caller can open
 * none of them. Projects are checked newest first and the check stops at the
 * first it can open.
 */
export async function chooseProject<P extends { _id: unknown; updated_at?: Date }>(
  projects: readonly P[],
  canOpen: (project: P) => Promise<boolean>,
): Promise<P | null> {
  const ordered = [...projects].sort((a, b) => {
    const byActivity = (b.updated_at?.getTime() ?? 0) - (a.updated_at?.getTime() ?? 0);
    return byActivity !== 0 ? byActivity : String(b._id).localeCompare(String(a._id));
  });
  for (const project of ordered) {
    if (await canOpen(project)) return project;
  }
  return null;
}
