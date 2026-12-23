/**
 * Integration tests for GET /api/projects/[id]/wikilinks/backlinks.
 *
 * Strategy mirrors the Plan 17-03 inbox/route.test.ts: mock the 19-02 wikilink
 * lib-gate (`@/lib/wikilink/index-cache`) + the GitHub closures at the module
 * boundary — the lib already has its own tests (index-cache.test.ts). These
 * route tests focus on:
 *   - path-traversal + missing-param validation (400),
 *   - the happy path returning a shaped backlinks array, and
 *   - the oversized-index audit emission (wikilink_index_oversized).
 *
 * vi.hoisted() carries the shared mock fns referenced inside the hoisted
 * vi.mock factories (canonical vitest pattern, same as the 17-03 tests).
 */

import {
  describe,
  it,
  beforeAll,
  afterAll,
  beforeEach,
  expect,
  vi,
} from 'vitest';
import { NextRequest } from 'next/server';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { makeAuthCookie } from '@/test-utils/auth';

const h = vi.hoisted(() => ({
  ensureIndexFresh: vi.fn(),
  getBacklinks: vi.fn(),
  getOrFetchTree: vi.fn(),
  recordAudit: vi.fn(),
}));

// ── Mock the 19-02 wikilink lib-gate BEFORE any import that pulls route.ts ──
vi.mock('@/lib/wikilink/index-cache', () => ({
  ensureIndexFresh: h.ensureIndexFresh,
  getBacklinks: h.getBacklinks,
}));

// The _shared closures call getOrFetchTree (wrapped in withFreshToken); mock the
// cache layer so no real GitHub fetch happens.
vi.mock('@/lib/github/cache', () => ({
  getOrFetchTree: h.getOrFetchTree,
  getOrFetchBlob: vi.fn(),
}));

// recordAudit is spied so the oversized-audit assertion can observe the call.
vi.mock('@/lib/audit', () => ({
  recordAudit: h.recordAudit,
}));

// Short-circuit OAuth: withFreshToken runs the inner closure with a fake token.
vi.mock('@/lib/github-app', () => ({
  withFreshToken: vi.fn(
    async (_user: unknown, op: (token: string) => Promise<unknown>) =>
      op('test-access-token'),
  ),
  checkRepoAccess: vi.fn(async () => ({ access: true, default_branch: 'main' })),
}));

// Satisfy the repo-access cache without touching GitHub.
vi.mock('@/lib/github/access-cache', () => ({
  getCachedAccess: vi.fn(() => ({ access: true, default_branch: 'main' })),
  refreshAccess: vi.fn(),
}));

let mongod: MongoMemoryServer;
 
let Account: any;
 
let Project: any;
let testCookie: string;
let testUserId: mongoose.Types.ObjectId;
let v2ProjectId: mongoose.Types.ObjectId;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();
  process.env.JWT_SECRET = 'test-secret-wikilinks-route';
  process.env.GITHUB_OAUTH_ENC_KEY = 'a'.repeat(64);
  const { connectDB } = await import('@/lib/db');
  await connectDB();
  Account = (await import('@/models/Account')).default;
  Project = (await import('@/models/Project')).default;
  const account = await Account.create({
    name: 'Wikilink Tester',
    email: 'wiki@example.com',
    status: 'active',
    github_id: 88,
    github_login: 'wikier',
    github_oauth_token_enc: 'enc:fake',
    github_oauth_refresh_token_enc: 'enc:fake-refresh',
  });
  testUserId = account._id;
  testCookie = await makeAuthCookie(account._id.toString());

  const v2 = await Project.create({
    title: 'V2 Wikilink Project',
    status: 'active',
    tracking_mode: 'manual',
    created_by: testUserId,
    classification: 'coding',
    github_repos: [{ owner: 'acme', name: 'docs', default_branch: 'main' }],
  });
  v2ProjectId = v2._id;
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
  delete process.env.MONGODB_URI;
  delete process.env.JWT_SECRET;
  delete process.env.GITHUB_OAUTH_ENC_KEY;
});

beforeEach(() => {
  vi.clearAllMocks();
  // Default tree + index behaviour; individual tests override as needed.
  h.getOrFetchTree.mockResolvedValue({
    sha: 'tree-sha-1',
    entries: [
      { path: 'a.md', sha: 'sa', type: 'blob' },
      { path: 'b.md', sha: 'sb', type: 'blob' },
    ],
  });
  h.ensureIndexFresh.mockResolvedValue({ source_sha: 'tree-sha-1', oversized: false });
  h.getBacklinks.mockResolvedValue([]);
});

async function call(projectId: string, query: string): Promise<Response> {
  const route = await import('./route');
  const url = `http://localhost/api/projects/${projectId}/wikilinks/backlinks${query}`;
  const req = new NextRequest(url, {
    method: 'GET',
    headers: { Cookie: testCookie },
  });
  return route.GET(req, { params: Promise.resolve({ id: projectId }) });
}

describe('GET /api/projects/[id]/wikilinks/backlinks', () => {
  it('Test 1: missing path → 400 missing_path', async () => {
    const res = await call(v2ProjectId.toString(), '');
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('missing_path');
    expect(h.getBacklinks).not.toHaveBeenCalled();
  });

  it('Test 2: path with `..` → 400 invalid_path', async () => {
    const res = await call(v2ProjectId.toString(), '?path=../etc/passwd');
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('invalid_path');
    expect(h.getBacklinks).not.toHaveBeenCalled();
  });

  it('Test 3: valid path with a seeded reverse map → returns backlinks array', async () => {
    h.getBacklinks.mockResolvedValue(['b.md', 'c.md']);
    const res = await call(v2ProjectId.toString(), '?path=a.md');
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.source_sha).toBe('tree-sha-1');
    expect(body.backlinks).toEqual([
      { source_path: 'b.md' },
      { source_path: 'c.md' },
    ]);
    // ensureIndexFresh ran with the just-fetched tree sha (freshness ensured).
    expect(h.ensureIndexFresh).toHaveBeenCalledTimes(1);
    expect(h.ensureIndexFresh.mock.calls[0][0].currentSha).toBe('tree-sha-1');
    expect(h.getBacklinks).toHaveBeenCalledWith(
      expect.objectContaining({ owner: 'acme', name: 'docs', ref: 'main', path: 'a.md' }),
    );
  });

  it('path goes through isSafeRepoPath: at most TEXT.repoPath characters, no backslash, control characters or dot segments', async () => {
    for (const bad of ['x'.repeat(1025), 'docs\\a.md', 'docs/\u0000.md', 'docs/./a.md']) {
      const res = await call(v2ProjectId.toString(), `?path=${encodeURIComponent(bad)}`);
      expect(res.status, JSON.stringify(bad.slice(0, 20))).toBe(400);
      expect((await res.json()).error).toBe('invalid_path');
    }
    expect(h.getBacklinks).not.toHaveBeenCalled();
    h.getBacklinks.mockResolvedValue([]);
    expect((await call(v2ProjectId.toString(), `?path=${'x'.repeat(1021)}.md`)).status).toBe(200);
  });

  it('GET wikilinks/resolve: ?target is at most TEXT.contextPath characters', async () => {
    const route = await import('../resolve/route');
    const resolve = (target: string) =>
      route.GET(
        new NextRequest(`http://localhost/api/projects/${v2ProjectId}/wikilinks/resolve?target=${encodeURIComponent(target)}`, {
          headers: { Cookie: testCookie },
        }),
        { params: Promise.resolve({ id: v2ProjectId.toString() }) },
      );
    const over = await resolve('n'.repeat(513));
    expect(over.status).toBe(400);
    expect((await over.json()).error).toBe('invalid_target');
    expect((await resolve('n'.repeat(512))).status).toBe(200);
    expect((await resolve('My Note')).status).toBe(200);
  });

  it('Test 4: oversized index → emits wikilink_index_oversized audit', async () => {
    h.ensureIndexFresh.mockResolvedValue({ source_sha: 'tree-sha-1', oversized: true });
    h.getBacklinks.mockResolvedValue([]);
    const res = await call(v2ProjectId.toString(), '?path=a.md');
    expect(res.status).toBe(200);
    expect(h.recordAudit).toHaveBeenCalledTimes(1);
    expect(h.recordAudit).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'wikilink_index_oversized' }),
    );
  });
});
