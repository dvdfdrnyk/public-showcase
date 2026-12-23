import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({
  updateOne: vi.fn(),
  checkRepoAccess: vi.fn(),
  getOrFetchBlob: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({
  withAuth:
    (handler: (req: unknown, ctx: unknown, user: unknown) => unknown) =>
    (req: unknown, ctx: unknown) =>
      handler(req, ctx, { _id: 'u1', role: 'member' }),
}));
vi.mock('@/lib/db', () => ({ connectDB: vi.fn() }));
vi.mock('@/models/Project', () => ({ default: { updateOne: mocks.updateOne } }));
vi.mock('@/app/api/projects/[id]/wikilinks/_shared', () => ({
  validateProjectAndRepo: vi.fn(async () => ({
    ok: true,
    project: { _id: 'p1' },
    repo: { owner: 'acme', name: 'vault', default_branch: 'main' },
  })),
}));
vi.mock('@/lib/github-app', () => ({
  withFreshToken: vi.fn(async (_user: unknown, fn: (token: string) => unknown) => fn('gho_test')),
  checkRepoAccess: mocks.checkRepoAccess,
}));
vi.mock('@/lib/github/cache', () => ({ getOrFetchBlob: mocks.getOrFetchBlob }));
vi.mock('@/lib/audit', () => ({ recordAudit: vi.fn() }));

const ctx = { params: Promise.resolve({ id: '64b7f0c2a1b2c3d4e5f60718' }) };
const req = (method: string, body: unknown) =>
  new NextRequest('http://localhost/api/projects/64b7f0c2a1b2c3d4e5f60718/obsidian-mode', {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

beforeEach(() => vi.clearAllMocks());

describe('obsidian-mode: changing a repo setting needs push access', () => {
  it('PATCH from a member with read access only is refused and nothing is stored', async () => {
    mocks.checkRepoAccess.mockResolvedValue({ access: true, default_branch: 'main', can_push: false });
    const { PATCH } = await import('./route');
    const res = await PATCH(req('PATCH', { mode: 'committed' }), ctx);
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe('no_push_access');
    expect(mocks.updateOne).not.toHaveBeenCalled();
  });

  it('PATCH from a member who can push stores the mode', async () => {
    mocks.checkRepoAccess.mockResolvedValue({ access: true, default_branch: 'main', can_push: true });
    mocks.updateOne.mockResolvedValue({ matchedCount: 1 });
    const { PATCH } = await import('./route');
    const res = await PATCH(req('PATCH', { mode: 'committed' }), ctx);
    expect(res.status).toBe(200);
    expect(mocks.updateOne).toHaveBeenCalledTimes(1);
  });

  it('a bad body is a 400 before the live GitHub push-access check (PATCH and POST)', async () => {
    const { PATCH, POST } = await import('./route');
    expect((await PATCH(req('PATCH', { mode: 'everything' }), ctx)).status).toBe(400);
    expect((await POST(req('POST', { action: 'rm -rf' }), ctx)).status).toBe(400);
    expect(mocks.checkRepoAccess).not.toHaveBeenCalled();
    expect(mocks.updateOne).not.toHaveBeenCalled();
  });

  it('POST (the .gitignore commit) from a read-only member is refused before touching the repo', async () => {
    mocks.checkRepoAccess.mockResolvedValue({ access: true, default_branch: 'main', can_push: false });
    const { POST } = await import('./route');
    const res = await POST(req('POST', { action: 'write_gitignore' }), ctx);
    expect(res.status).toBe(403);
    expect(mocks.getOrFetchBlob).not.toHaveBeenCalled();
  });
});
