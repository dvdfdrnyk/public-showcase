/**
 * github.com links and their TeamSync equivalents (v2.0.10 row 8 and C2).
 *
 * Every github.com link TeamSync renders opens its TeamSync page when there is
 * one, with GitHub as the fallback (David: "try to open the equivalent in
 * teamsync with github as a fallback"):
 *   - an issue (`/<owner>/<repo>/issues/N`) opens the project's Inbox tab with
 *     that issue open, `/projects/<ref>?tab=inbox&issue=N`;
 *   - a file on the default branch (`/blob/<branch>/<path>`) that the repo
 *     holds opens the Repo tab at that file, `/projects/<ref>?tab=repo&file=…`;
 *   - the repo itself (`/<owner>/<repo>`) opens the Repo tab.
 * Anything else (pull requests, commits, folders, other branches, installs,
 * settings) has no TeamSync page: a new tab on GitHub, or plain text in the
 * demo copy, where the sample repos don't exist on GitHub.
 *
 * Pure, with no browser or server imports: the link components, the lookup
 * route and the tests share it. Every value is checked against an allowlist
 * and a length cap (lib/limits.ts, lib/github/repo-name.ts) before it is
 * used, and a TeamSync URL is built only when every part of it would pass the
 * URL allowlist (lib/url-allowlist.ts).
 */

import { TEXT, isUrlQueryValue, isUrlSegment } from '@/lib/limits';
import { isSafeRepoPath, isValidGitHubOwner, isValidGitHubRepoName } from '@/lib/github/repo-name';

/** github.com, with or without `www.` (the hostname, already lower-cased by URL). */
const GITHUB_HOST = /^(?:www\.)?github\.com$/;
/** One branch segment (a branch with a `/` in its name can't be told from the path; it falls back to GitHub). */
const BRANCH_SEGMENT = /^(?!-)[A-Za-z0-9._-]{1,255}$/;
/** A project's default branch as the lookup returns it (the URL allowlist's `branch` rule). */
const BRANCH_NAME = /^(?!-)[A-Za-z0-9._/-]{1,255}$/;

/** What a github.com URL points at. `repo` and `name` are set when the URL names a repo. */
export type GithubTarget =
  | { kind: 'repo'; owner: string; name: string; branch?: string }
  | { kind: 'file'; owner: string; name: string; branch: string; path: string }
  | { kind: 'folder'; owner: string; name: string; branch: string; path: string }
  | { kind: 'issue'; owner: string; name: string; number: number }
  | { kind: 'other'; owner?: string; name?: string };

/**
 * Reads a link: null when it isn't a github.com URL (other hosts, relative
 * links, `mailto:` and the like are left exactly as they are), otherwise what
 * it points at. Over TEXT.url characters, a port, or a user name in the URL is
 * not treated as GitHub's.
 */
export function parseGithubUrl(href: unknown): GithubTarget | null {
  if (typeof href !== 'string' || href.length === 0 || href.length > TEXT.url) return null;
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (!GITHUB_HOST.test(url.hostname) || url.port !== '' || url.username !== '' || url.password !== '') return null;

  const raw = url.pathname.split('/').slice(1);
  if (raw.length > 0 && raw[raw.length - 1] === '') raw.pop();
  const segments: string[] = [];
  for (const segment of raw) {
    try {
      segments.push(decodeURIComponent(segment));
    } catch {
      return { kind: 'other' };
    }
  }
  if (segments.length < 2) return { kind: 'other' };

  const owner = segments[0];
  const name = segments[1].endsWith('.git') ? segments[1].slice(0, -'.git'.length) : segments[1];
  if (!isValidGitHubOwner(owner) || !isValidGitHubRepoName(name)) return { kind: 'other' };
  const rest = segments.slice(2);
  if (rest.length === 0) return { kind: 'repo', owner, name };

  if ((rest[0] === 'blob' || rest[0] === 'tree') && rest.length >= 2) {
    const branch = rest[1];
    if (!BRANCH_SEGMENT.test(branch)) return { kind: 'other', owner, name };
    const path = rest.slice(2).join('/');
    if (path === '') return rest[0] === 'tree' ? { kind: 'repo', owner, name, branch } : { kind: 'other', owner, name };
    if (!isSafeRepoPath(path)) return { kind: 'other', owner, name };
    return rest[0] === 'blob' ? { kind: 'file', owner, name, branch, path } : { kind: 'folder', owner, name, branch, path };
  }

  if (rest[0] === 'issues' && rest.length === 2 && isUrlSegment('issueNumber', rest[1])) {
    return { kind: 'issue', owner, name, number: Number(rest[1]) };
  }
  return { kind: 'other', owner, name };
}

/** The repo a target names, as the lookup asks for it (`owner/name`), or null. */
export function repoKeyOf(target: GithubTarget): string | null {
  if (target.kind === 'other') return target.owner && target.name ? `${target.owner}/${target.name}` : null;
  return `${target.owner}/${target.name}`;
}

/** Whether a target could have a TeamSync page at all (the rest go straight to the fallback). */
export function mayHaveTeamSyncPage(target: GithubTarget): boolean {
  return target.kind === 'issue' || target.kind === 'file' || target.kind === 'repo';
}

/** A TeamSync project a linked repo belongs to, as the lookup returns it. */
export interface RepoProject {
  /** The project's slug, or its id for a project saved before slugs. */
  ref: string;
  /** The project's id (the repo file list is read by id). */
  id: string;
  default_branch: string;
}

/** Whether a lookup answer's entry is well formed (the client never trusts a value it can't check). */
export function isRepoProject(value: unknown): value is RepoProject {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.ref === 'string' &&
    isUrlSegment('projectRef', v.ref) &&
    typeof v.id === 'string' &&
    isUrlSegment('objectId', v.id) &&
    typeof v.default_branch === 'string' &&
    BRANCH_NAME.test(v.default_branch)
  );
}

/** `/projects/<ref>?tab=inbox&issue=N`: the project's Inbox tab with that issue open. */
export function projectIssueHref(ref: string, issueNumber: number): string | null {
  const n = String(issueNumber);
  if (!isUrlSegment('projectRef', ref) || !isUrlSegment('issueNumber', n)) return null;
  return `/projects/${ref}?tab=inbox&issue=${n}`;
}

/**
 * Whether the Repo tab can be opened at `path` from a URL: a safe repo path
 * (lib/github/repo-name.ts) that passes the URL allowlist's `file` rule
 * (lib/limits.ts URL_QUERY), so a link never leads to a refused URL.
 */
export function isOpenableRepoPath(path: unknown): path is string {
  return typeof path === 'string' && path !== '' && isSafeRepoPath(path) && isUrlQueryValue('file', path);
}

/**
 * `/projects/<ref>?tab=repo&file=<path>`: the Repo tab at that file. Null when
 * the path can't be opened from a URL (isOpenableRepoPath), so the link falls
 * back to GitHub rather than to a refused URL.
 */
export function projectFileHref(ref: string, path: string): string | null {
  if (!isUrlSegment('projectRef', ref) || !isOpenableRepoPath(path)) return null;
  return `/projects/${ref}?${new URLSearchParams({ tab: 'repo', file: path }).toString()}`;
}

/**
 * The issue a project page opens from its URL (`?tab=inbox&issue=N`): only on
 * the Inbox tab, and only an issue number in range (the URL allowlist's
 * `issue` rule). Null otherwise.
 */
export function issueFromQuery(tab: string | null, issue: string | null): number | null {
  if (tab !== 'inbox' || issue === null || !isUrlQueryValue('issue', issue) || issue === '') return null;
  return Number(issue);
}

/** The file a project page opens on its Repo tab from its URL (`?tab=repo&file=…`), or null. */
export function fileFromQuery(tab: string | null, file: string | null): string | null {
  return tab === 'repo' && isOpenableRepoPath(file) ? file : null;
}

/** `/projects/<ref>?tab=repo`: the project's Repo tab. */
export function projectRepoHref(ref: string): string | null {
  return isUrlSegment('projectRef', ref) ? `/projects/${ref}?tab=repo` : null;
}

/**
 * The TeamSync page for a target, given the project its repo belongs to (or
 * null) and the repo's file list (needed only for a file; null while unknown
 * or when it couldn't be read). Null when there is none: GitHub is then the
 * fallback, or plain text in the demo.
 */
export function teamSyncHref(
  target: GithubTarget,
  project: RepoProject | null,
  paths: ReadonlySet<string> | null,
): string | null {
  if (!project) return null;
  switch (target.kind) {
    case 'issue':
      return projectIssueHref(project.ref, target.number);
    case 'repo':
      if (target.branch !== undefined && target.branch !== project.default_branch) return null;
      return projectRepoHref(project.ref);
    case 'file':
      if (target.branch !== project.default_branch || !paths?.has(target.path)) return null;
      return projectFileHref(project.ref, target.path);
    default:
      return null;
  }
}

/** Which demo toast a link with no TeamSync page shows: the file text, or Q9's link text. */
export function demoToastKind(target: GithubTarget | null): 'file' | 'link' {
  return target?.kind === 'file' ? 'file' : 'link';
}

/** `https://github.com/<owner>/<repo>/blob/<branch>/<path>`, each part encoded: a repo file on GitHub. */
export function githubBlobUrl(owner: string, name: string, branch: string, path: string): string {
  return `https://github.com/${owner}/${name}/blob/${branch}/${path.split('/').map(encodeURIComponent).join('/')}`;
}
