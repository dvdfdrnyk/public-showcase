import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';

/**
 * GET /api/memory/registry in the real copy (no DEMO_MODE): the catalog and the
 * preview are read through `withRegistryReader` (GitHub, with the user's token),
 * at the configured registry location. The demo's sample library is never used.
 * GitHub itself is mocked: `withRegistryReader` hands the route an in-memory
 * registry, as registry.test.ts does for the parsers.
 */

const mocks = vi.hoisted(() => ({
  user: { _id: 'acct-1', name: 'Ada Brightwater' },
  hasGitHubToken: vi.fn(),
  withRegistryReader: vi.fn(),
  withDemoRegistryReader: vi.fn(),
  demoRegistryLocation: vi.fn(),
  rateLimitResponse: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({
  withAuth:
    (handler: (req: NextRequest, ctx: unknown, user: unknown) => Promise<Response>) =>
    async (req: NextRequest, ctx: unknown) =>
      handler(req, ctx, mocks.user),
}));
vi.mock('@/lib/github-tokens', () => ({ hasGitHubToken: mocks.hasGitHubToken }));
// The per-account throttle is counted in MongoDB (lib/rate-limit.ts); stubbed here.
vi.mock('@/lib/rate-limit', () => ({ rateLimitResponse: mocks.rateLimitResponse }));
vi.mock('@/lib/memory-registry/registry', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/memory-registry/registry')>()),
  withRegistryReader: mocks.withRegistryReader,
}));
vi.mock('@/lib/memory-registry/demo', () => ({
  withDemoRegistryReader: mocks.withDemoRegistryReader,
  demoRegistryLocation: mocks.demoRegistryLocation,
}));

import { GET } from './route';

const REGISTRY: Record<string, string> = {
  'registry.json': JSON.stringify({ next_id: 3, manifests: { global: 'global/global-manifest.json', teamsync: 'projects/teamsync/project-teamsync-manifest.json' } }),
  'global/global-manifest.json': JSON.stringify({ memories: [{ id: 1, name: 'real-global', version: 1, file: 'real-global.md' }] }),
  'projects/teamsync/project-teamsync-manifest.json': JSON.stringify({ memories: [{ id: 2, name: 'real-preset', version: 4, file: 'real-preset.md' }] }),
  'global/real-global.md': '---\nname: real-global\ndescription: "From the real registry"\nsubtags: [engp]\n---\nReal body.',
  'projects/teamsync/real-preset.md': '---\nname: real-preset\ndescription: "A real preset memory"\n---\nPreset body.',
  'subtags.json': JSON.stringify({ version: 1, subtags: [{ id: 'engp', label: 'engineering-practice', definition: 'Code.' }] }),
};

type Reader = (path: string) => Promise<string | null>;

function get(path: string): Promise<Response> {
  return (GET as unknown as (req: NextRequest, ctx: unknown) => Promise<Response>)(new NextRequest(`http://localhost${path}`), {});
}

beforeEach(() => {
  delete process.env.DEMO_MODE;
  mocks.hasGitHubToken.mockResolvedValue(true);
  mocks.rateLimitResponse.mockResolvedValue(null);
  mocks.withRegistryReader.mockImplementation(async (_account: unknown, _location: unknown, op: (r: Reader) => Promise<unknown>) =>
    op(async (p) => REGISTRY[p] ?? null),
  );
});

afterEach(() => {
  vi.clearAllMocks();
  for (const k of ['MEMORY_REGISTRY_OWNER', 'MEMORY_REGISTRY_REPO', 'MEMORY_REGISTRY_REF']) delete process.env[k];
});

describe('GET /api/memory/registry (real copy)', () => {
  it('reads the catalog through the GitHub registry reader, as the user, at the configured location', async () => {
    const res = await get('/api/memory/registry');
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.location).toEqual({ owner: 'example-org', name: 'claude-memory-registry', ref: 'main' });
    expect(body.global.map((m: { name: string; description: string }) => [m.name, m.description])).toEqual([
      ['real-global', 'From the real registry'],
    ]);
    expect(body.presets.map((p: { key: string }) => p.key)).toEqual(['teamsync']);
    expect(body.subtagManifest.subtags.map((s: { id: string }) => s.id)).toEqual(['engp']);

    expect(mocks.hasGitHubToken).toHaveBeenCalledWith(mocks.user);
    expect(mocks.withRegistryReader).toHaveBeenCalledTimes(1);
    expect(mocks.withRegistryReader.mock.calls[0][0]).toBe(mocks.user);
    expect(mocks.withRegistryReader.mock.calls[0][1]).toEqual(body.location);
    expect(mocks.withDemoRegistryReader).not.toHaveBeenCalled();
    expect(mocks.demoRegistryLocation).not.toHaveBeenCalled();
  });

  it('follows the registry location from the environment', async () => {
    process.env.MEMORY_REGISTRY_OWNER = 'another-org';
    process.env.MEMORY_REGISTRY_REPO = 'memories';
    process.env.MEMORY_REGISTRY_REF = 'stable';
    const res = await get('/api/memory/registry');
    expect(res.status).toBe(200);
    expect(mocks.withRegistryReader.mock.calls[0][1]).toEqual({ owner: 'another-org', name: 'memories', ref: 'stable' });
  });

  it('opens one memory through the same reader', async () => {
    const res = await get(`/api/memory/registry?file=${encodeURIComponent('projects/teamsync/real-preset.md')}`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.frontmatter).toMatchObject({ name: 'real-preset', description: 'A real preset memory', body: 'Preset body.' });
    expect(mocks.withRegistryReader).toHaveBeenCalledTimes(1);
    expect(mocks.withDemoRegistryReader).not.toHaveBeenCalled();
  });

  it('still asks for GitHub when the account has no GitHub token, and reads nothing', async () => {
    mocks.hasGitHubToken.mockResolvedValue(false);
    const res = await get('/api/memory/registry');
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'no_github_token' });
    expect(mocks.withRegistryReader).not.toHaveBeenCalled();
    expect(mocks.withDemoRegistryReader).not.toHaveBeenCalled();
  });

  it('still answers 502 when the registry cannot be read', async () => {
    mocks.withRegistryReader.mockImplementation(async (_a: unknown, _l: unknown, op: (r: Reader) => Promise<unknown>) => op(async () => null));
    const res = await get('/api/memory/registry');
    expect(res.status).toBe(502);
    expect((await res.json()).error).toBe('registry_unreachable');
  });

  it('?file: a relative .md path of plain segments, at most 256 characters', async () => {
    const atLimit = `projects/teamsync/${'m'.repeat(256 - 'projects/teamsync/'.length - 3)}.md`;
    expect(atLimit).toHaveLength(256);
    // Well-formed paths reach the reader (a missing one is 404, not 400).
    for (const file of ['projects/teamsync/real-preset.md', 'global/feedback_commit message-style.v2.md', atLimit]) {
      const res = await get(`/api/memory/registry?file=${encodeURIComponent(file)}`);
      expect([200, 404], file).toContain(res.status);
    }
  });

  it('?file: refuses anything else with 400 before reading the registry', async () => {
    const overLimit = `projects/teamsync/${'m'.repeat(256 - 'projects/teamsync/'.length - 2)}.md`;
    expect(overLimit).toHaveLength(257);
    for (const file of [
      overLimit,
      '../registry.json',
      'global/../secrets.md',
      'global/./x.md',
      '/global/x.md',
      'global//x.md',
      'global/x.json',
      'global/x.md/',
      'global\\x.md',
      'global/x\u0000.md',
      'global/x\n.md',
      'global/ü.md',
      '   ',
      'global/ /x.md',
      '',
    ]) {
      const res = await get(`/api/memory/registry?file=${encodeURIComponent(file)}`);
      expect(res.status, JSON.stringify(file)).toBe(400);
      expect(await res.json()).toEqual({ error: 'invalid_path' });
    }
    expect(mocks.withRegistryReader).not.toHaveBeenCalled();
    expect(mocks.rateLimitResponse).not.toHaveBeenCalled();
  });

  it("is throttled per account ('memoryRegistry'): over the limit, the registry is not read", async () => {
    const { NextResponse } = await import('next/server');
    mocks.rateLimitResponse.mockResolvedValueOnce(NextResponse.json({ error: 'rate_limited', retryAfter: 30 }, { status: 429 }));
    const res = await get('/api/memory/registry');
    expect(res.status).toBe(429);
    expect(mocks.rateLimitResponse).toHaveBeenCalledWith('memoryRegistry', mocks.user._id);
    expect(mocks.withRegistryReader).not.toHaveBeenCalled();
  });
});
