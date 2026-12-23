import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { NextRequest } from 'next/server';
import { makeAuthCookie } from '@/test-utils/auth';

const checkRepoAccessMock = vi.fn();
const getOrFetchBlobMock = vi.fn();
vi.mock('@/lib/github-app', () => ({
  withFreshToken: (_account: unknown, op: (token: string) => Promise<unknown>) => op('user-token'),
  checkRepoAccess: (...a: unknown[]) => checkRepoAccessMock(...a),
}));
vi.mock('@/lib/github/cache', () => ({ getOrFetchBlob: (...a: unknown[]) => getOrFetchBlobMock(...a) }));

/**
 * Test scaffold for GET /api/projects/[id]/repo/file.
 *
 * `it.todo` placeholders matching the v1 TDD convention. Activation owner:
 * Plan 11-04 (or later).
 */

let mongod: MongoMemoryServer;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();
  process.env.JWT_SECRET = 'test-jwt-secret';
  process.env.JWT_EXPIRY = '24h';
  process.env.GITHUB_OAUTH_ENC_KEY = 'f332642c09a7206cd713243a92c4a928cabb3e677ddaa00418762a756c9b55ef';
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
  delete process.env.MONGODB_URI;
  delete process.env.JWT_SECRET;
  delete process.env.JWT_EXPIRY;
});

describe('GET /api/projects/[id]/repo/file', () => {
  // ── Path input validation ───────────────────────────────────────────────
  it.todo('returns 400 when path query param is missing');
  it.todo('returns 400 when path contains ..');

  // ── Extension allowlist (D-04 + RESEARCH Q14) ───────────────────────────
  it.todo('returns 415 for disallowed file extensions (e.g. .png)');

  // ── Project-mode validation ─────────────────────────────────────────────
  it.todo('returns 412 when project.github_repos.length !== 1');

  // ── Happy path response shape ───────────────────────────────────────────
  it.todo('returns content + sha + size + fetched_at on happy path');

  // ── D-04 size cap ───────────────────────────────────────────────────────
  it.todo('returns truncated: true for files >1MB');

  // ── Repo + path errors ──────────────────────────────────────────────────
  it.todo('returns 404 when file does not exist in repo');
  it.todo('returns 403 when ForbiddenError thrown');
});

describe('GET /api/projects/[id]/repo/file: the shared blob cache is not a way around GitHub access', () => {
  let projectId: string;
  let readerCookie: string;
  let outsiderCookie: string;

  async function getFile(cookie: string) {
    const { GET } = await import('./route');
    const req = new NextRequest(`http://localhost/api/projects/${projectId}/repo/file?path=docs/secret-plan.md`, {
      headers: { Cookie: cookie },
    });
    return GET(req, { params: Promise.resolve({ id: projectId }) });
  }

  beforeAll(async () => {
    const { connectDB } = await import('@/lib/db');
    await connectDB();
    const Account = (await import('@/models/Account')).default;
    const Project = (await import('@/models/Project')).default;
    const { encryptToken } = await import('@/lib/encryption');
    const make = async (email: string) =>
      Account.create({ name: email, email, status: 'active', github_oauth_token_enc: encryptToken(`gho_${email}`) });
    const reader = await make('reader@example.com');
    const outsider = await make('outsider@example.com');
    readerCookie = await makeAuthCookie(String(reader._id));
    outsiderCookie = await makeAuthCookie(String(outsider._id));
    const project = await Project.create({
      title: 'Private Repo Project',
      created_by: reader._id,
      github_repos: [{ owner: 'acme', name: 'private-repo', default_branch: 'main' }],
    });
    projectId = String(project._id);
  });

  beforeEach(() => {
    vi.clearAllMocks();
    // The blob is in the shared cache (a teammate opened it a minute ago).
    getOrFetchBlobMock.mockResolvedValue({
      content: 'cached secret plan',
      sha: 'abc',
      fetched_at: new Date(),
      truncated: false,
      source: 'cache_hit',
      rate_limit: null,
    });
  });

  it('refuses a member without access to the repository, and never reads the cache for them', async () => {
    checkRepoAccessMock.mockResolvedValue({ access: false, default_branch: null });
    const res = await getFile(outsiderCookie);
    expect(res.status).toBe(403);
    expect(await res.text()).not.toContain('cached secret plan');
    expect(getOrFetchBlobMock).not.toHaveBeenCalled();
  });

  it('serves a member who can read the repository', async () => {
    checkRepoAccessMock.mockResolvedValue({ access: true, default_branch: 'main' });
    const res = await getFile(readerCookie);
    expect(res.status).toBe(200);
    expect((await res.json()).content).toBe('cached secret plan');
  });

  it('?path goes through isSafeRepoPath: at most TEXT.repoPath characters, no backslash or control characters', async () => {
    const { GET } = await import('./route');
    checkRepoAccessMock.mockResolvedValue({ access: true, default_branch: 'main' });
    const get = (path: string) =>
      GET(
        new NextRequest(`http://localhost/api/projects/${projectId}/repo/file?path=${encodeURIComponent(path)}`, {
          headers: { Cookie: readerCookie },
        }),
        { params: Promise.resolve({ id: projectId }) },
      );
    const longest = `${'d/'.repeat(510)}x.md`; // 1,024 characters
    expect((await get(longest)).status).toBe(200);
    for (const path of [`${longest}x`, 'docs\\secret.md', 'docs/a\u0001.md', 'docs/./x.md', '../x.md', '/x.md']) {
      const res = await get(path);
      expect(res.status, JSON.stringify(path.slice(0, 20))).toBe(400);
      expect((await res.json()).error).toBe('invalid_path');
    }
  });
});
