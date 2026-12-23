import { describe, it, expect } from 'vitest';
import {
  demoToastKind,
  fileFromQuery,
  githubBlobUrl,
  isOpenableRepoPath,
  isRepoProject,
  issueFromQuery,
  mayHaveTeamSyncPage,
  parseGithubUrl,
  projectFileHref,
  projectIssueHref,
  repoKeyOf,
  teamSyncHref,
  type RepoProject,
} from './github-links';
import { TEXT } from './limits';
import { checkUrl } from './url-allowlist';

/**
 * github.com links and their TeamSync pages (v2.0.10 row 8, C2): which links
 * are GitHub's, what each points at, and the TeamSync URL each opens, built
 * only from values that pass the allowlists, so a link never leads to a URL
 * the request guard refuses.
 */

describe('parseGithubUrl', () => {
  it.each([
    ['https://github.com/acme/web', { kind: 'repo', owner: 'acme', name: 'web' }],
    ['https://www.github.com/acme/web/', { kind: 'repo', owner: 'acme', name: 'web' }],
    ['http://github.com/acme/web.git', { kind: 'repo', owner: 'acme', name: 'web' }],
    ['https://GitHub.com/acme/web', { kind: 'repo', owner: 'acme', name: 'web' }],
    ['https://github.com/acme/web/tree/main', { kind: 'repo', owner: 'acme', name: 'web', branch: 'main' }],
    ['https://github.com/acme/web/blob/main/docs/a.md', { kind: 'file', owner: 'acme', name: 'web', branch: 'main', path: 'docs/a.md' }],
    ['https://github.com/acme/web/blob/main/docs/a%20b.md#L3', { kind: 'file', owner: 'acme', name: 'web', branch: 'main', path: 'docs/a b.md' }],
    ['https://github.com/acme/web/tree/main/docs', { kind: 'folder', owner: 'acme', name: 'web', branch: 'main', path: 'docs' }],
    ['https://github.com/acme/web/issues/42', { kind: 'issue', owner: 'acme', name: 'web', number: 42 }],
    ['https://github.com/acme/web/issues/42?x=1#c', { kind: 'issue', owner: 'acme', name: 'web', number: 42 }],
    ['https://github.com/acme/web/pull/7', { kind: 'other', owner: 'acme', name: 'web' }],
    ['https://github.com/acme/web/commit/abc123', { kind: 'other', owner: 'acme', name: 'web' }],
    ['https://github.com/acme/web/issues', { kind: 'other', owner: 'acme', name: 'web' }],
    ['https://github.com/acme/web/issues/0', { kind: 'other', owner: 'acme', name: 'web' }],
    ['https://github.com/acme/web/issues/99999999999', { kind: 'other', owner: 'acme', name: 'web' }],
    ['https://github.com/acme/web/blob/main', { kind: 'other', owner: 'acme', name: 'web' }],
    ['https://github.com/acme/web/blob/-x/a.md', { kind: 'other', owner: 'acme', name: 'web' }],
    // Dot segments are resolved by URL itself, as the browser would resolve
    // them on GitHub; one hidden in an encoded slash is refused.
    ['https://github.com/acme/web/blob/main/../secret', { kind: 'other', owner: 'acme', name: 'web' }],
    ['https://github.com/acme/web/blob/main/a/%2e%2e/b', { kind: 'file', owner: 'acme', name: 'web', branch: 'main', path: 'b' }],
    ['https://github.com/acme/web/blob/main/a%2F..%2Fb', { kind: 'other', owner: 'acme', name: 'web' }],
    ['https://github.com/acme/web/blob/main/a%5Cb', { kind: 'other', owner: 'acme', name: 'web' }],
    ['https://github.com/apps/teamsync-app/installations/new', { kind: 'other', owner: 'apps', name: 'teamsync-app' }],
    ['https://github.com/acme', { kind: 'other' }],
    ['https://github.com/', { kind: 'other' }],
    ['https://github.com/-bad/web', { kind: 'other' }],
    ['https://github.com/acme/..', { kind: 'repo', owner: 'acme', name: '' }],
    ['https://github.com/a%ZZ/web', { kind: 'other' }],
  ])('%s', (href, expected) => {
    const parsed = parseGithubUrl(href);
    if (expected.kind === 'repo' && 'name' in expected && expected.name === '') {
      // `..` is resolved away by URL itself: what is left names no repo.
      expect(parsed?.kind).toBe('other');
      return;
    }
    expect(parsed).toEqual(expected);
  });

  it('leaves every other link alone (null): other hosts, look-alikes, relative links, schemes', () => {
    for (const href of [
      'https://gitlab.com/acme/web',
      'https://github.com.evil.example/acme/web',
      'https://evilgithub.com/acme/web',
      'https://gist.github.com/acme/1',
      'https://api.github.com/repos/acme/web',
      'https://github.com:8443/acme/web',
      'https://user:pw@github.com/acme/web',
      'mailto:a@b.c',
      'javascript:alert(1)',
      '/projects/x',
      'docs/a.md',
      '#heading',
      '',
      undefined,
      null,
      42,
    ]) {
      expect(parseGithubUrl(href), String(href)).toBeNull();
    }
  });

  it('caps the length at TEXT.url', () => {
    const base = 'https://github.com/acme/web/blob/main/a.md?q=';
    expect(parseGithubUrl(base + 'a'.repeat(TEXT.url - base.length))?.kind).toBe('file');
    expect(parseGithubUrl(base + 'a'.repeat(TEXT.url - base.length + 1))).toBeNull();
    // A path over TEXT.repoPath is not a file TeamSync opens.
    expect(parseGithubUrl(`https://github.com/acme/web/blob/main/${'p'.repeat(TEXT.repoPath + 1)}`)?.kind).toBe('other');
  });
});

describe('which targets can have a TeamSync page', () => {
  it('issues, files and the repo; never folders, pulls, commits or installs', () => {
    const kinds = ['repo', 'file', 'issue', 'folder', 'other'] as const;
    expect(kinds.filter((k) => mayHaveTeamSyncPage({ kind: k } as never))).toEqual(['repo', 'file', 'issue']);
    expect(repoKeyOf({ kind: 'issue', owner: 'acme', name: 'web', number: 1 })).toBe('acme/web');
    expect(repoKeyOf({ kind: 'other' })).toBeNull();
  });

  it('the demo toast: the file text for a file, Q9’s link text for anything else', () => {
    expect(demoToastKind(parseGithubUrl('https://github.com/acme/web/blob/main/a.md'))).toBe('file');
    for (const href of ['https://github.com/acme/web/issues/1', 'https://github.com/acme/web/commit/1', 'https://github.com/acme/web']) {
      expect(demoToastKind(parseGithubUrl(href))).toBe('link');
    }
    expect(demoToastKind(null)).toBe('link');
  });
});

describe('teamSyncHref: the TeamSync page, or null (the GitHub fallback)', () => {
  const project: RepoProject = { ref: 'web-app', id: '0123456789abcdef01234567', default_branch: 'main' };
  const paths = new Set(['docs/a.md', 'docs/a b.md']);
  const at = (href: string) => teamSyncHref(parseGithubUrl(href)!, project, paths);

  it('an issue opens the project’s Inbox tab with that issue open', () => {
    expect(at('https://github.com/acme/web/issues/42')).toBe('/projects/web-app?tab=inbox&issue=42');
  });

  it('a file the repo holds, on the default branch, opens the Repo tab at that file', () => {
    expect(at('https://github.com/acme/web/blob/main/docs/a.md')).toBe('/projects/web-app?tab=repo&file=docs%2Fa.md');
    expect(at('https://github.com/acme/web/blob/main/docs/a%20b.md')).toBe('/projects/web-app?tab=repo&file=docs%2Fa+b.md');
  });

  it('a file the repo doesn’t hold, another branch, or an unknown file list has none', () => {
    expect(at('https://github.com/acme/web/blob/main/docs/missing.md')).toBeNull();
    expect(at('https://github.com/acme/web/blob/dev/docs/a.md')).toBeNull();
    expect(teamSyncHref(parseGithubUrl('https://github.com/acme/web/blob/main/docs/a.md')!, project, null)).toBeNull();
  });

  it('the repo opens the Repo tab; a folder, a pull request or a commit has none', () => {
    expect(at('https://github.com/acme/web')).toBe('/projects/web-app?tab=repo');
    expect(at('https://github.com/acme/web/tree/main')).toBe('/projects/web-app?tab=repo');
    expect(at('https://github.com/acme/web/tree/dev')).toBeNull();
    expect(at('https://github.com/acme/web/tree/main/docs')).toBeNull();
    expect(at('https://github.com/acme/web/pull/3')).toBeNull();
    expect(at('https://github.com/acme/web/commit/abc')).toBeNull();
  });

  it('no project (none, or one the caller can’t open) has none', () => {
    expect(teamSyncHref(parseGithubUrl('https://github.com/acme/web/issues/1')!, null, paths)).toBeNull();
  });

  it('every URL it builds passes the request guard’s URL allowlist', () => {
    for (const href of [
      'https://github.com/acme/web/issues/2147483647',
      'https://github.com/acme/web/blob/main/docs/a.md',
      'https://github.com/acme/web/blob/main/docs/a%20b.md',
      'https://github.com/acme/web',
    ]) {
      const url = new URL(at(href)!, 'http://localhost');
      expect(checkUrl(url.pathname, url.search), href).toBe('ok');
    }
  });
});

describe('the URL pieces', () => {
  it('projectIssueHref and projectFileHref build only allowlisted URLs', () => {
    expect(projectIssueHref('web-app', 7)).toBe('/projects/web-app?tab=inbox&issue=7');
    expect(projectIssueHref('Web App', 7)).toBeNull();
    expect(projectIssueHref('web-app', 0)).toBeNull();
    expect(projectFileHref('web-app', 'a/b.md')).toBe('/projects/web-app?tab=repo&file=a%2Fb.md');
    expect(projectFileHref('web-app', '../a.md')).toBeNull();
    expect(projectFileHref('web-app', '')).toBeNull();
    // The `file` query rule's cap (TEXT.registryFile) and characters: longer
    // or stranger paths fall back to GitHub.
    expect(projectFileHref('web-app', 'f'.repeat(TEXT.registryFile))).not.toBeNull();
    expect(projectFileHref('web-app', 'f'.repeat(TEXT.registryFile + 1))).toBeNull();
    expect(projectFileHref('web-app', 'a<b>.md')).toBeNull();
    expect(isOpenableRepoPath('docs/a.md')).toBe(true);
    expect(isOpenableRepoPath('/abs.md')).toBe(false);
  });

  it('issueFromQuery: only on the Inbox tab, only an issue number in range', () => {
    expect(issueFromQuery('inbox', '7')).toBe(7);
    expect(issueFromQuery('inbox', '2147483647')).toBe(2147483647);
    for (const raw of ['0', '-1', '1e3', '07', ' 7', '7.0', '2147483648', 'abc', '']) {
      expect(issueFromQuery('inbox', raw), raw).toBeNull();
    }
    expect(issueFromQuery('repo', '7')).toBeNull();
    expect(issueFromQuery(null, '7')).toBeNull();
    expect(issueFromQuery('inbox', null)).toBeNull();
  });

  it('fileFromQuery: only on the Repo tab, only a safe path the URL rule takes', () => {
    expect(fileFromQuery('repo', 'docs/a.md')).toBe('docs/a.md');
    for (const raw of ['../x', '/x', 'a\\b', 'a\u0000b', '', 'f'.repeat(TEXT.registryFile + 1)]) {
      expect(fileFromQuery('repo', raw), raw).toBeNull();
    }
    expect(fileFromQuery('inbox', 'docs/a.md')).toBeNull();
    expect(fileFromQuery('repo', null)).toBeNull();
  });

  it('isRepoProject accepts only a well-formed lookup answer', () => {
    expect(isRepoProject({ ref: 'web', id: '0123456789abcdef01234567', default_branch: 'main' })).toBe(true);
    expect(isRepoProject({ ref: 'web', id: '0123456789abcdef01234567', default_branch: 'release/2.0' })).toBe(true);
    for (const bad of [
      null,
      'web',
      { ref: 'Web App', id: '0123456789abcdef01234567', default_branch: 'main' },
      { ref: 'web', id: 'nope', default_branch: 'main' },
      { ref: 'web', id: '0123456789abcdef01234567', default_branch: '-x' },
      { ref: 'web', id: '0123456789abcdef01234567' },
    ]) {
      expect(isRepoProject(bad)).toBe(false);
    }
  });

  it('githubBlobUrl encodes each path segment', () => {
    expect(githubBlobUrl('acme', 'web', 'main', 'docs/a b#.md')).toBe('https://github.com/acme/web/blob/main/docs/a%20b%23.md');
  });
});
