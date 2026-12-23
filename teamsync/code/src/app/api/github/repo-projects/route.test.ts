import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { NextRequest } from 'next/server';
import { makeAuthCookie } from '@/test-utils/auth';
import { COUNT } from '@/lib/limits';
import { checkUrl } from '@/lib/url-allowlist';

/**
 * The repo → project lookup in the team app (v2.0.10 row 8, C2; the build
 * plan's acceptance hook 7): it answers only a signed-in caller, says nothing
 * about a project the caller can't open (that repo reads exactly like a repo
 * with no project), picks the openable then most recently active project when
 * two share a repo, and refuses anything outside its allowlist or cap with one
 * empty 400. The GitHub access check is mocked: `access` says which repos the
 * caller may open.
 */

const gh = vi.hoisted(() => ({
  access: new Set<string>(),
  hasToken: true,
  checkRepoAccess: vi.fn(),
  withFreshToken: vi.fn(),
  hasGitHubToken: vi.fn(),
}));

vi.mock('@/lib/github-app', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/github-app')>();
  return {
    ...actual,
    withFreshToken: async (account: unknown, op: (token: string) => Promise<unknown>) => {
      gh.withFreshToken(account);
      return op('test-token');
    },
    checkRepoAccess: async (_token: string, owner: string, name: string) => {
      gh.checkRepoAccess(owner, name);
      return { access: gh.access.has(`${owner}/${name}`), default_branch: 'main' };
    },
  };
});
vi.mock('@/lib/github-tokens', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/github-tokens')>();
  return {
    ...actual,
    hasGitHubToken: async (account: unknown) => {
      gh.hasGitHubToken(account);
      return gh.hasToken;
    },
  };
});

let mongod: MongoMemoryServer;
let Project: any;
let cookie = '';
let accountId = '';

async function makeProject(title: string, owner: string, name: string, updatedDaysAgo = 0): Promise<{ id: string; slug: string }> {
  const p = await Project.create({
    title,
    created_by: new mongoose.Types.ObjectId(),
    github_repos: [{ owner, name, default_branch: 'main' }],
  });
  // updated_at is managed by timestamps; set it directly for the activity order.
  await Project.collection.updateOne({ _id: p._id }, { $set: { updated_at: new Date(Date.now() - updatedDaysAgo * 86_400_000) } });
  return { id: String(p._id), slug: p.slug };
}

async function lookup(query: string, withCookie = true): Promise<Response> {
  const { GET } = await import('./route');
  const req = new NextRequest(`http://localhost/api/github/repo-projects${query}`, {
    headers: withCookie ? { Cookie: cookie } : {},
  });
  return GET(req, { params: Promise.resolve({}) });
}

const q = (...repos: string[]) => '?' + repos.map((r) => `repo=${encodeURIComponent(r)}`).join('&');

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();
  process.env.JWT_SECRET = 'test-secret-repo-projects';
  const { connectDB } = await import('@/lib/db');
  await connectDB();
  Project = (await import('@/models/Project')).default;
  const Account = (await import('@/models/Account')).default;
  const account = await Account.create({ name: 'Rae', email: 'rae@example.com', status: 'active', tag_color: '#8B5CF6' });
  accountId = String(account._id);
  cookie = await makeAuthCookie(accountId);
}, 120_000);

afterAll(async () => {
  await mongoose.disconnect();
  await mongod?.stop();
  delete process.env.MONGODB_URI;
  delete process.env.JWT_SECRET;
});

beforeEach(async () => {
  gh.access.clear();
  gh.hasToken = true;
  gh.checkRepoAccess.mockClear();
  gh.withFreshToken.mockClear();
  gh.hasGitHubToken.mockClear();
  await Project.deleteMany({});
  // The access cache is per process: each test starts without it.
  (await import('@/lib/github/access-cache'))._resetForTests();
});

describe('GET /api/github/repo-projects: who it answers', () => {
  it('a signed-out caller gets the app’s 401 and the lookup never runs', async () => {
    await makeProject('Alpha', 'acme', 'alpha');
    gh.access.add('acme/alpha');
    const res = await lookup(q('acme/alpha'), false);
    expect(res.status).toBe(401);
    expect(gh.hasGitHubToken).not.toHaveBeenCalled();
    expect(gh.checkRepoAccess).not.toHaveBeenCalled();
  });

  it('answers a signed-in caller with the project it can open, in request order, null for the rest', async () => {
    const alpha = await makeProject('Alpha', 'acme', 'alpha');
    gh.access.add('acme/alpha');
    const res = await lookup(q('nobody/nothing', 'Acme/ALPHA'));
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    const body = await res.json();
    expect(body).toEqual({ projects: [null, { ref: alpha.slug, id: alpha.id, default_branch: 'main' }] });
  });
});

describe('it reveals nothing about a project the caller can’t open', () => {
  it('a project behind a repo the caller has no access to reads exactly like no project', async () => {
    await makeProject('Secret', 'acme', 'secret');
    const res = await lookup(q('acme/secret', 'acme/none'));
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ projects: [null, null] });
    // Nothing of the project in the answer: no title, slug or id.
    expect(text).not.toMatch(/secret|Secret/);
  });

  it('a caller with no GitHub connection can open no linked repo, and GitHub is never asked', async () => {
    await makeProject('Alpha', 'acme', 'alpha');
    gh.access.add('acme/alpha');
    gh.hasToken = false;
    const res = await lookup(q('acme/alpha'));
    expect(await res.json()).toEqual({ projects: [null] });
    expect(gh.withFreshToken).not.toHaveBeenCalled();
    expect(gh.checkRepoAccess).not.toHaveBeenCalled();
  });

  it('checks each linked repo once per request, and only repos that have a project', async () => {
    await makeProject('Alpha', 'acme', 'alpha');
    gh.access.add('acme/alpha');
    await lookup(q('acme/alpha', 'ACME/alpha', 'other/repo'));
    expect(gh.checkRepoAccess).toHaveBeenCalledTimes(1);
    expect(gh.checkRepoAccess).toHaveBeenCalledWith('acme', 'alpha');
  });
});

describe('two projects on one repo', () => {
  it('the most recently active wins when the caller can open both', async () => {
    await makeProject('Older', 'acme', 'shared', 5);
    const newer = await makeProject('Newer', 'acme', 'shared', 1);
    gh.access.add('acme/shared');
    expect(await (await lookup(q('acme/shared'))).json()).toEqual({
      projects: [{ ref: newer.slug, id: newer.id, default_branch: 'main' }],
    });
  });

  it('neither, when the caller can open neither', async () => {
    await makeProject('Older', 'acme', 'shared', 5);
    await makeProject('Newer', 'acme', 'shared', 1);
    expect(await (await lookup(q('acme/shared'))).json()).toEqual({ projects: [null] });
  });

  it('chooseProject: the one the caller can open wins over a more recent one, then the most recent, then the newest id', async () => {
    const { chooseProject } = await import('@/lib/github/repo-projects');
    const day = (n: number) => new Date(Date.UTC(2026, 11, n));
    const older = { _id: 'a1', updated_at: day(1) };
    const recent = { _id: 'a2', updated_at: day(9) };
    const recentTwin = { _id: 'a3', updated_at: day(9) };
    const checked: string[] = [];
    const only = (ids: string[]) => async (p: { _id: string }) => {
      checked.push(p._id);
      return ids.includes(p._id);
    };
    expect(await chooseProject([older, recent], only(['a1']))).toBe(older);
    expect(await chooseProject([older, recent], only(['a1', 'a2']))).toBe(recent);
    expect(await chooseProject([recent, recentTwin, older], only(['a1', 'a2', 'a3']))).toBe(recentTwin);
    expect(await chooseProject([older, recent], only([]))).toBeNull();
    // Newest first, stopping at the first it can open.
    checked.length = 0;
    await chooseProject([older, recent], only(['a2']));
    expect(checked).toEqual(['a2']);
  });
});

describe('the allowlist and the cap', () => {
  const refusals: Array<[string, string]> = [
    ['no repo at all', ''],
    ['an empty value', '?repo='],
    ['a dot segment as the name', q('acme/..')],
    ['a dot segment as the owner', q('../acme')],
    ['a third segment', q('acme/a/b')],
    ['a space', q('acme/a b')],
    ['a leading hyphen in the owner', q('-acme/a')],
    ['a double hyphen in the owner', q('ac--me/a')],
    ['an owner over 39 characters', q(`${'o'.repeat(40)}/a`)],
    ['a name over 100 characters', q(`acme/${'n'.repeat(101)}`)],
    ['a path-like value', q('acme/a%2Fb')],
    ['a NUL byte', q('acme/a\u0000')],
    ['a script', q('acme/<script>')],
    [`more than COUNT.repoLookup (${COUNT.repoLookup}) repos`, q(...Array.from({ length: COUNT.repoLookup + 1 }, (_, i) => `acme/r${i}`))],
  ];

  it.each(refusals)('refuses %s with the one empty 400', async (_label, query) => {
    const res = await lookup(query);
    expect(res.status).toBe(400);
    expect(await res.text()).toBe('');
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(gh.hasGitHubToken).not.toHaveBeenCalled();
  });

  it('takes exactly COUNT.repoLookup repos', async () => {
    const res = await lookup(q(...Array.from({ length: COUNT.repoLookup }, (_, i) => `acme/r${i}`)));
    expect(res.status).toBe(200);
    expect((await res.json()).projects).toHaveLength(COUNT.repoLookup);
  });

  it('every refused value is refused by the URL allowlist first, before the route runs', () => {
    for (const value of ['acme/..', '../acme', 'acme/a/b', 'acme/a b', '-acme/a', `${'o'.repeat(40)}/a`, `acme/${'n'.repeat(101)}`, 'acme/<script>']) {
      expect(checkUrl('/api/github/repo-projects', `?repo=${encodeURIComponent(value)}`), value).toBe('refused');
    }
    expect(checkUrl('/api/github/repo-projects', '?repo=acme/alpha&repo=Acme-Co/web.site_1')).toBe('ok');
  });

  it('the refusal never names its reason: every refusal is byte-for-byte the same', async () => {
    const answers = await Promise.all(refusals.map(([, query]) => lookup(query)));
    const shapes = await Promise.all(
      answers.map(async (r) => JSON.stringify([r.status, await r.text(), [...r.headers.entries()].sort()])),
    );
    expect(new Set(shapes).size).toBe(1);
  });
});
