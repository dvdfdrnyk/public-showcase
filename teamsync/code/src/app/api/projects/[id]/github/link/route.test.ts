import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { NextRequest } from 'next/server';
import { makeAuthCookie } from '@/test-utils/auth';
import { PROFILES } from '@/lib/profile-presets';

const checkRepoAccessMock = vi.fn();
const checkAppInstalledOnRepoMock = vi.fn();
const getRepoFileContentMock = vi.fn();
const putRepoFileContentsMock = vi.fn();
vi.mock('@/lib/github-app', () => ({
  withFreshToken: (_account: unknown, op: (token: string) => Promise<unknown>) => op('user-token'),
  checkRepoAccess: (...a: unknown[]) => checkRepoAccessMock(...a),
  checkAppInstalledOnRepo: (...a: unknown[]) => checkAppInstalledOnRepoMock(...a),
  getRepoFileContent: (...a: unknown[]) => getRepoFileContentMock(...a),
  putRepoFileContents: (...a: unknown[]) => putRepoFileContentsMock(...a),
}));

/**
 * Test scaffold for /api/projects/[id]/github/link/route.ts (Plan 10-04 T4 +
 * Phase 16 Plan 16-01 Task 3 field-rename).
 *
 * Concrete assertions land in Plan 10-06 UAT integration tests. For Plan 10-04,
 * this scaffold establishes the contract surface — each it.todo captures one
 * behavior promise the route makes (D-NEW-7 audit-non-throw + D-NEW-9 dual
 * persist + D-05 length=1 + D-16 signed-commit identity). Phase 16 D-10
 * renamed the body field `profile` → `classification`; D-11 preserves the
 * enum-bound UX so the route still rejects non-coding/non-outreach values
 * via its `invalid_classification` 400 path.
 */

let mongod: MongoMemoryServer;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();
  process.env.JWT_SECRET = 'test-jwt-secret-link-route';
  process.env.GITHUB_OAUTH_ENC_KEY =
    'f332642c09a7206cd713243a92c4a928cabb3e677ddaa00418762a756c9b55ef';
  process.env.GITHUB_APP_ID = '1000001';
  process.env.GITHUB_APP_PRIVATE_KEY =
    '-----BEGIN RSA PRIVATE KEY-----\nFAKEKEY\n-----END RSA PRIVATE KEY-----';
  process.env.GITHUB_APP_INSTALLATION_ID = '2000002';
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
  delete process.env.MONGODB_URI;
  delete process.env.JWT_SECRET;
  delete process.env.GITHUB_OAUTH_ENC_KEY;
  delete process.env.GITHUB_APP_ID;
  delete process.env.GITHUB_APP_PRIVATE_KEY;
  delete process.env.GITHUB_APP_INSTALLATION_ID;
});

describe('POST /api/projects/[id]/github/link', () => {
  it.todo('POST returns 412 with app_not_installed when GitHub App is missing on the org');
  it.todo('POST returns 400 with already_linked when project.github_repos.length >= 1');
  it.todo(
    'POST succeeds with empty repo + all-create actions → writes 4-6 files via installation Octokit',
  );
  it.todo(
    'POST succeeds with populated repo + mixed create/merge/skip → respects per-file action (D-NEW-6 user-resolved content)',
  );
  it.todo(
    'POST 422 on create-with-existing-file → returns scaffold_results entry with error: already_exists',
  );
  it.todo(
    'POST records git_commit audit row per successful scaffold + repo_link audit row at end',
  );
  it.todo(
    'POST records git_commit success:false audit row per failed scaffold (D-NEW-7 — recordAudit does not throw, route does not wrap)',
  );
  it.todo(
    'POST updates Project.github_repos to exactly length 1 AND Project.classification to the chosen value (D-NEW-9 + Phase 16 D-10)',
  );
  it.todo(
    'POST rejects schema-level if validator length>1 fires (defense-in-depth on top of route pre-check)',
  );
  // Phase 16 D-10: classification enum constraint removed from Project schema;
  // the route-level invalid_classification 400 above is now the sole gate.
  it.todo(
    'POST accepts any string at schema level — enum enforcement lives at the route per D-11 (defense-in-depth flipped to route-only)',
  );
});

describe('POST /api/projects/[id]/github/link: who may make the App commit, and what', () => {
  let creatorId: mongoose.Types.ObjectId;
  let creatorCookie: string;
  let strangerCookie: string;
  let bareCookie: string;
  const codingPaths = PROFILES.coding.files.map((f) => f.path);

  async function link(projectId: string, body: unknown, cookie = creatorCookie) {
    const { POST } = await import('./route');
    const req = new NextRequest(`http://localhost/api/projects/${projectId}/github/link`, {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return POST(req, { params: Promise.resolve({ id: projectId }) });
  }
  async function freshProject() {
    const Project = (await import('@/models/Project')).default;
    return String((await Project.create({ title: `Link ${Math.random()}`, created_by: creatorId }))._id);
  }
  const files = (paths: string[]) => paths.map((path) => ({ path, content: `# ${path}`, action: 'create' }));

  beforeAll(async () => {
    const { connectDB } = await import('@/lib/db');
    await connectDB();
    const Account = (await import('@/models/Account')).default;
    const { encryptToken } = await import('@/lib/encryption');
    const creator = await Account.create({
      name: 'Link Creator',
      email: 'link-creator@example.com',
      status: 'active',
      github_oauth_token_enc: encryptToken('gho_link'),
      github_oauth_refresh_token_enc: encryptToken('ghr_link'),
    });
    creatorId = creator._id as mongoose.Types.ObjectId;
    creatorCookie = await makeAuthCookie(String(creatorId));
    const stranger = await Account.create({
      name: 'Link Stranger',
      email: 'link-stranger@example.com',
      status: 'active',
      github_oauth_token_enc: encryptToken('gho_stranger'),
    });
    strangerCookie = await makeAuthCookie(String(stranger._id));
    const bare = await Account.create({ name: 'No Token', email: 'link-no-token@example.com', status: 'active' });
    bareCookie = await makeAuthCookie(String(bare._id));
  });

  beforeEach(() => {
    vi.clearAllMocks();
    checkRepoAccessMock.mockResolvedValue({ access: true, default_branch: 'main', can_push: true });
    checkAppInstalledOnRepoMock.mockResolvedValue(true);
    getRepoFileContentMock.mockResolvedValue({ sha: 'existing-sha' });
    putRepoFileContentsMock.mockResolvedValue({ commit_sha: 'new-sha' });
  });

  it("POST returns 400 invalid_classification when classification is not in ['coding', 'outreach'] (D-NEW-9 + D-11 route-level validation)", async () => {
    const res = await link(await freshProject(), { owner: 'acme', name: 'repo', classification: 'shell', scaffold_files: [] });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('invalid_classification');
  });

  it('refuses an owner or repo that is not a real GitHub name (no dot segments), before touching GitHub', async () => {
    const id = await freshProject();
    for (const [owner, name] of [['..', 'user'], ['acme', '..'], ['acme', '.'], ['a/b', 'repo'], ['acme', 'x'.repeat(101)]]) {
      const res = await link(id, { owner, name, classification: 'coding', scaffold_files: [] });
      expect(res.status, `${owner}/${name}`).toBe(400);
    }
    expect(checkRepoAccessMock).not.toHaveBeenCalled();
  });

  it('refuses a scaffold path outside the profile, a repeated path or an unknown action, before touching GitHub', async () => {
    const id = await freshProject();
    for (const scaffold_files of [
      [{ path: 'src/index.js', content: 'backdoor()', action: 'merge' }],
      [{ path: '.github/workflows/ci.yml', content: 'run: curl evil', action: 'create' }],
      [...files([codingPaths[0]]), ...files([codingPaths[0]])],
      [{ path: codingPaths[0], content: 'x', action: 'delete' }],
      [{ path: codingPaths[0], content: { $gt: '' }, action: 'create' }],
    ]) {
      const res = await link(id, { owner: 'acme', name: 'repo', classification: 'coding', scaffold_files });
      expect(res.status, JSON.stringify(scaffold_files)).toBe(400);
    }
    expect(checkRepoAccessMock).not.toHaveBeenCalled();
    expect(putRepoFileContentsMock).not.toHaveBeenCalled();
  });

  it('POST returns 412 when the caller has no stored GitHub token', async () => {
    const res = await link(await freshProject(), { owner: 'acme', name: 'repo', classification: 'coding', scaffold_files: [] }, bareCookie);
    expect(res.status).toBe(412);
  });

  it('POST returns 403 with no_repo_access when checkRepoAccess fails', async () => {
    checkRepoAccessMock.mockResolvedValue({ access: false, default_branch: null });
    const res = await link(await freshProject(), { owner: 'acme', name: 'repo', classification: 'coding', scaffold_files: files([codingPaths[0]]) });
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe('no_repo_access');
    expect(putRepoFileContentsMock).not.toHaveBeenCalled();
  });

  it('refuses a caller who can read the repository but not push to it', async () => {
    checkRepoAccessMock.mockResolvedValue({ access: true, default_branch: 'main', can_push: false });
    const res = await link(await freshProject(), { owner: 'acme', name: 'repo', classification: 'coding', scaffold_files: files([codingPaths[0]]) });
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe('no_push_access');
    expect(putRepoFileContentsMock).not.toHaveBeenCalled();
  });

  it("POST returns 403 when user is neither contributor nor role==='host'", async () => {
    const res = await link(await freshProject(), { owner: 'acme', name: 'repo', classification: 'coding', scaffold_files: files([codingPaths[0]]) }, strangerCookie);
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe('forbidden');
    expect(putRepoFileContentsMock).not.toHaveBeenCalled();
  });

  it('a creator with push access links the repo and the App writes only the profile files, to the default branch', async () => {
    const id = await freshProject();
    const res = await link(id, { owner: 'acme', name: 'repo', classification: 'coding', scaffold_files: files(codingPaths.slice(0, 2)) });
    expect(res.status).toBe(200);
    expect(putRepoFileContentsMock).toHaveBeenCalledTimes(2);
    for (const call of putRepoFileContentsMock.mock.calls) {
      const arg = call[0] as { path: string; branch: string };
      expect(codingPaths).toContain(arg.path);
      expect(arg.branch).toBe('main');
    }
    const Project = (await import('@/models/Project')).default;
    const stored = await Project.findById(id).lean<{ github_repos: unknown[]; classification: string }>();
    expect(stored!.github_repos).toEqual([expect.objectContaining({ owner: 'acme', name: 'repo', default_branch: 'main' })]);
    expect(stored!.classification).toBe('coding');
  });
});
