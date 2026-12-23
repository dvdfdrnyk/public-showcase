/**
 * Integration tests for GET/POST /api/projects/[id]/inbox.
 *
 * Strategy mirrors the Phase 12 write/route.test.ts: mock the Plan 17-02
 * lib-gate (`@/lib/inbox/issues`) + `@/lib/inbox/search` at the module
 * boundary — the lib already has its own tests
 * (`code/src/lib/inbox/issues.test.ts`). These route tests focus on:
 *   - zod body validation (400 invalid_body),
 *   - project-mode + access guards (404 project_not_found, 412 not_v2_mode),
 *   - push-invalidate wiring (invalidateSearchCache called once on POST),
 *   - response shapes, and
 *   - session_expired (401) error translation.
 *
 * vi.hoisted() carries the shared mock fns referenced inside the hoisted
 * vi.mock factories (the canonical vitest pattern, same as the 17-02 tests).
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
  createIssue: vi.fn(),
  listIssues: vi.fn(),
  invalidateSearchCache: vi.fn(),
}));

// ── Mock the Plan 17-02 lib-gate BEFORE any import that pulls route.ts ──────
// Re-export the real error classes so the route's `instanceof` mapping works.
vi.mock('@/lib/inbox/issues', async () => {
  const actual =
    await vi.importActual<typeof import('@/lib/inbox/issues')>('@/lib/inbox/issues');
  return {
    ...actual,
    createIssue: h.createIssue,
    listIssues: h.listIssues,
  };
});

vi.mock('@/lib/inbox/search', () => ({
  invalidateSearchCache: h.invalidateSearchCache,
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
let nonV2ProjectId: mongoose.Types.ObjectId;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();
  process.env.JWT_SECRET = 'test-secret-inbox-route';
  process.env.GITHUB_OAUTH_ENC_KEY = 'a'.repeat(64);
  const { connectDB } = await import('@/lib/db');
  await connectDB();
  Account = (await import('@/models/Account')).default;
  Project = (await import('@/models/Project')).default;
  const account = await Account.create({
    name: 'Inbox Tester',
    email: 'inbox@example.com',
    status: 'active',
    github_id: 77,
    github_login: 'inboxer',
    github_oauth_token_enc: 'enc:fake',
    github_oauth_refresh_token_enc: 'enc:fake-refresh',
  });
  testUserId = account._id;
  testCookie = await makeAuthCookie(account._id.toString());

  const v2 = await Project.create({
    title: 'V2 Inbox Project',
    status: 'active',
    tracking_mode: 'manual',
    created_by: testUserId,
    classification: 'coding',
    github_repos: [{ owner: 'acme', name: 'docs', default_branch: 'main' }],
  });
  v2ProjectId = v2._id;

  // non-v2 = zero linked repos (github_repos.length !== 1).
  const nonV2 = await Project.create({
    title: 'Non-V2 Project',
    status: 'active',
    tracking_mode: 'manual',
    created_by: testUserId,
    classification: 'coding',
    github_repos: [],
  });
  nonV2ProjectId = nonV2._id;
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
});

async function call(
  method: 'GET' | 'POST',
  projectId: string,
  body?: unknown,
): Promise<Response> {
  const route = await import('./route');
  const handler = route[method];
  const url = `http://localhost/api/projects/${projectId}/inbox`;
  const req = new NextRequest(url, {
    method,
    headers: { Cookie: testCookie, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return handler(req, { params: Promise.resolve({ id: projectId }) });
}

describe('GET /api/projects/[id]/inbox', () => {
  it('Test 1: returns 200 with list', async () => {
    h.listIssues.mockResolvedValue([
      { issue_number: 1, title: 'a', state: 'open' },
      { issue_number: 2, title: 'b', state: 'open' },
      { issue_number: 3, title: 'c', state: 'open' },
    ]);
    const res = await call('GET', v2ProjectId.toString());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.items).toHaveLength(3);
    expect(body.total).toBe(3);
  });

  it('Test 2: returns 412 not_v2_mode', async () => {
    const res = await call('GET', nonV2ProjectId.toString());
    expect(res.status).toBe(412);
    expect((await res.json()).error).toBe('not_v2_mode');
  });

  it('Test 3: returns 404 project_not_found', async () => {
    const res = await call('GET', new mongoose.Types.ObjectId().toString());
    expect(res.status).toBe(404);
    expect((await res.json()).error).toBe('project_not_found');
  });
});

describe('POST /api/projects/[id]/inbox', () => {
  it('Test 4: creates issue + emits audit (lib) + invalidates cache', async () => {
    h.createIssue.mockResolvedValue({
      issue_number: 42,
      html_url: 'https://github.com/acme/docs/issues/42',
      node_id: 'n',
      id: 999,
    });
    const res = await call('POST', v2ProjectId.toString(), {
      title: 'New task',
      body: 'do the thing',
      frontmatter: { context_files: ['docs/x.md'] },
    });
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.issue_number).toBe(42);
    expect(body.html_url).toContain('/issues/42');
    expect(h.createIssue).toHaveBeenCalledTimes(1);
    expect(h.invalidateSearchCache).toHaveBeenCalledTimes(1);
    expect(h.invalidateSearchCache).toHaveBeenCalledWith(testUserId);
  });

  it('Test 5: rejects invalid body (missing title)', async () => {
    const res = await call('POST', v2ProjectId.toString(), { body: 'no title' });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('invalid_body');
    expect(h.createIssue).not.toHaveBeenCalled();
  });

  it('Test 6: rejects body > 65536 chars', async () => {
    const res = await call('POST', v2ProjectId.toString(), {
      title: 'too big',
      body: 'x'.repeat(65537),
    });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe('invalid_body');
    expect(body.detail).toBeDefined();
    expect(h.createIssue).not.toHaveBeenCalled();
  });

  it('Test 7: session_expired path → 401', async () => {
    h.createIssue.mockRejectedValue(new Error('GitHub OAuth refresh failed'));
    const res = await call('POST', v2ProjectId.toString(), {
      title: 'ok',
      body: 'ok',
    });
    expect(res.status).toBe(401);
    expect((await res.json()).error).toBe('session_expired');
    expect(h.invalidateSearchCache).not.toHaveBeenCalled();
  });
});
