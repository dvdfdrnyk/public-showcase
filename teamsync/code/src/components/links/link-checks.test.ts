// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  MAX_CONCURRENT_CHECKS,
  REPO_LOOKUP_URL,
  loadRepoPaths,
  lookupRepoProject,
  peekResolution,
  resetLinkChecksForTests,
  resolveGithubLink,
  runCheck,
} from './link-checks';
import { parseGithubUrl } from '@/lib/github-links';
import { COUNT } from '@/lib/limits';

/**
 * The lazy link checks (v2.0.10 row 8, C2): David asked that the checks
 * "occur after the main page is drawn so each check for a page's existence
 * does not all queue up immediately". The paint and idle callbacks are held
 * here, so each test steps through them: nothing is asked before the first
 * paint, then only in idle time, a few at a time, and batched.
 */

const ID = '0123456789abcdef01234567';
let paints: Array<() => void> = [];
let idles: Array<() => void> = [];
let fetchMock: ReturnType<typeof vi.fn>;

/** Lets pending promise callbacks run. */
const settle = () => new Promise((r) => setTimeout(r, 0));

async function paint() {
  const run = paints;
  paints = [];
  run.forEach((f) => f());
  await settle();
}
async function idle() {
  const run = idles;
  idles = [];
  run.forEach((f) => f());
  await settle();
}

function json(body: unknown, ok = true) {
  return Promise.resolve({ ok, json: async () => body });
}

/** Answers the lookup with `projects[owner/name]` (lower case) and paths per project id. */
function routeFetch(projects: Record<string, unknown>, paths: Record<string, string[]> = {}) {
  fetchMock.mockImplementation((url: string) => {
    const u = new URL(url, 'http://localhost');
    if (u.pathname === REPO_LOOKUP_URL) {
      return json({ projects: u.searchParams.getAll('repo').map((r) => projects[r.toLowerCase()] ?? null) });
    }
    const m = /^\/api\/projects\/([^/]+)\/repo\/paths$/.exec(u.pathname);
    if (m) return json({ paths: paths[m[1]] ?? [] });
    return json({}, false);
  });
}

const lookups = () => fetchMock.mock.calls.map((c) => String(c[0])).filter((u) => u.startsWith(REPO_LOOKUP_URL));

beforeEach(() => {
  paints = [];
  idles = [];
  resetLinkChecksForTests({ afterPaint: (f) => paints.push(f), whenIdle: (f) => idles.push(f) });
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
  resetLinkChecksForTests();
});

describe('nothing is asked before the page has drawn', () => {
  it('waits for the first paint, then for idle time, then asks once for every repo', async () => {
    routeFetch({ 'acme/web': { ref: 'web', id: ID, default_branch: 'main' } });
    const a = lookupRepoProject('acme', 'web');
    const b = lookupRepoProject('ACME', 'Web'); // the same repo: no second question
    const c = lookupRepoProject('other', 'repo');
    await settle();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(idles).toHaveLength(0); // idle time isn't even waited for before the paint

    await paint();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(idles).toHaveLength(1);

    await idle();
    expect(lookups()).toEqual([`${REPO_LOOKUP_URL}?repo=acme%2Fweb&repo=other%2Frepo`]);
    await expect(a).resolves.toEqual({ ref: 'web', id: ID, default_branch: 'main' });
    await expect(b).resolves.toEqual({ ref: 'web', id: ID, default_branch: 'main' });
    await expect(c).resolves.toBeNull();
  });

  it('a later page change asks in idle time too, never at once', async () => {
    routeFetch({});
    void lookupRepoProject('acme', 'one');
    await paint();
    await idle();
    expect(lookups()).toHaveLength(1);
    void lookupRepoProject('acme', 'two');
    await settle();
    expect(lookups()).toHaveLength(1);
    await idle();
    expect(lookups()).toHaveLength(2);
  });

  it('a tap asks at once (now)', async () => {
    routeFetch({});
    await lookupRepoProject('acme', 'web', true);
    expect(lookups()).toHaveLength(1);
    expect(paints).toHaveLength(0);
  });
});

describe('a few at a time, batched', () => {
  it(`runs at most MAX_CONCURRENT_CHECKS (${MAX_CONCURRENT_CHECKS}) checks at once, each started in idle time`, async () => {
    const started: number[] = [];
    const finish: Array<() => void> = [];
    for (let i = 0; i < 5; i++) {
      void runCheck(
        () =>
          new Promise<void>((resolve) => {
            started.push(i);
            finish.push(resolve);
          }),
      );
    }
    await paint();
    await idle();
    expect(started).toEqual([0, 1]);
    finish[0]();
    await settle();
    expect(started).toEqual([0, 1]); // the next waits for idle time
    await idle();
    expect(started).toEqual([0, 1, 2]);
  });

  it(`sends at most COUNT.repoLookup (${COUNT.repoLookup}) repos per request`, async () => {
    routeFetch({});
    for (let i = 0; i < COUNT.repoLookup + 5; i++) void lookupRepoProject('acme', `r${i}`);
    await paint();
    await idle();
    await idle();
    const sent = lookups().map((u) => new URL(u, 'http://localhost').searchParams.getAll('repo').length);
    expect(sent).toEqual([COUNT.repoLookup, 5]);
  });

  it('reads a repo’s file list once per project, whoever asks', async () => {
    routeFetch({}, { [ID]: ['a.md'] });
    const first = loadRepoPaths(ID);
    const second = loadRepoPaths(ID);
    await paint();
    await idle();
    expect([...((await first) ?? [])]).toEqual(['a.md']);
    expect(await second).toBe(await first);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('answers', () => {
  it('an answer that isn’t well formed is no project', async () => {
    fetchMock.mockImplementation(() =>
      json({ projects: [{ ref: 'Bad Ref', id: ID, default_branch: 'main' }, { ref: 'ok', id: 'x', default_branch: 'main' }] }),
    );
    const a = lookupRepoProject('acme', 'a');
    const b = lookupRepoProject('acme', 'b');
    await paint();
    await idle();
    await expect(a).resolves.toBeNull();
    await expect(b).resolves.toBeNull();
  });

  it('a failed request answers null and is asked again later', async () => {
    fetchMock.mockImplementation(() => json({}, false));
    const first = lookupRepoProject('acme', 'web');
    await paint();
    await idle();
    await expect(first).resolves.toBeNull();
    routeFetch({ 'acme/web': { ref: 'web', id: ID, default_branch: 'main' } });
    const second = lookupRepoProject('acme', 'web');
    await settle();
    await idle();
    await expect(second).resolves.toEqual({ ref: 'web', id: ID, default_branch: 'main' });
  });
});

describe('resolveGithubLink', () => {
  const project = { ref: 'web', id: ID, default_branch: 'main' };

  it('an issue in a project the caller can open: the Inbox tab with that issue', async () => {
    routeFetch({ 'acme/web': project });
    const href = 'https://github.com/acme/web/issues/9';
    const answer = resolveGithubLink(href, parseGithubUrl(href)!);
    await paint();
    await idle();
    await expect(answer).resolves.toBe('/projects/web?tab=inbox&issue=9');
    expect(peekResolution(href)).toBe('/projects/web?tab=inbox&issue=9');
  });

  it('a file: the Repo tab when the repo holds it, else nothing; the file list asked once', async () => {
    routeFetch({ 'acme/web': project }, { [ID]: ['docs/a.md'] });
    const held = 'https://github.com/acme/web/blob/main/docs/a.md';
    const missing = 'https://github.com/acme/web/blob/main/docs/gone.md';
    const a = resolveGithubLink(held, parseGithubUrl(held)!);
    const b = resolveGithubLink(missing, parseGithubUrl(missing)!);
    await paint();
    await idle();
    await idle();
    await expect(a).resolves.toBe('/projects/web?tab=repo&file=docs%2Fa.md');
    await expect(b).resolves.toBeNull();
    expect(fetchMock.mock.calls.filter((c) => String(c[0]).includes('/repo/paths'))).toHaveLength(1);
  });

  it('a link with no possible page (a commit, a pull request) asks nothing', async () => {
    routeFetch({ 'acme/web': project });
    for (const href of ['https://github.com/acme/web/commit/abc', 'https://github.com/acme/web/pull/1']) {
      await expect(resolveGithubLink(href, parseGithubUrl(href)!)).resolves.toBeNull();
    }
    await paint();
    await idle();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
