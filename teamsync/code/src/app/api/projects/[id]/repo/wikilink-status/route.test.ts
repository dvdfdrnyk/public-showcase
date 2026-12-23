import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

// withAuth passes a fake authed user straight through — we exercise the handler
// body (project lookup → v2 guard → progress lookup), not auth itself.
vi.mock('@/lib/auth', () => ({
  withAuth:
    (handler: (req: unknown, ctx: unknown, user: unknown) => unknown) =>
    (req: unknown, ctx: unknown) =>
      handler(req, ctx, { _id: 'u1', github_oauth_token_enc: 'enc' }),
}));
vi.mock('@/lib/db', () => ({ connectDB: vi.fn() }));
vi.mock('@/models/Project', () => ({ default: { findById: vi.fn() } }));
vi.mock('@/lib/wikilink/build-progress', () => ({
  getWikilinkBuildProgress: vi.fn(),
}));
vi.mock('@/lib/github-tokens', () => ({ hasGitHubToken: vi.fn().mockResolvedValue(true) }));
vi.mock('@/lib/github/repo-access-guard', () => ({
  requireRepoAccess: vi.fn().mockResolvedValue({ ok: true }),
}));

const PROJECT_ID = '64b7f0c2a1b2c3d4e5f60718';

function makeCtx(id: string) {
  return { params: Promise.resolve({ id }) };
}
function makeReq() {
  return new NextRequest('http://localhost/api/projects/p1/repo/wikilink-status');
}

describe('GET /api/projects/[id]/repo/wikilink-status', () => {
  beforeEach(() => vi.clearAllMocks());

  it('returns the build progress for a v2 project', async () => {
    const Project = (await import('@/models/Project')).default as unknown as {
      findById: ReturnType<typeof vi.fn>;
    };
    Project.findById.mockReturnValue({
      lean: vi.fn().mockResolvedValue({
        github_repos: [{ owner: 'o', name: 'r', default_branch: 'main' }],
      }),
    });
    const { getWikilinkBuildProgress } = await import('@/lib/wikilink/build-progress');
    (getWikilinkBuildProgress as ReturnType<typeof vi.fn>).mockReturnValue({
      state: 'building',
      done: 7,
      total: 20,
      updated_at: 123,
    });

    const { GET } = await import('./route');
    const res = await GET(makeReq(), makeCtx(PROJECT_ID));

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ state: 'building', done: 7, total: 20 });
    expect(getWikilinkBuildProgress).toHaveBeenCalledWith('o', 'r', 'main');
  });

  it('returns 404 when the project does not exist', async () => {
    const Project = (await import('@/models/Project')).default as unknown as {
      findById: ReturnType<typeof vi.fn>;
    };
    Project.findById.mockReturnValue({ lean: vi.fn().mockResolvedValue(null) });

    const { GET } = await import('./route');
    const res = await GET(makeReq(), makeCtx('64b7f0c2a1b2c3d4e5f60719'));
    expect(res.status).toBe(404);
  });

  it('returns 412 when the project is not v2-mode (no linked repo)', async () => {
    const Project = (await import('@/models/Project')).default as unknown as {
      findById: ReturnType<typeof vi.fn>;
    };
    Project.findById.mockReturnValue({
      lean: vi.fn().mockResolvedValue({ github_repos: [] }),
    });

    const { GET } = await import('./route');
    const res = await GET(makeReq(), makeCtx(PROJECT_ID));
    expect(res.status).toBe(412);
  });

  it('answers 403 to a member who cannot read the repo, without revealing progress', async () => {
    const Project = (await import('@/models/Project')).default as unknown as {
      findById: ReturnType<typeof vi.fn>;
    };
    Project.findById.mockReturnValue({
      lean: vi.fn().mockResolvedValue({ github_repos: [{ owner: 'o', name: 'private', default_branch: 'main' }] }),
    });
    const { requireRepoAccess } = await import('@/lib/github/repo-access-guard');
    const { NextResponse } = await import('next/server');
    (requireRepoAccess as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      ok: false,
      response: NextResponse.json({ error: 'no_repo_access' }, { status: 403 }),
    });
    const { getWikilinkBuildProgress } = await import('@/lib/wikilink/build-progress');

    const { GET } = await import('./route');
    const res = await GET(makeReq(), makeCtx(PROJECT_ID));
    expect(res.status).toBe(403);
    expect(getWikilinkBuildProgress).not.toHaveBeenCalled();
  });

  it('answers 404 for a malformed project id', async () => {
    const { GET } = await import('./route');
    expect((await GET(makeReq(), makeCtx('not-an-id'))).status).toBe(404);
  });
});
