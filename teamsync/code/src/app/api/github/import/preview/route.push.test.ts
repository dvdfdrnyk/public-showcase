import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

/**
 * POST /api/github/import/preview reports the caller's own push access, so the
 * import modal can stop at the probe step when the import would have to commit
 * .team-sync.yml (which /api/projects/import refuses without push), instead of
 * after the whole form is filled in.
 */

vi.mock('@/lib/auth', () => ({
  withAuth:
    (handler: (req: NextRequest, ctx: unknown, user: unknown) => Promise<Response>) =>
    async (req: NextRequest, ctx: unknown) =>
      handler(req, ctx, { _id: 'acct-1' }),
}));
vi.mock('@/lib/db', () => ({ connectDB: vi.fn().mockResolvedValue(undefined) }));
vi.mock('@/lib/rate-limit', () => ({ rateLimitResponse: async () => null }));

const checkRepoAccessMock = vi.fn();
const withFreshTokenMock = vi.fn();
vi.mock('@/lib/github-app', () => ({
  checkAppInstalledOnRepo: async () => true,
  checkRepoAccess: (...a: unknown[]) => checkRepoAccessMock(...a),
  getRepoMetadata: async () => ({ default_branch: 'main', description: null }),
  getRepoFileContent: async () => null,
  getRepoTreeDepth1: async () => ({ entries: [] }),
  withFreshToken: (account: unknown, op: (token: string) => Promise<unknown>) => withFreshTokenMock(account, op),
}));
vi.mock('@/models/Project', () => ({
  default: {
    findOne: () => ({ select: () => ({ lean: async () => null }) }),
    distinct: async () => [],
  },
}));

import { POST } from './route';

const CTX = { params: Promise.resolve({}) };
const probe = () =>
  POST(
    new NextRequest('http://localhost:3000/api/github/import/preview', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url: 'https://github.com/acme/repo' }),
    }),
    CTX,
  );

describe('POST /api/github/import/preview: push access at the probe step', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    withFreshTokenMock.mockImplementation((_a: unknown, op: (t: string) => Promise<unknown>) => op('user-token'));
  });

  it('reports can_push: false for a read-only caller', async () => {
    checkRepoAccessMock.mockResolvedValue({ access: true, default_branch: 'main', can_push: false });
    const res = await probe();
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ access: true, can_push: false, yml_status: 'missing' });
  });

  it('reports can_push: true for a caller who can push', async () => {
    checkRepoAccessMock.mockResolvedValue({ access: true, default_branch: 'main', can_push: true });
    expect(await (await probe()).json()).toMatchObject({ can_push: true });
  });

  it('refuses a url over TEXT.repoUrl characters with 400 invalid_url, before parsing or any GitHub call', async () => {
    const { TEXT } = await import('@/lib/limits');
    const longUrl = `https://github.com/acme/repo#${'x'.repeat(TEXT.repoUrl)}`;
    const res = await POST(
      new NextRequest('http://localhost:3000/api/github/import/preview', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ url: longUrl }),
      }),
      CTX,
    );
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('invalid_url');
    expect(checkRepoAccessMock).not.toHaveBeenCalled();
  });

  it('answers 401 session_expired when the GitHub token cannot be refreshed', async () => {
    withFreshTokenMock.mockRejectedValue(new Error('GitHub OAuth refresh failed: bad_refresh_token'));
    const res = await probe();
    expect(res.status).toBe(401);
    expect((await res.json()).error).toBe('session_expired');
  });
});
