/**
 * Integration tests for GET /api/projects/[id]/repo/permissions.
 *
 * Mocks the Octokit client factory + its `rest.repos.*` methods so we
 * exercise the response-shape contracts (D-15) without touching GitHub.
 *
 * UAT-belonging cases (auth failure, no_github_token, session_expired) are
 * `it.todo` placeholders deferred to Plan 12-06.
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

// Octokit shape used by the route — we set this per-test so the same factory
// call returns whatever the test scenario needs.
const getCollaboratorPermissionLevel = vi.fn();
const getBranchProtection = vi.fn();

// Mock the Octokit factory so the route's `makeGitHubClient(...)` returns a
// hand-rolled stub Octokit with just the two methods we use.
vi.mock('@/lib/github/client', async () => {
  const actual = await vi.importActual<typeof import('@/lib/github/client')>(
    '@/lib/github/client',
  );
  return {
    ...actual,
    makeGitHubClient: vi.fn(() => ({
      rest: {
        repos: {
          getCollaboratorPermissionLevel,
          getBranchProtection,
        },
      },
    })),
  };
});

// Mock the github-app + access-cache layers — same shape as the file/write test.
vi.mock('@/lib/github-app', () => ({
  withFreshToken: vi.fn(async (_user: unknown, op: (token: string) => Promise<unknown>) =>
    op('test-access-token'),
  ),
  checkRepoAccess: vi.fn(async () => ({ access: true, default_branch: 'main' })),
}));

vi.mock('@/lib/github/access-cache', () => ({
  getCachedAccess: vi.fn(() => ({ access: true, default_branch: 'main' })),
  refreshAccess: vi.fn(),
}));

let mongod: MongoMemoryServer;
 
let Account: any;
 
let Project: any;
let testCookie: string;
let testUserId: mongoose.Types.ObjectId;
let testProjectId: mongoose.Types.ObjectId;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();
  process.env.JWT_SECRET = 'test-secret-permissions';
  process.env.GITHUB_OAUTH_ENC_KEY = 'a'.repeat(64);
  const { connectDB } = await import('@/lib/db');
  await connectDB();
  Account = (await import('@/models/Account')).default;
  Project = (await import('@/models/Project')).default;
  const account = await Account.create({
    name: 'Test Permissions User',
    email: 'perms@example.com',
    status: 'active',
    github_id: 99,
    github_login: 'perms-user',
    github_oauth_token_enc: 'enc:fake',
    github_oauth_refresh_token_enc: 'enc:fake-refresh',
  });
  testUserId = account._id;
  testCookie = await makeAuthCookie(account._id.toString());
  const project = await Project.create({
    title: 'Permissions Test Project',
    status: 'active',
    tracking_mode: 'manual',
    created_by: testUserId,
    classification: 'coding',
    github_repos: [{ owner: 'acme', name: 'docs', default_branch: 'main' }],
  });
  testProjectId = project._id;
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
  delete process.env.MONGODB_URI;
  delete process.env.JWT_SECRET;
  delete process.env.GITHUB_OAUTH_ENC_KEY;
});

beforeEach(async () => {
  vi.clearAllMocks();
  // Module-level PERMISSIONS_CACHE is per-process; reset it between tests so
  // a prior test's response doesn't leak into the next case.
  const cache = await import('./_cache');
  cache._resetPermissionsCacheForTests();
});

async function makeGetRequest(query: string = ''): Promise<Response> {
  const route = await import('./route');
  const url = `http://localhost/api/projects/${testProjectId.toString()}/repo/permissions${query}`;
  const req = new NextRequest(url, {
    method: 'GET',
    headers: { Cookie: testCookie },
  });
  return route.GET(req, { params: Promise.resolve({ id: testProjectId.toString() }) });
}

describe('GET /api/projects/[id]/repo/permissions', () => {
  it('returns canPush:true, branchProtected:false for write user on an unprotected branch', async () => {
    getCollaboratorPermissionLevel.mockResolvedValue({
      data: { permission: 'write' },
    });
    // 404 from getBranchProtection ⇒ unprotected branch.
    getBranchProtection.mockRejectedValue({ status: 404, message: 'Not Found' });

    const res = await makeGetRequest('?path=docs/readme.md');
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({
      canPush: true,
      branchProtected: false,
    });
    // requiredPrUrl OMITTED when branch is unprotected.
    expect(body.requiredPrUrl).toBeUndefined();
  });

  it('returns canPush:true, branchProtected:true, requiredPrUrl with /edit/ for write user on a protected branch', async () => {
    getCollaboratorPermissionLevel.mockResolvedValue({
      data: { permission: 'write' },
    });
    // 200 from getBranchProtection ⇒ protected.
    getBranchProtection.mockResolvedValue({ data: { required_status_checks: null } });

    const res = await makeGetRequest('?path=docs/readme.md');
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.canPush).toBe(true);
    expect(body.branchProtected).toBe(true);
    expect(body.requiredPrUrl).toContain('/edit/');
    expect(body.requiredPrUrl).toContain('main');
    expect(body.requiredPrUrl).toContain('docs/readme.md');
  });
});

describe('UAT-deferred surface (Plan 12-06)', () => {
  it.todo('returns 401 when no JWT cookie present');
  it.todo('returns 404 when project does not exist');
  it.todo('returns 412 when project.github_repos.length !== 1');
  it.todo('returns canPush:false when GitHub reports `read` permission');
});

describe('GET /api/projects/[id]/repo/permissions: per-account answers', () => {
  it("never serves one member's cached canPush to another member", async () => {
    const reader = await Account.create({
      name: 'Read-only Member',
      email: 'perms-reader@example.com',
      status: 'active',
      github_id: 100,
      github_login: 'perms-reader',
      github_oauth_token_enc: 'enc:fake',
      github_oauth_refresh_token_enc: 'enc:fake-refresh',
    });
    const readerCookie = await makeAuthCookie(reader._id.toString());
    getBranchProtection.mockRejectedValue({ status: 404, message: 'Not Found' });

    // The writer asks first and fills the cache.
    getCollaboratorPermissionLevel.mockResolvedValueOnce({ data: { permission: 'write' } });
    expect(await (await makeGetRequest('?branch=main')).json()).toMatchObject({ canPush: true });

    // The reader asks the same project and branch: their own answer, not the writer's.
    getCollaboratorPermissionLevel.mockResolvedValueOnce({ data: { permission: 'read' } });
    const route = await import('./route');
    const res = await route.GET(
      new NextRequest(`http://localhost/api/projects/${testProjectId.toString()}/repo/permissions?branch=main`, {
        headers: { Cookie: readerCookie },
      }),
      { params: Promise.resolve({ id: testProjectId.toString() }) },
    );
    expect(await res.json()).toMatchObject({ canPush: false });
  });

  it('refuses a branch that is not a plain ref name', async () => {
    for (const bad of ['--upload-pack=x', 'a..b', 'x'.repeat(300), 'feat branch']) {
      expect((await makeGetRequest(`?branch=${encodeURIComponent(bad)}`)).status).toBe(400);
    }
  });

  it('?path goes through isSafeRepoPath (at most TEXT.repoPath characters, relative, no dot segments)', async () => {
    for (const bad of ['x'.repeat(1025), '../x.md', '/abs.md', 'docs\\x.md', 'docs/\u0007.md']) {
      const res = await makeGetRequest(`?path=${encodeURIComponent(bad)}`);
      expect(res.status, JSON.stringify(bad.slice(0, 20))).toBe(400);
      expect((await res.json()).error).toBe('invalid_path');
    }
  });
});
