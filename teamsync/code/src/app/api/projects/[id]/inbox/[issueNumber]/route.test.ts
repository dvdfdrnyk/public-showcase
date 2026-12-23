/**
 * Integration tests for GET/PATCH /api/projects/[id]/inbox/[issueNumber].
 *
 * Mocks the Plan 17-02 lib-gate at the module boundary (same strategy as the
 * list/create route.test.ts one level up). Focus:
 *   - GET single issue (200) + InboxNotFoundError → 404 issue_not_found,
 *   - PATCH close merges actual_time + invalidates cache,
 *   - PATCH reopen invalidates cache,
 *   - PATCH body-only does NOT invalidate cache (D-PP-02 — only state changes
 *     affect search results),
 *   - session_expired (401) translation.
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
  getIssue: vi.fn(),
  updateIssue: vi.fn(),
  invalidateSearchCache: vi.fn(),
}));

vi.mock('@/lib/inbox/issues', async () => {
  const actual =
    await vi.importActual<typeof import('@/lib/inbox/issues')>('@/lib/inbox/issues');
  return {
    ...actual,
    getIssue: h.getIssue,
    updateIssue: h.updateIssue,
  };
});

vi.mock('@/lib/inbox/search', () => ({
  invalidateSearchCache: h.invalidateSearchCache,
}));

vi.mock('@/lib/github-app', () => ({
  withFreshToken: vi.fn(
    async (_user: unknown, op: (token: string) => Promise<unknown>) =>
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
let projectId: mongoose.Types.ObjectId;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();
  process.env.JWT_SECRET = 'test-secret-inbox-issue-route';
  process.env.GITHUB_OAUTH_ENC_KEY = 'a'.repeat(64);
  const { connectDB } = await import('@/lib/db');
  await connectDB();
  Account = (await import('@/models/Account')).default;
  Project = (await import('@/models/Project')).default;
  const account = await Account.create({
    name: 'Issue Tester',
    email: 'issue@example.com',
    status: 'active',
    github_id: 88,
    github_login: 'issuer',
    github_oauth_token_enc: 'enc:fake',
    github_oauth_refresh_token_enc: 'enc:fake-refresh',
  });
  testUserId = account._id;
  testCookie = await makeAuthCookie(account._id.toString());
  const project = await Project.create({
    title: 'Issue Test Project',
    status: 'active',
    tracking_mode: 'manual',
    created_by: testUserId,
    classification: 'coding',
    github_repos: [{ owner: 'acme', name: 'docs', default_branch: 'main' }],
  });
  projectId = project._id;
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
  method: 'GET' | 'PATCH',
  issueNumber: string | number,
  body?: unknown,
): Promise<Response> {
  const route = await import('./route');
  const handler = route[method];
  const url = `http://localhost/api/projects/${projectId}/inbox/${issueNumber}`;
  const req = new NextRequest(url, {
    method,
    headers: { Cookie: testCookie, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return handler(req, {
    params: Promise.resolve({ id: projectId.toString(), issueNumber: String(issueNumber) }),
  });
}

describe('GET /api/projects/[id]/inbox/[issueNumber]', () => {
  it('Test 1: returns 200 with single issue', async () => {
    h.getIssue.mockResolvedValue({
      issue_number: 5,
      title: 'hello',
      state: 'open',
      body: 'b',
      frontmatter: { context_files: ['docs/a.md'] },
    });
    const res = await call('GET', 5);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.issue.issue_number).toBe(5);
    expect(body.issue.frontmatter.context_files).toContain('docs/a.md');
  });

  it('Test 2: returns 404 issue_not_found when getIssue throws InboxNotFoundError', async () => {
    const { InboxNotFoundError } = await import('@/lib/inbox/issues');
    h.getIssue.mockRejectedValue(new InboxNotFoundError(99));
    const res = await call('GET', 99);
    expect(res.status).toBe(404);
    expect((await res.json()).error).toBe('issue_not_found');
  });
});

describe('PATCH /api/projects/[id]/inbox/[issueNumber]', () => {
  it('Test 3: close with actual_time → updateIssue merged + cache invalidated', async () => {
    h.updateIssue.mockResolvedValue({ issue_number: 5, state: 'closed' });
    const res = await call('PATCH', 5, {
      state: 'closed',
      actual_time: { value: 3.5, unit: 'hours' },
    });
    expect(res.status).toBe(200);
    expect(h.updateIssue).toHaveBeenCalledTimes(1);
    const arg = h.updateIssue.mock.calls[0][0];
    expect(arg.state).toBe('closed');
    expect(arg.actualTime).toEqual({ value: 3.5, unit: 'hours' });
    expect(h.invalidateSearchCache).toHaveBeenCalledTimes(1);
    expect(h.invalidateSearchCache).toHaveBeenCalledWith(testUserId);
  });

  it('Test 4: reopen invalidates cache', async () => {
    h.updateIssue.mockResolvedValue({ issue_number: 5, state: 'open' });
    const res = await call('PATCH', 5, { state: 'open' });
    expect(res.status).toBe(200);
    expect(h.invalidateSearchCache).toHaveBeenCalledTimes(1);
  });

  it('Test 5: body-only update does NOT invalidate cache', async () => {
    h.updateIssue.mockResolvedValue({ issue_number: 5, state: 'open' });
    const res = await call('PATCH', 5, { body: 'new content' });
    expect(res.status).toBe(200);
    expect(h.updateIssue).toHaveBeenCalledTimes(1);
    expect(h.invalidateSearchCache).not.toHaveBeenCalled();
  });

  it('Test 6: session_expired → 401', async () => {
    h.updateIssue.mockRejectedValue(new Error('GitHub OAuth refresh failed'));
    const res = await call('PATCH', 5, { state: 'closed' });
    expect(res.status).toBe(401);
    expect((await res.json()).error).toBe('session_expired');
  });

  // v2.1.x sub-issue rollup write-back (INBOX-05).
  it('Test 7: pin rollup forwards rollup=manual + estimatedTime, no cache invalidation', async () => {
    h.updateIssue.mockResolvedValue({ issue_number: 5, state: 'open' });
    const res = await call('PATCH', 5, {
      rollup: 'manual',
      estimated_time: { value: 12, unit: 'hours' },
    });
    expect(res.status).toBe(200);
    expect(h.updateIssue).toHaveBeenCalledTimes(1);
    const arg = h.updateIssue.mock.calls[0][0];
    expect(arg.rollup).toBe('manual');
    expect(arg.estimatedTime).toEqual({ value: 12, unit: 'hours' });
    // rollup/estimate are NOT state transitions (D-PP-02).
    expect(h.invalidateSearchCache).not.toHaveBeenCalled();
  });

  it('Test 8: reset-to-auto forwards rollup=auto, no cache invalidation', async () => {
    h.updateIssue.mockResolvedValue({ issue_number: 5, state: 'open' });
    const res = await call('PATCH', 5, { rollup: 'auto' });
    expect(res.status).toBe(200);
    const arg = h.updateIssue.mock.calls[0][0];
    expect(arg.rollup).toBe('auto');
    expect(h.invalidateSearchCache).not.toHaveBeenCalled();
  });

  it('Test 9: clearing the pin forwards estimatedTime=null', async () => {
    h.updateIssue.mockResolvedValue({ issue_number: 5, state: 'open' });
    const res = await call('PATCH', 5, { estimated_time: null });
    expect(res.status).toBe(200);
    const arg = h.updateIssue.mock.calls[0][0];
    expect(arg.estimatedTime).toBeNull();
  });

  it('Test 10: unknown rollup value rejected by strict schema → 400', async () => {
    const res = await call('PATCH', 5, { rollup: 'sideways' });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('invalid_body');
    expect(h.updateIssue).not.toHaveBeenCalled();
  });
});
