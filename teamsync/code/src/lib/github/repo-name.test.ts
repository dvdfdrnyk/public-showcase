import { describe, it, expect } from 'vitest';
import { isValidGitHubOwner, isValidGitHubRepoName, isSafeRepoPath, parseOwnerRepo } from './repo-name';
import { parseRepoUrl } from './parseRepoUrl';

describe('GitHub owner / repo / path checks', () => {
  it('accepts real owners and repos', () => {
    expect(isValidGitHubOwner('example-org')).toBe(true);
    expect(isValidGitHubOwner('octo-cat')).toBe(true);
    expect(isValidGitHubRepoName('teamsync-modules')).toBe(true);
    expect(isValidGitHubRepoName('my.repo_v2')).toBe(true);
    expect(parseOwnerRepo('example-org/teamsync-modules')).toEqual({ owner: 'example-org', name: 'teamsync-modules' });
  });

  it('refuses dot segments and other path tricks in owner and repo', () => {
    for (const owner of ['.', '..', '-lead', 'trail-', 'a--b', 'a/b', '', 'x'.repeat(40)]) {
      expect(isValidGitHubOwner(owner), owner).toBe(false);
    }
    for (const name of ['.', '..', 'a/b', '', 'x'.repeat(101), 'sp ace']) {
      expect(isValidGitHubRepoName(name), name).toBe(false);
    }
    expect(parseOwnerRepo('../user')).toBeNull();
    expect(parseOwnerRepo('owner/..')).toBeNull();
    expect(parseOwnerRepo('owner/repo/extra')).toBeNull();
  });

  it('accepts relative in-repo paths and refuses traversal', () => {
    expect(isSafeRepoPath('')).toBe(true);
    expect(isSafeRepoPath('guides')).toBe(true);
    expect(isSafeRepoPath('docs/how-to.md')).toBe(true);
    for (const p of ['..', '../x', 'a/../b', './x', '/abs', 'a\\b', 'a\u0000b', 'x'.repeat(1025)]) {
      expect(isSafeRepoPath(p), JSON.stringify(p)).toBe(false);
    }
  });

  it('parseRepoUrl no longer accepts . or .. as owner or repo', () => {
    expect(parseRepoUrl('https://github.com/example-org/team-sync')).toEqual({ owner: 'example-org', name: 'team-sync' });
    expect(parseRepoUrl('https://github.com/../user')).toBeNull();
    expect(parseRepoUrl('https://github.com/owner/..')).toBeNull();
  });
});
