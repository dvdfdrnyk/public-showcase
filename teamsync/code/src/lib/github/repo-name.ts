/**
 * GitHub owner, repository and in-repo path checks for values that end up in
 * GitHub REST paths (`/repos/{owner}/{repo}/contents/{path}`).
 *
 * Octokit percent-encodes `/` inside a path parameter but leaves `.` alone, so
 * an owner or repo of `.` or `..` survives into the URL and is resolved as a dot
 * segment: owner `..` + repo `user` turns `/repos/../user` into `GET /user`. The
 * request still goes to GitHub, but to a different resource than the one the
 * access check and the cache key name. Every owner, repo and path that comes
 * from a manifest, a pasted URL or a request is checked here first.
 */

import { TEXT } from '@/lib/limits';

/** GitHub user and organization names: letters, digits and single hyphens, 1-39. */
const OWNER = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;
/** Repository names: letters, digits, `.`, `_`, `-`, up to 100. */
const REPO = /^[A-Za-z0-9._-]{1,100}$/;
const CONTROL = /[\u0000-\u001f\u007f]/;

export function isValidGitHubOwner(owner: unknown): owner is string {
  return typeof owner === 'string' && OWNER.test(owner);
}

export function isValidGitHubRepoName(name: unknown): name is string {
  return typeof name === 'string' && REPO.test(name) && name !== '.' && name !== '..';
}

/**
 * A path inside a repository: relative, no `.`/`..` segments, no backslash or
 * control characters, at most TEXT.repoPath (1,024) characters. The empty
 * string (repo root) is allowed.
 */
export function isSafeRepoPath(path: unknown): path is string {
  if (typeof path !== 'string' || path.length > TEXT.repoPath) return false;
  if (path === '') return true;
  if (path.startsWith('/') || path.includes('\\') || CONTROL.test(path)) return false;
  return path.split('/').every((segment) => segment !== '.' && segment !== '..');
}

/** Split `owner/name` and check both parts; null if either is invalid. */
export function parseOwnerRepo(value: unknown): { owner: string; name: string } | null {
  if (typeof value !== 'string') return null;
  const parts = value.split('/');
  if (parts.length !== 2) return null;
  const [owner, name] = parts;
  return isValidGitHubOwner(owner) && isValidGitHubRepoName(name) ? { owner, name } : null;
}
