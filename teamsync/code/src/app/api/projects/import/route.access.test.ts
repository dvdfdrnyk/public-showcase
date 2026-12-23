import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

/**
 * POST /api/projects/import: the GitHub App being installed is not permission.
 * The caller's own access, checked with their token, decides whether a repo can
 * be imported; the App writes .team-sync.yml only for a caller who can push,
 * and only to GitHub's default branch, never a branch named in the body.
 */

let mockUser: { _id: string };
let mockHasToken = true;
vi.mock('@/lib/auth', () => ({
  withAuth:
    (handler: (req: NextRequest, ctx: unknown, user: unknown) => Promise<Response>) =>
    async (req: NextRequest, ctx: unknown) =>
      handler(req, ctx, mockUser),
}));
vi.mock('@/lib/db', () => ({ connectDB: vi.fn().mockResolvedValue(undefined) }));
vi.mock('@/lib/audit', () => ({ recordAudit: vi.fn().mockResolvedValue(undefined) }));
// The per-account limiter needs a database; these tests stub it out.
vi.mock('@/lib/rate-limit', () => ({ rateLimitResponse: async () => null }));
vi.mock('@/lib/github-tokens', () => ({ hasGitHubToken: async () => mockHasToken }));

const checkAppInstalledOnRepoMock = vi.fn();
const getRepoFileContentMock = vi.fn();
const putRepoFileContentsMock = vi.fn();
const checkRepoAccessMock = vi.fn();
const withFreshTokenMock = vi.fn((_account: unknown, op: (token: string) => Promise<unknown>) => op('user-token'));
vi.mock('@/lib/github-app', () => ({
  checkAppInstalledOnRepo: (...a: unknown[]) => checkAppInstalledOnRepoMock(...a),
  getRepoFileContent: (...a: unknown[]) => getRepoFileContentMock(...a),
  putRepoFileContents: (...a: unknown[]) => putRepoFileContentsMock(...a),
  checkRepoAccess: (...a: unknown[]) => checkRepoAccessMock(...a),
  withFreshToken: (account: unknown, op: (token: string) => Promise<unknown>) => withFreshTokenMock(account, op),
}));

const findOneMock = vi.fn();
const createMock = vi.fn();
vi.mock('@/models/Project', () => ({
  default: {
    findOne: (...a: unknown[]) => findOneMock(...a),
    create: (...a: unknown[]) => createMock(...a),
  },
}));

import { POST } from './route';

const CTX = { params: Promise.resolve({}) };

function importRequest(meta: Record<string, unknown> = {}) {
  return new NextRequest('http://localhost:3000/api/projects/import', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      url: 'https://github.com/acme/private-repo',
      classification: 'coding',
      title: 'Private Repo',
      paths: [],
      tags: [],
      tracking_mode: 'manual',
      _import_meta: {
        owner: 'acme',
        name: 'private-repo',
        default_branch: 'attacker-branch',
        yml_exists: false,
        yml_was_malformed: false,
        detected_sections: [],
        ...meta,
      },
    }),
  });
}

describe('POST /api/projects/import: the caller needs their own GitHub access', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUser = { _id: 'acct-1' };
    mockHasToken = true;
    checkAppInstalledOnRepoMock.mockResolvedValue(true);
    getRepoFileContentMock.mockResolvedValue(null); // no .team-sync.yml yet → the App would write one
    putRepoFileContentsMock.mockResolvedValue({ commit_sha: 'abc' });
    findOneMock.mockReturnValue({ select: () => ({ lean: () => Promise.resolve(null) }) });
    createMock.mockResolvedValue({ _id: 'newproj' });
  });

  it('refuses a repo the caller cannot read, even though the App is installed on it', async () => {
    checkRepoAccessMock.mockResolvedValue({ access: false, default_branch: null });
    const res = await POST(importRequest(), CTX);
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe('no_repo_access');
    expect(checkRepoAccessMock).toHaveBeenCalledWith('user-token', 'acme', 'private-repo');
    expect(putRepoFileContentsMock).not.toHaveBeenCalled();
    expect(createMock).not.toHaveBeenCalled();
  });

  it('refuses to have the App write .team-sync.yml for a caller with read access only', async () => {
    checkRepoAccessMock.mockResolvedValue({ access: true, default_branch: 'main', can_push: false });
    const res = await POST(importRequest(), CTX);
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe('no_push_access');
    expect(putRepoFileContentsMock).not.toHaveBeenCalled();
    expect(createMock).not.toHaveBeenCalled();
  });

  it('lets a read-only caller import a repo that already has .team-sync.yml (nothing is written)', async () => {
    checkRepoAccessMock.mockResolvedValue({ access: true, default_branch: 'main', can_push: false });
    getRepoFileContentMock.mockResolvedValue({ content: 'x' });
    const res = await POST(importRequest(), CTX);
    expect(res.status).toBe(201);
    expect(putRepoFileContentsMock).not.toHaveBeenCalled();
  });

  it("writes to GitHub's default branch, never the branch named in the request", async () => {
    checkRepoAccessMock.mockResolvedValue({ access: true, default_branch: 'main', can_push: true });
    const res = await POST(importRequest({ default_branch: 'attacker-branch' }), CTX);
    expect(res.status).toBe(201);
    expect(putRepoFileContentsMock).toHaveBeenCalledWith(expect.objectContaining({ branch: 'main' }));
    expect(createMock).toHaveBeenCalledWith(
      expect.objectContaining({ github_repos: [{ owner: 'acme', name: 'private-repo', default_branch: 'main' }] }),
    );
  });

  it('answers 412 when the caller has no stored GitHub token', async () => {
    mockHasToken = false;
    const res = await POST(importRequest(), CTX);
    expect(res.status).toBe(412);
    expect(checkRepoAccessMock).not.toHaveBeenCalled();
  });
});
