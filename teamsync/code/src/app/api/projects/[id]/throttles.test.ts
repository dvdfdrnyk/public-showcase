/**
 * Per-account throttles on the costly project routes (lib/quota.ts
 * RATE_LIMITS): the GitHub preview ('githubPreview'), linking a repo
 * ('githubLink'), a wikilink rebuild ('wikilinkRebuild') and a forced repo
 * refresh ('repoForceRefresh'). Each is counted after the auth and input
 * checks and before the costly work, so a 429 spends nothing; a background
 * (non-forced) refresh is not counted.
 *
 * The limiter itself (lib/rate-limit.ts) has its own tests; here it is a spy
 * that answers 429 for the action under test.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';

const USER_ID = '507f1f77bcf86cd799439011';
const PROJECT_ID = '64b7f1f77bcf86cd79943901';

const h = vi.hoisted(() => ({
  limitedAction: null as string | null,
  rateLimitResponse: vi.fn(),
  checkRepoAccess: vi.fn(),
  checkAppInstalledOnRepo: vi.fn(),
  getRepoFileContent: vi.fn(),
  putRepoFileContents: vi.fn(),
  findById: vi.fn(),
  purgeCache: vi.fn(),
  getOrFetchTree: vi.fn(),
  getOrFetchBlob: vi.fn(),
  ensureIndexFresh: vi.fn(),
  wikilinkDeleteOne: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({
  withAuth:
    (handler: (req: NextRequest, ctx: unknown, user: unknown) => Promise<Response>) =>
    async (req: NextRequest, ctx: unknown) =>
      handler(req, ctx, { _id: USER_ID, name: 'Member', role: 'member' }),
}));
vi.mock('@/lib/db', () => ({ connectDB: vi.fn().mockResolvedValue(undefined) }));
vi.mock('@/lib/rate-limit', () => ({ rateLimitResponse: h.rateLimitResponse }));
vi.mock('@/lib/github-tokens', () => ({ hasGitHubToken: async () => true }));
vi.mock('@/lib/github-app', () => ({
  withFreshToken: (_account: unknown, op: (token: string) => Promise<unknown>) => op('user-token'),
  checkRepoAccess: h.checkRepoAccess,
  checkAppInstalledOnRepo: h.checkAppInstalledOnRepo,
  getRepoFileContent: h.getRepoFileContent,
  putRepoFileContents: h.putRepoFileContents,
}));
vi.mock('@/lib/encryption', () => ({ encryptToken: (t: string) => `enc:${t}` }));
vi.mock('@/lib/github/access-cache', () => ({
  getCachedAccess: () => ({ access: true, default_branch: 'main' }),
  refreshAccess: vi.fn(),
}));
vi.mock('@/lib/github/repo-access-guard', () => ({ requireRepoAccess: async () => ({ ok: true }) }));
vi.mock('@/lib/github/cache', () => ({
  purgeCache: h.purgeCache,
  getOrFetchTree: h.getOrFetchTree,
  getOrFetchBlob: h.getOrFetchBlob,
}));
vi.mock('@/lib/wikilink/index-cache', () => ({ ensureIndexFresh: h.ensureIndexFresh }));
vi.mock('@/models/WikilinkIndex', () => ({ default: { deleteOne: h.wikilinkDeleteOne } }));
vi.mock('@/models/RepoCache', () => ({ default: { findOne: () => ({ lean: async () => null }) } }));
vi.mock('@/lib/audit', () => ({ recordAudit: vi.fn() }));
vi.mock('@/models/Project', () => ({ default: { findById: h.findById } }));

const V2_PROJECT = {
  _id: PROJECT_ID,
  title: 'V2',
  created_by: USER_ID,
  contributors: [USER_ID],
  github_repos: [{ owner: 'acme', name: 'docs', default_branch: 'main' }],
};

/** findById(id) works both awaited directly and with .lean(). */
function projectQuery(doc: unknown) {
  const p = Promise.resolve(doc) as Promise<unknown> & { lean: () => Promise<unknown> };
  p.lean = () => Promise.resolve(doc);
  return p;
}

function post(url: string, body?: unknown) {
  return new NextRequest(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}
const ctx = { params: Promise.resolve({ id: PROJECT_ID }) };

beforeEach(() => {
  vi.clearAllMocks();
  h.limitedAction = null;
  h.rateLimitResponse.mockImplementation(async (action: string) =>
    action === h.limitedAction
      ? NextResponse.json({ error: 'rate_limited', retryAfter: 60 }, { status: 429, headers: { 'Retry-After': '60' } })
      : null,
  );
  h.findById.mockImplementation(() => projectQuery(V2_PROJECT));
  h.checkRepoAccess.mockResolvedValue({ access: true, default_branch: 'main', can_push: true });
  h.checkAppInstalledOnRepo.mockResolvedValue(true);
  h.getOrFetchTree.mockResolvedValue({ sha: 'tree-sha', entries: [], fetched_at: new Date(), source: 'fresh', rate_limit: null });
  h.ensureIndexFresh.mockResolvedValue({ source_sha: 'tree-sha', oversized: false });
});

describe('POST github/preview counts as githubPreview', () => {
  const body = { owner: 'acme', name: 'docs', classification: 'coding' };

  it('answers 429 once over the limit, before any GitHub call', async () => {
    const { POST } = await import('./github/preview/route');
    h.limitedAction = 'githubPreview';
    const res = await POST(post(`http://localhost/api/projects/${PROJECT_ID}/github/preview`, body), ctx);
    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBe('60');
    expect(h.rateLimitResponse).toHaveBeenCalledWith('githubPreview', USER_ID);
    expect(h.checkRepoAccess).not.toHaveBeenCalled();
    expect(h.checkAppInstalledOnRepo).not.toHaveBeenCalled();
  });

  it('a refused body is not counted', async () => {
    const { POST } = await import('./github/preview/route');
    const res = await POST(post(`http://localhost/api/projects/${PROJECT_ID}/github/preview`, { ...body, owner: '..' }), ctx);
    expect(res.status).toBe(400);
    expect(h.rateLimitResponse).not.toHaveBeenCalled();
  });
});

describe('POST github/link counts as githubLink', () => {
  const body = { owner: 'acme', name: 'docs', classification: 'coding', scaffold_files: [] };

  it('answers 429 once over the limit, before any GitHub call or project write', async () => {
    const { POST } = await import('./github/link/route');
    h.limitedAction = 'githubLink';
    const res = await POST(post(`http://localhost/api/projects/${PROJECT_ID}/github/link`, body), ctx);
    expect(res.status).toBe(429);
    expect(h.rateLimitResponse).toHaveBeenCalledWith('githubLink', USER_ID);
    expect(h.checkRepoAccess).not.toHaveBeenCalled();
    expect(h.checkAppInstalledOnRepo).not.toHaveBeenCalled();
    expect(h.putRepoFileContents).not.toHaveBeenCalled();
    expect(h.findById).not.toHaveBeenCalled();
  });

  it('a refused body is not counted', async () => {
    const { POST } = await import('./github/link/route');
    const res = await POST(post(`http://localhost/api/projects/${PROJECT_ID}/github/link`, { ...body, classification: 'shell' }), ctx);
    expect(res.status).toBe(400);
    expect(h.rateLimitResponse).not.toHaveBeenCalled();
  });
});

describe('POST wikilinks/rebuild counts as wikilinkRebuild', () => {
  it('answers 429 once over the limit, before the index is dropped or any file is read', async () => {
    const { POST } = await import('./wikilinks/rebuild/route');
    h.limitedAction = 'wikilinkRebuild';
    const res = await POST(post(`http://localhost/api/projects/${PROJECT_ID}/wikilinks/rebuild`), ctx);
    expect(res.status).toBe(429);
    expect(h.rateLimitResponse).toHaveBeenCalledWith('wikilinkRebuild', USER_ID);
    expect(h.getOrFetchTree).not.toHaveBeenCalled();
    expect(h.wikilinkDeleteOne).not.toHaveBeenCalled();
    expect(h.ensureIndexFresh).not.toHaveBeenCalled();
  });

  it('under the limit the rebuild runs', async () => {
    const { POST } = await import('./wikilinks/rebuild/route');
    const res = await POST(post(`http://localhost/api/projects/${PROJECT_ID}/wikilinks/rebuild`), ctx);
    expect(res.status).toBe(200);
    expect(h.rateLimitResponse).toHaveBeenCalledWith('wikilinkRebuild', USER_ID);
    expect(h.wikilinkDeleteOne).toHaveBeenCalledTimes(1);
  });
});

describe('POST repo/refresh: only a forced refresh counts, as repoForceRefresh', () => {
  it('force=true answers 429 once over the limit, before the cache is purged or GitHub is called', async () => {
    const { POST } = await import('./repo/refresh/route');
    h.limitedAction = 'repoForceRefresh';
    const res = await POST(post(`http://localhost/api/projects/${PROJECT_ID}/repo/refresh?force=true`), ctx);
    expect(res.status).toBe(429);
    expect(h.rateLimitResponse).toHaveBeenCalledWith('repoForceRefresh', USER_ID);
    expect(h.purgeCache).not.toHaveBeenCalled();
    expect(h.getOrFetchTree).not.toHaveBeenCalled();
  });

  it('a background refresh (no force) is not counted, even when forced refreshes are limited', async () => {
    const { POST } = await import('./repo/refresh/route');
    h.limitedAction = 'repoForceRefresh';
    const res = await POST(post(`http://localhost/api/projects/${PROJECT_ID}/repo/refresh`), ctx);
    expect(res.status).toBe(200);
    expect(h.rateLimitResponse).not.toHaveBeenCalled();
    expect(h.getOrFetchTree).toHaveBeenCalledTimes(1);
  });

  it('under the limit a forced refresh purges and refetches', async () => {
    const { POST } = await import('./repo/refresh/route');
    const res = await POST(post(`http://localhost/api/projects/${PROJECT_ID}/repo/refresh?force=true`), ctx);
    expect(res.status).toBe(200);
    expect(h.purgeCache).toHaveBeenCalledTimes(1);
  });
});
