/**
 * Integration tests for PUT/POST/PATCH/DELETE /api/projects/[id]/repo/file/write.
 *
 * Strategy: mock the Plan 12-01 `write.ts` lib gate at the module boundary —
 * the lib already has its own tests (`code/src/lib/github/write.test.ts`), so
 * we don't need to re-cover its GitHub-API behavior here. Tests focus on:
 *   - the route's translation of lib errors to HTTP status codes (409 for
 *     RemoteDivergedError, 422 for ConflictMarkersPresentError),
 *   - the D-NEW-12-A rename invariants (suppressAudit:true on the delete-half;
 *     single route-level git_rename audit row), and
 *   - the response shape for each method.
 *
 * UAT-belonging cases (auth failure, project-not-found, repo-access-denied,
 * session_expired) are `it.todo` placeholders deferred to Plan 12-06's manual
 * runbook.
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

// ── Mock the lib gate BEFORE any import that transitively pulls write.ts ────
// The actual exports from write.ts that the route imports: commitAndPush,
// deleteFile, makeGitHubClient, plus the two error classes (re-exported as
// real classes so `instanceof` checks inside the route still work).
vi.mock('@/lib/github/write', async () => {
  const actual = await vi.importActual<typeof import('@/lib/github/write')>(
    '@/lib/github/write',
  );
  return {
    ...actual,
    commitAndPush: vi.fn(),
    deleteFile: vi.fn(),
    // Stub out the Octokit factory so the route's `makeGitHubClient(...)`
    // call doesn't trigger token decryption against test data.
    makeGitHubClient: vi.fn(() => ({})),
  };
});

// Mock the audit emitter — we assert on its call shape for the rename test.
vi.mock('@/lib/audit', () => ({
  recordAudit: vi.fn(),
}));

// Mock the cache layer (used by PATCH rename to read the old blob).
vi.mock('@/lib/github/cache', () => ({
  getOrFetchBlob: vi.fn(),
}));

// Mock withFreshToken so it short-circuits to the inner closure with a fake
// access token — no real OAuth decrypt / refresh path runs in unit tests.
vi.mock('@/lib/github-app', () => ({
  withFreshToken: vi.fn(async (_user: unknown, op: (token: string) => Promise<unknown>) =>
    op('test-access-token'),
  ),
  checkRepoAccess: vi.fn(async () => ({ access: true, default_branch: 'main' })),
}));

// Mock the access-cache so the route's repo-access check is satisfied without
// touching GitHub.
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
  process.env.JWT_SECRET = 'test-secret-file-write';
  // GITHUB_OAUTH_ENC_KEY (D-02 / D-19) — 64 hex chars = 32 bytes for AES-256-GCM.
  // Sentinel; never decrypted in unit tests because the github-app mock
  // short-circuits the OAuth path. Required because encryptToken() is called
  // when constructing the user Octokit instance in commitAndPush flows.
  process.env.GITHUB_OAUTH_ENC_KEY = 'a'.repeat(64);
  const { connectDB } = await import('@/lib/db');
  await connectDB();
  Account = (await import('@/models/Account')).default;
  Project = (await import('@/models/Project')).default;
  const account = await Account.create({
    name: 'Test Writer',
    email: 'writer@example.com',
    status: 'active',
    github_id: 42,
    github_login: 'writer',
    github_oauth_token_enc: 'enc:fake', // sentinel — never decrypted in tests
    github_oauth_refresh_token_enc: 'enc:fake-refresh',
  });
  testUserId = account._id;
  testCookie = await makeAuthCookie(account._id.toString());
  const project = await Project.create({
    title: 'Write Test Project',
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
const OLD_SHA = 'a'.repeat(40);
const BLOB_SHA_1 = 'b'.repeat(40);
const DELETE_SHA = 'c'.repeat(40);

async function makeRequest(
  method: 'PUT' | 'POST' | 'PATCH' | 'DELETE',
  body: unknown,
): Promise<Response> {
  const route = await import('./route');
  const handler = route[method];
  const url = `http://localhost/api/projects/${testProjectId.toString()}/repo/file/write`;
  const req = new NextRequest(url, {
    method,
    headers: { Cookie: testCookie, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  return handler(req, { params: Promise.resolve({ id: testProjectId.toString() }) });
}

describe('PUT /api/projects/[id]/repo/file/write', () => {
  it('returns 200 with sha + htmlUrl when commitAndPush succeeds', async () => {
    const { commitAndPush } = await import('@/lib/github/write');
    (commitAndPush as ReturnType<typeof vi.fn>).mockResolvedValue({
      commit_sha: 'abc1234',
      content_sha: 'blob-sha',
    });

    const res = await makeRequest('PUT', {
      path: 'docs/readme.md',
      content: '# hello',
      sha: OLD_SHA,
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.sha).toBe('abc1234');
    expect(body.htmlUrl).toContain('https://github.com/acme/docs/blob/main/docs/readme.md');
  });

  it('returns the new BLOB sha as content_sha alongside the commit sha (the next PUT needs the blob sha)', async () => {
    const { commitAndPush } = await import('@/lib/github/write');
    (commitAndPush as ReturnType<typeof vi.fn>).mockResolvedValue({
      commit_sha: 'commit-sha-2',
      content_sha: 'blob-sha-2',
    });

    const res = await makeRequest('PUT', {
      path: 'docs/readme.md',
      content: '# second save',
      sha: BLOB_SHA_1,
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.sha).toBe('commit-sha-2');
    expect(body.content_sha).toBe('blob-sha-2');
    // The sha the client sent is forwarded to the Contents API as the blob sha.
    expect((commitAndPush as ReturnType<typeof vi.fn>).mock.calls[0][0]).toMatchObject({
      sha: BLOB_SHA_1,
    });
  });

  it('returns 409 with remote_sha when commitAndPush throws RemoteDivergedError', async () => {
    const { commitAndPush, RemoteDivergedError } = await import('@/lib/github/write');
    (commitAndPush as ReturnType<typeof vi.fn>).mockRejectedValue(
      new RemoteDivergedError('docs/readme.md', 'def456'),
    );

    const res = await makeRequest('PUT', {
      path: 'docs/readme.md',
      content: '# hello',
      sha: OLD_SHA,
    });
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.conflict).toBe(true);
    expect(body.remote_sha).toBe('def456');
  });

  it('returns 422 with path when commitAndPush throws ConflictMarkersPresentError', async () => {
    const { commitAndPush, ConflictMarkersPresentError } = await import(
      '@/lib/github/write'
    );
    (commitAndPush as ReturnType<typeof vi.fn>).mockRejectedValue(
      new ConflictMarkersPresentError('docs/readme.md'),
    );

    const res = await makeRequest('PUT', {
      path: 'docs/readme.md',
      content: '<<<<<<<\nhead\n=======\nremote\n>>>>>>>\n',
      sha: OLD_SHA,
    });
    expect(res.status).toBe(422);
    const body = await res.json();
    expect(body.error).toBe('conflict_markers_present');
    expect(body.path).toBe('docs/readme.md');
  });
});

describe('POST /api/projects/[id]/repo/file/write', () => {
  it('returns the created file\'s BLOB sha as content_sha (create → keep editing → PUT)', async () => {
    const { commitAndPush } = await import('@/lib/github/write');
    (commitAndPush as ReturnType<typeof vi.fn>).mockResolvedValue({
      commit_sha: 'create-commit-sha',
      content_sha: 'created-blob-sha',
    });

    const res = await makeRequest('POST', { path: 'docs/new.md', content: '# new' });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.sha).toBe('create-commit-sha');
    expect(body.content_sha).toBe('created-blob-sha');
  });
});

describe('PATCH /api/projects/[id]/repo/file/write (rename — D-NEW-12-A)', () => {
  it('calls deleteFile with suppressAudit:true and emits exactly one git_rename audit', async () => {
    const { commitAndPush, deleteFile } = await import('@/lib/github/write');
    const { getOrFetchBlob } = await import('@/lib/github/cache');
    const { recordAudit } = await import('@/lib/audit');

    (getOrFetchBlob as ReturnType<typeof vi.fn>).mockResolvedValue({
      content: 'original content',
      sha: 'old-blob-sha',
      size: 16,
      fetched_at: new Date(),
      truncated: false,
      source: 'cache_hit',
      rate_limit: null,
    });
    (commitAndPush as ReturnType<typeof vi.fn>).mockResolvedValue({
      commit_sha: 'new-commit-sha',
      content_sha: 'new-blob-sha',
    });
    (deleteFile as ReturnType<typeof vi.fn>).mockResolvedValue({
      commit_sha: 'delete-commit-sha',
    });

    const res = await makeRequest('PATCH', {
      old_path: 'old/path.md',
      new_path: 'new/path.md',
    });

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({
      sha: 'new-commit-sha',
      renamed_from: 'old/path.md',
      renamed_to: 'new/path.md',
    });
    expect(body.htmlUrl).toContain('/blob/main/new/path.md');

    // deleteFile MUST be invoked with suppressAudit: true (single-audit invariant)
    const deleteCalls = (deleteFile as ReturnType<typeof vi.fn>).mock.calls;
    expect(deleteCalls).toHaveLength(1);
    expect(deleteCalls[0][0]).toMatchObject({
      path: 'old/path.md',
      sha: 'old-blob-sha',
      suppressAudit: true,
    });

    // commitAndPush invoked once for the new-path create-half. (Plan 12-01's
    // commitAndPush doesn't yet accept suppressAudit; documented in summary.)
    const cpCalls = (commitAndPush as ReturnType<typeof vi.fn>).mock.calls;
    expect(cpCalls).toHaveLength(1);
    expect(cpCalls[0][0]).toMatchObject({
      path: 'new/path.md',
      content: 'original content',
    });

    // recordAudit emitted EXACTLY ONCE for the route-level git_rename row.
    const auditCalls = (recordAudit as ReturnType<typeof vi.fn>).mock.calls;
    expect(auditCalls).toHaveLength(1);
    expect(auditCalls[0][0]).toMatchObject({
      action: 'git_rename',
      from_path: 'old/path.md',
      target_path: 'new/path.md',
      sha: 'new-commit-sha',
    });
  });
});

describe('DELETE /api/projects/[id]/repo/file/write', () => {
  it('returns 200 with sha + deleted:true and does NOT pass suppressAudit (default audit fires)', async () => {
    const { deleteFile } = await import('@/lib/github/write');
    (deleteFile as ReturnType<typeof vi.fn>).mockResolvedValue({
      commit_sha: 'del-commit-sha',
    });

    const res = await makeRequest('DELETE', {
      path: 'docs/old.md',
      sha: DELETE_SHA,
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ sha: 'del-commit-sha', deleted: true });

    // deleteFile MUST be invoked WITHOUT suppressAudit:true so the default
    // git_file_deleted audit fires on the lib side.
    const calls = (deleteFile as ReturnType<typeof vi.fn>).mock.calls;
    expect(calls).toHaveLength(1);
    const arg = calls[0][0];
    // Either omitted entirely or explicitly false — both satisfy "default audit
    // emission" semantics.
    expect(arg.suppressAudit ?? false).toBe(false);
  });
});

describe('/repo/file/write: input limits (lib/limits.ts)', () => {
  async function writes() {
    const { commitAndPush, deleteFile } = await import('@/lib/github/write');
    const { getOrFetchBlob } = await import('@/lib/github/cache');
    return {
      commitAndPush: commitAndPush as ReturnType<typeof vi.fn>,
      deleteFile: deleteFile as ReturnType<typeof vi.fn>,
      getOrFetchBlob: getOrFetchBlob as ReturnType<typeof vi.fn>,
    };
  }
  /** A 1,024-character path (TEXT.repoPath) of a type the editor handles. */
  const LONGEST_PATH = `${'d/'.repeat(510)}x.md`;

  it('every path (PUT, POST, PATCH old/new, DELETE) must be a safe, non-empty repo path, of any file type', async () => {
    const m = await writes();
    for (const path of ['../secrets.md', '/etc/passwd.md', 'docs\\evil.md', 'docs/./x.md', 'docs/a\u0000.md', `${LONGEST_PATH}x`]) {
      expect((await makeRequest('PUT', { path, content: 'x', sha: OLD_SHA })).status, `PUT ${path}`).toBe(400);
      expect((await makeRequest('POST', { path, content: 'x' })).status, `POST ${path}`).toBe(400);
      expect((await makeRequest('PATCH', { old_path: path, new_path: 'docs/ok.md' })).status, `PATCH old ${path}`).toBe(400);
      expect((await makeRequest('PATCH', { old_path: 'docs/ok.md', new_path: path })).status, `PATCH new ${path}`).toBe(400);
      expect((await makeRequest('DELETE', { path, sha: OLD_SHA })).status, `DELETE ${path}`).toBe(400);
    }
    expect((await makeRequest('POST', { path: '', content: 'x' })).status).toBe(400);
    expect(m.commitAndPush).not.toHaveBeenCalled();
    expect(m.deleteFile).not.toHaveBeenCalled();
    expect(m.getOrFetchBlob).not.toHaveBeenCalled();

    // The longest allowed path is written.
    m.commitAndPush.mockResolvedValue({ commit_sha: 'c1', content_sha: 'b1' });
    expect((await makeRequest('POST', { path: LONGEST_PATH, content: 'x' })).status).toBe(200);
    // Any file type may be written, as before (creating query.sql or .gitkeep).
    expect((await makeRequest('POST', { path: 'tools/query.sql', content: 'x' })).status).toBe(200);
    expect((await makeRequest('POST', { path: 'docs/.gitkeep', content: '' })).status).toBe(200);
  });

  it('a commit message is at most TEXT.commitMessage characters; several lines are fine, other control characters are not', async () => {
    const m = await writes();
    const tooLong = await makeRequest('PUT', { path: 'docs/readme.md', content: 'x', sha: OLD_SHA, message: 'x'.repeat(1001) });
    expect(tooLong.status).toBe(400);
    expect((await tooLong.json()).error).toBe('Commit message must be 1,000 characters or fewer.');
    for (const message of ['bidi \u202e', 'bell \u0007', 'zero\u200bwidth', 42]) {
      expect((await makeRequest('POST', { path: 'docs/new.md', content: 'x', message })).status).toBe(400);
      expect((await makeRequest('PATCH', { old_path: 'docs/a.md', new_path: 'docs/b.md', message })).status).toBe(400);
    }
    expect(m.commitAndPush).not.toHaveBeenCalled();

    m.commitAndPush.mockResolvedValue({ commit_sha: 'c1', content_sha: 'b1' });
    const message = `docs: subject\r\n\n\t${'x'.repeat(1000 - 17)}`;
    expect(message).toHaveLength(1000);
    expect((await makeRequest('PUT', { path: 'docs/readme.md', content: 'x', sha: OLD_SHA, message })).status).toBe(200);
    expect(m.commitAndPush.mock.calls[0][0]).toMatchObject({ message });
  });

  it('content is at most BYTES.repoFile in UTF-8 (what the editor reads back): one byte over is 413', async () => {
    const { BYTES } = await import('@/lib/limits');
    const m = await writes();
    m.commitAndPush.mockResolvedValue({ commit_sha: 'c1', content_sha: 'b1' });
    expect((await makeRequest('PUT', { path: 'docs/readme.md', content: 'x'.repeat(BYTES.repoFile), sha: OLD_SHA })).status).toBe(200);
    m.commitAndPush.mockClear();
    for (const content of ['x'.repeat(BYTES.repoFile + 1), 'é'.repeat(BYTES.repoFile / 2 + 1)]) {
      const put = await makeRequest('PUT', { path: 'docs/readme.md', content, sha: OLD_SHA });
      expect(put.status).toBe(413);
      expect((await put.json()).error).toBe('payload_too_large');
      expect((await makeRequest('POST', { path: 'docs/new.md', content })).status).toBe(413);
    }
    expect(m.commitAndPush).not.toHaveBeenCalled();
  });

  it('sha (PUT, DELETE) is 40 or 64 lowercase hex', async () => {
    const m = await writes();
    for (const sha of ['old-sha', 'A'.repeat(40), 'a'.repeat(39), 'a'.repeat(63), `${'a'.repeat(39)}g`]) {
      expect((await makeRequest('PUT', { path: 'docs/readme.md', content: 'x', sha })).status, sha).toBe(400);
      expect((await makeRequest('DELETE', { path: 'docs/readme.md', sha })).status, sha).toBe(400);
    }
    expect(m.commitAndPush).not.toHaveBeenCalled();
    expect(m.deleteFile).not.toHaveBeenCalled();
    m.deleteFile.mockResolvedValue({ commit_sha: 'd1' });
    expect((await makeRequest('DELETE', { path: 'docs/readme.md', sha: 'f'.repeat(64) })).status).toBe(200);
  });

  it('a server-made commit message from a long path stays within TEXT.commitMessage', async () => {
    const m = await writes();
    m.commitAndPush.mockResolvedValue({ commit_sha: 'c1', content_sha: 'b1' });
    expect((await makeRequest('POST', { path: LONGEST_PATH, content: 'x' })).status).toBe(200);
    expect((m.commitAndPush.mock.calls[0][0] as { message: string }).message.length).toBeLessThanOrEqual(1000);
  });
});

describe('UAT-deferred surface (Plan 12-06)', () => {
  // Auth + non-happy paths are exercised by the manual UAT runbook in Plan 12-06.
  it.todo('PUT returns 401 when no JWT cookie present');
  it.todo('PUT returns 404 when project does not exist');
  it.todo('PUT returns 412 when project.github_repos.length !== 1');
  it.todo('PUT returns 403 when repo-access cache returns access:false');
  it.todo('PATCH returns 500 rename_partial when deleteFile fails after commitAndPush succeeded');
  it.todo('DELETE returns 404 when underlying lib throws NotFoundError');
});
