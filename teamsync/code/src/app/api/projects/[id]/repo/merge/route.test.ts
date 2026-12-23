/**
 * Integration tests for POST /api/projects/[id]/repo/merge.
 *
 * Mocks the Plan 12-01 pullAndMerge lib gate so we exercise both outcomes
 * (clean merge → 'merged'; conflicts → 'conflicts_present') without touching
 * GitHub.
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

vi.mock('@/lib/github/write', async () => {
  const actual = await vi.importActual<typeof import('@/lib/github/write')>(
    '@/lib/github/write',
  );
  return {
    ...actual,
    pullAndMerge: vi.fn(),
    makeGitHubClient: vi.fn(() => ({})),
  };
});

vi.mock('@/lib/github-app', () => ({
  withFreshToken: vi.fn(async (_user: unknown, op: (token: string) => Promise<unknown>) =>
    op('test-access-token'),
  ),
  checkRepoAccess: vi.fn(async () => ({ access: true, default_branch: 'main', can_push: true })),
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
  process.env.JWT_SECRET = 'test-secret-merge';
  process.env.GITHUB_OAUTH_ENC_KEY = 'a'.repeat(64);
  const { connectDB } = await import('@/lib/db');
  await connectDB();
  Account = (await import('@/models/Account')).default;
  Project = (await import('@/models/Project')).default;
  const account = await Account.create({
    name: 'Test Merge User',
    email: 'merge@example.com',
    status: 'active',
    github_id: 123,
    github_login: 'merge-user',
    github_oauth_token_enc: 'enc:fake',
    github_oauth_refresh_token_enc: 'enc:fake-refresh',
  });
  testUserId = account._id;
  testCookie = await makeAuthCookie(account._id.toString());
  const project = await Project.create({
    title: 'Merge Test Project',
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

beforeEach(() => {
  vi.clearAllMocks();
});

/** Git blob shas as GitHub writes them (40 lowercase hex); the route refuses anything else. */
const ANCESTOR_SHA = 'a'.repeat(40);
const ANCESTOR_BLOB_SHA = 'b'.repeat(40);

async function makePostRequest(body: unknown): Promise<Response> {
  const route = await import('./route');
  const url = `http://localhost/api/projects/${testProjectId.toString()}/repo/merge`;
  const req = new NextRequest(url, {
    method: 'POST',
    headers: { Cookie: testCookie, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  return route.POST(req, { params: Promise.resolve({ id: testProjectId.toString() }) });
}

describe('POST /api/projects/[id]/repo/merge', () => {
  it('returns status:merged + sha + hadConflicts:false on clean three-way merge', async () => {
    const { pullAndMerge } = await import('@/lib/github/write');
    (pullAndMerge as ReturnType<typeof vi.fn>).mockResolvedValue({
      status: 'merged',
      mergeCommitSha: 'merge-sha-xyz',
      conflictCount: 0,
    });

    const res = await makePostRequest({
      path: 'docs/readme.md',
      local_content: '# user edits\n',
      ancestor_content: '# original\n',
      base_sha: ANCESTOR_SHA,
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe('merged');
    expect(body.sha).toBe('merge-sha-xyz');
    expect(body.hadConflicts).toBe(false);
    expect(body.htmlUrl).toContain('https://github.com/acme/docs/blob/main/docs/readme.md');
  });

  it('returns the merged file\'s BLOB sha (content_sha) and merged_content alongside the merge commit sha', async () => {
    const { pullAndMerge } = await import('@/lib/github/write');
    (pullAndMerge as ReturnType<typeof vi.fn>).mockResolvedValue({
      status: 'merged',
      mergeCommitSha: 'merge-commit-sha',
      mergedBlobSha: 'merged-blob-sha',
      mergedContent: '# user edits\n# remote edits\n',
      conflictCount: 0,
    });

    const res = await makePostRequest({
      path: 'docs/readme.md',
      local_content: '# user edits\n',
      ancestor_content: '# original\n',
      base_sha: ANCESTOR_BLOB_SHA,
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.sha).toBe('merge-commit-sha');
    expect(body.content_sha).toBe('merged-blob-sha');
    expect(body.merged_content).toBe('# user edits\n# remote edits\n');
  });

  it('forwards the ancestor blob sha and the commit message (for the user CONTENT commit) to pullAndMerge', async () => {
    const { pullAndMerge } = await import('@/lib/github/write');
    (pullAndMerge as ReturnType<typeof vi.fn>).mockResolvedValue({
      status: 'merged',
      mergeCommitSha: 'merge-sha-xyz',
      conflictCount: 0,
    });

    const res = await makePostRequest({
      path: 'docs/readme.md',
      local_content: '# user edits\n',
      ancestor_content: '# original\n',
      base_sha: ANCESTOR_BLOB_SHA,
    });
    expect(res.status).toBe(200);
    expect(pullAndMerge).toHaveBeenCalledWith(
      expect.objectContaining({
        path: 'docs/readme.md',
        branch: 'main',
        userContent: '# user edits\n',
        ancestorContent: '# original\n',
        ancestorSha: ANCESTOR_BLOB_SHA,
        message: 'docs(docs/readme.md): update via team-sync',
      }),
    );
  });

  it('returns status:conflicts_present + merged_content + conflict_count when pullAndMerge produces text conflicts', async () => {
    const { pullAndMerge } = await import('@/lib/github/write');
    const markedContent =
      '<<<<<<< yours\nuser line\n=======\nremote line\n>>>>>>> theirs\n';
    (pullAndMerge as ReturnType<typeof vi.fn>).mockResolvedValue({
      status: 'conflict',
      mergedContent: markedContent,
      conflictCount: 1,
    });

    const res = await makePostRequest({
      path: 'docs/readme.md',
      local_content: '# user edits\n',
      ancestor_content: '# original\n',
      base_sha: ANCESTOR_SHA,
    });
    // HTTP 200 even with conflicts — the API call succeeded; the *result*
    // describes a still-conflicted state for the client editor.
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe('conflicts_present');
    expect(body.sha).toBeNull();
    expect(body.merged_content).toBe(markedContent);
    expect(body.hadConflicts).toBe(true);
    expect(body.conflict_count).toBe(1);
  });
});

describe('POST /api/projects/[id]/repo/merge: who and what the App may push', () => {
  const okBody = {
    path: 'docs/readme.md',
    local_content: '# user edits\n',
    ancestor_content: '# original\n',
    base_sha: ANCESTOR_SHA,
  };

  it('refuses a caller with read access only (the App pushes the merge), before any write', async () => {
    const { checkRepoAccess } = await import('@/lib/github-app');
    (checkRepoAccess as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ access: true, default_branch: 'main', can_push: false });
    const { pullAndMerge } = await import('@/lib/github/write');
    (pullAndMerge as ReturnType<typeof vi.fn>).mockClear();

    const res = await makePostRequest(okBody);
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe('no_push_access');
    expect(pullAndMerge).not.toHaveBeenCalled();
  });

  it('refuses traversal, absolute paths and file types the editor does not handle', async () => {
    const { pullAndMerge } = await import('@/lib/github/write');
    (pullAndMerge as ReturnType<typeof vi.fn>).mockClear();
    expect((await makePostRequest({ ...okBody, path: '../outside.md' })).status).toBe(400);
    expect((await makePostRequest({ ...okBody, path: '/etc/readme.md' })).status).toBe(400);
    expect((await makePostRequest({ ...okBody, path: 'tools/payload.exe' })).status).toBe(415);
    expect((await makePostRequest({ ...okBody, message: 'x'.repeat(1001) })).status).toBe(400);
    expect(pullAndMerge).not.toHaveBeenCalled();
  });
});

describe('POST /api/projects/[id]/repo/merge: input limits (lib/limits.ts)', () => {
  const okBody = {
    path: 'docs/readme.md',
    local_content: '# user edits\n',
    ancestor_content: '# original\n',
    base_sha: ANCESTOR_SHA,
  };

  async function noMergeWork() {
    const { pullAndMerge } = await import('@/lib/github/write');
    return pullAndMerge as ReturnType<typeof vi.fn>;
  }

  it('refuses local_content or ancestor_content over BYTES.repoFile (UTF-8) with 413, before any merge work', async () => {
    const { BYTES } = await import('@/lib/limits');
    const pullAndMerge = await noMergeWork();
    pullAndMerge.mockResolvedValue({ status: 'merged', mergeCommitSha: 'm', mergedBlobSha: 'b', mergedContent: 'x' });

    const atLimit = await makePostRequest({ ...okBody, local_content: 'x'.repeat(BYTES.repoFile) });
    expect(atLimit.status).toBe(200);
    pullAndMerge.mockClear();

    for (const over of [
      { local_content: 'x'.repeat(BYTES.repoFile + 1) },
      { ancestor_content: 'x'.repeat(BYTES.repoFile + 1) },
      // Under the limit in characters, over it in UTF-8 bytes.
      { local_content: 'é'.repeat(BYTES.repoFile / 2 + 1) },
    ]) {
      const res = await makePostRequest({ ...okBody, ...over });
      expect(res.status).toBe(413);
      expect((await res.json()).error).toBe('payload_too_large');
    }
    expect(pullAndMerge).not.toHaveBeenCalled();
  });

  it('refuses a base_sha that is not 40 or 64 lowercase hex, an unsafe or over-long path, and a message with control characters', async () => {
    const pullAndMerge = await noMergeWork();
    pullAndMerge.mockClear();
    for (const base_sha of ['ancestor-sha', 'A'.repeat(40), 'a'.repeat(39), 'a'.repeat(41)]) {
      expect((await makePostRequest({ ...okBody, base_sha })).status, base_sha).toBe(400);
    }
    expect((await makePostRequest({ ...okBody, path: 'docs\\readme.md' })).status).toBe(400);
    expect((await makePostRequest({ ...okBody, path: `${'d/'.repeat(511)}x.md` })).status).toBe(400);
    expect((await makePostRequest({ ...okBody, message: 'fix\u202etxt.exe' })).status).toBe(400);
    expect((await makePostRequest({ ...okBody, message: 'bell\u0007' })).status).toBe(400);
    expect((await makePostRequest({ ...okBody, message: 42 })).status).toBe(400);
    expect(pullAndMerge).not.toHaveBeenCalled();

    // A 64-hex sha (SHA-256 repository) and a multi-line message of exactly TEXT.commitMessage pass.
    pullAndMerge.mockResolvedValue({ status: 'merged', mergeCommitSha: 'm', mergedBlobSha: 'b', mergedContent: 'x' });
    const message = `subject\r\n\n\tbody ${'x'.repeat(1000 - 16)}`;
    expect(message).toHaveLength(1000);
    const ok = await makePostRequest({ ...okBody, base_sha: 'c'.repeat(64), message });
    expect(ok.status).toBe(200);
    expect(pullAndMerge.mock.calls[0][0]).toMatchObject({ ancestorSha: 'c'.repeat(64), message });
  });
});

describe('UAT-deferred surface (Plan 12-06)', () => {
  it.todo('returns 422 conflict_markers_present when local_content already has markers');
  it.todo('returns 412 when project.github_repos.length !== 1');
  it.todo('returns 401 session_expired when withFreshToken throws refresh-failed');
});
